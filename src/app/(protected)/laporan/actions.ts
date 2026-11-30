'use server';

import { z } from 'zod';
import prisma from '@/lib/prisma';
import { AttendanceStatus, AttendanceMethod } from '@prisma/client';
import { formatZodError } from '@/lib/security-utils';
import {
  resolveCallerAnalyticsContext,
  buildStaffStudentScopeFilter,
  assertAuthorizedStudents,
} from '@/lib/analytics-scope-server';
import {
  getJakartaPeriodRange,
  getJakartaDateParts,
  getJakartaDateKey,
  formatJakartaDate,
  formatJakartaTime,
  getJakartaMinutesOfDay,
  getMaterialBaseKey,
  countEquivalentPresent,
  calculateCharacterScoresWithPenalty,
  doesScheduleApplyToStudent,
  isAssignmentForStudent,
} from '@/lib/analytics-ssot';
import { classifyCurriculumCategory } from '@/lib/curriculumClassification';
import { getBaseDisplayName } from '@/lib/student-name';

const studentIdSchema = z.string().uuid('ID santri tidak valid.');
const reportPeriodSchema = z.string().max(50).default('THIS_MONTH');
import {
  ChildDevelopmentReport,
  ChildSelectorItem,
  StudentProfile,
  AttendanceAnalytics,
  AttendanceHeatmapDay,
  AttendanceHeatmapSession,
  AbsenceRecordItem,
  CurriculumMasteryAnalytics,
  CurriculumCategoryMastery,
  ScheduledMaterialOccurrence,
  ScheduledMaterialChecklistItem,
  ScheduledMaterialProgressItem,
  RecentMilestoneItem,
  NeedsAttentionItem,
  UnfinishedChecklistItem,
  UnfinishedMonthlyBacklogItem,
  CharacterAnalytics,
  CharacterTrendPoint,
  FeedbackTagCount,
  TeacherNoteFeedItem,
  AssignmentAnalytics,
  GamificationSummary,
} from './types';

function categorizeMaterial(material: {
  title: string;
  description?: string | null;
  checklistItems?: Array<{ itemTitle: string; description?: string | null }>;
}): string {
  const firstItem = material.checklistItems?.[0];
  return classifyCurriculumCategory(
    firstItem?.itemTitle || material.title,
    material.title,
    firstItem?.description || '',
    material.description || ''
  );
}

/**
 * Helper batch lookup kelas untuk mencegah N+1 `prisma.class.findFirst`
 */
async function buildClassNameByOrgGenMap(
  pairs: Array<{ organizationId?: string | null; generationId?: string | null }>
): Promise<Map<string, string>> {
  const orgIds = Array.from(new Set(pairs.map((p) => p.organizationId).filter(Boolean))) as string[];
  const genIds = Array.from(new Set(pairs.map((p) => p.generationId).filter(Boolean))) as string[];
  if (orgIds.length === 0 || genIds.length === 0) {
    return new Map();
  }
  const classes = await prisma.class.findMany({
    where: {
      organizationId: { in: orgIds },
      generationId: { in: genIds },
    },
    select: { name: true, organizationId: true, generationId: true },
  });
  const map = new Map<string, string>();
  classes.forEach((c) => {
    map.set(`${c.organizationId}:${c.generationId}`, c.name);
  });
  return map;
}

/**
 * Mengambil daftar santri yang dapat diakses oleh user aktif (Terproteksi RBAC & Zero N+1)
 */
export async function getAccessibleStudents(
  currentUserId: string,
  preferredRole?: 'ORANG_TUA' | 'PENGAJAR' | 'SANTRI' | 'ADMIN'
): Promise<{
  students: ChildSelectorItem[];
  defaultStudentId: string | null;
  userRoleCategory: 'ORANG_TUA' | 'PENGAJAR' | 'SANTRI' | 'ADMIN';
  availableRoles: Array<{
    id: 'ORANG_TUA' | 'PENGAJAR' | 'SANTRI' | 'ADMIN';
    label: string;
    description: string;
  }>;
}> {
  const parsedId = studentIdSchema.safeParse(currentUserId);
  if (!parsedId.success) {
    throw new Error(formatZodError(parsedId.error));
  }

  const ctx = await resolveCallerAnalyticsContext(parsedId.data);

  const availableRoles: Array<{
    id: 'ORANG_TUA' | 'PENGAJAR' | 'SANTRI' | 'ADMIN';
    label: string;
    description: string;
  }> = [];

  if (ctx.isStudent) {
    availableRoles.push({
      id: 'SANTRI',
      label: 'Santri (Rapor Saya)',
      description: 'Melihat perkembangan dan capaian belajar pribadi',
    });
  }
  if (ctx.isParent && ctx.childStudentIds.size > 0) {
    availableRoles.push({
      id: 'ORANG_TUA',
      label: 'Orang Tua (Rapor Anak)',
      description: 'Melihat rapor perkembangan ananda',
    });
  }
  if (ctx.isTeacher && (ctx.teacherClasses.length > 0 || Boolean(ctx.user.organizationId))) {
    availableRoles.push({
      id: 'PENGAJAR',
      label: 'Wali Kelas / Pengajar',
      description: 'Melihat rapor santri di kelas binaan',
    });
  }
  if (ctx.isManager && (ctx.isAdminMaster || (ctx.scopedOrgIds && ctx.scopedOrgIds.length > 0))) {
    availableRoles.push({
      id: 'ADMIN',
      label: 'Pengurus / Admin',
      description: 'Melihat rekap rapor santri di wilayah binaan',
    });
  }

  // Tentukan role yang aktif: gunakan preferredRole jika valid
  let effectiveRole: 'ORANG_TUA' | 'PENGAJAR' | 'SANTRI' | 'ADMIN';
  if (preferredRole && availableRoles.some((r) => r.id === preferredRole)) {
    effectiveRole = preferredRole;
  } else if (ctx.isStudent && !ctx.isParent && !ctx.isTeacher && !ctx.isManager) {
    effectiveRole = 'SANTRI';
  } else if (availableRoles.length > 0) {
    effectiveRole = availableRoles[0].id;
  } else if (ctx.isStudent) {
    effectiveRole = 'SANTRI';
  } else {
    effectiveRole = 'ORANG_TUA';
  }

  let resultStudents: ChildSelectorItem[] = [];
  const userRoleCategory: 'ORANG_TUA' | 'PENGAJAR' | 'SANTRI' | 'ADMIN' = effectiveRole;

  if (effectiveRole === 'SANTRI') {
    const classMap = await buildClassNameByOrgGenMap([
      { organizationId: ctx.user.organizationId, generationId: ctx.user.generationId },
    ]);
    const clsName =
      ctx.user.organizationId && ctx.user.generationId
        ? classMap.get(`${ctx.user.organizationId}:${ctx.user.generationId}`) || null
        : null;
    resultStudents.push({
      id: ctx.user.id,
      fullName: ctx.user.fullName,
      nickname: ctx.user.nickname,
      avatarUrl: ctx.user.avatarUrl,
      generationName: ctx.user.generationName || 'Santri',
      className: clsName,
    });
  } else if (effectiveRole === 'ORANG_TUA' && ctx.childStudentIds.size > 0) {
    const childrenUsers = await prisma.user.findMany({
      where: { id: { in: Array.from(ctx.childStudentIds) } },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        avatarUrl: true,
        organizationId: true,
        generationId: true,
        generation: { select: { name: true } },
      },
      orderBy: { fullName: 'asc' },
    });
    const classMap = await buildClassNameByOrgGenMap(childrenUsers);
    resultStudents = childrenUsers.map((s) => ({
      id: s.id,
      fullName: s.fullName,
      nickname: s.nickname,
      avatarUrl: s.avatarUrl,
      generationName: s.generation?.name || 'Santri',
      className:
        s.organizationId && s.generationId
          ? classMap.get(`${s.organizationId}:${s.generationId}`) || null
          : null,
    }));
  } else if (effectiveRole === 'PENGAJAR') {
    const teacherScope = buildStaffStudentScopeFilter(ctx, 'TEACHER_ONLY');
    if (!('empty' in teacherScope)) {
      const students = await prisma.user.findMany({
        where: {
          roles: { some: { role: 'SANTRI' } },
          status: 'ACTIVE',
          ...('where' in teacherScope ? teacherScope.where : {}),
        },
        select: {
          id: true,
          fullName: true,
          nickname: true,
          avatarUrl: true,
          organizationId: true,
          generationId: true,
          generation: { select: { name: true } },
        },
        orderBy: { fullName: 'asc' },
        take: 250,
      });

      const classMap = await buildClassNameByOrgGenMap(students);
      resultStudents = students.map((s) => {
        const directTeacherClass = ctx.teacherClasses.find(
          (c) => c.organizationId === s.organizationId && c.generationId === s.generationId
        );
        const batchClassName =
          s.organizationId && s.generationId
            ? classMap.get(`${s.organizationId}:${s.generationId}`) || null
            : null;
        return {
          id: s.id,
          fullName: s.fullName,
          nickname: s.nickname,
          avatarUrl: s.avatarUrl,
          generationName: s.generation?.name || 'Santri',
          className: directTeacherClass?.name || batchClassName,
        };
      });
    }
  } else if (effectiveRole === 'ADMIN') {
    const adminScope = buildStaffStudentScopeFilter(ctx, 'FULL_STAFF');
    if (!('empty' in adminScope)) {
      const students = await prisma.user.findMany({
        where: {
          roles: { some: { role: 'SANTRI' } },
          status: 'ACTIVE',
          ...('where' in adminScope ? adminScope.where : {}),
        },
        select: {
          id: true,
          fullName: true,
          nickname: true,
          avatarUrl: true,
          organizationId: true,
          generationId: true,
          generation: { select: { name: true } },
        },
        orderBy: { fullName: 'asc' },
        take: 250,
      });

      const classMap = await buildClassNameByOrgGenMap(students);
      resultStudents = students.map((s) => ({
        id: s.id,
        fullName: s.fullName,
        nickname: s.nickname,
        avatarUrl: s.avatarUrl,
        generationName: s.generation?.name || 'Santri',
        className:
          s.organizationId && s.generationId
            ? classMap.get(`${s.organizationId}:${s.generationId}`) || null
            : null,
      }));
    }
  }

  return {
    students: resultStudents,
    defaultStudentId: resultStudents[0]?.id || null,
    userRoleCategory,
    availableRoles,
  };
}

/**
 * Mengambil laporan perkembangan anak lengkap (Terproteksi IDOR & Menggunakan SSOT WIB)
 */
export async function getChildDevelopmentReport(
  studentId: string,
  period: string = 'THIS_MONTH'
): Promise<ChildDevelopmentReport> {
  const parsedStudentId = studentIdSchema.safeParse(studentId);
  if (!parsedStudentId.success) {
    throw new Error('ID santri tidak valid.');
  }

  const ctx = await resolveCallerAnalyticsContext();
  await assertAuthorizedStudents(ctx, [parsedStudentId.data], { allowSelfAndChildren: true });

  const parsedPeriod = reportPeriodSchema.safeParse(period);
  const validatedPeriod = parsedPeriod.success ? parsedPeriod.data : 'THIS_MONTH';

  const { startDate, endDate, jakartaNow } = getJakartaPeriodRange(validatedPeriod, {
    allMode: 'UNBOUNDED_FOR_ALL',
  });

  // 1. Ambil data profil santri
  const student = await prisma.user.findUnique({
    where: { id: parsedStudentId.data },
    include: {
      organization: {
        include: {
          parent: {
            include: { parent: true },
          },
        },
      },
      generation: true,
      gamification: true,
      badges: {
        include: { badge: true },
        orderBy: { unlockedAt: 'desc' },
      },
    },
  });

  if (!student) {
    throw new Error('Data santri tidak ditemukan.');
  }

  // 2. Ambil data kelas & wali kelas
  const studentClass = await prisma.class.findFirst({
    where: {
      organizationId: student.organizationId || undefined,
      generationId: student.generationId || undefined,
    },
    include: {
      homeroomTeacher: true,
    },
  });

  const studentProfile: StudentProfile = {
    id: student.id,
    fullName: student.fullName,
    nickname: student.nickname,
    avatarUrl: student.avatarUrl,
    gender: student.gender,
    organizationName: student.organization?.name || 'Lembaga Pengajian',
    generationName: student.generation?.name || 'Caberawit',
    generationColor: student.generation?.color || '#0d9488',
    className: studentClass?.name || null,
    homeroomTeacher: studentClass?.homeroomTeacher
      ? {
        id: studentClass.homeroomTeacher.id,
        fullName: studentClass.homeroomTeacher.fullName,
        nickname: studentClass.homeroomTeacher.nickname,
        phoneNumber: studentClass.homeroomTeacher.phoneNumber,
      }
      : null,
  };

  // Ambil kelas yang terasosiasi dengan santri
  const matchingClasses = await prisma.class.findMany({
    where: {
      OR: [
        {
          generationId: student.generationId || undefined,
          organizationId: student.organizationId || undefined,
        },
        ...(studentClass?.id ? [{ id: studentClass.id }] : []),
      ],
    },
    select: { id: true },
  });
  const studentClassIds = matchingClasses.map((c) => c.id);

  const orgAncestors = student.organizationId
    ? ctx.orgAncestorsById.get(student.organizationId) || [student.organizationId]
    : [];

  // Filter jadwal santri yang sesuai dengan periode terpilih
  const scheduleWhere: any = {
    AND: [
      { status: { not: 'CANCELLED' } },
      { OR: [{ approvalStatus: null }, { approvalStatus: 'APPROVED' }] },
      {
        OR: [
          { attendanceSessions: { some: { records: { some: { studentId } } } } },
          ...(studentClassIds.length > 0
            ? [
                { classId: { in: studentClassIds } },
                { targetClasses: { some: { classId: { in: studentClassIds } } } },
              ]
            : []),
          ...(student.generationId
            ? [{ targetGenerations: { some: { generationId: student.generationId } } }]
            : []),
          ...(orgAncestors.length > 0
            ? [
                {
                  classId: null,
                  targetClasses: { none: {} },
                  targetGenerations: { none: {} },
                  organizationId: { in: orgAncestors },
                },
              ]
            : []),
        ],
      },
    ],
  };

  if (startDate) {
    scheduleWhere.AND.push({ startTime: { gte: startDate } });
  }
  if (endDate) {
    scheduleWhere.AND.push({ startTime: { lte: endDate } });
  }

  // Ambil seluruh jadwal yang relevan untuk santri (mencakup materi dan sesi presensi santri ini)
  const relevantSchedulesRaw = await prisma.schedule.findMany({
    where: scheduleWhere,
    include: {
      targetClasses: { select: { classId: true } },
      targetGenerations: { select: { generationId: true } },
      scheduleMaterials: {
        include: {
          material: {
            include: {
              checklistItems: {
                orderBy: { orderIndex: 'asc' },
              },
            },
          },
        },
        orderBy: { slotIndex: 'asc' },
      },
      attendanceSessions: {
        include: {
          records: {
            where: { studentId },
            include: {
              absenceConfirmation: {
                select: { parentNotes: true, status: true },
              },
            },
          },
        },
        orderBy: { openedAt: 'desc' },
      },
    },
    orderBy: { startTime: 'asc' },
  });

  // Saring ketat dengan helper SSOT agar targetGenerations tidak bocor lintas desa/daerah lain
  const relevantSchedules = relevantSchedulesRaw.filter((sched) =>
    doesScheduleApplyToStudent(sched, {
      id: student.id,
      generationId: student.generationId,
      classIds: studentClassIds,
      orgAncestors,
    })
  );

  // 3. Rekap Presensi & Kehadiran (Hanya sesi yang sudah/sedang berlangsung pada jadwal milik santri)
  const now = new Date();
  const attendanceSchedules = relevantSchedules.filter((sched) => {
    return sched.status === 'COMPLETED' || sched.status === 'ACTIVE' || sched.startTime <= now;
  });

  let onTime = 0;
  let late = 0;
  let permission = 0;
  let sick = 0;
  let absent = 0;

  const heatmapDaysMap: Record<string, AttendanceHeatmapDay> = {};
  const absenceHistory: AbsenceRecordItem[] = [];
  const checkInMinutes: number[] = [];

  for (const sched of attendanceSchedules) {
    const record = sched.attendanceSessions.flatMap((s) => s.records)[0];
    const status: AttendanceStatus = record ? record.status : AttendanceStatus.ALPA;
    const checkInTime = record?.checkInTime;
    const method = record?.method || AttendanceMethod.MANUAL_TEACHER;
    const notes = record?.absenceConfirmation?.parentNotes || record?.notes || (record ? null : 'Tidak tercatat hadir pada sesi ini');

    if (status === 'HADIR') onTime++;
    else if (status === 'TERLAMBAT') late++;
    else if (status === 'IZIN') permission++;
    else if (status === 'SAKIT') sick++;
    else if (status === 'ALPA') absent++;

    if (checkInTime) {
      checkInMinutes.push(getJakartaMinutesOfDay(checkInTime));
    }

    const dateStr = getJakartaDateKey(sched.startTime);
    const sessionTitle = sched.title || 'Pengajian Rutin';

    const sessionItem: AttendanceHeatmapSession = {
      id: record?.id || sched.id,
      sessionTitle,
      status,
      checkInTime: checkInTime ? formatJakartaTime(checkInTime, false) : null,
      method,
    };

    if (!heatmapDaysMap[dateStr]) {
      heatmapDaysMap[dateStr] = {
        date: dateStr,
        status,
        sessionTitle,
        checkInTime: sessionItem.checkInTime,
        method,
        sessions: [sessionItem],
      };
    } else {
      const existing = heatmapDaysMap[dateStr];
      existing.sessions = existing.sessions || [];
      existing.sessions.push(sessionItem);

      // Prioritas status kalender: Jika ada ALPA, jangan biarkan tertutup status lain
      if (status === 'ALPA' || existing.status === 'ALPA') {
        existing.status = 'ALPA';
      } else {
        const statusPriority: Record<string, number> = {
          HADIR: 5,
          TERLAMBAT: 4,
          IZIN: 3,
          SAKIT: 2,
          ALPA: 1,
        };
        if ((statusPriority[status] || 0) > (statusPriority[existing.status] || 0)) {
          existing.status = status;
        }
      }
      existing.sessionTitle = `${existing.sessions.length} Sesi (${existing.sessions.map((s) => s.sessionTitle).join(', ')})`;
    }

    if (status === 'IZIN' || status === 'SAKIT' || status === 'ALPA') {
      absenceHistory.push({
        id: record?.id || sched.id,
        date: dateStr,
        status,
        sessionTitle,
        reason: notes || null,
      });
    }
  }

  const totalSessions = onTime + late + permission + sick + absent;
  const attended = countEquivalentPresent({
    hadir: onTime,
    terlambat: late,
    izin: permission,
    sakit: sick,
  });
  const attendancePercentage =
    totalSessions > 0 ? Math.round((attended / totalSessions) * 100) : 0;

  let averageCheckInTime: string | null = null;
  if (checkInMinutes.length > 0) {
    const avgMin = Math.round(
      checkInMinutes.reduce((a, b) => a + b, 0) / checkInMinutes.length
    );
    const h = String(Math.floor(avgMin / 60)).padStart(2, '0');
    const m = String(avgMin % 60).padStart(2, '0');
    averageCheckInTime = `${h}:${m} WIB`;
  }

  let currentStreak = 0;
  const sortedDates = Object.keys(heatmapDaysMap).sort().reverse();
  for (const d of sortedDates) {
    const dayItem = heatmapDaysMap[d];
    const hasAbsent = dayItem.sessions?.some((s) => s.status === 'ALPA');
    if (hasAbsent) {
      break;
    }
    if (
      dayItem.status === 'HADIR' ||
      dayItem.status === 'TERLAMBAT' ||
      dayItem.status === 'IZIN' ||
      dayItem.status === 'SAKIT'
    ) {
      currentStreak++;
    } else {
      break;
    }
  }

  const attendanceAnalytics: AttendanceAnalytics = {
    totalSessions,
    attended,
    onTime,
    late,
    permission,
    sick,
    absent,
    percentage: attendancePercentage,
    currentStreak,
    bestStreak: Math.max(currentStreak, student.gamification?.highestStreakDays || 0),
    averageCheckInTime,
    heatmapDays: Object.values(heatmapDaysMap),
    absenceHistory: absenceHistory.reverse(),
  };

  // 4. Penguasaan Materi & Capaian Kurikulum
  // Pisahkan ketuntasan checklist KUMULATIF (untuk Peta Capaian & Pelunasan Hutang Materi)
  // dari progres periode terpilih (untuk Milestone Terbaru & Feed Perlu Pendampingan)
  const periodProgressWhere: any = { studentId };
  if (startDate || endDate) {
    periodProgressWhere.evaluatedAt = {};
    if (startDate) periodProgressWhere.evaluatedAt.gte = startDate;
    if (endDate) periodProgressWhere.evaluatedAt.lte = endDate;
  }

  const [cumulativeCompletedProgress, periodStudentProgress] = await Promise.all([
    prisma.materialChecklistProgress.findMany({
      where: { studentId, isCompleted: true },
      select: {
        checklistItemId: true,
        score: true,
      },
    }),
    prisma.materialChecklistProgress.findMany({
      where: periodProgressWhere,
      include: {
        checklistItem: {
          include: {
            material: {
              select: { id: true, title: true, description: true },
            },
          },
        },
      },
      orderBy: { evaluatedAt: 'desc' },
    }),
  ]);

  const completedChecklistIds = new Set(
    cumulativeCompletedProgress.map((p) => p.checklistItemId)
  );
  const completedScoreByItemId = new Map<string, number | null>(
    cumulativeCompletedProgress.map((p) => [p.checklistItemId, p.score])
  );

  // Agregasi materi yang terdaftar di jadwal santri (dengan deduplikasi SSOT getMaterialBaseKey)
  const scheduledMaterialsMap = new Map<
    string,
    {
      material: any;
      occurrences: ScheduledMaterialOccurrence[];
    }
  >();

  for (const sch of relevantSchedules) {
    const formattedDate = formatJakartaDate(sch.startTime, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const formattedTime = formatJakartaTime(sch.startTime, true);

    for (const sm of sch.scheduleMaterials) {
      if (!sm.material || !sm.material.isActive) continue;
      const baseKey = getMaterialBaseKey(sm.material.title);
      const existing = scheduledMaterialsMap.get(baseKey);
      const occ: ScheduledMaterialOccurrence = {
        scheduleId: sch.id,
        scheduleTitle: sch.title,
        date: formattedDate,
        time: formattedTime,
      };

      if (existing) {
        existing.occurrences.push(occ);
        if ((sm.material.checklistItems?.length || 0) > (existing.material.checklistItems?.length || 0)) {
          existing.material = sm.material;
        }
      } else {
        scheduledMaterialsMap.set(baseKey, {
          material: sm.material,
          occurrences: [occ],
        });
      }
    }
  }

  // 4B. Ambil Target Materi Bulanan Kalender untuk Jenjang Santri (timezone WIB)
  let monthlyTargets: Array<{
    year: number;
    month: number;
    orderIndex: number;
    material: any;
  }> = [];

  if (student.generationId) {
    const targetMonths: Array<{ year: number; month: number }> = [];
    const startParts = startDate
      ? getJakartaDateParts(startDate)
      : { year: jakartaNow.year, month: 1 };
    const endParts = endDate
      ? getJakartaDateParts(endDate)
      : { year: jakartaNow.year, month: jakartaNow.month };

    let curY = startParts.year;
    let curM = startParts.month;
    while (curY < endParts.year || (curY === endParts.year && curM <= endParts.month)) {
      targetMonths.push({ year: curY, month: curM });
      curM += 1;
      if (curM > 12) {
        curM = 1;
        curY += 1;
      }
    }

    const fetchedTargets = await prisma.materialMonthlyTarget.findMany({
      where: {
        generationId: student.generationId,
        isActive: true,
        OR: targetMonths.map((tm) => ({
          year: tm.year,
          month: tm.month,
        })),
      },
      include: {
        material: {
          include: {
            checklistItems: {
              orderBy: { orderIndex: 'asc' },
            },
          },
        },
      },
      orderBy: [
        { year: 'desc' },
        { month: 'desc' },
        { orderIndex: 'asc' },
      ],
    });

    monthlyTargets = fetchedTargets;

    // Integrasikan materi target bulanan ke dalam scheduledMaterialsMap (deduplikasi baseKey)
    for (const mt of monthlyTargets) {
      if (!mt.material || !mt.material.isActive) continue;
      const baseKey = getMaterialBaseKey(mt.material.title);
      if (!scheduledMaterialsMap.has(baseKey)) {
        scheduledMaterialsMap.set(baseKey, {
          material: mt.material,
          occurrences: [],
        });
      }
    }
  }

  // Jika belum ada jadwal maupun target bulanan yang terdaftar pada periode ini, fallback ke materi jenjang santri
  if (scheduledMaterialsMap.size === 0 && student.generationId) {
    const fallbackMaterials = await prisma.material.findMany({
      where: {
        targetGenerationId: student.generationId,
        isActive: true,
      },
      include: {
        checklistItems: {
          orderBy: { orderIndex: 'asc' },
        },
      },
      orderBy: { title: 'asc' },
    });

    for (const mat of fallbackMaterials) {
      const baseKey = getMaterialBaseKey(mat.title);
      if (!scheduledMaterialsMap.has(baseKey)) {
        scheduledMaterialsMap.set(baseKey, {
          material: mat,
          occurrences: [],
        });
      }
    }
  }

  // Bangun ScheduledMaterialProgressItem
  const allMaterialItems: ScheduledMaterialProgressItem[] = [];
  for (const [, entry] of scheduledMaterialsMap.entries()) {
    const { material, occurrences } = entry;
    const catName = categorizeMaterial(material);

    let completedCount = 0;
    const mappedChecklistItems: ScheduledMaterialChecklistItem[] = (
      material.checklistItems || []
    ).map((item: any) => {
      const prog = periodStudentProgress.find((p) => p.checklistItemId === item.id);
      const isCompleted = completedChecklistIds.has(item.id) || Boolean(prog?.isCompleted);
      if (isCompleted) completedCount++;

      return {
        id: item.id,
        itemTitle: item.itemTitle,
        targetType: item.pointsWeight >= 20 ? 'Target Utama' : 'Sub-Capaian',
        isCompleted,
        score: prog?.score ?? completedScoreByItemId.get(item.id) ?? null,
        pointsWeight: item.pointsWeight || 10,
      };
    });

    const totalItems = mappedChecklistItems.length;
    const percentage = totalItems > 0 ? Math.round((completedCount / totalItems) * 100) : 0;

    allMaterialItems.push({
      id: material.id,
      title: material.title,
      category: catName,
      description: material.description,
      totalItems,
      completedItems: completedCount,
      percentage,
      isScheduledInPeriod: occurrences.length > 0,
      schedules: occurrences,
      checklistItems: mappedChecklistItems,
    });
  }

  // Kelompokkan materi ke dalam kategori Bidang Studi
  const categoryMap = new Map<
    string,
    { total: number; completed: number; materials: ScheduledMaterialProgressItem[] }
  >();

  for (const matItem of allMaterialItems) {
    const catName = matItem.category;
    if (!categoryMap.has(catName)) {
      categoryMap.set(catName, { total: 0, completed: 0, materials: [] });
    }
    const cat = categoryMap.get(catName)!;
    cat.total += matItem.totalItems;
    cat.completed += matItem.completedItems;
    cat.materials.push(matItem);
  }

  const categories: CurriculumCategoryMastery[] = Array.from(categoryMap.entries()).map(
    ([name, data]) => ({
      name,
      total: data.total,
      completed: data.completed,
      percentage: data.total > 0 ? Math.round((data.completed / data.total) * 100) : 0,
      materials: data.materials,
    })
  );

  let totalChecklistItems = 0;
  let completedItems = 0;
  for (const cat of categories) {
    totalChecklistItems += cat.total;
    completedItems += cat.completed;
  }
  const masteryPercentage =
    totalChecklistItems > 0
      ? Math.round((completedItems / totalChecklistItems) * 100)
      : 0;

  // Milestone tuntas terbaru pada periode (maksimal 6)
  const recentMilestones: RecentMilestoneItem[] = periodStudentProgress
    .filter((p) => p.isCompleted)
    .slice(0, 6)
    .map((p) => ({
      id: p.id,
      materialTitle: p.checklistItem.material.title,
      itemTitle: p.checklistItem.itemTitle,
      targetType: p.checklistItem.pointsWeight >= 20 ? 'Target Utama' : 'Sub-Capaian',
      score: p.score,
      evaluatedAt: formatJakartaDate(p.evaluatedAt, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
      pointsWeight: p.checklistItem.pointsWeight,
    }));

  // Materi yang memerlukan perhatian / pendampingan di rumah (yang memiliki catatan umpan balik)
  const needsAttentionItems: NeedsAttentionItem[] = periodStudentProgress
    .filter((p) => p.teacherFeedback && p.teacherFeedback.trim() !== '')
    .slice(0, 6)
    .map((p) => ({
      id: p.id,
      materialTitle: p.checklistItem.material.title,
      itemTitle: p.checklistItem.itemTitle,
      teacherFeedback: p.teacherFeedback || '',
      score: p.score,
      evaluatedAt: formatJakartaDate(p.evaluatedAt, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    }));

  // 4C. Rekapitulasi Materi Belum Tuntas (Hutang Materi / Backlog Lintas Bulan)
  // Item yang sudah dituntaskan (isCompleted: true kumulatif) tidak lagi dihitung sebagai hutang
  const monthNames = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];

  const unfinishedMonthlyBacklogs: UnfinishedMonthlyBacklogItem[] = [];
  const seenBacklogBaseKeys = new Set<string>();

  for (const mt of monthlyTargets) {
    const mat = mt.material;
    if (!mat) continue;
    const baseKey = `${mt.year}-${mt.month}:${getMaterialBaseKey(mat.title)}`;
    if (seenBacklogBaseKeys.has(baseKey)) continue;
    seenBacklogBaseKeys.add(baseKey);

    const items = mat.checklistItems || [];
    const unfinishedList: UnfinishedChecklistItem[] = [];

    let completedInMaterial = 0;
    for (const item of items) {
      const isCompleted = completedChecklistIds.has(item.id);
      if (isCompleted) {
        completedInMaterial++;
      } else {
        unfinishedList.push({
          id: item.id,
          itemTitle: item.itemTitle,
          description: item.description || null,
          pointsWeight: item.pointsWeight || 10,
          targetType: (item.pointsWeight || 10) >= 20 ? 'Target Utama' : 'Sub-Capaian',
        });
      }
    }

    if (unfinishedList.length > 0) {
      unfinishedMonthlyBacklogs.push({
        year: mt.year,
        month: mt.month,
        monthName: `${monthNames[mt.month - 1]} ${mt.year}`,
        materialId: mat.id,
        materialTitle: mat.title,
        category: categorizeMaterial(mat),
        totalItems: items.length,
        completedItems: completedInMaterial,
        unfinishedItems: unfinishedList,
      });
    }
  }

  const curriculumAnalytics: CurriculumMasteryAnalytics = {
    totalChecklistItems,
    completedItems,
    masteryPercentage,
    categories,
    recentMilestones,
    needsAttentionItems,
    unfinishedMonthlyBacklogs,
  };

  // 5. Evaluasi Karakter & Adab Sesi
  const evalScheduleConditions: any[] = [{ status: { not: 'CANCELLED' } }];
  if (startDate) evalScheduleConditions.push({ startTime: { gte: startDate } });
  if (endDate) evalScheduleConditions.push({ startTime: { lte: endDate } });

  const evaluationWhere: any = {
    studentId,
    schedule: {
      AND: evalScheduleConditions,
    },
  };

  const evaluations = await prisma.studentEvaluation.findMany({
    where: evaluationWhere,
    include: {
      schedule: {
        include: {
          teachers: {
            where: { isPrimary: true },
            include: { teacher: { select: { fullName: true, nickname: true } } },
            take: 1,
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  let totalAdab = 0;
  let totalKeaktifan = 0;
  const trendHistory: CharacterTrendPoint[] = [];
  const tagCounts: Record<string, number> = {};
  const teacherNotesFeed: TeacherNoteFeedItem[] = [];

  for (const ev of evaluations) {
    totalAdab += ev.adabScore;
    totalKeaktifan += ev.keaktifanScore;

    const dateStr = formatJakartaDate(ev.createdAt, {
      day: 'numeric',
      month: 'short',
    });
    const sessionTitle = ev.schedule?.title || 'Pengajian Rutin';

    trendHistory.push({
      date: dateStr,
      sessionTitle,
      adabScore: ev.adabScore,
      keaktifanScore: ev.keaktifanScore,
    });

    // Ekstrak tag dan catatan guru dari teacherPrivateNote
    if (ev.teacherPrivateNote && ev.teacherPrivateNote.trim() !== '') {
      let rawNote = ev.teacherPrivateNote;
      const tags: string[] = [];

      const tagMatch = rawNote.match(/\[Tags:\s*([^\]]+)\]/);
      if (tagMatch && tagMatch[1]) {
        const parsed = tagMatch[1].split(',').map((t) => t.trim());
        tags.push(...parsed);
        parsed.forEach((t) => {
          tagCounts[t] = (tagCounts[t] || 0) + 1;
        });
        rawNote = rawNote.replace(/\[Tags:\s*[^\]]+\]/, '').trim();
      }

      teacherNotesFeed.push({
        id: ev.id,
        date: formatJakartaDate(ev.createdAt, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
        sessionTitle,
        teacherName: ev.schedule?.teachers[0]?.teacher
          ? getBaseDisplayName(ev.schedule.teachers[0].teacher)
          : 'Ustadz / Pembina',
        note: rawNote || 'Santri mengikuti pengajian dengan baik dan tertib.',
        tags,
      });
    }
  }

  const evaluatedSessionsCount = evaluations.length;
  const charScores = calculateCharacterScoresWithPenalty({
    totalAdab,
    totalKeaktifan,
    evaluatedCount: evaluatedSessionsCount,
    totalSessions,
    onTimeCount: onTime,
    attendedCount: attended,
    excusedCount: permission + sick,
    absentCount: absent,
  });

  const feedbackTags: FeedbackTagCount[] = Object.entries(tagCounts)
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const characterAnalytics: CharacterAnalytics = {
    averageAdab: charScores.averageAdab,
    averageKeaktifan: charScores.averageKeaktifan,
    evaluatedSessionsCount,
    trendHistory,
    feedbackTags,
    teacherNotesFeed: teacherNotesFeed.reverse(),
  };

  // 6. Portofolio Tugas Mandiri & Paraf Orang Tua (Terfilter per target santri & jenjang via SSOT)
  const assignmentsWhere: any = {
    OR: [
      ...(orgAncestors.length > 0 ? [{ organizationId: { in: orgAncestors } }] : []),
      { submissions: { some: { studentId } } },
    ],
  };
  if (startDate || endDate) {
    assignmentsWhere.createdAt = {};
    if (startDate) assignmentsWhere.createdAt.gte = startDate;
    if (endDate) assignmentsWhere.createdAt.lte = endDate;
  }

  const rawAssignments = await prisma.assignment.findMany({
    where: assignmentsWhere,
    select: {
      id: true,
      organizationId: true,
      classId: true,
      materialId: true,
      attachmentUrl: true,
      class: { select: { id: true, generationId: true } },
      material: { select: { id: true, targetGenerationId: true } },
      submissions: {
        where: { studentId },
        select: {
          studentId: true,
          status: true,
          parentVerification: { select: { isVerifiedByParent: true } },
        },
        take: 1,
      },
    },
  });

  const targetedAssignments = rawAssignments.filter((a) =>
    isAssignmentForStudent(a, {
      id: student.id,
      organizationId: student.organizationId,
      generationId: student.generationId,
      orgAncestors,
    })
  );

  const totalAssignments = targetedAssignments.length;
  let completedAssignments = 0;
  let verifiedByParentCount = 0;

  for (const a of targetedAssignments) {
    const sub = a.submissions[0];
    if (sub && (sub.status === 'GRADED' || sub.status === 'SUBMITTED' || sub.status === 'VERIFIED_BY_PARENT')) {
      completedAssignments++;
    }
    if (sub?.parentVerification?.isVerifiedByParent) {
      verifiedByParentCount++;
    }
  }

  const assignmentAnalytics: AssignmentAnalytics = {
    totalAssignments,
    completedAssignments,
    verifiedByParentCount,
    percentage:
      totalAssignments > 0
        ? Math.round((completedAssignments / totalAssignments) * 100)
        : 0,
  };

  // 7. Gamifikasi & Lencana Prestasi
  const gamificationSummary: GamificationSummary = {
    points: student.gamification?.totalPoints || 0,
    level: student.gamification?.level || 1,
    badges: student.badges.map((b) => ({
      id: b.badge.id,
      name: b.badge.name,
      description: b.badge.criteriaDescription,
      iconName: b.badge.iconName,
      earnedAt: formatJakartaDate(b.unlockedAt, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    })),
  };

  return {
    student: studentProfile,
    period,
    attendance: attendanceAnalytics,
    curriculum: curriculumAnalytics,
    character: characterAnalytics,
    assignments: assignmentAnalytics,
    gamification: gamificationSummary,
  };
}
