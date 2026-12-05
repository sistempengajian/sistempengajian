'use server';

import { z } from 'zod';
import prisma from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import {
  TierLevel,
  MaterialUsageScope,
  CompletionTierLevel,
  GenerationCode,
  OrganizationType,
  Prisma,
  UserRole,
} from '@prisma/client';
import { getEffectiveAuthUser } from '@/lib/auth';
import { revalidateJadwalFormDataCache } from '@/lib/jadwal-cache-revalidation';
import { formatZodError } from '@/lib/security-utils';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { getScopedRoleCodesForTab, type RoleTabId } from '@/lib/role-context';
import { getCurrentWibMonthYear } from '@/lib/kurikulum-month-helpers';
import {
  evaluateMaterialManageAccess,
  evaluateMonthlyTargetOwnership,
  resolveEffectiveMonthlyTargetOrgId,
} from '@/lib/kurikulum-rbac';

const materialIdSchema = z.string().uuid('ID materi tidak valid.');
const checklistItemIdSchema = z.string().uuid('ID butir capaian tidak valid.');
const targetIdSchema = z.string().uuid('ID target tidak valid.');

const createMaterialSchema = z.object({
  title: z.string({ required_error: 'Judul materi wajib diisi.' }).min(1, 'Judul materi wajib diisi.').max(150),
  description: z.string().max(2000).optional().nullable(),
  fileUrl: z.string().url('URL materi tidak valid.').optional().nullable().or(z.literal('')),
  targetGenerationCode: z.string({ required_error: 'Jenjang generasi wajib diisi.' }).min(1, 'Jenjang generasi wajib diisi.'),
  isMandatory: z.boolean().default(false),
});

const updateMaterialSchema = z.object({
  materialId: z.string().uuid('ID materi tidak valid.'),
  title: z.string({ required_error: 'Judul materi wajib diisi.' }).min(1, 'Judul materi wajib diisi.').max(150),
  description: z.string().max(2000).optional().nullable(),
  fileUrl: z.string().url('URL materi tidak valid.').optional().nullable().or(z.literal('')),
  targetGenerationCode: z.string().optional().nullable(),
  isMandatory: z.boolean().default(false),
  upgradeTierLevel: z.nativeEnum(TierLevel).optional().nullable(),
});

const customMaterialSchema = z.object({
  materialId: z.string().uuid('ID materi tidak valid.'),
  customTitle: z.string().max(150).optional().nullable(),
  customDescription: z.string().max(2000).optional().nullable(),
  customFileUrl: z.string().url('URL materi kustom tidak valid.').optional().nullable().or(z.literal('')),
});

const overrideChecklistItemSchema = z.object({
  materialId: z.string().uuid('ID materi tidak valid.'),
  itemId: z.string().uuid('ID butir tidak valid.'),
  itemTitle: z.string({ required_error: 'Judul capaian wajib diisi.' }).min(1, 'Judul capaian wajib diisi.').max(150),
  description: z.string().max(1000).optional().nullable(),
  pointsWeight: z.number().int().min(5).max(100).default(10),
  completionTierLevel: z.nativeEnum(CompletionTierLevel).default(CompletionTierLevel.ANY_TIER),
});

const createChecklistItemSchema = z.object({
  materialId: z.string().uuid('ID materi tidak valid.'),
  itemTitle: z.string({ required_error: 'Judul sub-capaian wajib diisi.' }).min(1, 'Judul sub-capaian wajib diisi.').max(150),
  description: z.string().max(1000).optional().nullable(),
  pointsWeight: z.number().int().min(5).max(100).default(10),
  completionTierLevel: z.nativeEnum(CompletionTierLevel).default(CompletionTierLevel.ANY_TIER),
});

const updateChecklistItemSchema = z.object({
  itemId: z.string().uuid('ID butir tidak valid.'),
  materialId: z.string().uuid().optional().nullable(),
  itemTitle: z.string({ required_error: 'Judul sub-capaian wajib diisi.' }).min(1, 'Judul sub-capaian wajib diisi.').max(150),
  description: z.string().max(1000).optional().nullable(),
  pointsWeight: z.number().int().min(5).max(100).default(10),
  completionTierLevel: z.nativeEnum(CompletionTierLevel).default(CompletionTierLevel.ANY_TIER),
});

const setMonthlyTargetsSchema = z.object({
  generationId: z.string().uuid('ID jenjang generasi tidak valid.'),
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
  materialIds: z.array(z.string().uuid('ID materi tidak valid.')),
  organizationId: z.string().uuid('ID organisasi tidak valid.').optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

const addMonthlyTargetSchema = z.object({
  generationId: z.string().uuid('ID jenjang generasi tidak valid.'),
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
  materialId: z.string().uuid('ID materi tidak valid.'),
  organizationId: z.string().uuid('ID organisasi tidak valid.').optional().nullable(),
});

const addMultipleMonthlyTargetsSchema = z.object({
  generationId: z.string().uuid('ID jenjang generasi tidak valid.'),
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
  materialIds: z
    .array(z.string().uuid('ID materi tidak valid.'))
    .min(1, 'Pilih minimal 1 materi.'),
  organizationId: z.string().uuid('ID organisasi tidak valid.').optional().nullable(),
});

const draftChecklistItemInputSchema = z.object({
  itemTitle: z
    .string({ required_error: 'Judul sub-capaian wajib diisi.' })
    .min(1, 'Judul sub-capaian wajib diisi.')
    .max(150),
  description: z.string().max(1000).optional().nullable(),
  pointsWeight: z.number().int().min(5).max(100).default(10),
  completionTierLevel: z
    .nativeEnum(CompletionTierLevel)
    .default(CompletionTierLevel.ANY_TIER),
});

const monthlyTargetPairSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
});

const monthlyTargetsSyncSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  selectedMonths: z.array(z.number().int().min(1).max(12)),
});

/**
 * Helper otentikasi & otorisasi khusus PJ / Admin:
 * Hanya PJ_KELOMPOK, PJ_DESA, PJ_DAERAH, dan ADMIN_MASTER yang berhak melakukan aksi tulis/ubah/hapus.
 * Pengajar, Wali Kelas, Santri, dan Orang Tua dibatasi dalam mode Read-Only.
 */
async function assertPjOrAdmin() {
  const { authUser: user, dbUser: userProfile } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    throw new Error('Sesi tidak valid. Silakan login kembali.');
  }

  const roleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const isPjOrAdmin = roleCodes.some((r) =>
    ['PJ_KELOMPOK', 'PJ_DESA', 'PJ_DAERAH', 'ADMIN_MASTER'].includes(r)
  );

  if (!isPjOrAdmin) {
    throw new Error('Akses ditolak: Hanya Pengurus Wilayah (PJ) atau Admin yang berhak mengelola kurikulum.');
  }

  // Tentukan tingkatan tertinggi pengguna
  let highestTier: TierLevel = TierLevel.KELOMPOK;
  if (roleCodes.includes('ADMIN_MASTER') || roleCodes.includes('PJ_DAERAH')) {
    highestTier = TierLevel.DAERAH;
  } else if (roleCodes.includes('PJ_DESA')) {
    highestTier = TierLevel.DESA;
  }

  const scopedOrgIds = await getScopedOrganizationIds(
    roleCodes,
    userProfile.organizationId || null
  );

  return {
    user,
    userProfile,
    roleCodes,
    highestTier,
    scopedOrgIds,
  };
}

/**
 * Mengambil materi kurikulum berjenjang dengan paginasi (Infinite Scroll),
 * mendukung multi-versi (Versi Asli, Versi Desa, Versi Kelompok),
 * dan isolasi wilayah (Multi-Tenancy) tanpa duplikasi kartu (No Forking).
 */
export async function getMaterialsPaginated({
  genCode,
  page = 1,
  limit = 5,
  search = '',
  scope = 'ALL',
  monthMode = 'ALL',
  month,
  year,
  activeRole,
  studentId,
  classId,
  filterOrgId,
  priorityMaterialId,
}: {
  genCode: string;
  page?: number;
  limit?: number;
  search?: string;
  scope?: 'ALL' | 'DAERAH' | 'DESA' | 'KELOMPOK' | 'MASTER' | 'CUSTOM';
  monthMode?: 'MONTH' | 'ALL';
  month?: number | null;
  year?: number | null;
  activeRole?: RoleTabId;
  studentId?: string;
  classId?: string;
  filterOrgId?: string;
  priorityMaterialId?: string;
}) {
  const skip = (Math.max(page, 1) - 1) * limit;

  const wibNow = getCurrentWibMonthYear();
  const targetYear =
    typeof year === 'number' && Number.isInteger(year) && year >= 2020 && year <= 2100
      ? year
      : wibNow.year;
  const targetMonth =
    typeof month === 'number' && Number.isInteger(month) && month >= 1 && month <= 12
      ? month
      : wibNow.month;

  // Ambil konteks pengguna saat ini secara aman (termasuk impersonate / effective user)
  const { authUser: user, dbUser: effectiveDbUser } = await getEffectiveAuthUser();

  let userProfile = null;
  if (user && effectiveDbUser) {
    userProfile = await prisma.user.findUnique({
      where: { id: effectiveDbUser.id },
      include: {
        roles: true,
        organization: {
          include: {
            parent: true,
          },
        },
      },
    });
  }

  const allRoleCodes = (userProfile?.roles.map((r) => r.role) || []) as UserRole[];
  const roleCodes = activeRole
    ? (getScopedRoleCodesForTab(activeRole, allRoleCodes as string[]) as UserRole[])
    : allRoleCodes;

  const isSuperAdminOrDaerah =
    roleCodes.includes('ADMIN_MASTER') || roleCodes.includes('PJ_DAERAH');
  const isPjDesa = roleCodes.includes('PJ_DESA');
  const isParentTab =
    activeRole === 'parent' ||
    (!activeRole && roleCodes.includes('ORANG_TUA') && !isSuperAdminOrDaerah && !isPjDesa);
  const isStudentTab =
    activeRole === 'student' ||
    (!activeRole &&
      roleCodes.includes('SANTRI') &&
      !isSuperAdminOrDaerah &&
      !isPjDesa &&
      !roleCodes.includes('PENGAJAR') &&
      !roleCodes.includes('WALI_KELAS') &&
      !roleCodes.includes('PJ_KELOMPOK') &&
      !roleCodes.includes('ORANG_TUA'));

  const userOrgId = userProfile?.organizationId || null;
  const parentOrgId = userProfile?.organization?.parentId || null;
  const scopedOrgIds = userProfile
    ? await getScopedOrganizationIds(roleCodes, userOrgId)
    : [];

  // Sanitasi dan validasi parameter filter lintas-peran agar terisolasi sesuai wewenang
  let effectiveStudentId: string | undefined =
    studentId && materialIdSchema.safeParse(studentId).success ? studentId : undefined;
  let effectiveClassId: string | undefined =
    classId && materialIdSchema.safeParse(classId).success ? classId : undefined;
  let effectiveFilterOrgId: string | undefined =
    filterOrgId && materialIdSchema.safeParse(filterOrgId).success ? filterOrgId : undefined;

  if (isStudentTab && userProfile?.id) {
    effectiveStudentId = userProfile.id;
    effectiveClassId = undefined;
    effectiveFilterOrgId = undefined;
  } else if (isParentTab && userProfile?.id) {
    effectiveClassId = undefined;
    effectiveFilterOrgId = undefined;
    if (effectiveStudentId && effectiveStudentId !== userProfile.id) {
      const relation = await prisma.studentParentRelation.findFirst({
        where: { parentUserId: userProfile.id, studentUserId: effectiveStudentId },
        select: { id: true },
      });
      if (!relation) {
        effectiveStudentId = undefined;
      }
    }
  } else {
    if (
      effectiveFilterOrgId &&
      scopedOrgIds !== null &&
      !scopedOrgIds.includes(effectiveFilterOrgId)
    ) {
      effectiveFilterOrgId = undefined;
    }

    if (effectiveStudentId && userProfile?.id && effectiveStudentId !== userProfile.id) {
      const targetStudent = await prisma.user.findUnique({
        where: { id: effectiveStudentId },
        select: { id: true, organizationId: true },
      });
      const canAccessStudent =
        targetStudent &&
        (isSuperAdminOrDaerah ||
          (scopedOrgIds !== null &&
            targetStudent.organizationId &&
            scopedOrgIds.includes(targetStudent.organizationId)) ||
          Boolean(
            await prisma.studentParentRelation.findFirst({
              where: { parentUserId: userProfile.id, studentUserId: effectiveStudentId },
              select: { id: true },
            })
          ));
      if (!canAccessStudent) {
        effectiveStudentId = undefined;
      }
    }
  }

  // Bangun daftar ID organisasi yang boleh diakses pengguna
  const allowedOrgs: string[] = [];
  if (userOrgId) allowedOrgs.push(userOrgId);
  if (parentOrgId) allowedOrgs.push(parentOrgId);

  if (effectiveFilterOrgId && !allowedOrgs.includes(effectiveFilterOrgId)) {
    allowedOrgs.push(effectiveFilterOrgId);
    const filteredOrg = await prisma.organization.findUnique({
      where: { id: effectiveFilterOrgId },
      select: { parentId: true },
    });
    if (filteredOrg?.parentId && !allowedOrgs.includes(filteredOrg.parentId)) {
      allowedOrgs.push(filteredOrg.parentId);
    }
  }

  // Jika studentId terverifikasi diberikan (mode Orang Tua, Santri, atau Pengajar), sertakan juga organisasi santri
  if (effectiveStudentId) {
    const studentUser = await prisma.user.findUnique({
      where: { id: effectiveStudentId },
      select: {
        organizationId: true,
        organization: { select: { parentId: true } },
      },
    });
    if (studentUser?.organizationId && !allowedOrgs.includes(studentUser.organizationId)) {
      allowedOrgs.push(studentUser.organizationId);
    }
    if (
      studentUser?.organization?.parentId &&
      !allowedOrgs.includes(studentUser.organization.parentId)
    ) {
      allowedOrgs.push(studentUser.organization.parentId);
    }
  }

  const currentUserContext = {
    userOrg: userProfile?.organization
      ? {
          id: userProfile.organization.id,
          name: userProfile.organization.name,
          type: userProfile.organization.type,
        }
      : null,
    parentOrg: userProfile?.organization?.parent
      ? {
          id: userProfile.organization.parent.id,
          name: userProfile.organization.parent.name,
          type: userProfile.organization.parent.type,
        }
      : null,
  };

  const monthlyTargetOrgFilter: Prisma.MaterialMonthlyTargetWhereInput[] = [
    { organizationId: null },
    { tierLevel: TierLevel.DAERAH },
    ...(allowedOrgs.length > 0 ? [{ organizationId: { in: allowedOrgs } }] : []),
  ];

  // Susun klausul filter dengan array AND
  const andConditions: Prisma.MaterialWhereInput[] = [
    {
      targetGeneration: {
        code: genCode,
      },
    },
  ];

  // 0. Filter Target Bulanan (Bulan Ini / Bulan Pilihan)
  if (monthMode === 'MONTH') {
    const monthTargets = await prisma.materialMonthlyTarget.findMany({
      where: {
        generation: { code: genCode },
        year: targetYear,
        month: targetMonth,
        isActive: true,
        OR: monthlyTargetOrgFilter,
      },
      orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
      select: {
        materialId: true,
      },
    });

    const targetedMaterialIds = Array.from(new Set(monthTargets.map((t) => t.materialId)));
    if (targetedMaterialIds.length === 0) {
      return {
        items: [],
        currentUserContext,
        activeMonthFilter: {
          mode: 'MONTH' as const,
          year: targetYear,
          month: targetMonth,
        },
        total: 0,
        page,
        hasMore: false,
      };
    }

    andConditions.push({
      id: { in: targetedMaterialIds },
    });
  }

  // 1. Isolasi Wilayah (Multi-Tenancy)
  if (!isSuperAdminOrDaerah) {
    if (isPjDesa && userOrgId) {
      andConditions.push({
        OR: [
          { creatorTierLevel: TierLevel.DAERAH },
          { organizationId: userOrgId },
          { organization: { parentId: userOrgId } },
        ],
      });
    } else if (allowedOrgs.length > 0) {
      andConditions.push({
        OR: [
          { creatorTierLevel: TierLevel.DAERAH },
          { organizationId: { in: allowedOrgs } },
        ],
      });
    } else {
      andConditions.push({
        creatorTierLevel: TierLevel.DAERAH,
      });
    }
  }

  // 2. Filter Tingkatan Materi (creatorTierLevel) & Scope
  if (scope === 'DAERAH') {
    andConditions.push({
      creatorTierLevel: TierLevel.DAERAH,
    });
  } else if (scope === 'DESA') {
    andConditions.push({
      creatorTierLevel: TierLevel.DESA,
    });
  } else if (scope === 'KELOMPOK') {
    andConditions.push({
      creatorTierLevel: TierLevel.KELOMPOK,
    });
  } else if (scope === 'MASTER') {
    andConditions.push({
      creatorTierLevel: TierLevel.DAERAH,
      customizations: {
        none: {
          organizationId: { in: allowedOrgs.length > 0 ? allowedOrgs : ['00000000-0000-0000-0000-000000000000'] },
        },
      },
    });
  } else if (scope === 'CUSTOM') {
    andConditions.push({
      OR: [
        { creatorTierLevel: { not: TierLevel.DAERAH } },
        {
          customizations: {
            some: {
              organizationId: { in: allowedOrgs.length > 0 ? allowedOrgs : ['00000000-0000-0000-0000-000000000000'] },
            },
          },
        },
      ],
    });
  }

  // 3. Pencarian Teks (Search)
  if (search.trim()) {
    andConditions.push({
      OR: [
        { title: { contains: search.trim(), mode: 'insensitive' } },
        { description: { contains: search.trim(), mode: 'insensitive' } },
      ],
    });
  }

  const where: Prisma.MaterialWhereInput = {
    AND: andConditions,
  };

  const materialIncludeConfig = {
    checklistItems: {
      where: isSuperAdminOrDaerah
        ? undefined
        : {
          OR: [
            { organizationId: null },
            { tierLevel: TierLevel.DAERAH },
            ...(allowedOrgs.length > 0
              ? [
                  { organizationId: { in: allowedOrgs } },
                  { material: { organizationId: { in: allowedOrgs } } },
                ]
              : []),
          ],
        },
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            type: true,
          },
        },
        ...(effectiveStudentId
          ? {
            studentProgress: {
              where: { studentId: effectiveStudentId },
              select: {
                id: true,
                score: true,
                teacherFeedback: true,
                feedbackTags: true,
                isCompleted: true,
                evaluatedAt: true,
              },
            },
          }
          : {}),
      },
      orderBy: { orderIndex: 'asc' as const },
    },
    customizations: {
      where: isSuperAdminOrDaerah
        ? undefined
        : allowedOrgs.length > 0
          ? { organizationId: { in: allowedOrgs } }
          : undefined,
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            type: true,
          },
        },
      },
    },
    organization: {
      select: {
        id: true,
        name: true,
        type: true,
      },
    },
    targetGeneration: {
      select: {
        id: true,
        name: true,
        code: true,
      },
    },
  };

  const validPriorityId =
    page === 1 && priorityMaterialId && materialIdSchema.safeParse(priorityMaterialId).success
      ? priorityMaterialId
      : null;

  const [total, rawItems, priorityItem] = await Promise.all([
    prisma.material.count({ where }),
    prisma.material.findMany({
      where,
      include: materialIncludeConfig,
      orderBy: [{ isMandatoryForTarget: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: limit,
    }),
    validPriorityId
      ? prisma.material.findFirst({
          where: {
            AND: [...andConditions, { id: validPriorityId }],
          },
          include: materialIncludeConfig,
        })
      : Promise.resolve(null),
  ]);

  const items =
    priorityItem && !rawItems.some((m) => m.id === priorityItem.id)
      ? [priorityItem, ...rawItems]
      : rawItems;

  // 4. Tentukan target santri untuk perhitungan progres kolektif jika studentId tidak diberikan
  let targetStudentIds: string[] = [];
  let scopeLabel = '';

  if (effectiveStudentId) {
    targetStudentIds = [effectiveStudentId];
  } else if (effectiveClassId) {
    // 4a. Wali Kelas dengan kelas binaan terpilih (tervalidasi otoritas)
    const targetClass = await prisma.class.findUnique({
      where: { id: effectiveClassId },
      select: {
        id: true,
        name: true,
        organizationId: true,
        generationId: true,
        homeroomTeacherId: true,
      },
    });

    const canViewClass =
      targetClass &&
      userProfile &&
      (isSuperAdminOrDaerah ||
        targetClass.homeroomTeacherId === userProfile.id ||
        (scopedOrgIds !== null && scopedOrgIds.includes(targetClass.organizationId)) ||
        Boolean(
          await prisma.schedule.findFirst({
            where: {
              teachers: { some: { teacherId: userProfile.id } },
              OR: [
                { classId: targetClass.id },
                { targetClasses: { some: { classId: targetClass.id } } },
              ],
            },
            select: { id: true },
          })
        ));

    if (targetClass && canViewClass) {
      scopeLabel = targetClass.name;
      const students = await prisma.user.findMany({
        where: {
          organizationId: targetClass.organizationId,
          generationId: targetClass.generationId,
          roles: { some: { role: 'SANTRI' } },
        },
        select: { id: true },
      });
      targetStudentIds = students.map((s) => s.id);
    }
  } else if (effectiveFilterOrgId) {
    // 4b. Filter spesifik organisasi (misal PJ Desa memilih salah satu kelompok)
    const targetOrg = await prisma.organization.findUnique({
      where: { id: effectiveFilterOrgId },
      select: { id: true, name: true },
    });
    scopeLabel = targetOrg?.name || 'Kelompok';
    const students = await prisma.user.findMany({
      where: {
        organizationId: effectiveFilterOrgId,
        generation: { code: genCode },
        roles: { some: { role: 'SANTRI' } },
      },
      select: { id: true },
    });
    targetStudentIds = students.map((s) => s.id);
  } else if (isParentTab) {
    scopeLabel = 'Individu';
    targetStudentIds = [];
  } else {
    // 4c. Berdasarkan cakupan wilayah & peran pengguna
    if (isPjDesa && userOrgId) {
      // PJ Desa: Seluruh santri di desa dan kelompok binaan di bawahnya
      const childOrgs = await prisma.organization.findMany({
        where: { parentId: userOrgId },
        select: { id: true },
      });
      const orgIds = [userOrgId, ...childOrgs.map((c) => c.id)];
      scopeLabel = userProfile?.organization?.name
        ? `Desa ${userProfile.organization.name}`
        : 'Tingkat Desa';

      const students = await prisma.user.findMany({
        where: {
          organizationId: { in: orgIds },
          generation: { code: genCode },
          roles: { some: { role: 'SANTRI' } },
        },
        select: { id: true },
      });
      targetStudentIds = students.map((s) => s.id);
    } else if (isSuperAdminOrDaerah) {
      // PJ Daerah / Admin Master
      scopeLabel = 'Tingkat Daerah';
      const students = await prisma.user.findMany({
        where: {
          generation: { code: genCode },
          roles: { some: { role: 'SANTRI' } },
        },
        select: { id: true },
      });
      targetStudentIds = students.map((s) => s.id);
    } else if (userOrgId && !isStudentTab) {
      // Pengajar / PJ Kelompok: Seluruh santri di kelompoknya untuk jenjang aktif
      scopeLabel = userProfile?.organization?.name
        ? `Kelompok ${userProfile.organization.name}`
        : 'Kelompok';
      const students = await prisma.user.findMany({
        where: {
          organizationId: userOrgId,
          generation: { code: genCode },
          roles: { some: { role: 'SANTRI' } },
        },
        select: { id: true },
      });
      targetStudentIds = students.map((s) => s.id);
    }
  }

  // 5. Query batch target bulanan (untuk badge & pra-centang edit) + progres kolektif
  const fetchedItemIds = items.map((m) => m.id);
  const scheduledMonthsByMaterial = new Map<string, Set<number>>();
  const activeMonthTargetByMaterial = new Map<
    string,
    {
      year: number;
      month: number;
      tierLevel: TierLevel;
      notes: string | null;
      organizationId: string | null;
    }
  >();

  if (fetchedItemIds.length > 0) {
    const yearTargets = await prisma.materialMonthlyTarget.findMany({
      where: {
        materialId: { in: fetchedItemIds },
        year: targetYear,
        isActive: true,
        OR: monthlyTargetOrgFilter,
      },
      orderBy: [{ month: 'asc' }, { orderIndex: 'asc' }],
      select: {
        materialId: true,
        year: true,
        month: true,
        tierLevel: true,
        notes: true,
        organizationId: true,
      },
    });

    for (const row of yearTargets) {
      let monthSet = scheduledMonthsByMaterial.get(row.materialId);
      if (!monthSet) {
        monthSet = new Set<number>();
        scheduledMonthsByMaterial.set(row.materialId, monthSet);
      }
      monthSet.add(row.month);

      if (row.month === targetMonth && !activeMonthTargetByMaterial.has(row.materialId)) {
        activeMonthTargetByMaterial.set(row.materialId, {
          year: row.year,
          month: row.month,
          tierLevel: row.tierLevel,
          notes: row.notes,
          organizationId: row.organizationId,
        });
      }
    }
  }

  const itemProgressMap = new Map<string, { completedCount: number; scores: number[] }>();
  const materialStudentCompletions = new Map<string, Map<string, number>>();

  if (!effectiveStudentId && targetStudentIds.length > 0) {
    const allChecklistItemIds = items.flatMap((m) => m.checklistItems.map((c: any) => c.id));
    const itemToMaterialId = new Map<string, string>();

    for (const m of items) {
      materialStudentCompletions.set(m.id, new Map());
      for (const c of m.checklistItems) {
        itemProgressMap.set(c.id, { completedCount: 0, scores: [] });
        itemToMaterialId.set(c.id, m.id);
      }
    }

    if (allChecklistItemIds.length > 0) {
      const allProgress = await prisma.materialChecklistProgress.findMany({
        where: {
          checklistItemId: { in: allChecklistItemIds },
          studentId: { in: targetStudentIds },
        },
        select: {
          checklistItemId: true,
          studentId: true,
          score: true,
          isCompleted: true,
        },
      });

      for (const p of allProgress) {
        const itemAgg = itemProgressMap.get(p.checklistItemId);
        if (itemAgg) {
          if (typeof p.score === 'number') {
            itemAgg.scores.push(p.score);
          }
          if (p.isCompleted) {
            itemAgg.completedCount++;
            const matId = itemToMaterialId.get(p.checklistItemId);
            if (matId) {
              const studentMap = materialStudentCompletions.get(matId);
              if (studentMap) {
                studentMap.set(p.studentId, (studentMap.get(p.studentId) || 0) + 1);
              }
            }
          }
        }
      }
    }
  }

  return {
    items: items.map((m) => {
      // Hitung agregasi progres capaian santri untuk materi ini
      let progressSummary: {
        totalItems: number;
        completedItems: number;
        averageScore: number;
        percentage: number;
        status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
        totalStudents?: number;
        completedStudents?: number;
        scopeLabel?: string;
        isGroupView?: boolean;
      } | null = null;

      const totalItems = m.checklistItems.length;

      if (effectiveStudentId) {
        // Mode Individu Santri
        if (totalItems === 0) {
          progressSummary = {
            totalItems: 0,
            completedItems: 0,
            averageScore: 0,
            percentage: 0,
            status: 'NOT_STARTED',
            totalStudents: 1,
            completedStudents: 0,
            scopeLabel: 'Individu',
            isGroupView: false,
          };
        } else {
          let totalScoreSum = 0;
          let completedCount = 0;

          m.checklistItems.forEach((c: any) => {
            const prog = c.studentProgress?.[0];
            if (prog) {
              if (prog.isCompleted) completedCount++;
              if (typeof prog.score === 'number') {
                totalScoreSum += prog.score;
              }
            }
          });

          // Rumus: Rata-rata nilai setiap capaian dibagi jumlah total capaian dalam materi
          const averageScore = Math.round(totalScoreSum / totalItems);

          progressSummary = {
            totalItems,
            completedItems: completedCount,
            averageScore,
            percentage: averageScore, // Sesuai kesepakatan: persentase circle line bar dari skor rata-rata
            status:
              completedCount === totalItems && totalItems > 0
                ? 'COMPLETED'
                : completedCount > 0 || totalScoreSum > 0
                  ? 'IN_PROGRESS'
                  : 'NOT_STARTED',
            totalStudents: 1,
            completedStudents: completedCount === totalItems && totalItems > 0 ? 1 : 0,
            scopeLabel: 'Individu',
            isGroupView: false,
          };
        }
      } else {
        // Mode Kolektif (Kelas Binaan, Kelompok, Desa, atau Daerah)
        const totalStudents = targetStudentIds.length;
        if (totalItems === 0 || totalStudents === 0) {
          progressSummary = {
            totalItems,
            completedItems: 0,
            averageScore: 0,
            percentage: 0,
            status: 'NOT_STARTED',
            totalStudents,
            completedStudents: 0,
            scopeLabel: scopeLabel || 'Kolektif',
            isGroupView: true,
          };
        } else {
          let totalCompletedItemsSum = 0;
          let totalScoreSum = 0;
          let totalScoresCount = 0;

          m.checklistItems.forEach((c: any) => {
            const agg = itemProgressMap.get(c.id);
            if (agg) {
              totalCompletedItemsSum += agg.completedCount;
              agg.scores.forEach((s) => {
                totalScoreSum += s;
                totalScoresCount++;
              });
            }
          });

          const totalPossibleCompletions = totalItems * totalStudents;
          const percentage = totalPossibleCompletions > 0
            ? Math.round((totalCompletedItemsSum / totalPossibleCompletions) * 100)
            : 0;

          const averageScore = totalScoresCount > 0
            ? Math.round(totalScoreSum / totalScoresCount)
            : 0;

          const studentMap = materialStudentCompletions.get(m.id);
          let completedStudentsCount = 0;
          if (studentMap) {
            studentMap.forEach((completedCount) => {
              if (completedCount >= totalItems) {
                completedStudentsCount++;
              }
            });
          }

          progressSummary = {
            totalItems,
            completedItems: totalCompletedItemsSum,
            averageScore,
            percentage,
            status:
              percentage === 100
                ? 'COMPLETED'
                : percentage > 0
                  ? 'IN_PROGRESS'
                  : 'NOT_STARTED',
            totalStudents,
            completedStudents: completedStudentsCount,
            scopeLabel: scopeLabel || 'Kolektif',
            isGroupView: true,
          };
        }
      }

      return {
        id: m.id,
        title: m.title,
        description: m.description,
        fileUrl: m.fileUrl,
        creatorTierLevel: m.creatorTierLevel,
        isMandatoryForTarget: m.isMandatoryForTarget,
        allowedUsageScope: m.allowedUsageScope,
        organizationId: m.organizationId,
        organization: m.organization
          ? { id: m.organization.id, name: m.organization.name, type: m.organization.type }
          : null,
        targetGeneration: m.targetGeneration
          ? { id: m.targetGeneration.id, name: m.targetGeneration.name, code: m.targetGeneration.code }
          : null,
        progressSummary,
        scheduledMonths: Array.from(
          scheduledMonthsByMaterial.get(m.id) || []
        ).sort((a, b) => a - b),
        monthlyTargetInfo: activeMonthTargetByMaterial.get(m.id) || null,
        checklistItems: m.checklistItems.map((c: any) => {
          const prog = c.studentProgress?.[0] || null;
          const totalStudents = targetStudentIds.length;
          const agg = itemProgressMap.get(c.id);
          const groupProgress = !effectiveStudentId && totalStudents > 0 ? {
            totalStudents,
            completedCount: agg?.completedCount || 0,
            percentage: Math.round(((agg?.completedCount || 0) / totalStudents) * 100),
            averageScore: agg && agg.scores.length > 0
              ? Math.round(agg.scores.reduce((a, b) => a + b, 0) / agg.scores.length)
              : 0,
          } : null;

          return {
            id: c.id,
            materialId: c.materialId,
            itemTitle: c.itemTitle,
            description: c.description,
            completionTierLevel: c.completionTierLevel,
            pointsWeight: c.pointsWeight,
            orderIndex: c.orderIndex,
            organizationId: c.organizationId,
            tierLevel: c.tierLevel,
            organization: c.organization
              ? { id: c.organization.id, name: c.organization.name, type: c.organization.type }
              : null,
            studentProgress: prog
              ? {
                id: prog.id,
                score: prog.score,
                teacherFeedback: prog.teacherFeedback,
                feedbackTags: prog.feedbackTags || [],
                isCompleted: Boolean(prog.isCompleted),
                evaluatedAt: prog.evaluatedAt ? prog.evaluatedAt.toISOString() : null,
              }
              : null,
            groupProgress,
          };
        }),
        customizations: m.customizations.map((cust) => ({
          id: cust.id,
          materialId: cust.materialId,
          organizationId: cust.organizationId,
          tierLevel: cust.tierLevel,
          customTitle: cust.customTitle,
          customDescription: cust.customDescription,
          customFileUrl: cust.customFileUrl,
          excludedItemIds: cust.excludedItemIds,
          itemOverrides:
            (cust.itemOverrides as Record<
              string,
              { itemTitle?: string; description?: string; pointsWeight?: number }
            >) || {},
          organization: cust.organization
            ? { id: cust.organization.id, name: cust.organization.name, type: cust.organization.type }
            : null,
        })),
      };
    }),
    currentUserContext,
    activeMonthFilter: {
      mode: monthMode,
      year: targetYear,
      month: targetMonth,
    },
    total,
    page,
    hasMore: skip + items.length < total,
  };
}

function parseJsonFormField<T>(
  raw: FormDataEntryValue | null,
  schema: z.ZodType<T, any, any>,
  fieldLabel: string
): { value: T | null; error?: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { value: null };
  }
  try {
    const parsed = JSON.parse(raw);
    const result = schema.safeParse(parsed);
    if (!result.success) {
      return { value: null, error: `${fieldLabel}: ${formatZodError(result.error)}` };
    }
    return { value: result.data };
  } catch {
    return { value: null, error: `Format ${fieldLabel} tidak valid.` };
  }
}

function assertChecklistTierAuthority(
  highestTier: TierLevel,
  completionTierLevel: CompletionTierLevel
): string | null {
  if (
    completionTierLevel === CompletionTierLevel.DAERAH_ONLY &&
    highestTier !== TierLevel.DAERAH
  ) {
    return 'Hanya Pengurus Daerah yang dapat mengunci sub-capaian ke tingkat Khusus Daerah.';
  }
  if (
    completionTierLevel === CompletionTierLevel.DESA_AND_ABOVE &&
    highestTier === TierLevel.KELOMPOK
  ) {
    return 'Hanya Pengurus Desa ke atas yang dapat mengatur otoritas Khusus Desa.';
  }
  return null;
}

function checkMaterialHierarchyAccess(params: {
  highestTier: TierLevel;
  userOrganizationId?: string | null;
  userParentOrgId?: string | null;
  scopedOrgIds: string[] | null;
  material: {
    creatorTierLevel: TierLevel;
    organizationId: string | null;
    organization?: { parentId: string | null } | null;
  };
}) {
  const access = evaluateMaterialManageAccess({
    canManage: true,
    userTierLevel: params.highestTier,
    userOrganizationId: params.userOrganizationId,
    scopedOrgIds: params.scopedOrgIds,
    materialCreatorTierLevel: params.material.creatorTierLevel,
    materialOrganizationId: params.material.organizationId,
    materialOrganizationParentId: params.material.organization?.parentId || null,
  });

  const isAllowedDesaForKelompok =
    params.highestTier !== TierLevel.KELOMPOK ||
    params.material.creatorTierLevel !== TierLevel.DESA ||
    (Boolean(params.userParentOrgId) &&
      params.material.organizationId === params.userParentOrgId);

  const canCustomizeLocal = access.canCustomizeLocal && isAllowedDesaForKelompok;

  return {
    isOwner: access.isOwner,
    canEditOriginal: access.canEditOriginal,
    canDeleteOriginal: access.canDeleteOriginal,
    canCustomizeLocal,
    canAccessAtAll: access.isOwner || canCustomizeLocal,
  };
}

async function resolveTargetOrgTierAndAccess(params: {
  highestTier: TierLevel;
  userOrgId: string | null;
  scopedOrgIds: string[] | null;
  requestedOrgId?: string | null;
}): Promise<
  | { ok: true; organizationId: string | null; tierLevel: TierLevel }
  | { ok: false; error: string }
> {
  const { highestTier, userOrgId, scopedOrgIds, requestedOrgId } = params;

  if (requestedOrgId === undefined) {
    const organizationId = resolveEffectiveMonthlyTargetOrgId(highestTier, userOrgId);
    if (highestTier !== TierLevel.DAERAH && !organizationId) {
      return {
        ok: false,
        error: 'Akun Anda belum terhubung ke unit organisasi wilayah mana pun.',
      };
    }
    return { ok: true, organizationId, tierLevel: highestTier };
  }

  if (requestedOrgId === null) {
    if (highestTier !== TierLevel.DAERAH) {
      return {
        ok: false,
        error: 'Hanya Pengurus Daerah atau Admin yang dapat menetapkan target baku tingkat Daerah.',
      };
    }
    return { ok: true, organizationId: null, tierLevel: TierLevel.DAERAH };
  }

  if (scopedOrgIds !== null && !scopedOrgIds.includes(requestedOrgId)) {
    return {
      ok: false,
      error: 'Anda tidak berwenang mengelola target organisasi di luar wilayah binaan Anda.',
    };
  }

  const org = await prisma.organization.findUnique({
    where: { id: requestedOrgId },
    select: { id: true, type: true },
  });
  if (!org) {
    return { ok: false, error: 'Unit organisasi tidak ditemukan.' };
  }

  const orgTier =
    org.type === OrganizationType.DAERAH
      ? TierLevel.DAERAH
      : org.type === OrganizationType.DESA
        ? TierLevel.DESA
        : TierLevel.KELOMPOK;

  if (orgTier === TierLevel.DAERAH && highestTier !== TierLevel.DAERAH) {
    return {
      ok: false,
      error: 'Hanya Pengurus Daerah atau Admin yang dapat mengelola target Daerah.',
    };
  }

  return {
    ok: true,
    organizationId: org.type === OrganizationType.DAERAH ? null : org.id,
    tierLevel: orgTier,
  };
}

async function validateAccessibleMaterialIds(params: {
  materialIds: string[];
  generationId: string;
  scopedOrgIds: string[] | null;
  userParentOrgId?: string | null;
}): Promise<boolean> {
  const uniqueIds = Array.from(new Set(params.materialIds));
  if (uniqueIds.length === 0) return true;

  const orgFilters: Prisma.MaterialWhereInput[] = [
    { creatorTierLevel: TierLevel.DAERAH },
    { organizationId: null },
  ];
  if (params.scopedOrgIds === null) {
    const count = await prisma.material.count({
      where: { id: { in: uniqueIds }, targetGenerationId: params.generationId },
    });
    return count === uniqueIds.length;
  }

  if (params.scopedOrgIds.length > 0) {
    orgFilters.push({ organizationId: { in: params.scopedOrgIds } });
  }
  if (params.userParentOrgId) {
    orgFilters.push({ organizationId: params.userParentOrgId });
  }

  const count = await prisma.material.count({
    where: {
      id: { in: uniqueIds },
      targetGenerationId: params.generationId,
      OR: orgFilters,
    },
  });
  return count === uniqueIds.length;
}

/**
 * Membuat Materi Kurikulum Baru (Hanya PJ/Admin)
 * Mendukung pembuatan sub-capaian awal & penetapan target bulan secara atomik.
 */
export async function createMaterial(formData: FormData) {
  try {
    const { user, userProfile, highestTier } = await assertPjOrAdmin();

    if (highestTier !== TierLevel.DAERAH && !userProfile?.organizationId) {
      return { error: 'Akun Anda belum terhubung ke unit organisasi wilayah.' };
    }

    const rawInput = {
      title: (formData.get('title') as string)?.trim(),
      description: (formData.get('description') as string)?.trim() || null,
      fileUrl: (formData.get('fileUrl') as string)?.trim() || null,
      targetGenerationCode: (formData.get('targetGenerationCode') as string)?.trim(),
      isMandatory: formData.get('isMandatory') === 'true',
    };

    const validation = createMaterialSchema.safeParse(rawInput);
    if (!validation.success) {
      return { error: formatZodError(validation.error) };
    }

    const parsedChecklist = parseJsonFormField(
      formData.get('initialChecklistItems'),
      z.array(draftChecklistItemInputSchema).max(30),
      'daftar sub-capaian'
    );
    if (parsedChecklist.error) {
      return { error: parsedChecklist.error };
    }

    const parsedMonthlyTargets = parseJsonFormField(
      formData.get('monthlyTargets'),
      z.array(monthlyTargetPairSchema).max(24),
      'target bulan kurikulum'
    );
    if (parsedMonthlyTargets.error) {
      return { error: parsedMonthlyTargets.error };
    }

    const initialItems = parsedChecklist.value || [];
    for (const item of initialItems) {
      const authError = assertChecklistTierAuthority(highestTier, item.completionTierLevel);
      if (authError) return { error: authError };
    }

    const { title, description, fileUrl, targetGenerationCode, isMandatory } = validation.data;
    const creatorTierLevel = highestTier;
    const materialOrgId =
      creatorTierLevel === TierLevel.DAERAH ? null : userProfile.organizationId || null;

    const generation = await prisma.generation.findUnique({
      where: { code: targetGenerationCode },
    });

    if (!generation) {
      return { error: 'Jenjang generasi tidak ditemukan.' };
    }

    const rawMonthlyPairs = parsedMonthlyTargets.value || [];
    const seenMonthlyKeys = new Set<string>();
    const uniqueMonthlyPairs: Array<{ year: number; month: number }> = [];
    for (const pair of rawMonthlyPairs) {
      const key = `${pair.year}-${pair.month}`;
      if (!seenMonthlyKeys.has(key)) {
        seenMonthlyKeys.add(key);
        uniqueMonthlyPairs.push(pair);
      }
    }

    const effectiveTargetOrgId = resolveEffectiveMonthlyTargetOrgId(
      highestTier,
      userProfile.organizationId
    );

    const newMaterial = await prisma.$transaction(async (tx) => {
      const created = await tx.material.create({
        data: {
          title,
          description,
          fileUrl,
          authorId: user.id,
          creatorTierLevel,
          organizationId: materialOrgId,
          targetGenerationId: generation.id,
          isMandatoryForTarget: isMandatory,
          allowedUsageScope: MaterialUsageScope.ALL_TIERS,
        },
      });

      if (initialItems.length > 0) {
        await tx.materialChecklistItem.createMany({
          data: initialItems.map((item, idx) => ({
            materialId: created.id,
            organizationId: materialOrgId,
            tierLevel: creatorTierLevel,
            itemTitle: item.itemTitle.trim(),
            description: item.description?.trim() || null,
            completionTierLevel: item.completionTierLevel,
            pointsWeight: Math.max(5, Math.min(item.pointsWeight, 100)),
            orderIndex: idx,
          })),
        });
      }

      if (uniqueMonthlyPairs.length > 0) {
        for (const pair of uniqueMonthlyPairs) {
          const existingCount = await tx.materialMonthlyTarget.count({
            where: {
              generationId: generation.id,
              year: pair.year,
              month: pair.month,
              organizationId: effectiveTargetOrgId,
            },
          });

          await tx.materialMonthlyTarget.create({
            data: {
              materialId: created.id,
              generationId: generation.id,
              year: pair.year,
              month: pair.month,
              organizationId: effectiveTargetOrgId,
              tierLevel: highestTier,
              orderIndex: existingCount,
              isActive: true,
            },
          });
        }
      }

      return created;
    });

    revalidateJadwalFormDataCache();
    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    revalidatePath('/dashboard');
    revalidatePath('/jadwal');
    return {
      success: true,
      materialId: newMaterial.id,
      targetedMonthsCount: uniqueMonthlyPairs.length,
    };
  } catch (err: any) {
    console.error('Error creating material:', err);
    return { error: err.message || 'Gagal menyimpan materi baru.' };
  }
}

/**
 * Mengubah / Mengedit Materi Kurikulum Asli (Hanya PJ Pemilik Wilayah atau Tingkat di Atasnya)
 */
export async function updateMaterial(formData: FormData) {
  try {
    const { userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();

    const rawInput = {
      materialId: formData.get('materialId') as string,
      title: (formData.get('title') as string)?.trim(),
      description: (formData.get('description') as string)?.trim() || null,
      fileUrl: (formData.get('fileUrl') as string)?.trim() || null,
      targetGenerationCode: (formData.get('targetGenerationCode') as string)?.trim() || null,
      isMandatory: formData.get('isMandatory') === 'true',
      upgradeTierLevel: (formData.get('upgradeTierLevel') as TierLevel) || null,
    };

    const validation = updateMaterialSchema.safeParse(rawInput);
    if (!validation.success) {
      return { error: formatZodError(validation.error) };
    }

    const parsedNewChecklist = parseJsonFormField(
      formData.get('newChecklistItems'),
      z.array(draftChecklistItemInputSchema).max(20),
      'sub-capaian baru'
    );
    if (parsedNewChecklist.error) {
      return { error: parsedNewChecklist.error };
    }

    const parsedMonthlySync = parseJsonFormField(
      formData.get('monthlyTargetsSync'),
      monthlyTargetsSyncSchema,
      'sinkronisasi target bulan'
    );
    if (parsedMonthlySync.error) {
      return { error: parsedMonthlySync.error };
    }

    const newChecklistItems = parsedNewChecklist.value || [];
    for (const item of newChecklistItems) {
      const authError = assertChecklistTierAuthority(highestTier, item.completionTierLevel);
      if (authError) return { error: authError };
    }

    const {
      materialId,
      title,
      description,
      fileUrl,
      targetGenerationCode,
      isMandatory,
      upgradeTierLevel,
    } = validation.data;

    const existing = await prisma.material.findUnique({
      where: { id: materialId },
      include: {
        organization: {
          select: { parentId: true },
        },
      },
    });

    if (!existing) {
      return { error: 'Materi tidak ditemukan.' };
    }

    const access = checkMaterialHierarchyAccess({
      highestTier,
      userOrganizationId: userProfile?.organizationId,
      userParentOrgId: userProfile?.organization?.parentId,
      scopedOrgIds,
      material: existing,
    });

    if (!access.canEditOriginal) {
      return {
        error:
          'Anda tidak memiliki wewenang mengubah materi baku dari wilayah atau tingkatan di atas Anda. Gunakan fitur Kustomisasi Lokal Versi Anda.',
      };
    }

    const TIER_RANK: Record<TierLevel, number> = {
      [TierLevel.DAERAH]: 3,
      [TierLevel.DESA]: 2,
      [TierLevel.KELOMPOK]: 1,
    };

    const userTierRank = TIER_RANK[highestTier] ?? 1;
    const materialTierRank = TIER_RANK[existing.creatorTierLevel] ?? 1;

    let targetGenerationId = existing.targetGenerationId;
    if (targetGenerationCode) {
      const gen = await prisma.generation.findUnique({
        where: { code: targetGenerationCode },
      });
      if (gen) targetGenerationId = gen.id;
    }

    // Logika Upgrade Tingkatan Materi (Promosi dari tingkat bawah ke tingkat di atasnya)
    let isUpgradingTier = false;
    let newCreatorTierLevel: TierLevel = existing.creatorTierLevel;
    let newOrganizationId: string | null = existing.organizationId;

    if (upgradeTierLevel && upgradeTierLevel !== existing.creatorTierLevel) {
      const targetRank = TIER_RANK[upgradeTierLevel];
      if (!targetRank || targetRank <= materialTierRank) {
        return { error: 'Tingkatan upgrade harus lebih tinggi dari tingkatan materi saat ini.' };
      }
      if (userTierRank < targetRank) {
        return {
          error: 'Anda tidak memiliki wewenang untuk meningkatkan materi ke tingkatan di atas Anda.',
        };
      }

      isUpgradingTier = true;
      newCreatorTierLevel = upgradeTierLevel;

      if (upgradeTierLevel === TierLevel.DAERAH) {
        newOrganizationId = null;
      } else if (upgradeTierLevel === TierLevel.DESA) {
        if (highestTier === TierLevel.DESA && userProfile?.organizationId) {
          newOrganizationId = userProfile.organizationId;
        } else if (existing.organizationId) {
          const currentOrg = await prisma.organization.findUnique({
            where: { id: existing.organizationId },
            select: { parentId: true, type: true },
          });
          if (currentOrg?.type === OrganizationType.DESA) {
            newOrganizationId = existing.organizationId;
          } else if (currentOrg?.parentId) {
            newOrganizationId = currentOrg.parentId;
          } else if (userProfile?.organizationId) {
            newOrganizationId = userProfile.organizationId;
          }
        }
      }
    }

    const effectiveTargetOrgId = resolveEffectiveMonthlyTargetOrgId(
      highestTier,
      userProfile?.organizationId
    );

    await prisma.$transaction(async (tx) => {
      await tx.material.update({
        where: { id: materialId },
        data: {
          title,
          description,
          fileUrl,
          isMandatoryForTarget: isMandatory,
          targetGenerationId,
          ...(isUpgradingTier
            ? {
                creatorTierLevel: newCreatorTierLevel,
                organizationId: newOrganizationId,
              }
            : {}),
        },
      });

      if (isUpgradingTier) {
        await tx.materialChecklistItem.updateMany({
          where: { materialId },
          data: {
            tierLevel: newCreatorTierLevel,
            organizationId: newCreatorTierLevel === TierLevel.DAERAH ? null : newOrganizationId,
          },
        });

        await tx.materialCustomization.deleteMany({
          where: {
            materialId,
            tierLevel: newCreatorTierLevel,
          },
        });
      }

      if (newChecklistItems.length > 0) {
        const currentItemCount = await tx.materialChecklistItem.count({
          where: { materialId },
        });
        const itemOrgId =
          newCreatorTierLevel === TierLevel.DAERAH ? null : newOrganizationId;

        await tx.materialChecklistItem.createMany({
          data: newChecklistItems.map((item, idx) => ({
            materialId,
            organizationId: itemOrgId,
            tierLevel: newCreatorTierLevel,
            itemTitle: item.itemTitle.trim(),
            description: item.description?.trim() || null,
            completionTierLevel: item.completionTierLevel,
            pointsWeight: Math.max(5, Math.min(item.pointsWeight, 100)),
            orderIndex: currentItemCount + idx,
          })),
        });
      }

      if (parsedMonthlySync.value) {
        const { year: syncYear, selectedMonths } = parsedMonthlySync.value;
        const selectedSet = new Set(selectedMonths);

        const existingOwnRows = await tx.materialMonthlyTarget.findMany({
          where: {
            materialId,
            year: syncYear,
            organizationId: effectiveTargetOrgId,
            ...(effectiveTargetOrgId === null ? { tierLevel: TierLevel.DAERAH } : {}),
          },
          select: { id: true, month: true },
        });

        const existingMonths = new Set(existingOwnRows.map((r) => r.month));
        const idsToDelete = existingOwnRows
          .filter((r) => !selectedSet.has(r.month))
          .map((r) => r.id);

        if (idsToDelete.length > 0) {
          await tx.materialMonthlyTarget.deleteMany({
            where: { id: { in: idsToDelete } },
          });
        }

        // Update generationId untuk baris milik sendiri yang tetap aktif bila jenjang materi berubah
        const keptIds = existingOwnRows
          .filter((r) => selectedSet.has(r.month))
          .map((r) => r.id);
        if (keptIds.length > 0) {
          await tx.materialMonthlyTarget.updateMany({
            where: { id: { in: keptIds } },
            data: { generationId: targetGenerationId, isActive: true },
          });
        }

        for (const mNum of Array.from(selectedSet).sort((a, b) => a - b)) {
          if (!existingMonths.has(mNum)) {
            const count = await tx.materialMonthlyTarget.count({
              where: {
                generationId: targetGenerationId,
                year: syncYear,
                month: mNum,
                organizationId: effectiveTargetOrgId,
              },
            });
            await tx.materialMonthlyTarget.create({
              data: {
                materialId,
                generationId: targetGenerationId,
                year: syncYear,
                month: mNum,
                organizationId: effectiveTargetOrgId,
                tierLevel: highestTier,
                orderIndex: count,
                isActive: true,
              },
            });
          }
        }
      }
    });

    revalidateJadwalFormDataCache();
    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    revalidatePath('/dashboard');
    revalidatePath('/jadwal');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating material:', err);
    return { error: err.message || 'Gagal memperbarui materi.' };
  }
}

/**
 * Menghapus Materi Kurikulum Master beserta seluruh relasinya (Hanya PJ Pemilik / Tingkat di Atasnya)
 */
export async function deleteMaterial(materialId: string) {
  try {
    const { userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();

    const parsedMaterialId = materialIdSchema.safeParse(materialId);
    if (!parsedMaterialId.success) {
      return { error: 'ID materi tidak valid.' };
    }

    const validatedMaterialId = parsedMaterialId.data;

    const existing = await prisma.material.findUnique({
      where: { id: validatedMaterialId },
      include: {
        organization: {
          select: { parentId: true },
        },
        _count: {
          select: {
            scheduleMaterials: true,
            rollingQueueItems: true,
          },
        },
      },
    });

    if (!existing) {
      return { error: 'Materi tidak ditemukan.' };
    }

    const access = checkMaterialHierarchyAccess({
      highestTier,
      userOrganizationId: userProfile?.organizationId,
      userParentOrgId: userProfile?.organization?.parentId,
      scopedOrgIds,
      material: existing,
    });

    if (!access.canDeleteOriginal) {
      return {
        error: 'Anda tidak memiliki hak untuk menghapus materi dari wilayah atau tingkatan lain.',
      };
    }

    if (existing._count.scheduleMaterials > 0 || existing._count.rollingQueueItems > 0) {
      return {
        error: `Materi tidak dapat dihapus karena masih tertaut pada ${existing._count.scheduleMaterials} jadwal sesi dan ${existing._count.rollingQueueItems} antrean rolling materi.`,
      };
    }

    await prisma.material.delete({
      where: { id: validatedMaterialId },
    });

    revalidateJadwalFormDataCache();
    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    revalidatePath('/dashboard');
    revalidatePath('/jadwal');
    return { success: true };
  } catch (err: any) {
    console.error('Error deleting material:', err);
    return { error: err.message || 'Gagal menghapus materi.' };
  }
}

// ==============================================================================
// KUSTOMISASI MATERI LOKAL (LAYERED VERSIONING: DESA & KELOMPOK)
// ==============================================================================

/**
 * Menyimpan / Memperbarui Kustomisasi Informasi Materi (Judul, Deskripsi, Tautan Lokal)
 * Berlaku untuk Desa atau Kelompok pengguna.
 */
export async function saveMaterialCustomization(formData: FormData) {
  try {
    const { user, userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();

    if (!userProfile?.organizationId) {
      return { error: 'Anda belum terdaftar di unit organisasi wilayah mana pun.' };
    }

    const rawInput = {
      materialId: formData.get('materialId') as string,
      customTitle: (formData.get('customTitle') as string)?.trim() || null,
      customDescription: (formData.get('customDescription') as string)?.trim() || null,
      customFileUrl: (formData.get('customFileUrl') as string)?.trim() || null,
    };

    const validation = customMaterialSchema.safeParse(rawInput);
    if (!validation.success) {
      return { error: formatZodError(validation.error) };
    }

    const { materialId, customTitle, customDescription, customFileUrl } = validation.data;

    const material = await prisma.material.findUnique({
      where: { id: materialId },
      include: {
        organization: {
          select: { parentId: true },
        },
      },
    });

    if (!material) {
      return { error: 'Materi tidak ditemukan.' };
    }

    const access = checkMaterialHierarchyAccess({
      highestTier,
      userOrganizationId: userProfile.organizationId,
      userParentOrgId: userProfile.organization?.parentId,
      scopedOrgIds,
      material,
    });

    // Jika materi milik sendiri (contoh: PJ Desa mengedit materi Desa miliknya):
    // Perbarui materi asli langsung di tabel Material!
    if (access.isOwner) {
      await prisma.material.update({
        where: { id: materialId },
        data: {
          ...(customTitle ? { title: customTitle } : {}),
          ...(customDescription !== undefined ? { description: customDescription } : {}),
          ...(customFileUrl !== undefined ? { fileUrl: customFileUrl } : {}),
        },
      });

      revalidatePath('/kurikulum');
      revalidatePath('/presensi');
      return { success: true };
    }

    if (!access.canCustomizeLocal) {
      return {
        error: 'Anda tidak memiliki wewenang menyesuaikan materi milik wilayah sejajar atau di luar naungan Anda.',
      };
    }

    // Tentukan tingkatan kustomisasi berdasarkan organisasi pengguna
    const tierLevel: TierLevel = highestTier === TierLevel.DESA ? TierLevel.DESA : TierLevel.KELOMPOK;

    const customization = await prisma.materialCustomization.upsert({
      where: {
        materialId_organizationId: {
          materialId,
          organizationId: userProfile.organizationId,
        },
      },
      create: {
        materialId,
        organizationId: userProfile.organizationId,
        tierLevel,
        customTitle,
        customDescription,
        customFileUrl,
        authorId: user.id,
      },
      update: {
        customTitle,
        customDescription,
        customFileUrl,
        authorId: user.id,
      },
    });

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    return { success: true, customization };
  } catch (err: any) {
    console.error('Error saving material customization:', err);
    return { error: err.message || 'Gagal menyimpan penyesuaian materi.' };
  }
}

/**
 * Mereset / Menghapus Seluruh Versi Lokal Materi (Judul, Deskripsi, Override, dan Capaian Tambahan Lokal)
 */
export async function deleteMaterialVersion(materialId: string) {
  try {
    const { userProfile } = await assertPjOrAdmin();

    const parsedMaterialId = materialIdSchema.safeParse(materialId);
    if (!parsedMaterialId.success) {
      return { error: 'ID materi tidak valid.' };
    }

    const validatedMaterialId = parsedMaterialId.data;

    if (!userProfile?.organizationId) {
      return { error: 'Anda belum terdaftar di unit organisasi wilayah mana pun.' };
    }

    // 1. Hapus record kustomisasi (judul, deskripsi, dan override butir)
    await prisma.materialCustomization.deleteMany({
      where: {
        materialId: validatedMaterialId,
        organizationId: userProfile.organizationId,
      },
    });

    // 2. Hapus seluruh butir sub-capaian tambahan lokal yang dibuat oleh organisasi ini untuk materi ini
    await prisma.materialChecklistItem.deleteMany({
      where: {
        materialId: validatedMaterialId,
        organizationId: userProfile.organizationId,
      },
    });

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    return { success: true };
  } catch (err: any) {
    console.error('Error deleting material version:', err);
    return { error: err.message || 'Gagal menghapus versi materi.' };
  }
}

export async function resetMaterialCustomization(materialId: string) {
  return deleteMaterialVersion(materialId);
}

/**
 * Mereset Perubahan (Override) Butir Capaian Master pada Versi Wilayah
 */
export async function resetChecklistItemOverride(materialId: string, itemId: string) {
  try {
    const { userProfile } = await assertPjOrAdmin();

    const parsedMaterialId = materialIdSchema.safeParse(materialId);
    if (!parsedMaterialId.success) {
      return { error: 'ID materi tidak valid.' };
    }

    const parsedItemId = checklistItemIdSchema.safeParse(itemId);
    if (!parsedItemId.success) {
      return { error: 'ID butir capaian tidak valid.' };
    }

    const validatedMaterialId = parsedMaterialId.data;
    const validatedItemId = parsedItemId.data;

    if (!userProfile?.organizationId) {
      return { error: 'Anda belum terdaftar di unit organisasi wilayah mana pun.' };
    }

    const existingCust = await prisma.materialCustomization.findUnique({
      where: {
        materialId_organizationId: {
          materialId: validatedMaterialId,
          organizationId: userProfile.organizationId,
        },
      },
    });

    if (existingCust && existingCust.itemOverrides) {
      const currentOverrides = { ...(existingCust.itemOverrides as Record<string, any>) };
      delete currentOverrides[validatedItemId];

      await prisma.materialCustomization.update({
        where: { id: existingCust.id },
        data: {
          itemOverrides: currentOverrides,
        },
      });
    }

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    return { success: true };
  } catch (err: any) {
    console.error('Error resetting checklist item override:', err);
    return { error: err.message || 'Gagal mereset butir capaian.' };
  }
}

/**
 * Menyimpan Perubahan (Override) Butir Capaian Master untuk Versi Wilayah
 */
export async function overrideChecklistItem(formData: FormData) {
  try {
    const { user, userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();

    if (!userProfile?.organizationId) {
      return { error: 'Anda belum terdaftar di unit organisasi wilayah mana pun.' };
    }

    const rawInput = {
      materialId: formData.get('materialId') as string,
      itemId: formData.get('itemId') as string,
      itemTitle: (formData.get('itemTitle') as string)?.trim(),
      description: (formData.get('description') as string)?.trim() || null,
      pointsWeight: parseInt((formData.get('pointsWeight') as string) || '10', 10),
      completionTierLevel:
        (formData.get('completionTierLevel') as CompletionTierLevel) || CompletionTierLevel.ANY_TIER,
    };

    const validation = overrideChecklistItemSchema.safeParse(rawInput);
    if (!validation.success) {
      return { error: formatZodError(validation.error) };
    }

    const {
      materialId,
      itemId,
      itemTitle,
      description,
      pointsWeight,
      completionTierLevel,
    } = validation.data;

    const authError = assertChecklistTierAuthority(highestTier, completionTierLevel);
    if (authError) return { error: authError };

    const targetItem = await prisma.materialChecklistItem.findUnique({
      where: { id: itemId },
      include: {
        material: {
          include: {
            organization: { select: { parentId: true } },
          },
        },
      },
    });
    if (!targetItem || targetItem.materialId !== materialId) {
      return { error: 'Butir sub-capaian tidak ditemukan pada materi ini.' };
    }

    const access = checkMaterialHierarchyAccess({
      highestTier,
      userOrganizationId: userProfile.organizationId,
      userParentOrgId: userProfile.organization?.parentId,
      scopedOrgIds,
      material: targetItem.material,
    });
    if (!access.canAccessAtAll) {
      return { error: 'Anda tidak berwenang menyesuaikan butir capaian materi wilayah ini.' };
    }

    const tierLevel: TierLevel = highestTier === TierLevel.DESA ? TierLevel.DESA : TierLevel.KELOMPOK;

    const existingCust = await prisma.materialCustomization.findUnique({
      where: {
        materialId_organizationId: {
          materialId,
          organizationId: userProfile.organizationId,
        },
      },
    });

    const currentOverrides: Record<string, any> =
      (existingCust?.itemOverrides as Record<string, any>) || {};

    currentOverrides[itemId] = {
      itemTitle,
      description,
      pointsWeight: Math.max(5, Math.min(pointsWeight, 100)),
      completionTierLevel,
    };

    await prisma.materialCustomization.upsert({
      where: {
        materialId_organizationId: {
          materialId,
          organizationId: userProfile.organizationId,
        },
      },
      create: {
        materialId,
        organizationId: userProfile.organizationId,
        tierLevel,
        authorId: user.id,
        itemOverrides: currentOverrides,
      },
      update: {
        authorId: user.id,
        itemOverrides: currentOverrides,
      },
    });

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    return { success: true };
  } catch (err: any) {
    console.error('Error overriding checklist item:', err);
    return { error: err.message || 'Gagal menyesuaikan butir capaian.' };
  }
}

// ==============================================================================
// PENGELOLAAN BUTIR SUB-CAPAIAN (MASTER & TAMBAHAN LOKAL)
// ==============================================================================

/**
 * Membuat Sub-Capaian Baru (Bisa Master Materi atau Capaian Tambahan Lokal)
 */
export async function createChecklistItem(formData: FormData) {
  try {
    const { userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();

    const rawInput = {
      materialId: formData.get('materialId') as string,
      itemTitle: (formData.get('itemTitle') as string)?.trim(),
      description: (formData.get('description') as string)?.trim() || null,
      completionTierLevel:
        (formData.get('completionTierLevel') as CompletionTierLevel) || CompletionTierLevel.ANY_TIER,
      pointsWeight: parseInt((formData.get('pointsWeight') as string) || '10', 10),
    };

    const validation = createChecklistItemSchema.safeParse(rawInput);
    if (!validation.success) {
      return { error: formatZodError(validation.error) };
    }

    const {
      materialId,
      itemTitle,
      description,
      completionTierLevel,
      pointsWeight,
    } = validation.data;

    const parentMaterial = await prisma.material.findUnique({
      where: { id: materialId },
      include: {
        organization: { select: { parentId: true } },
      },
    });

    if (!parentMaterial) {
      return { error: 'Materi tidak ditemukan.' };
    }

    const access = checkMaterialHierarchyAccess({
      highestTier,
      userOrganizationId: userProfile?.organizationId,
      userParentOrgId: userProfile?.organization?.parentId,
      scopedOrgIds,
      material: parentMaterial,
    });

    if (!access.canAccessAtAll) {
      return { error: 'Anda tidak memiliki hak menambah sub-capaian pada materi wilayah ini.' };
    }

    // Jika materi milik sendiri: item yang ditambahkan adalah butir asli materi
    const isExplicitLocal = formData.get('isLocalItem') === 'true';
    const isLocalItem = !access.isOwner && (isExplicitLocal || highestTier !== TierLevel.DAERAH);

    if (isLocalItem && !userProfile?.organizationId) {
      return { error: 'Akun Anda belum terhubung ke unit organisasi wilayah.' };
    }

    const authError = assertChecklistTierAuthority(highestTier, completionTierLevel);
    if (authError) return { error: authError };

    const count = await prisma.materialChecklistItem.count({
      where: { materialId },
    });

    const newItem = await prisma.materialChecklistItem.create({
      data: {
        materialId,
        organizationId: isLocalItem
          ? userProfile?.organizationId || null
          : parentMaterial.organizationId,
        tierLevel: isLocalItem ? highestTier : parentMaterial.creatorTierLevel,
        itemTitle,
        description,
        completionTierLevel,
        pointsWeight: Math.max(5, Math.min(pointsWeight, 100)),
        orderIndex: count,
      },
    });

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    return { success: true, item: newItem };
  } catch (err: any) {
    console.error('Error creating checklist item:', err);
    return { error: err.message || 'Gagal menambahkan sub-capaian.' };
  }
}

/**
 * Mengubah / Mengedit Sub-Capaian Materi
 * - Jika materi milik sendiri atau item lokal milik wilayah sendiri: perbarui langsung di MaterialChecklistItem.
 * - Jika materi dari tingkatan atas yang berhak disesuaikan: simpan sebagai override lokal.
 */
export async function updateChecklistItem(formData: FormData) {
  try {
    const { userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();

    const rawInput = {
      itemId: formData.get('itemId') as string,
      materialId: (formData.get('materialId') as string) || null,
      itemTitle: (formData.get('itemTitle') as string)?.trim(),
      description: (formData.get('description') as string)?.trim() || null,
      completionTierLevel:
        (formData.get('completionTierLevel') as CompletionTierLevel) || CompletionTierLevel.ANY_TIER,
      pointsWeight: parseInt((formData.get('pointsWeight') as string) || '10', 10),
    };

    const validation = updateChecklistItemSchema.safeParse(rawInput);
    if (!validation.success) {
      return { error: formatZodError(validation.error) };
    }

    const {
      itemId,
      itemTitle,
      description,
      completionTierLevel,
      pointsWeight,
    } = validation.data;

    const existingItem = await prisma.materialChecklistItem.findUnique({
      where: { id: itemId },
      include: {
        material: {
          include: {
            organization: { select: { parentId: true } },
          },
        },
      },
    });

    if (!existingItem) {
      return { error: 'Sub-capaian tidak ditemukan.' };
    }

    const access = checkMaterialHierarchyAccess({
      highestTier,
      userOrganizationId: userProfile?.organizationId,
      userParentOrgId: userProfile?.organization?.parentId,
      scopedOrgIds,
      material: existingItem.material,
    });

    const isOwnLocalItem = Boolean(
      existingItem.organizationId &&
        userProfile?.organizationId &&
        (existingItem.organizationId === userProfile.organizationId ||
          (scopedOrgIds && scopedOrgIds.includes(existingItem.organizationId)))
    );

    if (access.isOwner || isOwnLocalItem) {
      const authError = assertChecklistTierAuthority(highestTier, completionTierLevel);
      if (authError) return { error: authError };

      await prisma.materialChecklistItem.update({
        where: { id: itemId },
        data: {
          itemTitle,
          description,
          completionTierLevel,
          pointsWeight: Math.max(5, Math.min(pointsWeight, 100)),
        },
      });

      revalidatePath('/kurikulum');
      revalidatePath('/presensi');
      return { success: true };
    }

    if (!access.canCustomizeLocal) {
      return { error: 'Anda tidak memiliki hak mengubah sub-capaian wilayah lain.' };
    }

    // Jika user BUKAN pemilik materi (misal PJ Desa mengedit item materi Daerah): simpan sebagai override lokal
    return await overrideChecklistItem(formData);
  } catch (err: any) {
    console.error('Error updating checklist item:', err);
    return { error: err.message || 'Gagal memperbarui sub-capaian.' };
  }
}

/**
 * Mengubah urutan butir sub-capaian (`orderIndex`) secara atomik oleh pemilik materi.
 */
export async function reorderChecklistItems({
  materialId,
  orderedItemIds,
}: {
  materialId: string;
  orderedItemIds: string[];
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();

    const parsedMat = materialIdSchema.safeParse(materialId);
    const parsedIds = z.array(checklistItemIdSchema).min(1).safeParse(orderedItemIds);
    if (!parsedMat.success || !parsedIds.success) {
      return { success: false, error: 'Parameter pengurutan sub-capaian tidak valid.' };
    }

    const material = await prisma.material.findUnique({
      where: { id: parsedMat.data },
      include: {
        organization: { select: { parentId: true } },
        checklistItems: {
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, orderIndex: true },
        },
      },
    });

    if (!material) {
      return { success: false, error: 'Materi tidak ditemukan.' };
    }

    const access = checkMaterialHierarchyAccess({
      highestTier,
      userOrganizationId: userProfile?.organizationId,
      userParentOrgId: userProfile?.organization?.parentId,
      scopedOrgIds,
      material,
    });

    if (!access.isOwner) {
      return {
        success: false,
        error: 'Hanya pemilik materi yang dapat mengubah urutan baku sub-capaian.',
      };
    }

    const existingIds = new Set(material.checklistItems.map((i) => i.id));
    const finalOrder: string[] = [];
    for (const id of parsedIds.data) {
      if (existingIds.has(id) && !finalOrder.includes(id)) {
        finalOrder.push(id);
      }
    }
    for (const item of material.checklistItems) {
      if (!finalOrder.includes(item.id)) {
        finalOrder.push(item.id);
      }
    }

    const currentIndexMap = new Map(
      material.checklistItems.map((item) => [item.id, item.orderIndex])
    );

    await prisma.$transaction(async (tx) => {
      for (let idx = 0; idx < finalOrder.length; idx++) {
        const id = finalOrder[idx];
        if (currentIndexMap.get(id) !== idx) {
          await tx.materialChecklistItem.update({
            where: { id },
            data: { orderIndex: idx },
          });
        }
      }
    });

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    return { success: true };
  } catch (err: any) {
    console.error('Error reordering checklist items:', err);
    return { success: false, error: err.message || 'Gagal memperbarui urutan sub-capaian.' };
  }
}

/**
 * Menghapus Sub-Capaian Materi
 */
export async function deleteChecklistItem(itemId: string) {
  try {
    const { userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();

    const parsedItemId = checklistItemIdSchema.safeParse(itemId);
    if (!parsedItemId.success) {
      return { error: 'ID butir capaian tidak valid.' };
    }

    const validatedItemId = parsedItemId.data;

    const existingItem = await prisma.materialChecklistItem.findUnique({
      where: { id: validatedItemId },
      include: {
        material: {
          include: {
            organization: { select: { parentId: true } },
          },
        },
      },
    });

    if (!existingItem) {
      return { error: 'Sub-capaian tidak ditemukan.' };
    }

    const access = checkMaterialHierarchyAccess({
      highestTier,
      userOrganizationId: userProfile?.organizationId,
      userParentOrgId: userProfile?.organization?.parentId,
      scopedOrgIds,
      material: existingItem.material,
    });

    const isOwnLocalItem = Boolean(
      existingItem.organizationId &&
        userProfile?.organizationId &&
        (existingItem.organizationId === userProfile.organizationId ||
          (scopedOrgIds && scopedOrgIds.includes(existingItem.organizationId)))
    );

    if (!access.isOwner && !isOwnLocalItem) {
      return { error: 'Anda tidak memiliki hak menghapus capaian dari wilayah/tingkatan di atas Anda.' };
    }

    await prisma.materialChecklistItem.delete({
      where: { id: validatedItemId },
    });

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    return { success: true };
  } catch (err: any) {
    console.error('Error deleting checklist item:', err);
    return { error: err.message || 'Gagal menghapus sub-capaian.' };
  }
}

/**
 * Mengambil daftar anak (untuk Orang Tua) atau daftar santri di binaan (untuk Pengajar/Wali Kelas)
 * untuk keperluan selektor tinjauan progres capaian kurikulum.
 */
export async function getAvailableStudentsForReview() {
  const { authUser: user, dbUser: effectiveDbUser } = await getEffectiveAuthUser();

  if (!user || !effectiveDbUser) return { type: 'NONE' as const, students: [] };

  const userProfile = await prisma.user.findUnique({
    where: { id: effectiveDbUser.id },
    include: {
      roles: true,
      children: {
        include: {
          student: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
              generation: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!userProfile) return { type: 'NONE' as const, students: [] };

  const roleCodes = userProfile.roles.map((r) => r.role);

  // 1. Jika Orang Tua: kembalikan anak-anaknya dari student_parent_relations
  if (roleCodes.includes('ORANG_TUA') && userProfile.children.length > 0) {
    return {
      type: 'PARENT' as const,
      students: userProfile.children.map((rel) => ({
        id: rel.student.id,
        fullName: rel.student.fullName,
        avatarUrl: rel.student.avatarUrl,
        generationCode: rel.student.generation?.code || null,
        generationName: rel.student.generation?.name || 'Santri',
      })),
    };
  }

  // 2. Jika Pengajar / Wali Kelas / PJ Kelompok: ambil santri di organisasinya
  if (
    roleCodes.includes('PENGAJAR') ||
    roleCodes.includes('WALI_KELAS') ||
    roleCodes.includes('PJ_KELOMPOK')
  ) {
    if (!userProfile.organizationId) return { type: 'NONE' as const, students: [] };

    const students = await prisma.user.findMany({
      where: {
        roles: {
          some: {
            role: 'SANTRI',
          },
        },
        organizationId: userProfile.organizationId,
      },
      select: {
        id: true,
        fullName: true,
        avatarUrl: true,
        generation: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
      orderBy: { fullName: 'asc' },
      take: 50,
    });

    return {
      type: 'TEACHER' as const,
      students: students.map((s) => ({
        id: s.id,
        fullName: s.fullName,
        avatarUrl: s.avatarUrl,
        generationCode: s.generation?.code || null,
        generationName: s.generation?.name || 'Santri',
      })),
    };
  }

  return { type: 'NONE' as const, students: [] };
}

/**
 * Mengambil daftar santri dalam suatu kelas binaan tertentu
 * untuk keperluan peninjauan capaian per santri oleh Wali Kelas.
 */
export async function getStudentsByClassId(classId: string) {
  const { authUser, dbUser } = await getEffectiveAuthUser();
  if (!authUser || !dbUser) {
    return { classInfo: null, students: [] };
  }
  if (!materialIdSchema.safeParse(classId).success) {
    return { classInfo: null, students: [] };
  }

  const targetClass = await prisma.class.findUnique({
    where: { id: classId },
    select: {
      id: true,
      name: true,
      organizationId: true,
      generationId: true,
      homeroomTeacherId: true,
      generation: {
        select: {
          code: true,
          name: true,
        },
      },
    },
  });

  if (!targetClass) return { classInfo: null, students: [] };

  const userRoles = dbUser.roles.map((r) => r.role) as UserRole[];
  const scopedOrgIds = await getScopedOrganizationIds(
    userRoles,
    dbUser.organizationId || null
  );
  const canAccessClass =
    scopedOrgIds === null ||
    scopedOrgIds.includes(targetClass.organizationId) ||
    targetClass.homeroomTeacherId === dbUser.id ||
    Boolean(
      await prisma.schedule.findFirst({
        where: {
          teachers: { some: { teacherId: dbUser.id } },
          OR: [
            { classId: targetClass.id },
            { targetClasses: { some: { classId: targetClass.id } } },
          ],
        },
        select: { id: true },
      })
    );

  if (!canAccessClass) {
    return { classInfo: null, students: [] };
  }

  const students = await prisma.user.findMany({
    where: {
      organizationId: targetClass.organizationId,
      generationId: targetClass.generationId,
      roles: {
        some: {
          role: 'SANTRI',
        },
      },
    },
    select: {
      id: true,
      fullName: true,
      avatarUrl: true,
      generation: {
        select: {
          code: true,
          name: true,
        },
      },
    },
    orderBy: { fullName: 'asc' },
  });

  return {
    classInfo: {
      id: targetClass.id,
      name: targetClass.name,
      generationCode: targetClass.generation.code,
      generationName: targetClass.generation.name,
    },
    students: students.map((s) => ({
      id: s.id,
      fullName: s.fullName,
      avatarUrl: s.avatarUrl,
      generationCode: s.generation?.code || null,
      generationName: s.generation?.name || 'Santri',
    })),
  };
}

// ==============================================================================
// TARGET KURIKULUM BULANAN (MONTHLY CURRICULUM TARGETS ACTIONS)
// ==============================================================================

export interface MonthlyTargetWithMaterial {
  id: string;
  materialId: string;
  generationId: string;
  organizationId: string | null;
  tierLevel: TierLevel;
  year: number;
  month: number;
  orderIndex: number;
  notes: string | null;
  isActive: boolean;
  isLocked: boolean;
  organization?: {
    id: string;
    name: string;
    type: OrganizationType;
  } | null;
  material: {
    id: string;
    title: string;
    description: string | null;
    fileUrl: string | null;
    isMandatoryForTarget: boolean;
    creatorTierLevel: TierLevel;
    checklistItems: Array<{
      id: string;
      itemTitle: string;
      pointsWeight: number;
    }>;
    targetGeneration?: {
      id: string;
      name: string;
      code: string;
    } | null;
  };
}

/**
 * Mengambil daftar target kurikulum bulanan untuk jenjang, tahun, dan bulan tertentu.
 * Memisahkan target baku dari tingkat di atas (terkunci/read-only) dan target unit sendiri.
 */
export async function getMonthlyCurriculumTargets({
  generationId,
  year,
  month,
  organizationId,
}: {
  generationId: string;
  year: number;
  month: number;
  organizationId?: string | null;
}): Promise<{
  success: boolean;
  data: MonthlyTargetWithMaterial[];
  inheritedTargets: MonthlyTargetWithMaterial[];
  ownTargets: MonthlyTargetWithMaterial[];
  monthCounts: Record<number, number>;
  effectiveWriteOrgId: string | null;
  error?: string;
}> {
  try {
    const { authUser, dbUser } = await getEffectiveAuthUser();
    if (!authUser || !dbUser) {
      return {
        success: false,
        data: [],
        inheritedTargets: [],
        ownTargets: [],
        monthCounts: {},
        effectiveWriteOrgId: null,
        error: 'Sesi tidak valid.',
      };
    }

    const roleCodes = dbUser.roles.map((r) => r.role) as UserRole[];
    const isPjOrAdmin = roleCodes.some((r) =>
      ['PJ_KELOMPOK', 'PJ_DESA', 'PJ_DAERAH', 'ADMIN_MASTER'].includes(r)
    );
    let highestTier: TierLevel | null = null;
    if (roleCodes.includes('ADMIN_MASTER') || roleCodes.includes('PJ_DAERAH')) {
      highestTier = TierLevel.DAERAH;
    } else if (roleCodes.includes('PJ_DESA')) {
      highestTier = TierLevel.DESA;
    } else if (roleCodes.includes('PJ_KELOMPOK')) {
      highestTier = TierLevel.KELOMPOK;
    }

    const scopedOrgIds = await getScopedOrganizationIds(
      roleCodes,
      dbUser.organizationId || null
    );

    const readableOrgIds = new Set<string>();
    if (dbUser.organizationId) readableOrgIds.add(dbUser.organizationId);
    if (dbUser.organization?.parentId) readableOrgIds.add(dbUser.organization.parentId);

    if (
      organizationId &&
      materialIdSchema.safeParse(organizationId).success &&
      (scopedOrgIds === null || scopedOrgIds.includes(organizationId))
    ) {
      readableOrgIds.add(organizationId);
    }

    const effectiveWriteOrgId = highestTier
      ? resolveEffectiveMonthlyTargetOrgId(highestTier, dbUser.organizationId)
      : null;

    const orgList = Array.from(readableOrgIds);

    const orgScopeFilter = [
      { organizationId: null },
      { tierLevel: TierLevel.DAERAH },
      ...(orgList.length > 0 ? [{ organizationId: { in: orgList } }] : []),
    ];

    const [targets, yearTargetMonths] = await Promise.all([
      prisma.materialMonthlyTarget.findMany({
        where: {
          generationId,
          year,
          month,
          isActive: true,
          OR: orgScopeFilter,
        },
        orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
        include: {
          organization: {
            select: {
              id: true,
              name: true,
              type: true,
            },
          },
          material: {
            select: {
              id: true,
              title: true,
              description: true,
              fileUrl: true,
              isMandatoryForTarget: true,
              creatorTierLevel: true,
              checklistItems: {
                select: {
                  id: true,
                  itemTitle: true,
                  pointsWeight: true,
                },
                orderBy: { orderIndex: 'asc' },
              },
              targetGeneration: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                },
              },
            },
          },
        },
      }),
      prisma.materialMonthlyTarget.findMany({
        where: {
          generationId,
          year,
          isActive: true,
          OR: orgScopeFilter,
        },
        select: { month: true },
      }),
    ]);

    const monthCounts: Record<number, number> = {};
    for (const row of yearTargetMonths) {
      monthCounts[row.month] = (monthCounts[row.month] ?? 0) + 1;
    }

    const enriched: MonthlyTargetWithMaterial[] = targets.map((t) => {
      const canModify =
        isPjOrAdmin &&
        evaluateMonthlyTargetOwnership({
          userTierLevel: highestTier,
          userOrganizationId: dbUser.organizationId,
          scopedOrgIds,
          targetTierLevel: t.tierLevel,
          targetOrganizationId: t.organizationId,
        });

      return {
        ...(t as any),
        isLocked: !canModify,
      };
    });

    return {
      success: true,
      data: enriched,
      inheritedTargets: enriched.filter((t) => t.isLocked),
      ownTargets: enriched.filter((t) => !t.isLocked),
      monthCounts,
      effectiveWriteOrgId,
    };
  } catch (error: any) {
    console.error('getMonthlyCurriculumTargets error:', error);
    return {
      success: false,
      data: [],
      inheritedTargets: [],
      ownTargets: [],
      monthCounts: {},
      effectiveWriteOrgId: null,
      error: error.message,
    };
  }
}

/**
 * Menetapkan seluruh target materi bulanan milik unit sendiri sekaligus (urutan & daftar materi).
 * Target bawaan dari tingkat di atas (Daerah/Desa induk) tidak pernah tertimpa atau terhapus.
 */
export async function setMonthlyCurriculumTargets({
  generationId,
  year,
  month,
  materialIds,
  organizationId,
  notes,
}: {
  generationId: string;
  year: number;
  month: number;
  materialIds: string[];
  organizationId?: string | null;
  notes?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { highestTier, userProfile, scopedOrgIds } = await assertPjOrAdmin();

    const validation = setMonthlyTargetsSchema.safeParse({
      generationId,
      year,
      month,
      materialIds,
      organizationId,
      notes,
    });
    if (!validation.success) {
      return { success: false, error: formatZodError(validation.error) };
    }

    const scopeResolved = await resolveTargetOrgTierAndAccess({
      highestTier,
      userOrgId: userProfile?.organizationId || null,
      scopedOrgIds,
      requestedOrgId: organizationId,
    });
    if (!scopeResolved.ok) {
      return { success: false, error: scopeResolved.error };
    }

    const uniqueMaterialIds = Array.from(new Set(validation.data.materialIds));
    const canLinkMaterials = await validateAccessibleMaterialIds({
      materialIds: uniqueMaterialIds,
      generationId: validation.data.generationId,
      scopedOrgIds,
      userParentOrgId: userProfile?.organization?.parentId,
    });
    if (!canLinkMaterials) {
      return {
        success: false,
        error: 'Sebagian materi tidak ditemukan atau berada di luar wewenang wilayah Anda.',
      };
    }

    await prisma.$transaction(async (tx) => {
      await tx.materialMonthlyTarget.deleteMany({
        where: {
          generationId: validation.data.generationId,
          year: validation.data.year,
          month: validation.data.month,
          organizationId: scopeResolved.organizationId,
          ...(scopeResolved.organizationId === null
            ? { tierLevel: TierLevel.DAERAH }
            : {}),
        },
      });

      if (uniqueMaterialIds.length > 0) {
        await tx.materialMonthlyTarget.createMany({
          data: uniqueMaterialIds.map((matId, idx) => ({
            materialId: matId,
            generationId: validation.data.generationId,
            year: validation.data.year,
            month: validation.data.month,
            organizationId: scopeResolved.organizationId,
            tierLevel: scopeResolved.tierLevel,
            orderIndex: idx,
            notes: validation.data.notes || undefined,
            isActive: true,
          })),
        });
      }
    });

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    revalidatePath('/jadwal');
    return { success: true };
  } catch (error: any) {
    console.error('setMonthlyCurriculumTargets error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Menambahkan 1 materi ke dalam target kurikulum bulanan.
 */
export async function addMaterialToMonthlyTarget({
  generationId,
  year,
  month,
  materialId,
  organizationId,
}: {
  generationId: string;
  year: number;
  month: number;
  materialId: string;
  organizationId?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  return addMaterialsToMonthlyTarget({
    generationId,
    year,
    month,
    materialIds: [materialId],
    organizationId,
  });
}

/**
 * Menambahkan beberapa materi sekaligus ke dalam target kurikulum bulanan (Batch Picker).
 */
export async function addMaterialsToMonthlyTarget({
  generationId,
  year,
  month,
  materialIds,
  organizationId,
}: {
  generationId: string;
  year: number;
  month: number;
  materialIds: string[];
  organizationId?: string | null;
}): Promise<{ success: boolean; addedCount?: number; error?: string }> {
  try {
    const { highestTier, userProfile, scopedOrgIds } = await assertPjOrAdmin();

    const validation = addMultipleMonthlyTargetsSchema.safeParse({
      generationId,
      year,
      month,
      materialIds,
      organizationId,
    });
    if (!validation.success) {
      return { success: false, error: formatZodError(validation.error) };
    }

    const scopeResolved = await resolveTargetOrgTierAndAccess({
      highestTier,
      userOrgId: userProfile?.organizationId || null,
      scopedOrgIds,
      requestedOrgId: organizationId,
    });
    if (!scopeResolved.ok) {
      return { success: false, error: scopeResolved.error };
    }

    const uniqueIds = Array.from(new Set(validation.data.materialIds));
    const canLinkMaterials = await validateAccessibleMaterialIds({
      materialIds: uniqueIds,
      generationId: validation.data.generationId,
      scopedOrgIds,
      userParentOrgId: userProfile?.organization?.parentId,
    });
    if (!canLinkMaterials) {
      return {
        success: false,
        error: 'Materi tidak ditemukan atau berada di luar wewenang wilayah Anda.',
      };
    }

    let addedCount = 0;

    await prisma.$transaction(async (tx) => {
      let currentCount = await tx.materialMonthlyTarget.count({
        where: {
          generationId: validation.data.generationId,
          year: validation.data.year,
          month: validation.data.month,
          organizationId: scopeResolved.organizationId,
        },
      });

      for (const matId of uniqueIds) {
        const existingTarget = await tx.materialMonthlyTarget.findFirst({
          where: {
            materialId: matId,
            generationId: validation.data.generationId,
            year: validation.data.year,
            month: validation.data.month,
            organizationId: scopeResolved.organizationId,
          },
        });

        if (existingTarget) {
          if (!existingTarget.isActive) {
            await tx.materialMonthlyTarget.update({
              where: { id: existingTarget.id },
              data: {
                isActive: true,
                orderIndex: currentCount++,
              },
            });
            addedCount++;
          }
        } else {
          await tx.materialMonthlyTarget.create({
            data: {
              materialId: matId,
              generationId: validation.data.generationId,
              year: validation.data.year,
              month: validation.data.month,
              organizationId: scopeResolved.organizationId,
              tierLevel: scopeResolved.tierLevel,
              orderIndex: currentCount++,
              isActive: true,
            },
          });
          addedCount++;
        }
      }
    });

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    revalidatePath('/jadwal');
    return { success: true, addedCount };
  } catch (error: any) {
    console.error('addMaterialsToMonthlyTarget error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Menghapus materi dari target bulanan tertentu (hanya target milik unit sendiri / bawahan sah).
 */
export async function removeMaterialFromMonthlyTarget(
  targetId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { highestTier, userProfile, scopedOrgIds } = await assertPjOrAdmin();

    const parsedTargetId = targetIdSchema.safeParse(targetId);
    if (!parsedTargetId.success) {
      return { success: false, error: 'ID target tidak valid.' };
    }

    const existingTarget = await prisma.materialMonthlyTarget.findUnique({
      where: { id: parsedTargetId.data },
      select: {
        id: true,
        organizationId: true,
        tierLevel: true,
      },
    });

    if (!existingTarget) {
      return { success: false, error: 'Target bulanan tidak ditemukan.' };
    }

    const canDelete = evaluateMonthlyTargetOwnership({
      userTierLevel: highestTier,
      userOrganizationId: userProfile?.organizationId,
      scopedOrgIds,
      targetTierLevel: existingTarget.tierLevel,
      targetOrganizationId: existingTarget.organizationId,
    });

    if (!canDelete) {
      return {
        success: false,
        error:
          'Target kurikulum bawaan dari tingkatan di atas Anda atau wilayah lain bersifat terkunci dan tidak dapat dihapus.',
      };
    }

    await prisma.materialMonthlyTarget.delete({
      where: { id: parsedTargetId.data },
    });

    revalidatePath('/kurikulum');
    revalidatePath('/presensi');
    revalidatePath('/jadwal');
    return { success: true };
  } catch (error: any) {
    console.error('removeMaterialFromMonthlyTarget error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Mengambil materi silabus yang tersedia untuk dipilih ke dalam target bulanan,
 * beserta ringkasan bulan-bulan yang sudah menjadwalkan materi tersebut pada tahun terkait.
 */
export async function getAvailableMaterialsForMonthSelection({
  generationId,
  search,
  organizationId,
  year,
}: {
  generationId: string;
  search?: string;
  organizationId?: string | null;
  year?: number;
}): Promise<{
  success: boolean;
  data: Array<{
    id: string;
    title: string;
    description: string | null;
    isMandatoryForTarget: boolean;
    checklistCount: number;
    creatorTierLevel: TierLevel;
    scheduledMonths: number[];
  }>;
  error?: string;
}> {
  try {
    const { authUser, dbUser } = await getEffectiveAuthUser();
    if (!authUser || !dbUser) {
      return { success: false, data: [], error: 'Sesi tidak valid.' };
    }

    const wibNow = getCurrentWibMonthYear();
    const targetYear =
      typeof year === 'number' && Number.isInteger(year) && year >= 2020 && year <= 2100
        ? year
        : wibNow.year;

    const userRoles = dbUser.roles.map((r) => r.role) as UserRole[];
    const scopedOrgIds = await getScopedOrganizationIds(
      userRoles,
      dbUser.organizationId || null
    );

    const orgList = new Set<string>();
    if (dbUser.organizationId) orgList.add(dbUser.organizationId);
    if (dbUser.organization?.parentId) orgList.add(dbUser.organization.parentId);
    if (
      organizationId &&
      materialIdSchema.safeParse(organizationId).success &&
      (scopedOrgIds === null || scopedOrgIds.includes(organizationId))
    ) {
      orgList.add(organizationId);
    }

    const readableOrgArray = Array.from(orgList);
    const orgFilters: Prisma.MaterialWhereInput[] = [
      { organizationId: null },
      { creatorTierLevel: TierLevel.DAERAH },
    ];
    if (scopedOrgIds === null) {
      // Admin Master melihat semua materi jenjang terkait
    } else if (readableOrgArray.length > 0) {
      orgFilters.push({ organizationId: { in: readableOrgArray } });
    }

    const whereClause: Prisma.MaterialWhereInput = {
      targetGenerationId: generationId,
      isActive: true,
      ...(scopedOrgIds !== null ? { OR: orgFilters } : {}),
    };

    if (search && search.trim()) {
      const q = search.trim();
      whereClause.AND = [
        {
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const materials = await prisma.material.findMany({
      where: whereClause,
      select: {
        id: true,
        title: true,
        description: true,
        isMandatoryForTarget: true,
        creatorTierLevel: true,
        _count: {
          select: { checklistItems: true },
        },
        monthlyTargets: {
          where: {
            year: targetYear,
            isActive: true,
            OR: [
              { organizationId: null },
              { tierLevel: TierLevel.DAERAH },
              ...(readableOrgArray.length > 0
                ? [{ organizationId: { in: readableOrgArray } }]
                : []),
            ],
          },
          select: { month: true },
        },
      },
      orderBy: [{ isMandatoryForTarget: 'desc' }, { title: 'asc' }],
    });

    return {
      success: true,
      data: materials.map((m) => ({
        id: m.id,
        title: m.title,
        description: m.description,
        isMandatoryForTarget: m.isMandatoryForTarget,
        checklistCount: m._count.checklistItems,
        creatorTierLevel: m.creatorTierLevel,
        scheduledMonths: Array.from(
          new Set(m.monthlyTargets.map((mt) => mt.month))
        ).sort((a, b) => a - b),
      })),
    };
  } catch (error: any) {
    console.error('getAvailableMaterialsForMonthSelection error:', error);
    return { success: false, data: [], error: error.message };
  }
}

// ==============================================================================
// INSPEKSI PROGRES SANTRI (WALI KELAS & PENGAJAR) & LOADER /kurikulum/kelola
// ==============================================================================

async function resolveAuthorizedInspectStudents(params: {
  dbUser: NonNullable<Awaited<ReturnType<typeof getEffectiveAuthUser>>['dbUser']>;
  genCode: string;
  classId?: string | null;
}) {
  const { dbUser, genCode, classId } = params;
  const roleCodes = dbUser.roles.map((r) => r.role) as UserRole[];
  const isStaff =
    roleCodes.some((r) =>
      ['ADMIN_MASTER', 'PJ_DAERAH', 'PJ_DESA', 'PJ_KELOMPOK', 'PENGAJAR', 'WALI_KELAS'].includes(r)
    ) ||
    (dbUser.homeroomClasses && dbUser.homeroomClasses.length > 0) ||
    (dbUser.scheduleAssignments && dbUser.scheduleAssignments.length > 0);

  if (!isStaff) {
    throw new Error('Akses ditolak: Hanya pengajar atau pembina yang dapat meninjau progres santri.');
  }

  const scopedOrgIds = await getScopedOrganizationIds(
    roleCodes,
    dbUser.organizationId || null
  );

  if (classId && materialIdSchema.safeParse(classId).success) {
    const targetClass = await prisma.class.findUnique({
      where: { id: classId },
      select: {
        id: true,
        name: true,
        organizationId: true,
        generationId: true,
        homeroomTeacherId: true,
        organization: { select: { id: true, name: true, parentId: true } },
        generation: { select: { name: true, code: true } },
      },
    });

    if (targetClass) {
      const canAccessClass =
        scopedOrgIds === null ||
        scopedOrgIds.includes(targetClass.organizationId) ||
        targetClass.homeroomTeacherId === dbUser.id ||
        Boolean(
          await prisma.schedule.findFirst({
            where: {
              teachers: { some: { teacherId: dbUser.id } },
              OR: [
                { classId: targetClass.id },
                { targetClasses: { some: { classId: targetClass.id } } },
              ],
            },
            select: { id: true },
          })
        );

      if (!canAccessClass) {
        throw new Error('Anda tidak berwenang meninjau kelas ini.');
      }

      const students = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          organizationId: targetClass.organizationId,
          generationId: targetClass.generationId,
          roles: { some: { role: 'SANTRI' } },
        },
        select: {
          id: true,
          fullName: true,
          avatarUrl: true,
          generation: { select: { name: true } },
        },
        orderBy: { fullName: 'asc' },
      });

      const targetOrgIds = [
        targetClass.organizationId,
        targetClass.organization?.parentId,
      ].filter(Boolean) as string[];

      return {
        scopeLabel: targetClass.name,
        targetOrgIds,
        students: students.map((s) => ({
          id: s.id,
          fullName: s.fullName,
          avatarUrl: s.avatarUrl,
          generationName: s.generation?.name || targetClass.generation.name || 'Santri',
        })),
      };
    }
  }

  const orgScopeFilter: Prisma.UserWhereInput =
    scopedOrgIds === null
      ? {}
      : scopedOrgIds.length > 0
        ? { organizationId: { in: scopedOrgIds } }
        : dbUser.organizationId
          ? { organizationId: dbUser.organizationId }
          : { id: '00000000-0000-0000-0000-000000000000' };

  const students = await prisma.user.findMany({
    where: {
      status: 'ACTIVE',
      generation: { code: genCode },
      roles: { some: { role: 'SANTRI' } },
      ...orgScopeFilter,
    },
    select: {
      id: true,
      fullName: true,
      avatarUrl: true,
      generation: { select: { name: true } },
    },
    orderBy: { fullName: 'asc' },
    take: 150,
  });

  const targetOrgIds = [
    dbUser.organizationId,
    dbUser.organization?.parentId,
  ].filter(Boolean) as string[];

  return {
    scopeLabel: dbUser.organization?.name
      ? `${dbUser.organization.name}`
      : 'Seluruh Santri Binaan',
    targetOrgIds,
    students: students.map((s) => ({
      id: s.id,
      fullName: s.fullName,
      avatarUrl: s.avatarUrl,
      generationName: s.generation?.name || 'Santri',
    })),
  };
}

export interface MaterialStudentProgressRow {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  generationName: string;
  completedCount: number;
  totalItems: number;
  averageScore: number;
  completionPercentage: number;
  status: 'COMPLETED' | 'IN_PROGRESS' | 'NOT_STARTED';
  lastEvaluatedAt: string | null;
}

export async function getMaterialStudentsProgress({
  materialId,
  genCode,
  classId,
}: {
  materialId: string;
  genCode: string;
  classId?: string | null;
}): Promise<{
  success: boolean;
  materialTitle?: string;
  scopeLabel?: string;
  totalItems?: number;
  students?: MaterialStudentProgressRow[];
  error?: string;
}> {
  try {
    const { authUser, dbUser } = await getEffectiveAuthUser();
    if (!authUser || !dbUser) {
      return { success: false, error: 'Sesi tidak valid. Silakan login kembali.' };
    }
    if (!materialIdSchema.safeParse(materialId).success) {
      return { success: false, error: 'ID materi tidak valid.' };
    }

    const { scopeLabel, targetOrgIds, students } =
      await resolveAuthorizedInspectStudents({ dbUser, genCode, classId });

    const material = await prisma.material.findUnique({
      where: { id: materialId },
      select: {
        id: true,
        title: true,
        customizations: {
          where: targetOrgIds.length > 0 ? { organizationId: { in: targetOrgIds } } : { id: 'none' },
          select: { tierLevel: true, customTitle: true },
        },
        checklistItems: {
          where: {
            OR: [
              { organizationId: null },
              { tierLevel: TierLevel.DAERAH },
              ...(targetOrgIds.length > 0
                ? [
                    { organizationId: { in: targetOrgIds } },
                    { material: { organizationId: { in: targetOrgIds } } },
                  ]
                : []),
            ],
          },
          select: { id: true },
        },
      },
    });

    if (!material) {
      return { success: false, error: 'Materi tidak ditemukan.' };
    }

    const customTitle =
      material.customizations.find((c) => c.tierLevel === TierLevel.KELOMPOK && c.customTitle)
        ?.customTitle ||
      material.customizations.find((c) => c.tierLevel === TierLevel.DESA && c.customTitle)
        ?.customTitle;

    const itemIds = material.checklistItems.map((c) => c.id);
    const studentIds = students.map((s) => s.id);
    const totalItems = itemIds.length;

    const progressMap = new Map<
      string,
      { completed: number; scoreSum: number; lastDate: Date | null }
    >();

    if (itemIds.length > 0 && studentIds.length > 0) {
      const records = await prisma.materialChecklistProgress.findMany({
        where: {
          checklistItemId: { in: itemIds },
          studentId: { in: studentIds },
        },
        select: {
          studentId: true,
          isCompleted: true,
          score: true,
          evaluatedAt: true,
        },
      });

      for (const rec of records) {
        const current = progressMap.get(rec.studentId) || {
          completed: 0,
          scoreSum: 0,
          lastDate: null,
        };
        if (rec.isCompleted) current.completed += 1;
        if (typeof rec.score === 'number') current.scoreSum += rec.score;
        if (
          rec.evaluatedAt &&
          (!current.lastDate || rec.evaluatedAt > current.lastDate)
        ) {
          current.lastDate = rec.evaluatedAt;
        }
        progressMap.set(rec.studentId, current);
      }
    }

    const rows: MaterialStudentProgressRow[] = students.map((s) => {
      const agg = progressMap.get(s.id);
      const completedCount = agg?.completed || 0;
      const scoreSum = agg?.scoreSum || 0;
      const averageScore = totalItems > 0 ? Math.round(scoreSum / totalItems) : 0;
      const completionPercentage =
        totalItems > 0 ? Math.round((completedCount / totalItems) * 100) : 0;
      const status: MaterialStudentProgressRow['status'] =
        totalItems > 0 && completedCount === totalItems
          ? 'COMPLETED'
          : completedCount > 0 || scoreSum > 0
            ? 'IN_PROGRESS'
            : 'NOT_STARTED';

      return {
        id: s.id,
        fullName: s.fullName,
        avatarUrl: s.avatarUrl,
        generationName: s.generationName,
        completedCount,
        totalItems,
        averageScore,
        completionPercentage,
        status,
        lastEvaluatedAt: agg?.lastDate ? agg.lastDate.toISOString() : null,
      };
    });

    return {
      success: true,
      materialTitle: customTitle || material.title,
      scopeLabel,
      totalItems,
      students: rows,
    };
  } catch (error: any) {
    console.error('getMaterialStudentsProgress error:', error);
    return {
      success: false,
      error: error.message || 'Gagal memuat progres santri pada materi ini.',
    };
  }
}

export interface ChecklistItemStudentProgressRow {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  generationName: string;
  isCompleted: boolean;
  score: number | null;
  teacherFeedback: string | null;
  feedbackTags: string[];
  evaluatedAt: string | null;
}

export async function getChecklistItemStudentsProgress({
  materialId,
  checklistItemId,
  genCode,
  classId,
}: {
  materialId: string;
  checklistItemId: string;
  genCode: string;
  classId?: string | null;
}): Promise<{
  success: boolean;
  materialTitle?: string;
  itemTitle?: string;
  pointsWeight?: number;
  scopeLabel?: string;
  students?: ChecklistItemStudentProgressRow[];
  error?: string;
}> {
  try {
    const { authUser, dbUser } = await getEffectiveAuthUser();
    if (!authUser || !dbUser) {
      return { success: false, error: 'Sesi tidak valid. Silakan login kembali.' };
    }
    if (
      !materialIdSchema.safeParse(materialId).success ||
      !checklistItemIdSchema.safeParse(checklistItemId).success
    ) {
      return { success: false, error: 'Parameter materi atau capaian tidak valid.' };
    }

    const { scopeLabel, targetOrgIds, students } =
      await resolveAuthorizedInspectStudents({ dbUser, genCode, classId });

    const item = await prisma.materialChecklistItem.findUnique({
      where: { id: checklistItemId },
      select: {
        id: true,
        materialId: true,
        itemTitle: true,
        pointsWeight: true,
        material: {
          select: {
            id: true,
            title: true,
            customizations: {
              where:
                targetOrgIds.length > 0
                  ? { organizationId: { in: targetOrgIds } }
                  : { id: 'none' },
              select: { tierLevel: true, customTitle: true, itemOverrides: true },
            },
          },
        },
      },
    });

    if (!item || item.materialId !== materialId) {
      return { success: false, error: 'Sub-capaian tidak ditemukan pada materi tersebut.' };
    }

    const kelompokCust = item.material.customizations.find(
      (c) => c.tierLevel === TierLevel.KELOMPOK
    );
    const desaCust = item.material.customizations.find(
      (c) => c.tierLevel === TierLevel.DESA
    );
    const activeMatTitle =
      kelompokCust?.customTitle || desaCust?.customTitle || item.material.title;

    const kOverride = (kelompokCust?.itemOverrides as Record<string, any> | null)?.[item.id];
    const dOverride = (desaCust?.itemOverrides as Record<string, any> | null)?.[item.id];
    const activeItemTitle = kOverride?.itemTitle || dOverride?.itemTitle || item.itemTitle;
    const activePointsWeight =
      kOverride?.pointsWeight ?? dOverride?.pointsWeight ?? item.pointsWeight;

    const studentIds = students.map((s) => s.id);
    const progressByStudent = new Map<
      string,
      {
        isCompleted: boolean;
        score: number | null;
        teacherFeedback: string | null;
        feedbackTags: string[];
        evaluatedAt: Date | null;
      }
    >();

    if (studentIds.length > 0) {
      const records = await prisma.materialChecklistProgress.findMany({
        where: {
          checklistItemId,
          studentId: { in: studentIds },
        },
        select: {
          studentId: true,
          isCompleted: true,
          score: true,
          teacherFeedback: true,
          feedbackTags: true,
          evaluatedAt: true,
        },
      });
      for (const r of records) {
        progressByStudent.set(r.studentId, r);
      }
    }

    const rows: ChecklistItemStudentProgressRow[] = students.map((s) => {
      const p = progressByStudent.get(s.id);
      return {
        id: s.id,
        fullName: s.fullName,
        avatarUrl: s.avatarUrl,
        generationName: s.generationName,
        isCompleted: Boolean(p?.isCompleted),
        score: typeof p?.score === 'number' ? p.score : null,
        teacherFeedback: p?.teacherFeedback || null,
        feedbackTags: p?.feedbackTags || [],
        evaluatedAt: p?.evaluatedAt ? p.evaluatedAt.toISOString() : null,
      };
    });

    return {
      success: true,
      materialTitle: activeMatTitle,
      itemTitle: activeItemTitle,
      pointsWeight: activePointsWeight,
      scopeLabel,
      students: rows,
    };
  } catch (error: any) {
    console.error('getChecklistItemStudentsProgress error:', error);
    return {
      success: false,
      error: error.message || 'Gagal memuat progres santri pada capaian ini.',
    };
  }
}

export interface WorkspaceChecklistItem {
  id: string;
  itemTitle: string;
  description: string | null;
  completionTierLevel: CompletionTierLevel;
  pointsWeight: number;
  orderIndex: number;
  organizationId: string | null;
  tierLevel: TierLevel | null;
  isOverridden: boolean;
  isNewLocal: boolean;
  originalItemTitle: string;
  originalDescription: string | null;
  originalPointsWeight: number;
  originalCompletionTierLevel: CompletionTierLevel;
}

export interface WorkspaceMaterialItem {
  id: string;
  title: string;
  description: string | null;
  fileUrl: string | null;
  creatorTierLevel: TierLevel;
  isMandatoryForTarget: boolean;
  organizationId: string | null;
  organization: { id: string; name: string; type: OrganizationType } | null;
  targetGeneration: { id: string; code: string; name: string };
  isOwner: boolean;
  canCustomizeLocal: boolean;
  scheduledMonths: number[];
  scheduledPeriods: Array<{ year: number; month: number }>;
  checklistCount: number;
  checklistLoaded: boolean;
  checklistItems: WorkspaceChecklistItem[];
}

function buildWorkspaceReadableOrgs(
  userOrgId: string | null | undefined,
  parentOrgId: string | null | undefined,
  scopedOrgIds: readonly string[] | null
): string[] {
  const readableOrgs: string[] = [];
  if (userOrgId) readableOrgs.push(userOrgId);
  if (parentOrgId && !readableOrgs.includes(parentOrgId)) {
    readableOrgs.push(parentOrgId);
  }
  if (Array.isArray(scopedOrgIds)) {
    for (const id of scopedOrgIds) {
      if (!readableOrgs.includes(id)) readableOrgs.push(id);
    }
  }
  return readableOrgs;
}

function isWorkspaceChecklistItemVisible(params: {
  isOwner: boolean;
  materialOrganizationId: string | null;
  materialCreatorTierLevel: TierLevel;
  userOrganizationId: string | null | undefined;
  item: {
    organizationId: string | null;
    tierLevel: TierLevel | null;
  };
}): boolean {
  const {
    isOwner,
    materialOrganizationId,
    materialCreatorTierLevel,
    userOrganizationId,
    item,
  } = params;
  if (isOwner) {
    return (
      !item.organizationId ||
      item.organizationId === materialOrganizationId ||
      item.tierLevel === materialCreatorTierLevel
    );
  }
  const isMaster =
    !item.organizationId ||
    item.organizationId === materialOrganizationId ||
    item.tierLevel === materialCreatorTierLevel;
  const isOwnLocal = Boolean(
    userOrganizationId && item.organizationId === userOrganizationId
  );
  return isMaster || isOwnLocal;
}

function mapWorkspaceChecklistItems(params: {
  isOwner: boolean;
  materialOrganizationId: string | null;
  materialCreatorTierLevel: TierLevel;
  userOrganizationId: string | null | undefined;
  overrides: Record<string, any>;
  rawItems: Array<{
    id: string;
    itemTitle: string;
    description: string | null;
    completionTierLevel: CompletionTierLevel;
    pointsWeight: number;
    orderIndex: number;
    organizationId: string | null;
    tierLevel: TierLevel | null;
  }>;
}): WorkspaceChecklistItem[] {
  const {
    isOwner,
    materialOrganizationId,
    materialCreatorTierLevel,
    userOrganizationId,
    overrides,
    rawItems,
  } = params;

  return rawItems
    .filter((item) =>
      isWorkspaceChecklistItemVisible({
        isOwner,
        materialOrganizationId,
        materialCreatorTierLevel,
        userOrganizationId,
        item,
      })
    )
    .map((item) => {
      const isOwnLocal = Boolean(
        !isOwner &&
          userOrganizationId &&
          item.organizationId === userOrganizationId
      );
      const ov = !isOwner && !isOwnLocal ? overrides[item.id] : undefined;

      return {
        id: item.id,
        itemTitle: ov?.itemTitle || item.itemTitle,
        description:
          ov?.description !== undefined ? ov.description : item.description,
        completionTierLevel: (ov?.completionTierLevel ||
          item.completionTierLevel) as CompletionTierLevel,
        pointsWeight: ov?.pointsWeight ?? item.pointsWeight,
        orderIndex: item.orderIndex,
        organizationId: item.organizationId,
        tierLevel: item.tierLevel,
        isOverridden: Boolean(ov),
        isNewLocal: isOwnLocal,
        originalItemTitle: item.itemTitle,
        originalDescription: item.description,
        originalPointsWeight: item.pointsWeight,
        originalCompletionTierLevel: item.completionTierLevel,
      };
    });
}

export async function getWorkspaceMaterialChecklist(materialId: string): Promise<{
  success: boolean;
  data: WorkspaceChecklistItem[];
  error?: string;
}> {
  try {
    const parsedId = materialIdSchema.safeParse(materialId);
    if (!parsedId.success) {
      return { success: false, data: [], error: 'ID materi tidak valid.' };
    }

    const { userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();
    const readableOrgs = buildWorkspaceReadableOrgs(
      userProfile.organizationId,
      userProfile.organization?.parentId,
      scopedOrgIds
    );

    const material = await prisma.material.findUnique({
      where: { id: parsedId.data },
      include: {
        organization: { select: { id: true, name: true, type: true, parentId: true } },
        checklistItems: {
          where:
            scopedOrgIds === null
              ? undefined
              : {
                  OR: [
                    { organizationId: null },
                    { tierLevel: TierLevel.DAERAH },
                    ...(readableOrgs.length > 0
                      ? [
                          { organizationId: { in: readableOrgs } },
                          { material: { organizationId: { in: readableOrgs } } },
                        ]
                      : []),
                  ],
                },
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
        },
        customizations: {
          where:
            scopedOrgIds === null
              ? undefined
              : userProfile.organizationId
                ? { organizationId: { in: readableOrgs } }
                : { id: 'none' },
          select: {
            organizationId: true,
            itemOverrides: true,
          },
        },
      },
    });

    if (!material) {
      return { success: false, data: [], error: 'Materi tidak ditemukan.' };
    }

    const access = checkMaterialHierarchyAccess({
      highestTier,
      userOrganizationId: userProfile.organizationId,
      userParentOrgId: userProfile.organization?.parentId,
      scopedOrgIds,
      material,
    });

    if (!access.canAccessAtAll) {
      return {
        success: false,
        data: [],
        error: 'Anda tidak berwenang mengakses sub-capaian materi ini.',
      };
    }

    const userCust = material.customizations.find(
      (c) => c.organizationId === userProfile.organizationId
    );
    const overrides = (userCust?.itemOverrides as Record<string, any> | null) || {};

    return {
      success: true,
      data: mapWorkspaceChecklistItems({
        isOwner: access.isOwner,
        materialOrganizationId: material.organizationId,
        materialCreatorTierLevel: material.creatorTierLevel,
        userOrganizationId: userProfile.organizationId,
        overrides,
        rawItems: material.checklistItems,
      }),
    };
  } catch (error: any) {
    console.error('getWorkspaceMaterialChecklist error:', error);
    return {
      success: false,
      data: [],
      error: error.message || 'Gagal memuat daftar sub-capaian materi.',
    };
  }
}

export async function getManageableMaterialsForWorkspace(params?: {
  year?: number;
  activeMaterialId?: string | null;
}): Promise<{
  success: boolean;
  data: WorkspaceMaterialItem[];
  error?: string;
}> {
  try {
    const { userProfile, highestTier, scopedOrgIds } = await assertPjOrAdmin();
    const wibNow = getCurrentWibMonthYear();
    const targetYear =
      params?.year && Number.isInteger(params.year) ? params.year : wibNow.year;
    const validActiveMaterialId =
      params?.activeMaterialId && materialIdSchema.safeParse(params.activeMaterialId).success
        ? params.activeMaterialId
        : null;

    const readableOrgs = buildWorkspaceReadableOrgs(
      userProfile.organizationId,
      userProfile.organization?.parentId,
      scopedOrgIds
    );

    const materialWhere: Prisma.MaterialWhereInput =
      scopedOrgIds === null
        ? { isActive: true }
        : {
            isActive: true,
            OR: [
              { creatorTierLevel: TierLevel.DAERAH },
              { organizationId: null },
              ...(readableOrgs.length > 0
                ? [{ organizationId: { in: readableOrgs } }]
                : []),
            ],
          };

    const checklistScopeWhere: Prisma.MaterialChecklistItemWhereInput | undefined =
      scopedOrgIds === null
        ? undefined
        : {
            OR: [
              { organizationId: null },
              { tierLevel: TierLevel.DAERAH },
              ...(readableOrgs.length > 0
                ? [
                    { organizationId: { in: readableOrgs } },
                    { material: { organizationId: { in: readableOrgs } } },
                  ]
                : []),
            ],
          };

    const [materials, checklistMetaRows, activeChecklistDetail] = await Promise.all([
      prisma.material.findMany({
        where: materialWhere,
        include: {
          targetGeneration: {
            select: { id: true, code: true, name: true },
          },
          organization: {
            select: { id: true, name: true, type: true, parentId: true },
          },
          monthlyTargets: {
            where: {
              isActive: true,
              OR: [
                { organizationId: null },
                { tierLevel: TierLevel.DAERAH },
                ...(readableOrgs.length > 0
                  ? [{ organizationId: { in: readableOrgs } }]
                  : []),
              ],
            },
            select: { year: true, month: true },
          },
        },
        orderBy: [{ isMandatoryForTarget: 'desc' }, { title: 'asc' }],
      }),
      prisma.materialChecklistItem.findMany({
        where: checklistScopeWhere,
        select: {
          materialId: true,
          organizationId: true,
          tierLevel: true,
        },
      }),
      validActiveMaterialId
        ? prisma.material.findUnique({
            where: { id: validActiveMaterialId },
            select: {
              id: true,
              organizationId: true,
              creatorTierLevel: true,
              checklistItems: {
                where: checklistScopeWhere,
                orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
              },
              customizations: {
                where:
                  scopedOrgIds === null
                    ? undefined
                    : userProfile.organizationId
                      ? { organizationId: { in: readableOrgs } }
                      : { id: 'none' },
                select: {
                  organizationId: true,
                  itemOverrides: true,
                },
              },
            },
          })
        : Promise.resolve(null),
    ]);

    const checklistMetaByMaterial = new Map<
      string,
      Array<{ organizationId: string | null; tierLevel: TierLevel | null }>
    >();
    for (const row of checklistMetaRows) {
      const bucket = checklistMetaByMaterial.get(row.materialId);
      if (bucket) {
        bucket.push(row);
      } else {
        checklistMetaByMaterial.set(row.materialId, [row]);
      }
    }

    const formatted: WorkspaceMaterialItem[] = materials.map((m) => {
      const access = checkMaterialHierarchyAccess({
        highestTier,
        userOrganizationId: userProfile.organizationId,
        userParentOrgId: userProfile.organization?.parentId,
        scopedOrgIds,
        material: m,
      });

      const metaItems = checklistMetaByMaterial.get(m.id) || [];
      const checklistCount = metaItems.filter((item) =>
        isWorkspaceChecklistItemVisible({
          isOwner: access.isOwner,
          materialOrganizationId: m.organizationId,
          materialCreatorTierLevel: m.creatorTierLevel,
          userOrganizationId: userProfile.organizationId,
          item,
        })
      ).length;

      let checklistLoaded = false;
      let mappedChecklist: WorkspaceChecklistItem[] = [];

      if (activeChecklistDetail && activeChecklistDetail.id === m.id) {
        const userCust = activeChecklistDetail.customizations.find(
          (c) => c.organizationId === userProfile.organizationId
        );
        const overrides = (userCust?.itemOverrides as Record<string, any> | null) || {};
        mappedChecklist = mapWorkspaceChecklistItems({
          isOwner: access.isOwner,
          materialOrganizationId: m.organizationId,
          materialCreatorTierLevel: m.creatorTierLevel,
          userOrganizationId: userProfile.organizationId,
          overrides,
          rawItems: activeChecklistDetail.checklistItems,
        });
        checklistLoaded = true;
      }

      const periodMap = new Map<string, { year: number; month: number }>();
      for (const mt of m.monthlyTargets) {
        const key = `${mt.year}-${mt.month}`;
        if (!periodMap.has(key)) {
          periodMap.set(key, { year: mt.year, month: mt.month });
        }
      }
      const scheduledPeriods = Array.from(periodMap.values()).sort(
        (a, b) => a.year - b.year || a.month - b.month
      );

      return {
        id: m.id,
        title: m.title,
        description: m.description,
        fileUrl: m.fileUrl,
        creatorTierLevel: m.creatorTierLevel,
        isMandatoryForTarget: m.isMandatoryForTarget,
        organizationId: m.organizationId,
        organization: m.organization
          ? {
              id: m.organization.id,
              name: m.organization.name,
              type: m.organization.type,
            }
          : null,
        targetGeneration: m.targetGeneration,
        isOwner: access.isOwner,
        canCustomizeLocal: access.canCustomizeLocal,
        scheduledMonths: Array.from(
          new Set(
            m.monthlyTargets
              .filter((mt) => mt.year === targetYear)
              .map((mt) => mt.month)
          )
        ).sort((a, b) => a - b),
        scheduledPeriods,
        checklistCount,
        checklistLoaded,
        checklistItems: mappedChecklist,
      };
    });

    return { success: true, data: formatted };
  } catch (error: any) {
    console.error('getManageableMaterialsForWorkspace error:', error);
    return {
      success: false,
      data: [],
      error: error.message || 'Gagal memuat daftar materi pengelolaan kurikulum.',
    };
  }
}



