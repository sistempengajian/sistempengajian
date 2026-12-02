'use server';

import { z } from 'zod';
import prisma from '@/lib/prisma';
import { formatZodError } from '@/lib/security-utils';
import {
  resolveCallerAnalyticsContext,
  buildStaffStudentScopeFilter,
  assertAuthorizedStudents,
} from '@/lib/analytics-scope-server';
import {
  getJakartaPeriodRange,
  getJakartaDateParts,
  formatJakartaDate,
  countEquivalentPresent,
  calculateCharacterScoresWithPenalty,
  doesScheduleApplyToStudent,
  isAssignmentForStudent,
  categorizeStudentPerformance,
} from '@/lib/analytics-ssot';
import {
  computeStudentMaterialProgressBreakdown,
  buildStudentExportRecapDomains,
  type ExportRecapDomainKey,
  type ExportRecapProgressEntry,
} from '@/lib/curriculumClassification';
import { buildTeachingAchievementRecap } from '@/lib/analytics-recap';
import {
  AnalyticsScopeType,
  AnalyticsPeriod,
  AnalyticsFilterOptions,
  AnalyticsDashboardData,
  AnalyticsSummaryKPI,
  AttendanceTrendItem,
  CurriculumCategoryMastery,
  CharacterDimensionScore,
  BenchmarkComparisonItem,
  PerformerStudentItem,
  StudentSelectorItem,
  ScopeFilterOption,
  HomeroomClassOption,
  ParentEngagementSummary,
  ParentVerificationItem,
  StudentDomainRecapStat,
} from './types';

const analyticsUserIdSchema = z.string().uuid('ID pengguna tidak valid.').optional();

const analyticsFilterParamsSchema = z.object({
  scopeType: z.enum(['CLASS', 'HOMEROOM_ALL', 'GENERATION', 'KELOMPOK', 'DESA', 'DAERAH', 'CUSTOM'], {
    errorMap: () => ({ message: 'Tipe cakupan analisis tidak valid.' }),
  }),
  scopeId: z.string().optional().nullable(),
  selectedClassIds: z.array(z.string().uuid('ID kelas tidak valid.')).optional().nullable(),
  period: z.enum(['THIS_MONTH', 'LAST_MONTH', 'THIS_SEMESTER', 'ALL'], {
    errorMap: () => ({ message: 'Periode waktu analisis tidak valid.' }),
  }),
  customStudentIds: z.array(z.string().uuid('ID santri tidak valid.')).optional().nullable(),
  roleMode: z.enum(['manage', 'teacher']).optional(),
});

const wahaSingleActionSchema = z.object({
  studentId: z.string().uuid('ID santri tidak valid.'),
  targetMonth: z.number().int().min(1).max(12).optional(),
  targetYear: z.number().int().min(2020).max(2100).optional(),
  allowResend: z.boolean().optional(),
  recipientKey: z.string().optional(),
});

const wahaBatchActionSchema = z.object({
  studentIds: z
    .array(z.string().uuid('ID santri tidak valid.'))
    .min(1, 'Minimal 1 santri harus dipilih.')
    .max(200, 'Maksimal 200 santri per batch pengiriman.'),
  selectedRecipientKeys: z.array(z.string()).optional(),
  allowResend: z.boolean().optional(),
  targetMonth: z.number().int().min(1).max(12).optional(),
  targetYear: z.number().int().min(2020).max(2100).optional(),
});

const MONTH_NAMES_UPPER = [
  'JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI',
  'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER',
];

// 1. Ambil opsi filter sesuai hak akses user (RBAC + Peran Aktif)
export async function getAnalyticsFilterOptions(
  userId?: string,
  roleMode?: 'manage' | 'teacher'
): Promise<AnalyticsFilterOptions> {
  if (userId) {
    const parsedUserId = analyticsUserIdSchema.safeParse(userId);
    if (!parsedUserId.success) {
      throw new Error('ID pengguna tidak valid.');
    }
  }

  const ctx = await resolveCallerAnalyticsContext(userId);
  if (!ctx.isManager && !ctx.isTeacher) {
    throw new Error('Forbidden: Anda tidak memiliki wewenang mengakses modul analitika.');
  }

  const isTeacherView = roleMode === 'teacher' || !ctx.isManager;

  // Tentukan cakupan skop yang diizinkan
  let allowedScopeTypes: AnalyticsScopeType[] = [];
  if (!isTeacherView) {
    if (ctx.isAdminMaster || ctx.isPjDaerah) {
      allowedScopeTypes = ['DAERAH', 'DESA', 'KELOMPOK', 'GENERATION', 'CLASS', 'CUSTOM'];
    } else if (ctx.isPjDesa) {
      allowedScopeTypes = ['DESA', 'KELOMPOK', 'GENERATION', 'CLASS', 'CUSTOM'];
    } else if (ctx.isPjKelompok) {
      allowedScopeTypes = ['KELOMPOK', 'GENERATION', 'CLASS', 'CUSTOM'];
    }
  } else {
    allowedScopeTypes = ['CLASS', 'GENERATION', 'CUSTOM'];
  }

  // Ambil organisasi yang diizinkan dalam skop caller (tidak pernah melebihi scopedOrgIds!)
  let allowedOrgIds: string[] = [];
  let orgWhere: any = {};
  if (!isTeacherView && ctx.isAdminMaster) {
    allowedOrgIds = Array.from(ctx.allOrgsById.keys());
    orgWhere = {};
  } else if (!isTeacherView && ctx.scopedOrgIds) {
    allowedOrgIds = ctx.scopedOrgIds;
    orgWhere = { id: { in: allowedOrgIds } };
  } else {
    const teacherOrgIds = new Set<string>(ctx.teacherClasses.map((c) => c.organizationId));
    ctx.teacherWilayahOrgIds.forEach((id) => teacherOrgIds.add(id));
    if (teacherOrgIds.size === 0 && ctx.user.organizationId) {
      teacherOrgIds.add(ctx.user.organizationId);
    }
    allowedOrgIds = Array.from(teacherOrgIds);
    orgWhere = allowedOrgIds.length > 0 ? { id: { in: allowedOrgIds } } : { id: '__none__' };
  }

  const teacherClassIds = ctx.teacherClasses.map((c) => c.id);
  const staffStudentFilter = buildStaffStudentScopeFilter(
    ctx,
    isTeacherView ? 'TEACHER_ONLY' : 'FULL_STAFF'
  );

  // Fetch daftar organisasi, jenjang, kelas, serta santri dalam cakupan RBAC
  const [allOrgsRaw, generationsRaw, classesRaw, studentsRaw] = await Promise.all([
    prisma.organization.findMany({
      where: orgWhere,
      orderBy: { name: 'asc' },
    }),
    prisma.generation.findMany({
      orderBy: { minAge: 'asc' },
    }),
    prisma.class.findMany({
      where: !isTeacherView
        ? ctx.isAdminMaster
          ? {}
          : { organizationId: { in: allowedOrgIds.length > 0 ? allowedOrgIds : ['__none__'] } }
        : teacherClassIds.length > 0
          ? { id: { in: teacherClassIds } }
          : allowedOrgIds.length > 0
            ? { organizationId: { in: allowedOrgIds } }
            : { id: '__none__' },
      include: {
        organization: true,
        generation: true,
      },
      orderBy: [{ generation: { minAge: 'asc' } }, { name: 'asc' }],
    }),
    'empty' in staffStudentFilter
      ? Promise.resolve([])
      : prisma.user.findMany({
          where: {
            status: 'ACTIVE',
            roles: { some: { role: 'SANTRI' } },
            ...('where' in staffStudentFilter ? staffStudentFilter.where : {}),
          },
          select: {
            id: true,
            fullName: true,
            nickname: true,
            gender: true,
            organizationId: true,
            generationId: true,
            organization: { select: { name: true } },
            generation: { select: { name: true } },
          },
          orderBy: { fullName: 'asc' },
        }),
  ]);

  const daerahs: ScopeFilterOption[] = !isTeacherView
    ? allOrgsRaw
        .filter((o) => o.type === 'DAERAH')
        .map((o) => ({ id: o.id, name: o.name, type: 'DAERAH', subtitle: 'Tingkat Daerah' }))
    : [];

  const desas: ScopeFilterOption[] = !isTeacherView
    ? allOrgsRaw
        .filter((o) => o.type === 'DESA')
        .map((o) => ({ id: o.id, name: o.name, type: 'DESA', subtitle: 'Tingkat Desa' }))
    : [];

  const kelompoks: ScopeFilterOption[] = !isTeacherView
    ? allOrgsRaw
        .filter((o) => o.type === 'KELOMPOK')
        .map((o) => ({ id: o.id, name: o.name, type: 'KELOMPOK', subtitle: 'Tingkat Kelompok' }))
    : [];

  // Hitung santri per kelas (organizationId + generationId) dan per jenjang untuk eliminasi kelas/jenjang kosong
  const classStudentCountMap = new Map<string, number>();
  const genStudentCountMap = new Map<string, number>();

  studentsRaw.forEach((s) => {
    if (s.organizationId && s.generationId) {
      const key = `${s.organizationId}:${s.generationId}`;
      classStudentCountMap.set(key, (classStudentCountMap.get(key) || 0) + 1);
    }
    if (s.generationId) {
      genStudentCountMap.set(s.generationId, (genStudentCountMap.get(s.generationId) || 0) + 1);
    }
  });

  // Kelas binaan resmi (Wali Kelas) yang memiliki studentCount > 0
  const homeroomClasses: HomeroomClassOption[] = ctx.teacherClasses
    .filter((c) => c.isHomeroom)
    .map((c) => {
      const count = classStudentCountMap.get(`${c.organizationId}:${c.generationId}`) || 0;
      return {
        id: c.id,
        name: c.name,
        generationName: c.generationName,
        organizationName: c.organizationName,
        studentCount: count,
        isHomeroom: true,
      };
    })
    .filter((c) => c.studentCount > 0);

  // Saring classes: HANYA kelas yang memiliki count > 0, tandai asal Wali Kelas vs Riwayat Mengajar
  const teacherClassMetaMap = new Map(ctx.teacherClasses.map((tc) => [tc.id, tc]));
  const classes: ScopeFilterOption[] = classesRaw
    .map((c) => {
      const count = classStudentCountMap.get(`${c.organizationId}:${c.generationId}`) || 0;
      const teacherMeta = teacherClassMetaMap.get(c.id);
      return {
        id: c.id,
        name: c.name,
        type: 'CLASS' as const,
        count,
        isHomeroom: Boolean(teacherMeta?.isHomeroom),
        isTeachingHistory: Boolean(teacherMeta && !teacherMeta.isHomeroom),
        subtitle: `${c.generation.name} • ${c.organization.name}`,
      };
    })
    .filter((c) => (c.count || 0) > 0);

  // Saring generations: HANYA jenjang yang memiliki count > 0 dalam cakupan user
  const generations: ScopeFilterOption[] = generationsRaw
    .map((g) => {
      const count = genStudentCountMap.get(g.id) || 0;
      return {
        id: g.id,
        name: g.name,
        type: 'GENERATION' as const,
        count,
        subtitle: `Rentang Usia ${g.minAge}-${g.maxAge} thn (${count} Santri)`,
      };
    })
    .filter((g) => (g.count || 0) > 0);

  // Jika user menjadi Wali Kelas aktif, aktifkan opsi HOMEROOM_ALL (Kelas Binaan)
  if (homeroomClasses.length > 0 && !allowedScopeTypes.includes('HOMEROOM_ALL')) {
    allowedScopeTypes = ['HOMEROOM_ALL', ...allowedScopeTypes];
  }

  const availableStudents: StudentSelectorItem[] = studentsRaw.map((s) => ({
    id: s.id,
    fullName: s.fullName,
    nickname: s.nickname,
    gender: s.gender,
    className: s.generation?.name || 'Santri',
    generationName: s.generation?.name || '-',
    organizationName: s.organization?.name || '-',
  }));

  // Tentukan default scope secara cerdas (Wali Kelas -> semua kelas binaan; Pengajar -> semua kelas riwayat ajar)
  let defaultScope: AnalyticsFilterOptions['defaultScope'] = {
    type: 'CLASS',
    id: classes[0]?.id || '',
    name: classes[0]?.name || 'Kelas',
    classIds: classes[0]?.id ? [classes[0].id] : [],
  };

  if (isTeacherView && homeroomClasses.length > 0) {
    defaultScope = {
      type: 'HOMEROOM_ALL',
      id: homeroomClasses.length === 1 ? homeroomClasses[0].id : 'homeroom_all',
      name:
        homeroomClasses.length === 1
          ? homeroomClasses[0].name
          : `${homeroomClasses.length} Kelas Binaan`,
      classIds: homeroomClasses.map((c) => c.id),
    };
  } else if (isTeacherView && classes.length > 1) {
    defaultScope = {
      type: 'CLASS',
      id: 'class_multi',
      name: `${classes.length} Kelas Diajar`,
      classIds: classes.map((c) => c.id),
    };
  } else if (isTeacherView && classes.length === 1) {
    defaultScope = {
      type: 'CLASS',
      id: classes[0].id,
      name: classes[0].name,
      classIds: [classes[0].id],
    };
  } else if (!isTeacherView && ctx.isPjDaerah && daerahs.length > 0) {
    defaultScope = { type: 'DAERAH', id: daerahs[0].id, name: daerahs[0].name };
  } else if (!isTeacherView && ctx.isPjDesa && desas.length > 0) {
    defaultScope = { type: 'DESA', id: desas[0].id, name: desas[0].name };
  } else if (!isTeacherView && ctx.isPjKelompok && kelompoks.length > 0) {
    defaultScope = { type: 'KELOMPOK', id: kelompoks[0].id, name: kelompoks[0].name };
  } else if (!isTeacherView && ctx.isAdminMaster && daerahs.length > 0) {
    defaultScope = { type: 'DAERAH', id: daerahs[0].id, name: daerahs[0].name };
  } else if (classes.length > 0) {
    defaultScope = {
      type: 'CLASS',
      id: classes[0].id,
      name: classes[0].name,
      classIds: [classes[0].id],
    };
  } else if (generations.length > 0) {
    defaultScope = { type: 'GENERATION', id: generations[0].id, name: generations[0].name };
  }

  return {
    allowedScopeTypes,
    classes,
    homeroomClasses,
    generations,
    kelompoks,
    desas,
    daerahs,
    availableStudents,
    defaultScope,
  };
}

// 2. Ambil data analitika & visualisasi lengkap (Query Agregasi Paralel dengan Proteksi IDOR)
export async function getAnalyticsDashboardData(
  userId: string,
  params: {
    scopeType: AnalyticsScopeType;
    scopeId?: string;
    selectedClassIds?: string[];
    period: AnalyticsPeriod;
    customStudentIds?: string[];
    roleMode?: 'manage' | 'teacher';
  }
): Promise<AnalyticsDashboardData> {
  const parsedUserId = z.string().uuid('ID pengguna tidak valid.').safeParse(userId);
  if (!parsedUserId.success) {
    throw new Error('ID pengguna tidak valid.');
  }

  const parsedParams = analyticsFilterParamsSchema.safeParse(params);
  if (!parsedParams.success) {
    throw new Error(formatZodError(parsedParams.error));
  }

  const ctx = await resolveCallerAnalyticsContext(parsedUserId.data);
  if (!ctx.isManager && !ctx.isTeacher) {
    throw new Error('Forbidden: Anda tidak memiliki wewenang mengakses modul analitika.');
  }

  const { scopeType, scopeId, selectedClassIds, period, customStudentIds, roleMode } = parsedParams.data;
  const isTeacherView = roleMode === 'teacher' || !ctx.isManager;
  const staffStudentFilter = buildStaffStudentScopeFilter(
    ctx,
    isTeacherView ? 'TEACHER_ONLY' : 'FULL_STAFF'
  );
  const scopedOrgSet = new Set(ctx.scopedOrgIds || []);

  const { startDate, endDate, periodLabel, dateRangeLabel, targetMonths, jakartaNow } =
    getJakartaPeriodRange(period, { allMode: 'ROLLING_YEAR_FOR_ALL' });

  // 1. Validasi otorisasi skop & tentukan daftar student IDs dalam cakupan
  let targetStudentIds: string[] = [];
  let effectiveSelectedClassIds: string[] = [];
  let scopeTitle = '';
  let scopeSubtitle = '';

  if (scopeType === 'CUSTOM') {
    const cleanIds = customStudentIds || [];
    if (cleanIds.length > 0) {
      await assertAuthorizedStudents(ctx, cleanIds, { allowSelfAndChildren: false });
      targetStudentIds = cleanIds;
      if (cleanIds.length === 1) {
        const singleStudent = await prisma.user.findUnique({
          where: { id: cleanIds[0] },
          select: {
            fullName: true,
            generation: { select: { name: true } },
            organization: { select: { name: true } },
          },
        });
        scopeTitle = singleStudent?.fullName || 'Santri Pilihan';
        scopeSubtitle = `${singleStudent?.generation?.name || 'Santri'} • ${singleStudent?.organization?.name || 'Lembaga'}`;
      } else {
        scopeTitle = `${cleanIds.length} Santri Pilihan`;
        scopeSubtitle = 'Analisis Perbandingan Santri Terpilih';
      }
    }
  } else if (scopeType === 'HOMEROOM_ALL') {
    const officialHomeroom = ctx.teacherClasses.filter((c) => c.isHomeroom);
    const homeroomPool = officialHomeroom.length > 0 ? officialHomeroom : ctx.teacherClasses;
    const cleanRequestedIds =
      selectedClassIds && selectedClassIds.length > 0
        ? Array.from(new Set(selectedClassIds))
        : homeroomPool.map((c) => c.id);

    if (cleanRequestedIds.length > 0) {
      const selectedClasses = await prisma.class.findMany({
        where: { id: { in: cleanRequestedIds } },
        include: { organization: true, generation: true },
        orderBy: [{ generation: { minAge: 'asc' } }, { name: 'asc' }],
      });
      if (selectedClasses.length !== cleanRequestedIds.length) {
        throw new Error('Sebagian kelas binaan tidak ditemukan.');
      }

      for (const cls of selectedClasses) {
        const isAuthorizedHomeroom =
          homeroomPool.some((hc) => hc.id === cls.id) ||
          ctx.teacherClasses.some((tc) => tc.id === cls.id) ||
          (!isTeacherView && (ctx.isAdminMaster || scopedOrgSet.has(cls.organizationId)));
        if (!isAuthorizedHomeroom) {
          throw new Error('Forbidden: Anda tidak memiliki akses ke kelas binaan tersebut.');
        }
      }

      effectiveSelectedClassIds = selectedClasses.map((c) => c.id);
      const students = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          roles: { some: { role: 'SANTRI' } },
          OR: selectedClasses.map((c) => ({
            organizationId: c.organizationId,
            generationId: c.generationId,
          })),
        },
        select: { id: true, organizationId: true, generationId: true },
      });

      targetStudentIds = students.map((s) => s.id);
      if (selectedClasses.length === 1) {
        scopeTitle = selectedClasses[0].name;
        scopeSubtitle = `${selectedClasses[0].generation.name} • ${selectedClasses[0].organization.name} (${targetStudentIds.length} Santri)`;
      } else {
        const isAllHomeroomSelected =
          homeroomPool.length > 0 && selectedClasses.length >= homeroomPool.length;
        scopeTitle = isAllHomeroomSelected
          ? 'Semua Kelas Binaan'
          : `${selectedClasses.length} Kelas Binaan`;
        scopeSubtitle = `${selectedClasses.map((c) => c.name).join(', ')} • ${targetStudentIds.length} Santri Terdaftar`;
      }
    } else {
      scopeTitle = 'Kelas Binaan';
      scopeSubtitle = 'Belum ada kelas binaan yang dipilih';
    }
  } else if (scopeType === 'CLASS') {
    const fallbackSingleId =
      scopeId && scopeId !== 'class_multi' && scopeId !== 'homeroom_all' ? [scopeId] : [];
    const cleanRequestedIds =
      selectedClassIds && selectedClassIds.length > 0
        ? Array.from(new Set(selectedClassIds))
        : fallbackSingleId;

    if (cleanRequestedIds.length > 0) {
      const selectedClasses = await prisma.class.findMany({
        where: { id: { in: cleanRequestedIds } },
        include: { organization: true, generation: true },
        orderBy: [{ generation: { minAge: 'asc' } }, { name: 'asc' }],
      });
      if (selectedClasses.length !== cleanRequestedIds.length) {
        throw new Error('Sebagian kelas tidak ditemukan.');
      }

      for (const cls of selectedClasses) {
        const isAuthorizedClass =
          (!isTeacherView && ctx.isAdminMaster) ||
          (!isTeacherView && scopedOrgSet.has(cls.organizationId)) ||
          ctx.teacherClasses.some((tc) => tc.id === cls.id) ||
          ctx.teacherWilayahOrgIds.has(cls.organizationId) ||
          (ctx.isTeacher &&
            ctx.teacherClasses.length === 0 &&
            ctx.user.organizationId === cls.organizationId);
        if (!isAuthorizedClass) {
          throw new Error('Forbidden: Anda tidak memiliki akses ke kelas tersebut.');
        }
      }

      effectiveSelectedClassIds = selectedClasses.map((c) => c.id);
      const students = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          roles: { some: { role: 'SANTRI' } },
          OR: selectedClasses.map((c) => ({
            organizationId: c.organizationId,
            generationId: c.generationId,
          })),
        },
        select: { id: true },
      });
      targetStudentIds = students.map((s) => s.id);

      if (selectedClasses.length === 1) {
        const cls = selectedClasses[0];
        scopeTitle = cls.name;
        scopeSubtitle = `${cls.generation.name} • ${cls.organization.name}`;
      } else {
        scopeTitle = `${selectedClasses.length} Kelas Terpilih`;
        scopeSubtitle = `${selectedClasses.map((c) => c.name).join(', ')} • ${targetStudentIds.length} Santri Terdaftar`;
      }
    } else {
      scopeTitle = 'Pilih Kelas';
      scopeSubtitle = 'Belum ada kelas yang dipilih';
    }
  } else if (scopeType === 'GENERATION' && scopeId) {
    const gen = await prisma.generation.findUnique({ where: { id: scopeId } });
    if (!gen) {
      throw new Error('Jenjang tidak ditemukan.');
    }
    scopeTitle = `Jenjang ${gen.name}`;
    scopeSubtitle =
      !isTeacherView && ctx.isAdminMaster
        ? `Rentang Usia ${gen.minAge}-${gen.maxAge} tahun • Seluruh Daerah`
        : `Rentang Usia ${gen.minAge}-${gen.maxAge} tahun • Dalam Cakupan Anda`;

    if (!('empty' in staffStudentFilter)) {
      const students = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          roles: { some: { role: 'SANTRI' } },
          generationId: gen.id,
          ...('where' in staffStudentFilter ? staffStudentFilter.where : {}),
        },
        select: { id: true },
      });
      targetStudentIds = students.map((s) => s.id);
    }
  } else if (scopeType === 'KELOMPOK' && scopeId) {
    if (isTeacherView || (!ctx.isAdminMaster && !scopedOrgSet.has(scopeId))) {
      throw new Error('Forbidden: Anda tidak memiliki akses ke Kelompok tersebut.');
    }
    const org = await prisma.organization.findUnique({ where: { id: scopeId } });
    if (org) {
      scopeTitle = `Kelompok ${org.name}`;
      scopeSubtitle = 'Seluruh Santri Kelompok Binaan';
      const students = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          roles: { some: { role: 'SANTRI' } },
          organizationId: org.id,
        },
        select: { id: true },
      });
      targetStudentIds = students.map((s) => s.id);
    }
  } else if (scopeType === 'DESA' && scopeId) {
    if (
      isTeacherView ||
      (!ctx.isAdminMaster && !((ctx.isPjDaerah || ctx.isPjDesa) && scopedOrgSet.has(scopeId)))
    ) {
      throw new Error('Forbidden: Anda tidak memiliki akses ke Desa tersebut.');
    }
    const desa = await prisma.organization.findUnique({
      where: { id: scopeId },
      include: { children: true },
    });
    if (desa) {
      scopeTitle = `Desa ${desa.name}`;
      scopeSubtitle = `Agregat Desa (${desa.children.length} Kelompok)`;
      const orgIds = [desa.id, ...desa.children.map((c) => c.id)];
      const students = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          roles: { some: { role: 'SANTRI' } },
          organizationId: { in: orgIds },
        },
        select: { id: true },
      });
      targetStudentIds = students.map((s) => s.id);
    }
  } else if (scopeType === 'DAERAH' && scopeId) {
    if (
      isTeacherView ||
      (!ctx.isAdminMaster && !(ctx.isPjDaerah && scopedOrgSet.has(scopeId)))
    ) {
      throw new Error('Forbidden: Anda tidak memiliki akses ke Daerah tersebut.');
    }
    const daerah = await prisma.organization.findUnique({
      where: { id: scopeId },
      include: {
        children: {
          include: { children: true },
        },
      },
    });
    if (daerah) {
      scopeTitle = `Daerah ${daerah.name}`;
      scopeSubtitle = 'Agregat Seluruh Desa & Kelompok Daerah';
      const desaIds = daerah.children.map((d) => d.id);
      const kelompokIds = daerah.children.flatMap((d) => d.children.map((k) => k.id));
      const orgIds = [daerah.id, ...desaIds, ...kelompokIds];
      const students = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          roles: { some: { role: 'SANTRI' } },
          organizationId: { in: orgIds },
        },
        select: { id: true },
      });
      targetStudentIds = students.map((s) => s.id);
    }
  }

  // Kategori baku kurikulum
  const standardCategories = [
    { key: "Al-Qur'an & Tahfidz", color: '#10B981' },
    { key: 'Hadits & Sunnah', color: '#3B82F6' },
    { key: 'Doa & Dzikir Harian', color: '#F59E0B' },
    { key: 'Fiqih & Ibadah', color: '#8B5CF6' },
    { key: 'Pegon & Literasi', color: '#EC4899' },
  ];

  // Jika tidak ada santri dalam skop (misal kelas / jenjang baru kosong)
  if (targetStudentIds.length === 0) {
    return {
      scopeInfo: {
        type: scopeType,
        id: scopeId || 'empty',
        name: scopeTitle || 'Tidak Ada Santri',
        subtitle: scopeSubtitle || 'Belum ada santri terdaftar dalam cakupan ini',
        periodLabel,
        dateRangeLabel,
        period,
        selectedClassIds: effectiveSelectedClassIds,
      },
      summary: {
        totalStudents: 0,
        activeStudentsCount: 0,
        attendanceRate: 0,
        onTimeRate: 0,
        lateRate: 0,
        absentRate: 0,
        excusedRate: 0,
        curriculumMasteryRate: 0,
        characterAverage: 0,
        topPerformerCount: 0,
        atRiskCount: 0,
        averageStreak: 0,
        completedSessionsCount: 0,
      },
      attendanceTrends: [],
      curriculumCategories: standardCategories.map((cat) => ({
        category: cat.key,
        masteryRate: 0,
        completedItems: 0,
        totalItems: 0,
        color: cat.color,
      })),
      characterRadar: [],
      benchmarkComparison: [],
      topPerformers: [],
      atRiskStudents: [],
      allStudents: [],
      parentEngagement: {
        hasVerificationTasks: false,
        totalRequiredTasks: 0,
        totalVerifiedTasks: 0,
        totalPendingTasks: 0,
        overallVerificationRate: 0,
        parentItems: [],
      },
      teachingRecap: {
        authorityMode: !isTeacherView && ctx.isManager ? 'MANAGER_UNIT' : 'TEACHER_SESSIONS_ONLY',
        authorityLabel:
          !isTeacherView && ctx.isManager
            ? 'Seluruh Sesi dalam Unit Terpilih'
            : 'Khusus Jadwal Mengajar Sendiri / Badal',
        items: [],
        totals: {
          taughtItems: 0,
          untaughtPlannedOrMonthlyItems: 0,
          totalUmum: 0,
          totalBulanan: 0,
          totalLintasJenjang: 0,
        },
      },
      generatedAt: new Date().toISOString(),
    };
  }

  // 2. Query Data Agregasi Paralel untuk seluruh targetStudentIds
  const now = new Date();
  const scheduleConditions: any[] = [
    { status: { not: 'CANCELLED' } },
    {
      OR: [
        { status: { in: ['COMPLETED', 'ACTIVE'] } },
        { startTime: { lte: now } },
      ],
    },
  ];
  if (startDate) scheduleConditions.push({ startTime: { gte: startDate } });
  if (endDate) scheduleConditions.push({ startTime: { lte: endDate } });

  const attendanceWhere = {
    studentId: { in: targetStudentIds },
    session: {
      schedule: {
        AND: scheduleConditions,
      },
    },
  };

  const evalScheduleConditions: any[] = [{ status: { not: 'CANCELLED' } }];
  if (startDate) evalScheduleConditions.push({ startTime: { gte: startDate } });
  if (endDate) evalScheduleConditions.push({ startTime: { lte: endDate } });

  const targetStudentsGen = await prisma.user.findMany({
    where: { id: { in: targetStudentIds } },
    select: { id: true, generationId: true, organizationId: true },
  });
  const targetGenIds = Array.from(
    new Set(targetStudentsGen.map((s) => s.generationId).filter(Boolean))
  ) as string[];
  const targetOrgIds = Array.from(
    new Set(targetStudentsGen.map((s) => s.organizationId).filter(Boolean))
  ) as string[];
  const targetAncestorOrgIds = Array.from(
    new Set(
      targetOrgIds.flatMap((orgId) => ctx.orgAncestorsById.get(orgId) || [orgId])
    )
  );

  // Tarik kelas relevan untuk santri-santri ini dalam 1 batch query (Zero N+1)
  const relevantClasses = await prisma.class.findMany({
    where: {
      organizationId: { in: targetOrgIds },
      ...(targetGenIds.length > 0 ? { generationId: { in: targetGenIds } } : {}),
    },
    select: {
      id: true,
      name: true,
      organizationId: true,
      generationId: true,
      organization: { select: { name: true } },
      generation: { select: { name: true } },
    },
  });

  const studentToMatchingClassIds = new Map<string, string[]>();
  const studentToOrgAncestors = new Map<string, string[]>();
  targetStudentsGen.forEach((s) => {
    const clsIds = relevantClasses
      .filter((c) => c.organizationId === s.organizationId && c.generationId === s.generationId)
      .map((c) => c.id);
    if (
      (scopeType === 'CLASS' || scopeType === 'HOMEROOM_ALL') &&
      effectiveSelectedClassIds.length === 1 &&
      !clsIds.includes(effectiveSelectedClassIds[0])
    ) {
      clsIds.push(effectiveSelectedClassIds[0]);
    }
    studentToMatchingClassIds.set(s.id, clsIds);
    studentToOrgAncestors.set(
      s.id,
      s.organizationId ? ctx.orgAncestorsById.get(s.organizationId) || [s.organizationId] : []
    );
  });
  const allTargetClassIds = Array.from(
    new Set(Array.from(studentToMatchingClassIds.values()).flat())
  );

  // Tentukan bulan filter & periode silabus target dalam timezone WIB
  const currentMonthZeroIndex = jakartaNow.month - 1; // 0 - 11
  let filterMonths: string[] = [];
  if (period === 'THIS_MONTH') {
    filterMonths = [MONTH_NAMES_UPPER[currentMonthZeroIndex]];
  } else if (period === 'LAST_MONTH') {
    const prevM = currentMonthZeroIndex === 0 ? 11 : currentMonthZeroIndex - 1;
    filterMonths = [MONTH_NAMES_UPPER[prevM]];
  } else if (period === 'THIS_SEMESTER') {
    filterMonths =
      currentMonthZeroIndex >= 6 ? MONTH_NAMES_UPPER.slice(6, 12) : MONTH_NAMES_UPPER.slice(0, 6);
  } else {
    filterMonths = MONTH_NAMES_UPPER;
  }

  const targetPeriods = targetMonths;

  const [
    studentsProfileRaw,
    attendanceRecordsRaw,
    checklistProgressRaw,
    evaluationsRaw,
    assignmentsRaw,
    allMasterMaterialsRaw,
    monthlyTargetsRaw,
    conductedSchedulesRaw,
  ] = await Promise.all([
    // A. Profil Santri
    prisma.user.findMany({
      where: { id: { in: targetStudentIds } },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        gender: true,
        organization: { select: { id: true, name: true, type: true, parentId: true } },
        generation: { select: { id: true, code: true, name: true } },
        parents: {
          select: {
            relationshipType: true,
            parent: {
              select: {
                fullName: true,
                nickname: true,
                phoneNumber: true,
              },
            },
          },
        },
      },
      orderBy: { fullName: 'asc' },
    }),

    // B. Presensi Kehadiran
    prisma.attendanceRecord.findMany({
      where: attendanceWhere,
      select: {
        id: true,
        studentId: true,
        status: true,
        checkInTime: true,
        createdAt: true,
        session: {
          select: {
            schedule: {
              select: {
                id: true,
                title: true,
                startTime: true,
                status: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    }),

    // C. Capaian Checklist Kurikulum (COMPLETED & IN_PROGRESS untuk Rekap Capaian + SSOT Kurikulum)
    prisma.materialChecklistProgress.findMany({
      where: {
        studentId: { in: targetStudentIds },
        OR: [{ isCompleted: true }, { status: 'IN_PROGRESS' }],
      },
      select: {
        studentId: true,
        checklistItemId: true,
        scheduleId: true,
        score: true,
        isCompleted: true,
        status: true,
        teacherFeedback: true,
        evaluatedAt: true,
        checklistItem: {
          select: {
            id: true,
            itemTitle: true,
            orderIndex: true,
            description: true,
            material: {
              select: {
                id: true,
                title: true,
                description: true,
                targetGenerationId: true,
                targetGeneration: { select: { id: true, name: true } },
                checklistItems: {
                  select: { id: true, itemTitle: true, description: true },
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
          },
        },
      },
    }),

    // D. Evaluasi Karakter & Adab
    prisma.studentEvaluation.findMany({
      where: {
        studentId: { in: targetStudentIds },
        schedule: {
          AND: evalScheduleConditions,
        },
      },
      select: {
        studentId: true,
        adabScore: true,
        keaktifanScore: true,
      },
    }),

    // F. Tugas / Penugasan dalam rentang periode
    prisma.assignment.findMany({
      where: {
        ...(startDate && endDate ? { createdAt: { gte: startDate, lte: endDate } } : {}),
        OR: [
          {
            submissions: {
              some: { studentId: { in: targetStudentIds } },
            },
          },
          ...(effectiveSelectedClassIds.length > 0
            ? [{ classId: { in: effectiveSelectedClassIds } }]
            : []),
          ...(targetGenIds.length > 0
            ? [
                { class: { generationId: { in: targetGenIds } } },
                { material: { targetGenerationId: { in: targetGenIds } } },
              ]
            : []),
          ...(targetAncestorOrgIds.length > 0
            ? [{ organizationId: { in: targetAncestorOrgIds } }]
            : []),
        ],
      },
      select: {
        id: true,
        title: true,
        organizationId: true,
        classId: true,
        materialId: true,
        attachmentUrl: true,
        requiresParentVerification: true,
        class: {
          select: {
            id: true,
            generationId: true,
          },
        },
        material: {
          select: {
            id: true,
            targetGenerationId: true,
          },
        },
        submissions: {
          where: { studentId: { in: targetStudentIds } },
          select: {
            id: true,
            studentId: true,
            status: true,
            parentVerification: {
              select: {
                id: true,
                isVerifiedByParent: true,
                parentFeedback: true,
                verifiedAt: true,
                parent: {
                  select: {
                    id: true,
                    fullName: true,
                    phoneNumber: true,
                  },
                },
              },
            },
          },
        },
      },
    }),

    // G1. Master seluruh materi kurikulum aktif sesuai jenjang target
    prisma.material.findMany({
      where: {
        isActive: true,
        ...(targetGenIds.length > 0 ? { targetGenerationId: { in: targetGenIds } } : {}),
      },
      include: {
        checklistItems: {
          orderBy: { orderIndex: 'asc' },
        },
      },
      orderBy: [{ createdAt: 'asc' }],
    }),

    // G2. Target kurikulum silabus periodik (MaterialMonthlyTarget)
    targetPeriods.length > 0
      ? prisma.materialMonthlyTarget.findMany({
          where: {
            isActive: true,
            ...(targetGenIds.length > 0 ? { generationId: { in: targetGenIds } } : {}),
            OR: targetPeriods.map((p) => ({ year: p.year, month: p.month })),
          },
          include: {
            material: {
              include: {
                targetGeneration: { select: { id: true, name: true } },
                checklistItems: {
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
          },
          orderBy: [{ orderIndex: 'asc' }],
        })
      : Promise.resolve([]),

    // H. Seluruh jadwal sesi pengajian terlaksana dalam rentang periode (termasuk event WILAYAH_UMUM)
    prisma.schedule.findMany({
      where: {
        status: { not: 'CANCELLED' },
        OR: [{ approvalStatus: null }, { approvalStatus: 'APPROVED' }],
        ...(startDate && endDate ? { startTime: { gte: startDate, lte: endDate } } : {}),
        AND: [
          {
            OR: [
              { attendanceSessions: { some: { records: { some: { studentId: { in: targetStudentIds } } } } } },
              ...(allTargetClassIds.length > 0
                ? [
                    { classId: { in: allTargetClassIds } },
                    { targetClasses: { some: { classId: { in: allTargetClassIds } } } },
                  ]
                : []),
              ...(targetGenIds.length > 0
                ? [{ targetGenerations: { some: { generationId: { in: targetGenIds } } } }]
                : []),
              ...(targetAncestorOrgIds.length > 0
                ? [
                    {
                      organizationId: { in: targetAncestorOrgIds },
                      classId: null,
                      targetClasses: { none: {} },
                      targetGenerations: { none: {} },
                    },
                  ]
                : []),
            ],
          },
        ],
      },
      select: {
        id: true,
        title: true,
        startTime: true,
        status: true,
        classId: true,
        organizationId: true,
        plannedChecklistItemIds: true,
        teachers: { select: { teacherId: true, isSubstitute: true } },
        targetClasses: { select: { classId: true } },
        targetGenerations: { select: { generationId: true } },
        scheduleMaterials: {
          select: {
            materialId: true,
            material: {
              select: {
                id: true,
                title: true,
                targetGenerationId: true,
                targetGeneration: { select: { id: true, name: true } },
                checklistItems: {
                  select: { id: true, itemTitle: true, description: true, orderIndex: true },
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
          },
        },
        attendanceSessions: {
          select: {
            id: true,
            openedAt: true,
            records: {
              where: { studentId: { in: targetStudentIds } },
              select: {
                id: true,
                studentId: true,
                status: true,
                checkInTime: true,
              },
            },
          },
          orderBy: { openedAt: 'desc' },
        },
      },
      orderBy: { startTime: 'asc' },
    }),
  ]);

  // 1. Filter sesi pengajian yang sah dan terlaksana (COMPLETED, ACTIVE, atau startTime <= now)
  const conductedSchedules = conductedSchedulesRaw.filter((sched) => {
    return sched.status === 'COMPLETED' || sched.status === 'ACTIVE' || sched.startTime <= now;
  });

  // 2. Kalkulasi Metrik Presensi Berbasis Sesi Terlaksana (SSOT Parity)
  const studentAttendanceMap = new Map<
    string,
    { total: number; hadir: number; terlambat: number; alpa: number; izin: number; sakit: number }
  >();

  let globalCountHadir = 0;
  let globalCountTerlambat = 0;
  let globalCountIzin = 0;
  let globalCountSakit = 0;
  let globalCountAlpa = 0;
  let globalTotalConductedStudentSessions = 0;

  studentsProfileRaw.forEach((student) => {
    const studentClassIds = studentToMatchingClassIds.get(student.id) || [];
    const studentOrgAncestors = studentToOrgAncestors.get(student.id) || [];

    // Tentukan sesi terlaksana yang relevan bagi santri ini (SSOT: termasuk event WILAYAH_UMUM & batas org)
    const applicableSchedules = conductedSchedules.filter((sched) =>
      doesScheduleApplyToStudent(sched, {
        id: student.id,
        generationId: student.generation?.id,
        classIds: studentClassIds,
        orgAncestors: studentOrgAncestors,
      })
    );

    let sHadir = 0;
    let sTerlambat = 0;
    let sIzin = 0;
    let sSakit = 0;
    let sAlpa = 0;

    applicableSchedules.forEach((sched) => {
      let record: { status: string } | null = null;
      for (const ses of sched.attendanceSessions) {
        const r = ses.records.find((rec) => rec.studentId === student.id);
        if (r) {
          record = r;
          break;
        }
      }

      const status = record ? record.status : 'ALPA';
      if (status === 'HADIR') sHadir++;
      else if (status === 'TERLAMBAT') sTerlambat++;
      else if (status === 'IZIN') sIzin++;
      else if (status === 'SAKIT') sSakit++;
      else if (status === 'ALPA') sAlpa++;
    });

    // Fallback jika tidak ada jadwal terdaftar tapi ada rekaman presensi langsung
    if (applicableSchedules.length === 0) {
      const directRecords = attendanceRecordsRaw.filter((r) => r.studentId === student.id);
      directRecords.forEach((r) => {
        if (r.status === 'HADIR') sHadir++;
        else if (r.status === 'TERLAMBAT') sTerlambat++;
        else if (r.status === 'IZIN') sIzin++;
        else if (r.status === 'SAKIT') sSakit++;
        else if (r.status === 'ALPA') sAlpa++;
      });
    }

    const sTotal = Math.max(applicableSchedules.length, sHadir + sTerlambat + sIzin + sSakit + sAlpa);
    studentAttendanceMap.set(student.id, {
      total: sTotal,
      hadir: sHadir,
      terlambat: sTerlambat,
      izin: sIzin,
      sakit: sSakit,
      alpa: sAlpa,
    });

    globalCountHadir += sHadir;
    globalCountTerlambat += sTerlambat;
    globalCountIzin += sIzin;
    globalCountSakit += sSakit;
    globalCountAlpa += sAlpa;
    globalTotalConductedStudentSessions += sTotal;
  });

  const validPresentCount = countEquivalentPresent({
    hadir: globalCountHadir,
    terlambat: globalCountTerlambat,
    izin: globalCountIzin,
    sakit: globalCountSakit,
  });
  const attendanceRate =
    globalTotalConductedStudentSessions > 0
      ? Math.round((validPresentCount / globalTotalConductedStudentSessions) * 100)
      : 0;
  const onTimeRate =
    globalTotalConductedStudentSessions > 0
      ? Math.round((globalCountHadir / globalTotalConductedStudentSessions) * 100)
      : 0;
  const lateRate =
    globalTotalConductedStudentSessions > 0
      ? Math.round((globalCountTerlambat / globalTotalConductedStudentSessions) * 100)
      : 0;
  const absentRate =
    globalTotalConductedStudentSessions > 0
      ? Math.round((globalCountAlpa / globalTotalConductedStudentSessions) * 100)
      : 0;
  const excusedRate =
    globalTotalConductedStudentSessions > 0
      ? Math.round(((globalCountIzin + globalCountSakit) / globalTotalConductedStudentSessions) * 100)
      : 0;

  // 3. Kalkulasi Kurikulum Berbasis Irisan Checklist Materi Target (SSOT Parity)
  type MaterialWithChecklists = {
    id: string;
    title: string;
    description: string | null;
    targetGenerationId: string | null;
    checklistItems: Array<{
      id: string;
      itemTitle: string;
      description: string | null;
    }>;
  };

  const studentCurriculumMap = new Map<
    string,
    {
      targetItemsCount: number;
      completedItemsCount: number;
      curriculumRate: number;
      targetMaterials: MaterialWithChecklists[];
      recapDomains: Record<ExportRecapDomainKey, StudentDomainRecapStat>;
    }
  >();

  const studentProgressEntriesMap = new Map<string, ExportRecapProgressEntry[]>();
  const studentPeriodProgressMaterialsMap = new Map<string, MaterialWithChecklists[]>();

  checklistProgressRaw.forEach((p) => {
    const isDone = p.isCompleted || p.status === 'COMPLETED';
    const normalizedStatus: ExportRecapProgressEntry['status'] = isDone
      ? 'COMPLETED'
      : p.status === 'IN_PROGRESS'
        ? 'IN_PROGRESS'
        : 'NOT_STARTED';
    if (normalizedStatus === 'NOT_STARTED') return;

    const item = p.checklistItem;
    const mat = item?.material;
    if (!item || !mat) return;

    const evalTime = p.evaluatedAt ? new Date(p.evaluatedAt).getTime() : null;
    const isInPeriod =
      !startDate ||
      !endDate ||
      (evalTime !== null && evalTime >= startDate.getTime() && evalTime <= endDate.getTime());
    const isInSelectedPeriod = period === 'ALL' || isInPeriod;

    if (!studentProgressEntriesMap.has(p.studentId)) {
      studentProgressEntriesMap.set(p.studentId, []);
    }
    studentProgressEntriesMap.get(p.studentId)!.push({
      checklistItemId: p.checklistItemId,
      itemTitle: item.itemTitle,
      itemDescription: item.description,
      materialId: mat.id,
      materialTitle: mat.title,
      materialDescription: mat.description,
      isCompleted: isDone,
      status: normalizedStatus,
      isInSelectedPeriod,
    });

    if (isInSelectedPeriod) {
      if (!studentPeriodProgressMaterialsMap.has(p.studentId)) {
        studentPeriodProgressMaterialsMap.set(p.studentId, []);
      }
      studentPeriodProgressMaterialsMap.get(p.studentId)!.push({
        id: mat.id,
        title: mat.title,
        description: mat.description,
        targetGenerationId: mat.targetGenerationId,
        checklistItems: mat.checklistItems,
      });
    }
  });

  const monthlyTargetsByGen = new Map<string, MaterialWithChecklists[]>();
  monthlyTargetsRaw.forEach((t) => {
    if (!t.material) return;
    const gId = t.generationId || 'all';
    if (!monthlyTargetsByGen.has(gId)) {
      monthlyTargetsByGen.set(gId, []);
    }
    monthlyTargetsByGen.get(gId)!.push({
      id: t.material.id,
      title: t.material.title,
      description: t.material.description,
      targetGenerationId: t.generationId,
      checklistItems: t.material.checklistItems,
    });
  });

  const categoryTargets: Record<string, number> = {
    "Al-Qur'an & Tahfidz": 0,
    'Hadits & Sunnah': 0,
    'Doa & Dzikir Harian': 0,
    'Fiqih & Ibadah': 0,
    'Pegon & Literasi': 0,
  };
  const categoryEarnedSum: Record<string, number> = {
    "Al-Qur'an & Tahfidz": 0,
    'Hadits & Sunnah': 0,
    'Doa & Dzikir Harian': 0,
    'Fiqih & Ibadah': 0,
    'Pegon & Literasi': 0,
  };

  studentsProfileRaw.forEach((student) => {
    // Kunci penyebut target strictly per mat.id pada silabus jenjang asli santri (hindari timpaan/inflasi lintas jenjang & semester)
    const ownTargetById = new Map<string, MaterialWithChecklists>();

    // A. Target silabus periodik resmi jenjang santri (MaterialMonthlyTarget) atau master ALL
    if (period !== 'ALL') {
      const genTargets = student.generation?.id
        ? monthlyTargetsByGen.get(student.generation.id) || []
        : [];
      genTargets.forEach((mat) => {
        if (!ownTargetById.has(mat.id)) {
          ownTargetById.set(mat.id, mat);
        }
      });
    } else {
      allMasterMaterialsRaw
        .filter(
          (m) =>
            !student.generation?.id ||
            m.targetGenerationId === student.generation.id ||
            !m.targetGenerationId
        )
        .forEach((mat) => {
          if (!ownTargetById.has(mat.id)) {
            ownTargetById.set(mat.id, mat);
          }
        });
    }

    // B. Fallback jika jenjang santri belum memiliki target periodik resmi: gunakan materi progres periode terpilih
    if (ownTargetById.size === 0) {
      const progressMats = studentPeriodProgressMaterialsMap.get(student.id) || [];
      const sameGenProgressMats = student.generation?.id
        ? progressMats.filter(
            (mat) => mat.targetGenerationId === student.generation!.id || !mat.targetGenerationId
          )
        : progressMats;
      const fallbackProgressMats =
        sameGenProgressMats.length > 0 ? sameGenProgressMats : progressMats;
      fallbackProgressMats.forEach((mat) => {
        if (!ownTargetById.has(mat.id)) {
          ownTargetById.set(mat.id, mat);
        }
      });
    }

    // C. Fallback jika masih kosong: cari materi master yang cocok dengan jenjang dan filter bulan
    if (ownTargetById.size === 0) {
      allMasterMaterialsRaw
        .filter(
          (m) =>
            (!student.generation?.id || m.targetGenerationId === student.generation.id) &&
            filterMonths.some((f) => new RegExp(`\\b${f.slice(0, 3)}`, 'i').test(m.title))
        )
        .slice(0, 4)
        .forEach((mat) => {
          if (!ownTargetById.has(mat.id)) {
            ownTargetById.set(mat.id, mat);
          }
        });
    }

    // D. Safe Fallback pro-rata
    if (ownTargetById.size === 0 && allMasterMaterialsRaw.length > 0) {
      const divisor = period === 'THIS_SEMESTER' ? 2 : period === 'ALL' ? 1 : 12;
      const masterForGen = allMasterMaterialsRaw.filter(
        (m) => !student.generation?.id || m.targetGenerationId === student.generation.id
      );
      const candidates = masterForGen.length > 0 ? masterForGen : allMasterMaterialsRaw;
      const quota = Math.max(1, Math.ceil(candidates.length / divisor));
      candidates.slice(0, quota).forEach((mat) => {
        if (!ownTargetById.has(mat.id)) {
          ownTargetById.set(mat.id, mat);
        }
      });
    }

    const finalTargetMaterials = Array.from(ownTargetById.values());
    const progressEntries = studentProgressEntriesMap.get(student.id) || [];
    const breakdown = computeStudentMaterialProgressBreakdown(
      finalTargetMaterials,
      progressEntries,
      0.5
    );

    Object.entries(breakdown.categoryTargets).forEach(([cat, tCount]) => {
      categoryTargets[cat] = (categoryTargets[cat] || 0) + tCount;
    });
    Object.entries(breakdown.categoryEarned).forEach(([cat, earnedCount]) => {
      categoryEarnedSum[cat] = (categoryEarnedSum[cat] || 0) + earnedCount;
    });

    studentCurriculumMap.set(student.id, {
      targetItemsCount: breakdown.totalTargetItems,
      completedItemsCount: breakdown.completedItemsCount,
      curriculumRate: breakdown.curriculumRate,
      targetMaterials: finalTargetMaterials,
      recapDomains: breakdown.recapDomains,
    });
  });

  const totalTargetAllCategories = Object.values(categoryTargets).reduce((a, b) => a + b, 0);
  const totalEarnedAllCategories = Object.values(categoryEarnedSum).reduce((a, b) => a + b, 0);

  const curriculumMasteryRate =
    totalTargetAllCategories > 0
      ? Math.min(100, Math.round((totalEarnedAllCategories / totalTargetAllCategories) * 100))
      : 0;

  const curriculumCategories: CurriculumCategoryMastery[] = standardCategories
    .filter((cat) => (categoryTargets[cat.key] || 0) > 0 || (categoryEarnedSum[cat.key] || 0) > 0)
    .map((cat) => {
      const target = categoryTargets[cat.key] || 0;
      const earned = categoryEarnedSum[cat.key] || 0;
      const completed = target > 0 ? Math.min(target, Math.round(earned)) : Math.round(earned);
      const rate =
        target > 0
          ? Math.min(100, Math.round((earned / target) * 100))
          : earned > 0
            ? 100
            : 0;
      return {
        category: cat.key,
        masteryRate: rate,
        completedItems: completed,
        totalItems: target,
        color: cat.color,
      };
    });

  // 4. Kalkulasi Karakter & Adab (SSOT Penalti Alpa)
  const studentEvalMap = new Map<string, { totalAdab: number; totalKeaktifan: number; count: number }>();
  evaluationsRaw.forEach((e) => {
    if (!studentEvalMap.has(e.studentId)) {
      studentEvalMap.set(e.studentId, { totalAdab: 0, totalKeaktifan: 0, count: 0 });
    }
    const s = studentEvalMap.get(e.studentId)!;
    s.totalAdab += e.adabScore;
    s.totalKeaktifan += e.keaktifanScore;
    s.count += 1;
  });

  const studentScoresMap = new Map<
    string,
    { adab: number; keaktifan: number; charScore: number; source: 'TEACHER_EVAL' | 'ATTENDANCE_FALLBACK' | 'NONE' }
  >();
  let totalStudentCharScores = 0;
  let totalStudentAdabScores = 0;
  let totalStudentKeaktifanScores = 0;
  let evaluatedStudentsCount = 0;

  studentsProfileRaw.forEach((student) => {
    const sAtt = studentAttendanceMap.get(student.id) || {
      total: 0,
      hadir: 0,
      terlambat: 0,
      alpa: 0,
      izin: 0,
      sakit: 0,
    };
    const sEval = studentEvalMap.get(student.id) || { totalAdab: 0, totalKeaktifan: 0, count: 0 };

    const scoreRes = calculateCharacterScoresWithPenalty({
      totalAdab: sEval.totalAdab,
      totalKeaktifan: sEval.totalKeaktifan,
      evaluatedCount: sEval.count,
      totalSessions: sAtt.total,
      onTimeCount: sAtt.hadir,
      attendedCount: countEquivalentPresent(sAtt),
      excusedCount: sAtt.izin + sAtt.sakit,
      absentCount: sAtt.alpa,
    });

    studentScoresMap.set(student.id, {
      adab: scoreRes.averageAdab,
      keaktifan: scoreRes.averageKeaktifan,
      charScore: scoreRes.averageCombined,
      source: scoreRes.source,
    });

    if (scoreRes.source !== 'NONE') {
      totalStudentAdabScores += scoreRes.averageAdab;
      totalStudentKeaktifanScores += scoreRes.averageKeaktifan;
      totalStudentCharScores += scoreRes.averageCombined;
      evaluatedStudentsCount++;
    }
  });

  const avgAdab = evaluatedStudentsCount > 0 ? Math.round(totalStudentAdabScores / evaluatedStudentsCount) : 0;
  const avgKeaktifan = evaluatedStudentsCount > 0 ? Math.round(totalStudentKeaktifanScores / evaluatedStudentsCount) : 0;
  const characterAverage = evaluatedStudentsCount > 0 ? Math.round(totalStudentCharScores / evaluatedStudentsCount) : 0;

  // Radar 6 Thobiat Luhur (Karakter Islami Institusional - SSOT Parity)
  const scoreRukun = avgAdab;
  const scoreKompak = attendanceRate;
  const scoreKerjasama = avgKeaktifan;
  const physicalPresentCount = globalCountHadir + globalCountTerlambat;
  const scoreJujur = physicalPresentCount > 0 ? Math.round((globalCountHadir / physicalPresentCount) * 100) : 0;
  const scoreAmanah = curriculumMasteryRate;
  const scoreMujhidMuzhid = Math.round(
    scoreRukun * 0.35 + scoreKompak * 0.35 + scoreAmanah * 0.30
  );

  const characterRadar: CharacterDimensionScore[] = [
    {
      dimension: 'Rukun (Budi Pekerti & Adab)',
      score: scoreRukun,
      benchmark: 85,
    },
    {
      dimension: 'Kompak (Kehadiran Pengajian)',
      score: scoreKompak,
      benchmark: 85,
    },
    {
      dimension: 'Kerjasama Baik (Keaktifan Sesi)',
      score: scoreKerjasama,
      benchmark: 80,
    },
    {
      dimension: 'Jujur & Disiplin (Ketepatan Waktu)',
      score: scoreJujur,
      benchmark: 85,
    },
    {
      dimension: 'Amanah (Ketuntasan Kurikulum)',
      score: scoreAmanah,
      benchmark: 80,
    },
    {
      dimension: 'Mujhid-Muzhid (Etos & Kesungguhan)',
      score: scoreMujhidMuzhid,
      benchmark: 80,
    },
  ];

  const distinctSchedulesInAttendance = new Set<string>();
  attendanceRecordsRaw.forEach((r) => {
    const schId = r.session?.schedule?.id;
    if (schId) distinctSchedulesInAttendance.add(schId);
  });
  const completedSessionsCount = Math.max(conductedSchedules.length, distinctSchedulesInAttendance.size);

  // 5. Analisis Profil Setiap Santri & Skor Komposit Terpadu
  const allStudents: PerformerStudentItem[] = studentsProfileRaw.map((student) => {
    const sAtt = studentAttendanceMap.get(student.id) || {
      total: 0,
      hadir: 0,
      terlambat: 0,
      alpa: 0,
      izin: 0,
      sakit: 0,
    };
    const sCurr = studentCurriculumMap.get(student.id) || {
      targetItemsCount: 0,
      completedItemsCount: 0,
      curriculumRate: 0,
      targetMaterials: [],
      recapDomains: buildStudentExportRecapDomains([], []),
    };
    const sEval = studentEvalMap.get(student.id) || { totalAdab: 0, totalKeaktifan: 0, count: 0 };
    const sScores = studentScoresMap.get(student.id) || {
      adab: 0,
      keaktifan: 0,
      charScore: 0,
      source: 'NONE' as const,
    };

    const attendedCount = countEquivalentPresent(sAtt);
    const studentAttRate =
      sAtt.total > 0 ? Math.round((attendedCount / sAtt.total) * 100) : 0;
    const clampedCurrRate = Math.min(100, Math.max(0, sCurr.curriculumRate));
    const studentCharScore = sScores.charScore;

    const { compositeScore, status, reasons } = categorizeStudentPerformance({
      attendanceTotal: sAtt.total,
      attendanceRate: studentAttRate,
      attendedCount,
      alpaCount: sAtt.alpa,
      curriculumRate: clampedCurrRate,
      curriculumTargetCount: sCurr.targetItemsCount,
      curriculumCompletedCount: sCurr.completedItemsCount,
      characterScore: studentCharScore,
      characterSource: sScores.source,
      evaluatedCount: sEval.count,
      unitConductedSessionsCount: completedSessionsCount,
    });

    const parent =
      student.parents.find((p) => p.parent?.phoneNumber && p.parent.phoneNumber.trim().length >= 6)
        ?.parent || student.parents[0]?.parent;

    return {
      studentId: student.id,
      fullName: student.fullName,
      nickname: student.nickname,
      gender: student.gender,
      className: student.generation?.name || 'Santri',
      generationName: student.generation?.name || '-',
      generationCode: student.generation?.code,
      organizationName: student.organization?.name || '-',
      attendanceRate: studentAttRate,
      curriculumRate: clampedCurrRate,
      characterScore: studentCharScore,
      compositeScore,
      reasons,
      status,
      parentName: parent?.fullName,
      parentPhone: parent?.phoneNumber || undefined,
      recapDomains: sCurr.recapDomains,
    };
  });

  // Urutkan top performers dari skor tertinggi
  const topPerformers = allStudents
    .filter((s) => s.status === 'TOP')
    .sort((a, b) => b.compositeScore - a.compositeScore);

  // Urutkan at-risk students dari skor terendah
  const atRiskStudents = allStudents
    .filter((s) => s.status === 'AT_RISK')
    .sort((a, b) => a.compositeScore - b.compositeScore);

  // 6. Tren Kehadiran (Dikelompokkan per interval pekan secara dinamis berbasis Sesi Terlaksana)
  const attendanceTrends: AttendanceTrendItem[] = [];
  const startMs = startDate ? startDate.getTime() : Date.now() - 28 * 24 * 3600 * 1000;
  const endMs = endDate ? endDate.getTime() : Date.now();
  const numWeeks = Math.max(1, Math.ceil((endMs - startMs) / (7 * 24 * 3600 * 1000)));

  for (let i = 0; i < numWeeks; i++) {
    const weekStart = new Date(startMs + i * 7 * 24 * 3600 * 1000);
    const weekEnd = new Date(Math.min(endMs, startMs + (i + 1) * 7 * 24 * 3600 * 1000));
    const weekScheds = conductedSchedules.filter((sched) => {
      const t = sched.startTime.getTime();
      return t >= weekStart.getTime() && t < weekEnd.getTime();
    });

    let h = 0;
    let t = 0;
    let iz = 0;
    let sk = 0;
    let al = 0;

    if (weekScheds.length > 0) {
      weekScheds.forEach((sched) => {
        studentsProfileRaw.forEach((student) => {
          const studentClassIds = studentToMatchingClassIds.get(student.id) || [];
          const studentOrgAncestors = studentToOrgAncestors.get(student.id) || [];

          if (
            doesScheduleApplyToStudent(sched, {
              id: student.id,
              generationId: student.generation?.id,
              classIds: studentClassIds,
              orgAncestors: studentOrgAncestors,
            })
          ) {
            let rec: { status: string } | null = null;
            for (const ses of sched.attendanceSessions) {
              const r = ses.records.find((rc) => rc.studentId === student.id);
              if (r) {
                rec = r;
                break;
              }
            }
            const st = rec ? rec.status : 'ALPA';
            if (st === 'HADIR') h++;
            else if (st === 'TERLAMBAT') t++;
            else if (st === 'IZIN') iz++;
            else if (st === 'SAKIT') sk++;
            else if (st === 'ALPA') al++;
          }
        });
      });
    } else {
      const weekRecs = attendanceRecordsRaw.filter((r) => {
        const rawDate = r.session?.schedule?.startTime || r.checkInTime || r.createdAt;
        const timeVal = new Date(rawDate).getTime();
        return timeVal >= weekStart.getTime() && timeVal < weekEnd.getTime();
      });
      h = weekRecs.filter((r) => r.status === 'HADIR').length;
      t = weekRecs.filter((r) => r.status === 'TERLAMBAT').length;
      iz = weekRecs.filter((r) => r.status === 'IZIN').length;
      sk = weekRecs.filter((r) => r.status === 'SAKIT').length;
      al = weekRecs.filter((r) => r.status === 'ALPA').length;
    }

    const totalInWeek = h + t + iz + sk + al;
    const weekEquivalentPresent = countEquivalentPresent({
      hadir: h,
      terlambat: t,
      izin: iz,
      sakit: sk,
    });
    const rate = totalInWeek > 0 ? Math.round((weekEquivalentPresent / totalInWeek) * 100) : 0;

    const sDay = getJakartaDateParts(weekStart).day;
    const sMonth = formatJakartaDate(weekStart, { month: 'short' });
    const eDateObj = new Date(weekEnd.getTime() - 1);
    const eDay = getJakartaDateParts(eDateObj).day;
    const eMonth = formatJakartaDate(eDateObj, { month: 'short' });
    const dateRangeStr =
      sMonth === eMonth ? `${sDay}-${eDay} ${sMonth}` : `${sDay} ${sMonth} - ${eDay} ${eMonth}`;

    attendanceTrends.push({
      periodLabel: `Pekan ${i + 1} (${dateRangeStr})`,
      startDate: weekStart.toISOString(),
      endDate: weekEnd.toISOString(),
      hadir: h,
      terlambat: t,
      izin: iz,
      sakit: sk,
      alpa: al,
      rate,
      completedSessions: weekScheds.length,
    });
  }

  // 8. Benchmark Perbandingan Sub-Unit (ID Unit Riil untuk Drill-Down Interaktif)
  let benchmarkComparison: BenchmarkComparisonItem[] = [];

  if (scopeType === 'HOMEROOM_ALL') {
    const teacherClassMap = new Map<string, typeof ctx.teacherClasses[number]>();
    studentsProfileRaw.forEach((student) => {
      const cls = ctx.teacherClasses.find(
        (c) => c.organizationId === student.organization?.id && c.generationId === student.generation?.id
      );
      if (cls) {
        teacherClassMap.set(student.id, cls);
      }
    });

    const classGroupMap = new Map<
      string,
      { cls: typeof ctx.teacherClasses[number]; students: PerformerStudentItem[] }
    >();
    allStudents.forEach((student) => {
      const cls = teacherClassMap.get(student.studentId);
      if (cls) {
        if (!classGroupMap.has(cls.id)) {
          classGroupMap.set(cls.id, { cls, students: [] });
        }
        classGroupMap.get(cls.id)!.students.push(student);
      }
    });

    benchmarkComparison = Array.from(classGroupMap.values())
      .map(({ cls, students }) => {
        const count = students.length;
        const avgAtt = Math.round(students.reduce((acc, s) => acc + s.attendanceRate, 0) / count);
        const avgCurr = Math.round(students.reduce((acc, s) => acc + s.curriculumRate, 0) / count);
        const avgChar = Math.round(students.reduce((acc, s) => acc + s.characterScore, 0) / count);
        return {
          id: cls.id,
          name: `${cls.name} (${cls.generationName})`,
          type: 'KELAS' as const,
          studentCount: count,
          attendanceRate: avgAtt,
          curriculumRate: avgCurr,
          characterScore: avgChar,
        };
      })
      .filter((b) => b.studentCount > 0);
  } else {
    const studentProfileById = new Map(studentsProfileRaw.map((s) => [s.id, s]));
    const classByOrgGenKey = new Map(
      relevantClasses.map((c) => [`${c.organizationId}:${c.generationId}`, c])
    );

    // Untuk DAERAH dengan >= 2 Desa terwakili, tampilkan benchmark antar-Desa; jika hanya 1 Desa / DESA tampilkan antar-Kelompok
    const representedDesaIds = new Set<string>();
    if (scopeType === 'DAERAH') {
      studentsProfileRaw.forEach((sp) => {
        const orgId = sp.organization?.id;
        const parentId = sp.organization?.parentId;
        if (sp.organization?.type === 'DESA' && orgId) {
          representedDesaIds.add(orgId);
        } else if (parentId) {
          const parentOrg = ctx.allOrgsById.get(parentId);
          if (parentOrg?.type === 'DESA') {
            representedDesaIds.add(parentOrg.id);
          }
        }
      });
    }

    const benchmarkMap = new Map<
      string,
      { id: string; name: string; type: 'KELAS' | 'GENERASI' | 'KELOMPOK' | 'DESA'; students: PerformerStudentItem[] }
    >();

    allStudents.forEach((student) => {
      const sp = studentProfileById.get(student.studentId);
      const orgId = sp?.organization?.id || '';
      const genId = sp?.generation?.id || '';

      let unitId = orgId || student.organizationName;
      let unitName = student.organizationName || student.className;
      let unitType: 'KELAS' | 'GENERASI' | 'KELOMPOK' | 'DESA' = 'KELOMPOK';

      if (scopeType === 'DAERAH' && representedDesaIds.size >= 2) {
        const parentOrg = sp?.organization?.parentId
          ? ctx.allOrgsById.get(sp.organization.parentId)
          : undefined;
        if (sp?.organization?.type === 'DESA') {
          unitId = sp.organization.id;
          unitName = sp.organization.name;
          unitType = 'DESA';
        } else if (parentOrg && parentOrg.type === 'DESA') {
          unitId = parentOrg.id;
          unitName = parentOrg.name;
          unitType = 'DESA';
        }
      } else if (scopeType === 'DESA' || scopeType === 'DAERAH') {
        unitId = orgId || student.organizationName;
        unitName = sp?.organization?.name || student.organizationName;
        unitType = 'KELOMPOK';
      } else {
        // KELOMPOK, GENERATION, CLASS, CUSTOM -> pecah per Kelas riil (Class.id)
        const matchedClass = classByOrgGenKey.get(`${orgId}:${genId}`);
        if (matchedClass) {
          unitId = matchedClass.id;
          unitName =
            scopeType === 'GENERATION'
              ? `${matchedClass.name} (${matchedClass.organization.name})`
              : `${matchedClass.name} (${matchedClass.generation.name})`;
          unitType = 'KELAS';
        } else {
          unitId = `unassigned:${orgId}:${genId}`;
          unitName = `${sp?.generation?.name || student.className} • ${sp?.organization?.name || student.organizationName}`;
          unitType = 'KELAS';
        }
      }

      if (!benchmarkMap.has(unitId)) {
        benchmarkMap.set(unitId, {
          id: unitId,
          name: unitName,
          type: unitType,
          students: [],
        });
      }
      benchmarkMap.get(unitId)!.students.push(student);
    });

    benchmarkComparison = Array.from(benchmarkMap.values())
      .map((val) => {
        const count = val.students.length;
        const avgAtt = Math.round(val.students.reduce((acc, s) => acc + s.attendanceRate, 0) / count);
        const avgCurr = Math.round(val.students.reduce((acc, s) => acc + s.curriculumRate, 0) / count);
        const avgChar = Math.round(val.students.reduce((acc, s) => acc + s.characterScore, 0) / count);
        return {
          id: val.id,
          name: val.name,
          type: val.type,
          studentCount: count,
          attendanceRate: avgAtt,
          curriculumRate: avgCurr,
          characterScore: avgChar,
        };
      })
      .filter((b) => b.studentCount > 0);
  }

  let averageStreak = 0;
  if (globalTotalConductedStudentSessions > 0 && targetStudentIds.length > 0) {
    const gamifications = await prisma.userGamification.findMany({
      where: { userId: { in: targetStudentIds } },
      select: { currentStreakDays: true },
    });
    if (gamifications.length > 0) {
      averageStreak = Math.round(
        gamifications.reduce((acc, g) => acc + (g.currentStreakDays || 0), 0) / gamifications.length
      );
    }
  }

  const summary: AnalyticsSummaryKPI = {
    totalStudents: targetStudentIds.length,
    activeStudentsCount: allStudents.length,
    attendanceRate,
    onTimeRate,
    lateRate,
    absentRate,
    excusedRate,
    curriculumMasteryRate,
    characterAverage,
    topPerformerCount: topPerformers.length,
    atRiskCount: atRiskStudents.length,
    averageStreak,
    completedSessionsCount,
  };

  // 9. Analisis Keaktifan Paraf Orang Tua (hanya untuk santri yang benar-benar memiliki tugas butuh paraf)
  const verificationAssignments = assignmentsRaw.filter(
    (a) => a.requiresParentVerification || a.submissions.some((s) => s.parentVerification)
  );

  let totalAllRequired = 0;
  let totalAllVerified = 0;
  const parentItems: ParentVerificationItem[] = [];

  studentsProfileRaw.forEach((student) => {
    // Cari tugas paraf yang benar-benar ditujukan untuk jenjang/kelas santri ini
    const studentVerifTasks = verificationAssignments.filter((a) =>
      isAssignmentForStudent(a, {
        id: student.id,
        organizationId: student.organization?.id,
        generationId: student.generation?.id,
        orgAncestors: studentToOrgAncestors.get(student.id) || [],
      })
    );

    // Jika santri ini tidak memiliki tugas berparaf pada periode ini, jangan masukkan ke daftar/perhitungan paraf
    if (studentVerifTasks.length === 0) {
      return;
    }

    const totalRequiredForStudent = studentVerifTasks.length;
    let verifiedCount = 0;
    let lastVerifiedDate: Date | null = null;
    let recordedParentName: string | undefined = undefined;
    let recordedParentPhone: string | undefined = undefined;

    studentVerifTasks.forEach((assignment) => {
      const sub = assignment.submissions.find((s) => s.studentId === student.id);
      if (sub) {
        const pv = sub.parentVerification;
        if (pv?.isVerifiedByParent || sub.status === 'VERIFIED_BY_PARENT' || sub.status === 'GRADED') {
          verifiedCount++;
          if (pv?.verifiedAt) {
            const vDate = new Date(pv.verifiedAt);
            if (!lastVerifiedDate || vDate > lastVerifiedDate) {
              lastVerifiedDate = vDate;
            }
          }
          if (pv?.parent?.fullName) recordedParentName = pv.parent.fullName;
          if (pv?.parent?.phoneNumber) recordedParentPhone = pv.parent.phoneNumber;
        }
      }
    });

    totalAllRequired += totalRequiredForStudent;
    totalAllVerified += verifiedCount;
    const pendingCount = Math.max(0, totalRequiredForStudent - verifiedCount);
    const rate = Math.round((verifiedCount / totalRequiredForStudent) * 100);

    let status: 'AKTIF' | 'SEDANG' | 'PERLU_DIPACU' = 'PERLU_DIPACU';
    if (rate >= 80) status = 'AKTIF';
    else if (rate >= 50) status = 'SEDANG';

    const fallbackParent = student.parents?.[0]?.parent;
    const parentName = recordedParentName || fallbackParent?.fullName || 'Wali Santri';
    const parentPhone = recordedParentPhone || fallbackParent?.phoneNumber || undefined;

    parentItems.push({
      studentId: student.id,
      studentName: student.fullName,
      studentNickname: student.nickname,
      gender: student.gender,
      className: student.generation?.name || student.organization?.name || 'Kelas',
      parentName,
      parentPhone,
      totalRequired: totalRequiredForStudent,
      totalVerified: verifiedCount,
      totalPending: pendingCount,
      verificationRate: rate,
      lastVerifiedAt: lastVerifiedDate ? (lastVerifiedDate as Date).toISOString() : undefined,
      status,
    });
  });

  const hasVerificationTasks = parentItems.length > 0 && totalAllRequired > 0;
  const totalAllPending = Math.max(0, totalAllRequired - totalAllVerified);
  const overallRate =
    totalAllRequired > 0 ? Math.round((totalAllVerified / totalAllRequired) * 100) : 0;

  const parentEngagement: ParentEngagementSummary = {
    hasVerificationTasks,
    totalRequiredTasks: totalAllRequired,
    totalVerifiedTasks: totalAllVerified,
    totalPendingTasks: totalAllPending,
    overallVerificationRate: overallRate,
    parentItems,
  };

  // 10. Rekap Capaian Diajarkan (Materi Umum, Target Bulanan, Prioritas Lintas Jenjang)
  const homeroomClassIds = new Set(
    ctx.teacherClasses.filter((c) => c.isHomeroom).map((c) => c.id)
  );
  const homeroomClassPairs = new Set(
    ctx.teacherClasses
      .filter((c) => c.isHomeroom)
      .map((c) => `${c.organizationId}:${c.generationId}`)
  );

  const allPlannedIds = Array.from(
    new Set(conductedSchedules.flatMap((s) => s.plannedChecklistItemIds || []))
  );
  const plannedChecklistItemsMetaRaw =
    allPlannedIds.length > 0
      ? await prisma.materialChecklistItem.findMany({
          where: { id: { in: allPlannedIds } },
          select: {
            id: true,
            itemTitle: true,
            description: true,
            orderIndex: true,
            materialId: true,
            material: {
              select: {
                id: true,
                title: true,
                targetGenerationId: true,
                targetGeneration: { select: { id: true, name: true } },
              },
            },
          },
        })
      : [];

  const teachingRecap = buildTeachingAchievementRecap({
    students: studentsProfileRaw.map((s) => ({
      id: s.id,
      organizationId: s.organization?.id || null,
      generationId: s.generation?.id || null,
      generationName: s.generation?.name || 'Santri',
    })),
    progressRecords: checklistProgressRaw,
    conductedSchedules,
    monthlyTargets: monthlyTargetsRaw,
    plannedChecklistItemsMeta: plannedChecklistItemsMetaRaw
      .filter((ci) => Boolean(ci.material))
      .map((ci) => ({
        id: ci.id,
        itemTitle: ci.itemTitle,
        description: ci.description,
        orderIndex: ci.orderIndex,
        materialId: ci.material.id,
        materialTitle: ci.material.title,
        targetGenerationId: ci.material.targetGenerationId,
        targetGenerationName: ci.material.targetGeneration?.name || 'Jenjang',
      })),
    startDate,
    endDate,
    isManagerFullScope: !isTeacherView && ctx.isManager,
    teacherUserId: ctx.user.id,
    homeroomClassIds,
    homeroomClassPairs,
  });

  return {
    scopeInfo: {
      type: scopeType,
      id: scopeId || 'custom',
      name: scopeTitle,
      subtitle: scopeSubtitle,
      periodLabel,
      dateRangeLabel,
      period,
      selectedClassIds: effectiveSelectedClassIds,
    },
    summary,
    attendanceTrends,
    curriculumCategories,
    characterRadar,
    benchmarkComparison,
    topPerformers,
    atRiskStudents,
    allStudents,
    parentEngagement,
    teachingRecap,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Aksi Server: Mendapatkan Tautan & Teks WhatsApp Lembar Evaluasi Bulanan Zero-Login (Terproteksi RBAC + IDOR)
 */
export async function getStudentEvaluationLinkAction(
  studentId: string,
  targetMonth?: number,
  targetYear?: number
) {
  const parsed = wahaSingleActionSchema.safeParse({ studentId, targetMonth, targetYear });
  if (!parsed.success) {
    return { success: false as const, error: formatZodError(parsed.error) };
  }

  const ctx = await resolveCallerAnalyticsContext();
  if (!ctx.isManager && !ctx.isTeacher) {
    throw new Error('Forbidden: Hanya pengurus atau pengajar yang berhak membuat tautan evaluasi.');
  }
  await assertAuthorizedStudents(ctx, [parsed.data.studentId], { allowSelfAndChildren: false });

  const { getSingleStudentEvaluationShareData } = await import(
    '@/lib/whatsapp/monthlyEvaluationNotificationService'
  );
  return getSingleStudentEvaluationShareData(
    parsed.data.studentId,
    parsed.data.targetMonth,
    parsed.data.targetYear
  );
}

/**
 * Aksi Server: Mendapatkan Daftar Penerima Terkelompok Per Orang Tua beserta Status Terkirim (Bulk WA Modal)
 */
export async function getBulkEvaluationSharePreviewAction(
  studentIds: string[],
  targetMonth?: number,
  targetYear?: number
) {
  const parsed = wahaBatchActionSchema.safeParse({ studentIds, targetMonth, targetYear });
  if (!parsed.success) {
    return { success: false as const, error: formatZodError(parsed.error) };
  }

  const ctx = await resolveCallerAnalyticsContext();
  if (!ctx.isManager && !ctx.isTeacher) {
    throw new Error('Forbidden: Hanya pengurus atau pengajar yang berhak menyiapkan pengiriman rapor.');
  }
  await assertAuthorizedStudents(ctx, parsed.data.studentIds, { allowSelfAndChildren: false });

  const { getBulkEvaluationSharePreview } = await import(
    '@/lib/whatsapp/monthlyEvaluationNotificationService'
  );
  const jakartaNow = getJakartaDateParts(new Date());
  return getBulkEvaluationSharePreview({
    studentIds: parsed.data.studentIds,
    month: parsed.data.targetMonth || jakartaNow.month,
    year: parsed.data.targetYear || jakartaNow.year,
  });
}

/**
 * Aksi Server: Mengirim Lembar Evaluasi ke Nomor WhatsApp Orang Tua via WAHA (Terproteksi RBAC + IDOR)
 */
export async function sendEvaluationViaWahaAction(
  studentId: string,
  targetMonth?: number,
  targetYear?: number,
  options?: { allowResend?: boolean; recipientKey?: string }
) {
  const parsed = wahaSingleActionSchema.safeParse({
    studentId,
    targetMonth,
    targetYear,
    allowResend: options?.allowResend,
    recipientKey: options?.recipientKey,
  });
  if (!parsed.success) {
    return { success: false as const, error: formatZodError(parsed.error) };
  }

  const ctx = await resolveCallerAnalyticsContext();
  if (!ctx.isManager && !ctx.isTeacher) {
    throw new Error('Forbidden: Hanya pengurus atau pengajar yang berhak mengirim evaluasi WhatsApp.');
  }
  await assertAuthorizedStudents(ctx, [parsed.data.studentId], { allowSelfAndChildren: false });

  const { dispatchMonthlyEvaluationsForStudents } = await import(
    '@/lib/whatsapp/monthlyEvaluationNotificationService'
  );
  const jakartaNow = getJakartaDateParts(new Date());
  const dispatchRes = await dispatchMonthlyEvaluationsForStudents({
    studentIds: [parsed.data.studentId],
    selectedRecipientKeys: parsed.data.recipientKey ? [parsed.data.recipientKey] : undefined,
    allowResend: Boolean(parsed.data.allowResend),
    month: parsed.data.targetMonth || jakartaNow.month,
    year: parsed.data.targetYear || jakartaNow.year,
  });

  if (!dispatchRes.success) {
    return dispatchRes;
  }
  const firstResult = dispatchRes.results?.[0];
  if (!firstResult) {
    return {
      success: false as const,
      error: 'Nomor WhatsApp orang tua/wali belum tersedia untuk santri ini.',
    };
  }
  if (!firstResult.success) {
    return {
      success: false as const,
      skippedAlreadySent: Boolean(firstResult.skippedAlreadySent),
      error: firstResult.error || 'Gagal mengirim pesan WhatsApp.',
    };
  }

  return dispatchRes;
}

/**
 * Aksi Server: Mengirim Lembar Evaluasi Bulanan Massal ke Seluruh Orang Tua Terpilih via WAHA (Terproteksi RBAC + IDOR)
 */
export async function batchDispatchEvaluationsViaWahaAction(
  studentIds: string[],
  targetMonth?: number,
  targetYear?: number,
  options?: { selectedRecipientKeys?: string[]; allowResend?: boolean }
) {
  const parsed = wahaBatchActionSchema.safeParse({
    studentIds,
    targetMonth,
    targetYear,
    selectedRecipientKeys: options?.selectedRecipientKeys,
    allowResend: options?.allowResend,
  });
  if (!parsed.success) {
    return { success: false as const, error: formatZodError(parsed.error) };
  }

  const ctx = await resolveCallerAnalyticsContext();
  if (!ctx.isManager && !ctx.isTeacher) {
    throw new Error('Forbidden: Hanya pengurus atau pengajar yang berhak mengirim evaluasi massal.');
  }
  await assertAuthorizedStudents(ctx, parsed.data.studentIds, { allowSelfAndChildren: false });

  const { dispatchMonthlyEvaluationsForStudents } = await import(
    '@/lib/whatsapp/monthlyEvaluationNotificationService'
  );
  const jakartaNow = getJakartaDateParts(new Date());
  return dispatchMonthlyEvaluationsForStudents({
    studentIds: parsed.data.studentIds,
    selectedRecipientKeys: parsed.data.selectedRecipientKeys,
    allowResend: Boolean(parsed.data.allowResend),
    month: parsed.data.targetMonth || jakartaNow.month,
    year: parsed.data.targetYear || jakartaNow.year,
  });
}

