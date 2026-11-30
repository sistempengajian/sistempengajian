import prisma from '@/lib/prisma';
import { getEffectiveAuthUser } from '@/lib/auth';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { formatWibTime, formatWibDate, getWibTodayRange } from '@/lib/utils';
import { parseCalendarDateInTz, WIB_TIMEZONE } from '@/lib/schedule-wib';
import { generateQrPayload } from '@/lib/totp';
import { generateStudentAbsenceRequestToken } from '@/lib/studentAbsenceToken';
import { resolveMaterialsForSchedule } from '@/lib/curriculumVersionResolver';
import { getParentAbsenceHistory } from '@/app/(protected)/presensi/actions';
import { AttendanceStatus, ApprovalStatus, UserRole } from '@prisma/client';
import { buildDisambiguatedDisplayNameMap, getBaseDisplayName } from '@/lib/student-name';
import { countEquivalentPresent } from '@/lib/analytics-ssot';
import type { RoleTabItem } from '@/components/navigation/RoleNavTabs';
import type {
  ChildAttendanceSummary,
  ChildDailySessionItem,
  ChildScheduleInfo,
} from '@/components/presensi/ParentAttendanceMonitor';

export type PresensiUserProfile = NonNullable<
  Awaited<ReturnType<typeof getEffectiveAuthUser>>['dbUser']
>;

export const ATTENDANCE_RECORD_INCLUDE = {
  absenceConfirmation: {
    include: {
      parent: {
        select: { fullName: true },
      },
    },
  },
} as const;

export const PRESENSI_SCHEDULE_INCLUDE = {
  organization: {
    include: {
      parent: true,
    },
  },
  class: {
    include: {
      generation: true,
      organization: true,
    },
  },
  targetClasses: {
    include: {
      class: {
        include: {
          generation: true,
          organization: true,
        },
      },
    },
  },
  targetGenerations: {
    include: {
      generation: true,
    },
  },
  scheduleMaterials: {
    include: {
      material: {
        include: {
          targetGeneration: true,
        },
      },
    },
    orderBy: {
      slotIndex: 'asc' as const,
    },
  },
  teachers: {
    include: {
      teacher: true,
    },
  },
  attendanceSessions: {
    take: 1,
    orderBy: {
      createdAt: 'desc' as const,
    },
    include: {
      records: {
        include: ATTENDANCE_RECORD_INCLUDE,
      },
    },
  },
} as const;

export async function loadDirectSchedule(requestedScheduleId?: string) {
  if (!requestedScheduleId) return null;
  return prisma.schedule.findUnique({
    where: { id: requestedScheduleId },
    include: PRESENSI_SCHEDULE_INCLUDE,
  });
}

export function isUserAssignedTeacher(schedule: any, userId: string): boolean {
  if (!schedule) return false;
  const isTeacher = schedule.teachers.some((t: any) => t.teacherId === userId);
  const isHomeroom =
    schedule.class?.homeroomTeacherId === userId ||
    schedule.targetClasses?.some((tc: any) => tc.class?.homeroomTeacherId === userId);
  return isTeacher || Boolean(isHomeroom);
}

export function buildAvailablePresensiRoles(params: {
  roleCodes: string[];
  isPjOrAdmin: boolean;
  isPengajar: boolean;
  isOrangTua: boolean;
  isSantri: boolean;
  requestedScheduleId?: string;
}): RoleTabItem[] {
  const { roleCodes, isPjOrAdmin, isPengajar, isOrangTua, isSantri, requestedScheduleId } =
    params;
  const scheduleQueryParam = requestedScheduleId
    ? `&scheduleId=${encodeURIComponent(requestedScheduleId)}`
    : '';

  const roles: RoleTabItem[] = [];
  if (isPjOrAdmin) {
    roles.push({
      id: 'manage',
      label: 'Kendali Wilayah',
      roleTitle: roleCodes.includes('ADMIN_MASTER') ? 'Admin Master' : 'PJ Wilayah',
      badge: roleCodes.includes('ADMIN_MASTER') ? 'Admin' : 'PJ',
      subtitle: 'Pantau sesi pengajian & buka cockpit presensi wilayah',
      iconName: 'ShieldCheck',
      colorTheme: roleCodes.includes('ADMIN_MASTER') ? 'indigo' : 'sky',
      href: `/presensi?role=manage${scheduleQueryParam}`,
    });
  }
  if (isPengajar) {
    roles.push({
      id: 'teacher',
      label: 'Mode Pengajar',
      roleTitle: 'Pengajar / Wali',
      badge: 'Guru',
      subtitle: 'Buka QR dinamis & kelola presensi kelas binaan',
      iconName: 'School',
      colorTheme: 'teal',
      href: `/presensi?role=teacher${scheduleQueryParam}`,
    });
  }
  if (isOrangTua) {
    roles.push({
      id: 'parent',
      label: 'Portal Orang Tua',
      roleTitle: 'Wali Santri',
      badge: 'Wali',
      subtitle: 'Pantau kehadiran & ajukan surat izin ananda',
      iconName: 'Heart',
      colorTheme: 'indigo',
      href: `/presensi?role=parent${scheduleQueryParam}`,
    });
  }
  if (isSantri) {
    roles.push({
      id: 'student',
      label: 'Presensi Santri',
      roleTitle: 'Santri',
      badge: 'Santri',
      subtitle: 'Scan QR sesi kelas & kartu identitas santri',
      iconName: 'GraduationCap',
      colorTheme: 'emerald',
      href: `/presensi?role=student${scheduleQueryParam}`,
    });
  }
  return roles;
}

export function resolveCockpitTab(tabParam?: string) {
  const normalized = (tabParam || '').toUpperCase();
  if (normalized === 'EVALUATION' || normalized === 'JURNAL' || normalized === 'NILAI') {
    return 'EVALUATION' as const;
  }
  if (normalized === 'MANUAL_SHEET' || normalized === 'MANUAL') {
    return 'MANUAL_SHEET' as const;
  }
  if (normalized === 'BATCH_SCAN' || normalized === 'KARTU') {
    return 'BATCH_SCAN' as const;
  }
  return 'DYNAMIC_QR' as const;
}

export function resolveSantriTab(tabParam?: string): 'SCAN_SESSION' | 'MY_QR_CARD' {
  if (tabParam === 'card' || tabParam === 'kartu' || tabParam === 'MY_QR_CARD') {
    return 'MY_QR_CARD';
  }
  return 'SCAN_SESSION';
}

export async function loadTeacherCockpitData(params: {
  userProfile: PresensiUserProfile;
  directSchedule: Awaited<ReturnType<typeof loadDirectSchedule>>;
  roleCodes: string[];
  isPengajar: boolean;
  isPjOrAdmin: boolean;
}) {
  const { userProfile, directSchedule, roleCodes, isPengajar, isPjOrAdmin } = params;

  const typedRoles = roleCodes as UserRole[];
  const scopedOrgIds = isPjOrAdmin
    ? await getScopedOrganizationIds(typedRoles, userProfile.organizationId)
    : null;

  let activeSchedule = directSchedule;

  if (!activeSchedule && (isPengajar || isPjOrAdmin)) {
    const { startOfToday, endOfToday } = getWibTodayRange();

    const baseVisibleFilter = {
      status: { not: 'CANCELLED' as const },
      OR: [{ approvalStatus: ApprovalStatus.APPROVED }, { approvalStatus: null }],
    };

    const teacherCondition = !isPjOrAdmin
      ? { teachers: { some: { teacherId: userProfile.id } } }
      : scopedOrgIds === null
      ? {}
      : { organizationId: { in: scopedOrgIds } };

    // 1. Prioritaskan jadwal yang saat ini sedang ACTIVE untuk HARI INI
    activeSchedule = await prisma.schedule.findFirst({
      where: {
        ...baseVisibleFilter,
        status: 'ACTIVE',
        startTime: { gte: startOfToday, lte: endOfToday },
        ...teacherCondition,
      },
      orderBy: { startTime: 'asc' },
      include: PRESENSI_SCHEDULE_INCLUDE,
    });

    // 2. Jika tidak ada yang ACTIVE hari ini, cari jadwal HARI INI yang berstatus SCHEDULED
    if (!activeSchedule) {
      activeSchedule = await prisma.schedule.findFirst({
        where: {
          ...baseVisibleFilter,
          status: 'SCHEDULED',
          startTime: { gte: startOfToday, lte: endOfToday },
          ...teacherCondition,
        },
        orderBy: { startTime: 'asc' },
        include: PRESENSI_SCHEDULE_INCLUDE,
      });
    }

    // 3. Fallback jika tidak ada jadwal hari ini: ambil jadwal ACTIVE paling baru
    if (!activeSchedule) {
      activeSchedule = await prisma.schedule.findFirst({
        where: {
          ...baseVisibleFilter,
          status: 'ACTIVE',
          ...teacherCondition,
        },
        orderBy: { startTime: 'desc' },
        include: PRESENSI_SCHEDULE_INCLUDE,
      });
    }
  }

  if (!activeSchedule) {
    return { activeSchedule: null as null };
  }

  const isScheduleCompleted = activeSchedule.status === 'COMPLETED';
  const isScheduleCancelled = activeSchedule.status === 'CANCELLED';

  // Read-only saat SSR GET: jangan pernah membuat AttendanceSession atau menulis ALPA otomatis saat halaman dibuka/di-prefetch!
  let session: any = (activeSchedule as any).attendanceSessions?.[0] || null;

  if (!session) {
    session = await prisma.attendanceSession.findFirst({
      where: { scheduleId: activeSchedule.id },
      orderBy: { createdAt: 'desc' },
      include: {
        records: { include: ATTENDANCE_RECORD_INCLUDE },
      },
    });
  }

  const isStandby = !session && !isScheduleCompleted && !isScheduleCancelled;
  const isSessionActive = Boolean(session?.isActive && !isScheduleCompleted && !isScheduleCancelled);
  const initialQrPayload =
    isSessionActive && session?.dynamicQrSecret
      ? generateQrPayload(session.id, session.dynamicQrSecret, session.qrRefreshSeconds)
      : null;

  // Kumpulkan daftar kelas target jadwal (kelas utama maupun multi-kelas gabungan)
  const targetClassesMap = new Map<
    string,
    { id: string; name: string; organizationId: string; generationId: string }
  >();

  if (activeSchedule.class) {
    targetClassesMap.set(activeSchedule.class.id, {
      id: activeSchedule.class.id,
      name: activeSchedule.class.name,
      organizationId: activeSchedule.class.organizationId,
      generationId: activeSchedule.class.generationId,
    });
  }

  if (activeSchedule.targetClasses && activeSchedule.targetClasses.length > 0) {
    for (const tc of activeSchedule.targetClasses) {
      if (tc.class) {
        targetClassesMap.set(tc.class.id, {
          id: tc.class.id,
          name: tc.class.name,
          organizationId: tc.class.organizationId,
          generationId: tc.class.generationId,
        });
      }
    }
  }

  const targetClassesList = Array.from(targetClassesMap.values());

  // Filter daftar santri aktif sesuai target jadwal
  const studentWhere: any = {
    status: 'ACTIVE',
    roles: {
      some: { role: 'SANTRI' },
    },
  };

  if (targetClassesList.length > 0) {
    studentWhere.OR = targetClassesList.map((c) => ({
      organizationId: c.organizationId,
      generationId: c.generationId,
    }));
  } else {
    const orgIds: string[] = [activeSchedule.organizationId];
    if (activeSchedule.tierLevel === 'DESA') {
      const subOrgs = await prisma.organization.findMany({
        where: { parentId: activeSchedule.organizationId },
        select: { id: true },
      });
      orgIds.push(...subOrgs.map((o) => o.id));
    } else if (activeSchedule.tierLevel === 'DAERAH') {
      const desaOrgs = await prisma.organization.findMany({
        where: { parentId: activeSchedule.organizationId },
        select: { id: true },
      });
      const desaIds = desaOrgs.map((o) => o.id);
      orgIds.push(...desaIds);
      if (desaIds.length > 0) {
        const kelompokOrgs = await prisma.organization.findMany({
          where: { parentId: { in: desaIds } },
          select: { id: true },
        });
        orgIds.push(...kelompokOrgs.map((o) => o.id));
      }
    }

    studentWhere.organizationId = { in: orgIds };

    if (activeSchedule.targetGenerations && activeSchedule.targetGenerations.length > 0) {
      studentWhere.generationId = {
        in: activeSchedule.targetGenerations.map((g) => g.generationId),
      };
    }
  }

  const classStudents = await prisma.user.findMany({
    where: studentWhere,
    select: {
      id: true,
      fullName: true,
      nickname: true,
      organizationId: true,
      generationId: true,
      generation: { select: { id: true, name: true, code: true } },
    },
    orderBy: { fullName: 'asc' },
  });

  const relevantGenerationIds = new Set<string>();
  if (activeSchedule.targetGenerations && activeSchedule.targetGenerations.length > 0) {
    activeSchedule.targetGenerations.forEach((g) =>
      relevantGenerationIds.add(g.generationId)
    );
  }
  targetClassesList.forEach((c) => {
    if (c.generationId) relevantGenerationIds.add(c.generationId);
  });
  classStudents.forEach((s) => {
    if (s.generationId) relevantGenerationIds.add(s.generationId);
  });

  const relevantOrgIds: string[] = [];
  if (activeSchedule.organizationId) {
    relevantOrgIds.push(activeSchedule.organizationId);
  }
  if (activeSchedule.organization?.parentId) {
    relevantOrgIds.push(activeSchedule.organization.parentId);
  }

  const sessionWibCal = parseCalendarDateInTz(activeSchedule.startTime, WIB_TIMEZONE);
  const sessionYear = sessionWibCal.year;
  const sessionMonth = sessionWibCal.month;

  const monthlyTargets = await prisma.materialMonthlyTarget.findMany({
    where: {
      ...(relevantGenerationIds.size > 0
        ? { generationId: { in: Array.from(relevantGenerationIds) } }
        : {}),
      year: sessionYear,
      month: sessionMonth,
      isActive: true,
      OR: [
        { organizationId: null },
        { tierLevel: 'DAERAH' },
        ...(relevantOrgIds.length > 0 ? [{ organizationId: { in: relevantOrgIds } }] : []),
      ],
    },
    select: {
      materialId: true,
      orderIndex: true,
      generationId: true,
    },
    orderBy: { orderIndex: 'asc' },
  });

  const monthlyTargetMaterialIds = monthlyTargets.map((t) => t.materialId);
  const monthlyTargetIdSet = new Set(monthlyTargetMaterialIds);
  const monthlyTargetOrderMap = new Map<string, number>();
  monthlyTargets.forEach((t) => monthlyTargetOrderMap.set(t.materialId, t.orderIndex));

  const plannedChecklistIds = activeSchedule.plannedChecklistItemIds || [];
  const plannedChecklistItemsMeta =
    plannedChecklistIds.length > 0
      ? await prisma.materialChecklistItem.findMany({
          where: { id: { in: plannedChecklistIds } },
          select: {
            id: true,
            materialId: true,
            material: { select: { targetGenerationId: true, isActive: true } },
          },
        })
      : [];
  const activePlannedItems = plannedChecklistItemsMeta.filter(
    (ci) => ci.material?.isActive !== false
  );
  const plannedMaterialIds = Array.from(
    new Set(activePlannedItems.map((ci) => ci.materialId))
  );

  const scheduledMaterialIds = activeSchedule.scheduleMaterials.map((sm) => sm.materialId);
  const activeMaterialIds = Array.from(
    new Set([...monthlyTargetMaterialIds, ...scheduledMaterialIds, ...plannedMaterialIds])
  );
  const hasActiveCurriculum = activeMaterialIds.length > 0;

  let materialWhere: any;
  if (hasActiveCurriculum) {
    materialWhere = {
      isActive: true,
      id: { in: activeMaterialIds },
    };
  } else if (relevantGenerationIds.size > 0) {
    materialWhere = {
      isActive: true,
      targetGenerationId: { in: Array.from(relevantGenerationIds) },
      OR: [
        { organizationId: null },
        { creatorTierLevel: 'DAERAH' },
        ...(relevantOrgIds.length > 0 ? [{ organizationId: { in: relevantOrgIds } }] : []),
      ],
    };
  } else {
    materialWhere = {
      isActive: true,
      OR: [
        { organizationId: null },
        { creatorTierLevel: 'DAERAH' },
        ...(relevantOrgIds.length > 0 ? [{ organizationId: { in: relevantOrgIds } }] : []),
      ],
    };
  }

  const { startOfToday, endOfToday } = getWibTodayRange();

  const presentStudentIdsSet = new Set(
    (session?.records || [])
      .filter((r: any) => r.status === AttendanceStatus.HADIR || r.status === AttendanceStatus.TERLAMBAT)
      .map((r: any) => r.studentId)
  );
  const presentStudentsOnly = classStudents.filter((s) => presentStudentIdsSet.has(s.id));
  const hasGeneralPriority = activePlannedItems.some((ci) => !ci.material?.targetGenerationId);
  const priorityGenIdSet = new Set(
    activePlannedItems
      .map((ci) => ci.material?.targetGenerationId)
      .filter((id): id is string => Boolean(id))
  );
  const firstPresentStudent =
    activePlannedItems.length > 0 && !hasGeneralPriority && priorityGenIdSet.size > 0
      ? presentStudentsOnly.find((s) => s.generationId && priorityGenIdSet.has(s.generationId)) ||
        presentStudentsOnly[0]
      : presentStudentsOnly[0];

  const initialStudentGenId =
    firstPresentStudent?.generationId ||
    classStudents[0]?.generationId ||
    Array.from(relevantGenerationIds)[0] ||
    null;

  const initialTargetMonthlyIds = initialStudentGenId
    ? monthlyTargets
        .filter((t) => t.generationId === initialStudentGenId)
        .map((t) => t.materialId)
    : monthlyTargets.map((t) => t.materialId);

  const initialScheduledGenIds = activeSchedule.scheduleMaterials
    .filter(
      (sm) =>
        sm.material?.isActive !== false &&
        (!sm.material?.targetGenerationId ||
          (initialStudentGenId && sm.material.targetGenerationId === initialStudentGenId))
    )
    .map((sm) => sm.materialId);

  const initialCombinedSchedIds = Array.from(
    new Set([...initialScheduledGenIds, ...initialTargetMonthlyIds])
  );

  const initialAddIds = activeSchedule.scheduleMaterials
    .filter(
      (sm) =>
        sm.material?.isActive !== false &&
        (!sm.material?.targetGenerationId || !monthlyTargetIdSet.has(sm.materialId))
    )
    .map((sm) => sm.materialId);

  const [
    todaySchedules,
    allGenerations,
    totalMaterialsCount,
    generationMaterialsCount,
    rawMaterials,
  ] = await Promise.all([
    prisma.schedule.findMany({
      where: {
        status: { in: ['ACTIVE', 'SCHEDULED'] },
        OR: [{ approvalStatus: ApprovalStatus.APPROVED }, { approvalStatus: null }],
        startTime: { gte: startOfToday, lte: endOfToday },
        ...(isPjOrAdmin
          ? scopedOrgIds === null
            ? {}
            : { organizationId: { in: scopedOrgIds } }
          : { teachers: { some: { teacherId: userProfile.id } } }),
      },
      orderBy: { startTime: 'asc' },
      include: {
        class: { select: { name: true } },
      },
    }),
    prisma.generation.findMany({
      select: { id: true, name: true, code: true },
      orderBy: { code: 'asc' },
    }),
    prisma.material.count({
      where: {
        isActive: true,
        OR: [
          { organizationId: null },
          { creatorTierLevel: 'DAERAH' },
          ...(relevantOrgIds.length > 0 ? [{ organizationId: { in: relevantOrgIds } }] : []),
        ],
      },
    }),
    initialStudentGenId
      ? prisma.material.count({
          where: {
            isActive: true,
            targetGenerationId: initialStudentGenId,
            OR: [
              { organizationId: null },
              { creatorTierLevel: 'DAERAH' },
              ...(relevantOrgIds.length > 0
                ? [{ organizationId: { in: relevantOrgIds } }]
                : []),
            ],
          },
        })
      : Promise.resolve(0),
    prisma.material.findMany({
      where: materialWhere,
      include: {
        targetGeneration: {
          select: { id: true, name: true, code: true },
        },
        checklistItems: {
          where: {
            OR: [
              { organizationId: null },
              { tierLevel: 'DAERAH' },
              ...(relevantOrgIds.length > 0
                ? [{ organizationId: { in: relevantOrgIds } }]
                : []),
            ],
          },
          orderBy: { orderIndex: 'asc' },
        },
        customizations: {
          where:
            relevantOrgIds.length > 0
              ? { organizationId: { in: relevantOrgIds } }
              : undefined,
        },
        monthlyTargets: {
          where: {
            isActive: true,
            year: sessionYear,
            OR: [
              { organizationId: null },
              { tierLevel: 'DAERAH' },
              ...(relevantOrgIds.length > 0 ? [{ organizationId: { in: relevantOrgIds } }] : []),
            ],
          },
          select: { month: true, year: true, generationId: true },
        },
      },
      orderBy: [{ isMandatoryForTarget: 'desc' }, { createdAt: 'desc' }],
    }),
  ]);

  const initialScopeCounts = {
    PRIORITY: plannedMaterialIds.length,
    ALL: totalMaterialsCount,
    GENERATION: generationMaterialsCount,
    MONTHLY: initialTargetMonthlyIds.length,
    SCHEDULED: initialCombinedSchedIds.length,
    ADDITIONAL: initialAddIds.length,
  };

  // Read-only saat SSR GET: daftar santri yang belum memiliki record di sesi ditampilkan dengan status awal ALPA di memori saja (tanpa menulis DB saat render).

  const initialHasMore = hasActiveCurriculum
    ? false
    : totalMaterialsCount > rawMaterials.length;

  const relevantChecklistItemIds: string[] = [];
  rawMaterials.forEach((m) => {
    m.checklistItems.forEach((ci) => relevantChecklistItemIds.push(ci.id));
  });

  const studentIds = classStudents.map((s) => s.id);
  const existingChecklistProgress =
    studentIds.length > 0 && relevantChecklistItemIds.length > 0
      ? await prisma.materialChecklistProgress.findMany({
          where: {
            studentId: { in: studentIds },
            checklistItemId: { in: relevantChecklistItemIds },
          },
          select: {
            checklistItemId: true,
            studentId: true,
            score: true,
            isCompleted: true,
            status: true,
            teacherFeedback: true,
            evaluatedAt: true,
          },
        })
      : [];

  const existingSessionEvals = await prisma.studentEvaluation.findMany({
    where: { scheduleId: activeSchedule.id },
    orderBy: { createdAt: 'desc' },
    select: {
      studentId: true,
      adabScore: true,
      keaktifanScore: true,
      teacherPrivateNote: true,
    },
  });
  const initialSessionEvalMap = new Map<
    string,
    {
      studentId: string;
      adabScore: number;
      keaktifanScore: number;
      teacherPrivateNote: string | null;
    }
  >();
  for (const ev of existingSessionEvals) {
    if (!initialSessionEvalMap.has(ev.studentId)) {
      initialSessionEvalMap.set(ev.studentId, ev);
    }
  }
  const initialSessionEvaluations = Array.from(initialSessionEvalMap.values());
  const initialEvaluatedStudentIds = initialSessionEvaluations.map((e) => e.studentId);

  const baseResolvedMaterials = resolveMaterialsForSchedule(rawMaterials, {
    scheduleTierLevel: activeSchedule.tierLevel,
    scheduleOrganizationId: activeSchedule.organizationId,
    parentOrganizationId: activeSchedule.organization?.parentId || null,
    scheduleOrganizationName: activeSchedule.organization?.name || '',
    parentOrganizationName: activeSchedule.organization?.parent?.name || '',
  });

  const scheduleMaterialMap = new Map<string, number>();
  activeSchedule.scheduleMaterials.forEach((sm) => {
    scheduleMaterialMap.set(sm.materialId, sm.slotIndex);
  });

  const resolvedMaterials = baseResolvedMaterials
    .map((m) => {
      const isMonthlyTarget = monthlyTargetIdSet.has(m.id);
      const isScheduled = scheduleMaterialMap.has(m.id) || isMonthlyTarget;
      const slotIndex = scheduleMaterialMap.get(m.id);
      return {
        ...m,
        isScheduled,
        isMonthlyTarget,
        slotIndex: isScheduled ? slotIndex : undefined,
        monthlyTargets: (m as any).monthlyTargets || [],
      };
    })
    .sort((a, b) => {
      const aMonthlyOrder = monthlyTargetOrderMap.has(a.id)
        ? monthlyTargetOrderMap.get(a.id)!
        : 999;
      const bMonthlyOrder = monthlyTargetOrderMap.has(b.id)
        ? monthlyTargetOrderMap.get(b.id)!
        : 999;
      if (aMonthlyOrder !== bMonthlyOrder) return aMonthlyOrder - bMonthlyOrder;

      if (a.isScheduled && !b.isScheduled) return -1;
      if (!a.isScheduled && b.isScheduled) return 1;
      if (a.isScheduled && b.isScheduled) {
        return (a.slotIndex ?? 0) - (b.slotIndex ?? 0);
      }
      return 0;
    });

  const canCompleteDaerah =
    roleCodes.includes('PJ_DAERAH') || roleCodes.includes('ADMIN_MASTER');
  const canCompleteDesa = roleCodes.includes('PJ_DESA') || canCompleteDaerah;

  const availableSchedulesProp = todaySchedules.map((s) => ({
    id: s.id,
    title: s.title,
    startTime: formatWibTime(s.startTime),
    endTime: formatWibTime(s.endTime),
    className: s.class?.name,
    venueName: s.venuePlaceName || undefined,
    tierLevel: s.tierLevel,
  }));

  if (activeSchedule && !availableSchedulesProp.some((s) => s.id === activeSchedule.id)) {
    availableSchedulesProp.unshift({
      id: activeSchedule.id,
      title: activeSchedule.title,
      startTime: formatWibTime(activeSchedule.startTime),
      endTime: formatWibTime(activeSchedule.endTime),
      className: activeSchedule.class?.name,
      venueName: activeSchedule.venuePlaceName || undefined,
      tierLevel: activeSchedule.tierLevel,
    });
  }

  const scheduleDate = formatWibDate(activeSchedule.startTime);

  const previousSessionSchedule = await prisma.schedule.findFirst({
    where: {
      id: { not: activeSchedule.id },
      startTime: { lt: activeSchedule.startTime },
      teachingSummaryNotes: { not: null },
      OR: [
        ...(activeSchedule.classId ? [{ classId: activeSchedule.classId }] : []),
        ...(relevantGenerationIds.size > 0
          ? [
              {
                targetGenerations: {
                  some: { generationId: { in: Array.from(relevantGenerationIds) } },
                },
              },
            ]
          : []),
        ...(activeSchedule.organizationId
          ? [{ organizationId: activeSchedule.organizationId }]
          : []),
      ],
    },
    orderBy: { startTime: 'desc' },
    select: {
      id: true,
      title: true,
      startTime: true,
      teachingSummaryNotes: true,
    },
  });

  const teachersList = activeSchedule.teachers.map((t) => ({
    id: t.teacherId,
    name: getBaseDisplayName(t.teacher),
    isPrimary: t.isPrimary,
    isSubstitute: t.isSubstitute,
  }));

  if (teachersList.length === 0 && userProfile) {
    teachersList.push({
      id: userProfile.id,
      name: getBaseDisplayName(userProfile),
      isPrimary: true,
      isSubstitute: false,
    });
  }

  const currentScheduleTeacher = activeSchedule.teachers.find(
    (t) => t.teacherId === userProfile.id
  );
  const primaryScheduleTeacher =
    activeSchedule.teachers.find((t) => t.isPrimary) || activeSchedule.teachers[0];
  const teacherInfo = currentScheduleTeacher
    ? {
        name: getBaseDisplayName(currentScheduleTeacher.teacher),
        isSubstitute: currentScheduleTeacher.isSubstitute,
      }
    : primaryScheduleTeacher
    ? {
        name: getBaseDisplayName(primaryScheduleTeacher.teacher),
        isSubstitute: primaryScheduleTeacher.isSubstitute,
      }
    : userProfile
    ? {
        name: getBaseDisplayName(userProfile),
        isSubstitute: false,
      }
    : undefined;

  const studentAbsenceRequests = await prisma.studentAbsenceRequest.findMany({
    where: {
      scheduleId: activeSchedule.id,
    },
    include: {
      approvals: {
        include: {
          approverUser: { select: { fullName: true, nickname: true } },
        },
      },
    },
  });

  const studentDisplayNameMap = buildDisambiguatedDisplayNameMap(
    classStudents,
    (s) => s.id
  );

  const studentItems = classStudents.map((s) => {
    const record = session?.records.find((r: any) => r.studentId === s.id);
    const matchedClass = targetClassesList.find(
      (c) => c.organizationId === s.organizationId && c.generationId === s.generationId
    );
    const matchedAbsence = studentAbsenceRequests.find((ar) => ar.studentId === s.id);

    return {
      id: s.id,
      fullName: s.fullName,
      nickname: s.nickname,
      displayName: studentDisplayNameMap.get(s.id) || getBaseDisplayName(s),
      generationId: s.generationId || undefined,
      generationName: s.generation?.name || 'Santri',
      classId: matchedClass?.id,
      className: matchedClass?.name,
      currentStatus: record ? record.status : AttendanceStatus.ALPA,
      method: record?.method,
      notes: record?.notes,
      checkInTime: record?.checkInTime ? formatWibTime(record.checkInTime) : null,
      absenceConfirmation: record?.absenceConfirmation
        ? {
            id: record.absenceConfirmation.id,
            status: record.absenceConfirmation.status,
            reasonType: record.absenceConfirmation.reasonType,
            parentNotes: record.absenceConfirmation.parentNotes,
            attachmentUrl: record.absenceConfirmation.attachmentUrl,
            parentName: record.absenceConfirmation.parent?.fullName || null,
            confirmedAt: record.absenceConfirmation.confirmedAt
              ? record.absenceConfirmation.confirmedAt.toISOString()
              : null,
          }
        : null,
      studentAbsenceRequest: matchedAbsence
        ? {
            id: matchedAbsence.id,
            absenceType: matchedAbsence.absenceType,
            notes: matchedAbsence.notes,
            attachmentUrl: matchedAbsence.attachmentUrl,
            approvedCount: matchedAbsence.approvedCount,
            status: matchedAbsence.status,
            approverNames: matchedAbsence.approvals
              .filter((a) => a.action === 'APPROVED')
              .map(
                (a) =>
                  `${a.approverUser.fullName} (${
                    a.approverRole === 'PARENT'
                      ? 'Ortu'
                      : a.approverRole === 'HOMEROOM_TEACHER'
                      ? 'Wali Kelas'
                      : 'PJ'
                  })`
              )
              .join(', '),
          }
        : null,
    };
  });

  const classesProp = targetClassesList.map((c) => ({
    id: c.id,
    name: c.name,
  }));

  return {
    activeSchedule,
    session,
    isStandby,
    isSessionActive,
    cutoffMinutes: session?.cutoffMinutes ?? 15,
    initialQrPayload,
    studentItems,
    resolvedMaterials,
    totalMaterialsCount,
    initialHasMore,
    allGenerations,
    initialProgress: existingChecklistProgress.map((p) => ({
      checklistItemId: p.checklistItemId,
      studentId: p.studentId,
      score: p.score,
      isCompleted: p.isCompleted,
      status: p.status,
      teacherFeedback: p.teacherFeedback,
      evaluatedAt: p.evaluatedAt.toISOString(),
    })),
    initialEvaluatedStudentIds,
    initialSessionEvaluations,
    canCompleteDaerah,
    canCompleteDesa,
    availableSchedulesProp,
    classesProp,
    teacherInfo,
    teachersList,
    scheduleDate,
    previousSessionNotes: previousSessionSchedule?.teachingSummaryNotes
      ? {
          scheduleTitle: previousSessionSchedule.title,
          date: formatWibDate(previousSessionSchedule.startTime),
          notes: previousSessionSchedule.teachingSummaryNotes,
        }
      : null,
    sessionMonth,
    sessionYear,
    initialScopeCounts,
  };
}

export interface StudentSessionDetailItem {
  id: string;
  title: string;
  scheduleType: string;
  tierLevel: 'KELOMPOK' | 'DESA' | 'DAERAH';
  status: 'SCHEDULED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  dateLabel: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  venuePlaceName?: string | null;
  venueType?: string | null;
  organizationName?: string | null;
  targetClasses: string[];
  targetGenerations: string[];
  teachers: Array<{
    id: string;
    name: string;
    isPrimary: boolean;
    isSubstitute: boolean;
  }>;
  materials: Array<{
    id: string;
    title: string;
    checklistCount: number;
  }>;
  notes?: string | null;
  isSessionActive: boolean;
  isSessionClosed: boolean;
  cutoffMinutes: number;
  lateDeadlineTime: string;
  attendanceStatus: 'HADIR' | 'TERLAMBAT' | 'IZIN' | 'SAKIT' | 'ALPA' | 'NOT_STARTED';
  checkInTime: string | null;
  attendanceMethod?: string | null;
  attendanceNotes?: string | null;
  absenceConfirmationStatus?: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'EXPIRED' | null;
  absenceReasonType?: 'IZIN' | 'SAKIT' | null;
  absenceRequestStatus?: string | null;
  absenceRequestType?: 'IZIN' | 'SAKIT' | null;
  absenceRequestUrl?: string | null;
}

export async function loadStudentScannerData(params: {
  userProfile: PresensiUserProfile;
  requestedScheduleId?: string;
}): Promise<{
  activeSchedule: StudentSessionDetailItem | null;
  todaySchedules: StudentSessionDetailItem[];
  isAlreadyPresent: boolean;
  checkInTime: string | null;
}> {
  const { userProfile, requestedScheduleId } = params;

  const userOrgIds = [
    userProfile.organizationId,
    userProfile.organization?.parentId,
  ].filter(Boolean) as string[];

  if (userOrgIds.length === 0) {
    return {
      activeSchedule: null,
      todaySchedules: [],
      isAlreadyPresent: false,
      checkInTime: null,
    };
  }

  const studentScheduleInclude = {
    organization: { select: { name: true } },
    class: {
      select: {
        id: true,
        name: true,
        generationId: true,
        organizationId: true,
      },
    },
    targetClasses: {
      include: {
        class: {
          select: {
            id: true,
            name: true,
            generationId: true,
            organizationId: true,
          },
        },
      },
    },
    targetGenerations: {
      include: {
        generation: {
          select: { id: true, name: true },
        },
      },
    },
    teachers: {
      include: {
        teacher: {
          select: { id: true, fullName: true, nickname: true },
        },
      },
    },
    scheduleMaterials: {
      orderBy: { slotIndex: 'asc' as const },
      include: {
        material: {
          select: {
            id: true,
            title: true,
            _count: { select: { checklistItems: true } },
          },
        },
      },
    },
    studentAbsenceRequests: {
      where: { studentId: userProfile.id },
      take: 1,
      orderBy: { createdAt: 'desc' as const },
      select: { status: true, absenceType: true },
    },
    attendanceSessions: {
      take: 1,
      orderBy: { createdAt: 'desc' as const },
      include: {
        records: {
          where: { studentId: userProfile.id },
          include: {
            absenceConfirmation: {
              select: { status: true, reasonType: true },
            },
          },
        },
      },
    },
  } as const;

  const mapStudentScheduleDetail = (sched: any): StudentSessionDetailItem => {
    const startMs = new Date(sched.startTime).getTime();
    const endMs = new Date(sched.endTime).getTime();
    const durationMinutes = Math.max(0, Math.round((endMs - startMs) / 60_000));
    const session = sched.attendanceSessions?.[0];
    const myRecord = session?.records?.[0];
    const cutoffMinutes: number = session?.cutoffMinutes ?? 15;
    const lateDeadlineTime = formatWibTime(new Date(startMs + cutoffMinutes * 60_000));

    const absenceConf = myRecord?.absenceConfirmation;
    const absenceReq = sched.studentAbsenceRequests?.[0];

    let attendanceStatus: StudentSessionDetailItem['attendanceStatus'] = 'NOT_STARTED';
    if (myRecord?.status) {
      attendanceStatus = myRecord.status as StudentSessionDetailItem['attendanceStatus'];
    } else if (absenceReq?.status === 'APPROVED') {
      attendanceStatus = absenceReq.absenceType as 'IZIN' | 'SAKIT';
    }

    const checkInTime = myRecord?.checkInTime ? formatWibTime(myRecord.checkInTime) : null;

    const sortedTeachers = [...(sched.teachers || [])]
      .sort((a: any, b: any) => {
        const rank = (t: any) => (t.isPrimary ? 0 : t.isSubstitute ? 1 : 2);
        return rank(a) - rank(b);
      })
      .map((t: any) => ({
        id: t.teacher?.id || t.teacherId,
        name: t.teacher ? getBaseDisplayName(t.teacher) : 'Pengajar',
        isPrimary: Boolean(t.isPrimary),
        isSubstitute: Boolean(t.isSubstitute),
      }));

    const targetClassSet = new Set<string>();
    if (sched.class?.name) targetClassSet.add(sched.class.name);
    for (const tc of sched.targetClasses || []) {
      if (tc.class?.name) targetClassSet.add(tc.class.name);
    }

    const targetGenerations = Array.from(
      new Set<string>(
        (sched.targetGenerations || [])
          .map((tg: any) => tg.generation?.name)
          .filter(Boolean)
      )
    );

    const materials = (sched.scheduleMaterials || [])
      .filter((sm: any) => Boolean(sm.material))
      .map((sm: any) => ({
        id: sm.material.id,
        title: sm.material.title,
        checklistCount: sm.material._count?.checklistItems ?? 0,
      }));

    const isScheduleCompleted = sched.status === 'COMPLETED' || sched.status === 'CANCELLED';
    const isSessionActive = Boolean(session?.isActive && !isScheduleCompleted);
    const isSessionClosed = Boolean(
      isScheduleCompleted || (session && !session.isActive && session.closedAt)
    );

    let absenceRequestUrl: string | null = null;
    const canRequestAbsence =
      !isScheduleCompleted &&
      attendanceStatus !== 'HADIR' &&
      attendanceStatus !== 'TERLAMBAT';

    if (canRequestAbsence) {
      try {
        const token = generateStudentAbsenceRequestToken(
          sched.id,
          userProfile.id,
          userProfile.id,
          'STUDENT',
          72
        );
        absenceRequestUrl = `/izin/ajukan/${token}`;
      } catch (err) {
        console.error('Gagal membuat token izin santri:', err);
      }
    }

    return {
      id: sched.id,
      title: sched.title,
      scheduleType: sched.scheduleType,
      tierLevel: sched.tierLevel,
      status: sched.status,
      dateLabel: formatWibDate(sched.startTime),
      startTime: formatWibTime(sched.startTime),
      endTime: formatWibTime(sched.endTime),
      durationMinutes,
      venuePlaceName: sched.venuePlaceName,
      venueType: sched.venueType,
      organizationName: sched.organization?.name || null,
      targetClasses: Array.from(targetClassSet),
      targetGenerations,
      teachers: sortedTeachers,
      materials,
      notes: sched.notes || null,
      isSessionActive,
      isSessionClosed,
      cutoffMinutes,
      lateDeadlineTime,
      attendanceStatus,
      checkInTime,
      attendanceMethod: myRecord?.method || null,
      attendanceNotes: myRecord?.notes || null,
      absenceConfirmationStatus: absenceConf?.status || null,
      absenceReasonType: (absenceConf?.reasonType as 'IZIN' | 'SAKIT' | null) || null,
      absenceRequestStatus: absenceReq?.status || null,
      absenceRequestType: (absenceReq?.absenceType as 'IZIN' | 'SAKIT' | null) || null,
      absenceRequestUrl,
    };
  };

  const [candidateScheduleRaw, studentClasses] = await Promise.all([
    requestedScheduleId
      ? prisma.schedule.findUnique({
          where: { id: requestedScheduleId },
          include: studentScheduleInclude,
        })
      : Promise.resolve(null),
    prisma.class.findMany({
      where: {
        generationId: userProfile.generationId || undefined,
        OR: [
          { organizationId: userProfile.organizationId || undefined },
          { organizationId: userProfile.organization?.parentId || undefined },
        ],
      },
      select: { id: true },
    }),
  ]);

  let requestedScheduleItem: StudentSessionDetailItem | null = null;
  if (candidateScheduleRaw) {
    const isOrgEligible = userOrgIds.includes(candidateScheduleRaw.organizationId);
    const isApproved =
      !candidateScheduleRaw.approvalStatus ||
      candidateScheduleRaw.approvalStatus === ApprovalStatus.APPROVED;
    const isNotCancelled = candidateScheduleRaw.status !== 'CANCELLED';

    const hasTargetRestrictions =
      Boolean(candidateScheduleRaw.classId) ||
      (candidateScheduleRaw.targetClasses && candidateScheduleRaw.targetClasses.length > 0) ||
      (candidateScheduleRaw.targetGenerations && candidateScheduleRaw.targetGenerations.length > 0);

    const matchesClassOrGen =
      !hasTargetRestrictions ||
      (candidateScheduleRaw.class &&
        candidateScheduleRaw.class.generationId === userProfile.generationId &&
        userOrgIds.includes(candidateScheduleRaw.class.organizationId)) ||
      candidateScheduleRaw.targetClasses?.some(
        (tc: any) =>
          tc.class?.generationId === userProfile.generationId &&
          userOrgIds.includes(tc.class?.organizationId)
      ) ||
      candidateScheduleRaw.targetGenerations?.some(
        (tg: any) => tg.generationId === userProfile.generationId
      );

    if (isOrgEligible && matchesClassOrGen && isApproved && isNotCancelled) {
      requestedScheduleItem = mapStudentScheduleDetail(candidateScheduleRaw);
    }
  }

  const studentClassIds = studentClasses.map((c) => c.id);
  const { startOfToday, endOfToday } = getWibTodayRange();

  const studentScheduleBaseWhere = {
    organizationId: { in: userOrgIds },
    OR: [{ approvalStatus: ApprovalStatus.APPROVED }, { approvalStatus: null }],
    AND: [
      {
        OR: [
          ...(studentClassIds.length > 0
            ? [
                { classId: { in: studentClassIds } },
                { targetClasses: { some: { classId: { in: studentClassIds } } } },
              ]
            : []),
          ...(userProfile.generationId
            ? [
                { targetGenerations: { some: { generationId: userProfile.generationId } } },
                { class: { generationId: userProfile.generationId } },
              ]
            : []),
          {
            classId: null,
            targetClasses: { none: {} },
            targetGenerations: { none: {} },
          },
        ],
      },
    ],
  };

  const todaySchedulesRaw = await prisma.schedule.findMany({
    where: {
      ...studentScheduleBaseWhere,
      status: { in: ['ACTIVE', 'SCHEDULED', 'COMPLETED'] },
      startTime: { gte: startOfToday, lte: endOfToday },
    },
    orderBy: { startTime: 'asc' },
    include: studentScheduleInclude,
  });

  const todaySchedules = todaySchedulesRaw.map(mapStudentScheduleDetail);

  let activeSchedule: StudentSessionDetailItem | null = requestedScheduleItem;

  if (!activeSchedule) {
    activeSchedule =
      todaySchedules.find(
        (s) =>
          s.status === 'ACTIVE' &&
          s.attendanceStatus !== 'HADIR' &&
          s.attendanceStatus !== 'TERLAMBAT' &&
          s.attendanceStatus !== 'IZIN' &&
          s.attendanceStatus !== 'SAKIT'
      ) ||
      todaySchedules.find((s) => s.status === 'ACTIVE') ||
      todaySchedules.find((s) => s.status === 'SCHEDULED') ||
      null;

    if (!activeSchedule) {
      const fallbackActiveRaw = await prisma.schedule.findFirst({
        where: {
          ...studentScheduleBaseWhere,
          status: 'ACTIVE',
        },
        orderBy: { startTime: 'desc' },
        include: studentScheduleInclude,
      });

      if (fallbackActiveRaw) {
        activeSchedule = mapStudentScheduleDetail(fallbackActiveRaw);
      } else {
        activeSchedule = todaySchedules[0] || null;
      }
    }
  }

  const isAlreadyPresent = Boolean(
    activeSchedule &&
      (activeSchedule.attendanceStatus === 'HADIR' ||
        activeSchedule.attendanceStatus === 'TERLAMBAT')
  );

  return {
    activeSchedule,
    todaySchedules,
    isAlreadyPresent,
    checkInTime: activeSchedule?.checkInTime ?? null,
  };
}

export async function loadParentMonitorData(userProfile: PresensiUserProfile) {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const children = userProfile.children || [];
  const childStudentIds = children.map((c) => c.student.id);
  const { startOfToday: startOfDay, endOfToday: endOfDay } = getWibTodayRange();

  const [allPastRecords, absenceHistory, allClasses] = await Promise.all([
    childStudentIds.length > 0
      ? prisma.attendanceRecord.findMany({
          where: {
            studentId: { in: childStudentIds },
            createdAt: { gte: thirtyDaysAgo },
          },
          select: {
            studentId: true,
            status: true,
          },
        })
      : Promise.resolve([]),
    getParentAbsenceHistory(undefined, userProfile.id),
    children.length > 0
      ? prisma.class.findMany({
          where: {
            OR: children.map((c) => ({
              generationId: c.student.generationId || undefined,
              organizationId: {
                in: [
                  c.student.organizationId,
                  c.student.organization?.parentId,
                ].filter(Boolean) as string[],
              },
            })),
          },
          select: { id: true, name: true, generationId: true, organizationId: true },
        })
      : Promise.resolve([]),
  ]);

  const pastRecordsByStudent = new Map<string, Array<{ status: string }>>();
  for (const rec of allPastRecords) {
    const list = pastRecordsByStudent.get(rec.studentId) || [];
    list.push(rec);
    pastRecordsByStudent.set(rec.studentId, list);
  }

  const childDisplayNameMap = buildDisambiguatedDisplayNameMap(
    children.map((c) => c.student),
    (s) => s.id
  );

  const childrenData: ChildAttendanceSummary[] = await Promise.all(
    children.map(async (c) => {
      const student = c.student;
      const studentOrgIds = [
        student.organizationId,
        student.organization?.parentId,
      ].filter(Boolean) as string[];
      const studentClasses = allClasses.filter(
        (cls) =>
          (!cls.generationId || cls.generationId === student.generationId) &&
          cls.organizationId &&
          studentOrgIds.includes(cls.organizationId)
      );
      const studentClass = studentClasses[0];
      const studentClassIds = studentClasses.map((cls) => cls.id);

      const scheduleWhere: any = {
        status: { in: ['ACTIVE', 'SCHEDULED', 'COMPLETED'] },
        startTime: { gte: startOfDay, lte: endOfDay },
        organizationId: { in: studentOrgIds },
        OR: [{ approvalStatus: 'APPROVED' }, { approvalStatus: null }],
        AND: [
          {
            OR: [
              ...(studentClassIds.length > 0
                ? [
                    { classId: { in: studentClassIds } },
                    { targetClasses: { some: { classId: { in: studentClassIds } } } },
                  ]
                : []),
              ...(student.generationId
                ? [
                    { targetGenerations: { some: { generationId: student.generationId } } },
                    { class: { generationId: student.generationId } },
                  ]
                : []),
              {
                classId: null,
                targetClasses: { none: {} },
                targetGenerations: { none: {} },
              },
            ],
          },
        ],
      };

      const todaySchedulesRaw = await prisma.schedule.findMany({
        where: scheduleWhere,
        orderBy: { startTime: 'asc' },
        include: {
          teachers: {
            include: {
              teacher: { select: { fullName: true, nickname: true } },
            },
          },
          scheduleMaterials: {
            include: {
              material: { select: { title: true } },
            },
          },
          attendanceSessions: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            include: {
              records: {
                where: { studentId: student.id },
              },
            },
          },
        },
      });

      const todaySchedules: ChildDailySessionItem[] = todaySchedulesRaw.map((sched) => {
        const primaryTeacher =
          sched.teachers.find((t) => t.isPrimary) || sched.teachers[0];
        const session = sched.attendanceSessions?.[0];
        const record = session?.records?.[0];

        let statusVal: ChildDailySessionItem['attendanceStatus'] = 'NOT_STARTED';
        if (record) {
          statusVal = record.status as ChildDailySessionItem['attendanceStatus'];
        } else if (sched.status === 'ACTIVE') {
          statusVal = 'ALPA';
        }

        return {
          schedule: {
            scheduleId: sched.id,
            scheduleTitle: sched.title,
            startTime: formatWibTime(sched.startTime),
            endTime: formatWibTime(sched.endTime),
            venueName: sched.venuePlaceName,
            teacherName: primaryTeacher?.teacher
              ? getBaseDisplayName(primaryTeacher.teacher)
              : undefined,
            isSubstitute: primaryTeacher?.isSubstitute,
            status: sched.status as 'ACTIVE' | 'SCHEDULED' | 'COMPLETED',
            materialTitles: sched.scheduleMaterials.map((sm) => sm.material.title),
            cutoffMinutes: session?.cutoffMinutes ?? 15,
          },
          attendanceStatus: statusVal,
          checkInTime: record?.checkInTime ? formatWibTime(record.checkInTime) : null,
          notes: record?.notes ?? null,
        };
      });

      // Prioritaskan sesi ACTIVE / belum hadir di todaySchedule agar ringkas & backward-compatible
      const primaryItem =
        todaySchedules.find(
          (item) =>
            item.schedule.status === 'ACTIVE' &&
            item.attendanceStatus !== 'HADIR' &&
            item.attendanceStatus !== 'TERLAMBAT'
        ) ||
        todaySchedules.find((item) => item.schedule.status === 'ACTIVE') ||
        todaySchedules.find((item) => item.schedule.status === 'SCHEDULED') ||
        todaySchedules[0] ||
        null;

      const todayAttendanceStatus = primaryItem ? primaryItem.attendanceStatus : 'NOT_STARTED';
      const todayCheckInTime = primaryItem?.checkInTime ?? null;
      const todayNotes = primaryItem?.notes ?? null;
      const childScheduleInfo: ChildScheduleInfo | null = primaryItem ? primaryItem.schedule : null;

      const pastRecords = pastRecordsByStudent.get(student.id) || [];
      const totalSessions = pastRecords.length;
      const hadirCount = pastRecords.filter(
        (r) => r.status === 'HADIR' || r.status === 'TERLAMBAT'
      ).length;
      const izinCount = pastRecords.filter((r) => r.status === 'IZIN').length;
      const sakitCount = pastRecords.filter((r) => r.status === 'SAKIT').length;
      const alpaCount = pastRecords.filter((r) => r.status === 'ALPA').length;
      const attendanceRate =
        totalSessions > 0 ? Math.round((hadirCount / totalSessions) * 100) : 100;

      return {
        id: student.id,
        fullName: student.fullName,
        nickname: student.nickname,
        displayName: childDisplayNameMap.get(student.id) || getBaseDisplayName(student),
        generationName: student.generation?.name || 'Santri',
        className: studentClass?.name,
        organizationName: student.organization?.name,
        todaySchedule: childScheduleInfo,
        todayAttendanceStatus,
        todayCheckInTime,
        todayNotes,
        todaySchedules,
        monthlyStats: {
          totalSessions,
          hadirCount,
          izinCount,
          sakitCount,
          alpaCount,
          attendanceRate,
        },
      };
    })
  );

  return { childrenData, absenceHistory };
}

export interface PjTerritorySessionItem {
  scheduleId: string;
  sessionId: string | null;
  title: string;
  status: 'ACTIVE' | 'SCHEDULED' | 'COMPLETED';
  isSessionActive: boolean;
  startTime: string;
  endTime: string;
  dateLabel: string;
  venueName: string;
  organizationId: string;
  organizationName: string;
  organizationType: string;
  teacherNames: string[];
  hadirCount: number;
  terlambatCount: number;
  izinCount: number;
  sakitCount: number;
  alpaCount: number;
  totalRecorded: number;
  pendingLeaveCount: number;
  cutoffMinutes: number;
}

export interface PjTerritoryOrgOption {
  id: string;
  name: string;
  type: string;
}

export async function loadPjTerritorySessions(
  roleCodes: UserRole[],
  organizationId: string | null | undefined
): Promise<{
  sessions: PjTerritorySessionItem[];
  organizations: PjTerritoryOrgOption[];
  pendingLeaveTotal: number;
  summary: {
    activeCount: number;
    scheduledCount: number;
    completedCount: number;
    attendanceRate: number;
  };
}> {
  const scopedOrgIds = await getScopedOrganizationIds(roleCodes, organizationId ?? null);
  const { startOfToday, endOfToday } = getWibTodayRange();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const startOfPast7Days = new Date(startOfToday.getTime() - sevenDaysMs);
  const endOfNext7Days = new Date(endOfToday.getTime() + sevenDaysMs);

  const orgFilter = scopedOrgIds ? { organizationId: { in: scopedOrgIds } } : {};

  const [rawSchedules, organizations] = await Promise.all([
    prisma.schedule.findMany({
      where: {
        ...orgFilter,
        OR: [{ approvalStatus: ApprovalStatus.APPROVED }, { approvalStatus: null }],
        AND: [
          {
            OR: [
              { status: 'ACTIVE' },
              {
                status: 'SCHEDULED',
                startTime: { gte: startOfToday, lte: endOfNext7Days },
              },
              {
                status: 'COMPLETED',
                startTime: { gte: startOfPast7Days, lte: endOfNext7Days },
              },
            ],
          },
        ],
      },
      include: {
        organization: { select: { id: true, name: true, type: true } },
        teachers: {
          include: { teacher: { select: { fullName: true, nickname: true } } },
          orderBy: { isPrimary: 'desc' },
        },
        attendanceSessions: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: {
            records: {
              select: {
                status: true,
                absenceConfirmation: { select: { status: true } },
              },
            },
          },
        },
      },
      orderBy: [{ startTime: 'asc' }],
    }),
    prisma.organization.findMany({
      where: scopedOrgIds ? { id: { in: scopedOrgIds } } : {},
      select: { id: true, name: true, type: true },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    }),
  ]);

  const statusPriority = (status: string) =>
    status === 'ACTIVE' ? 0 : status === 'SCHEDULED' ? 1 : 2;

  const schedules = [...rawSchedules].sort((a, b) => {
    const rankDiff = statusPriority(a.status) - statusPriority(b.status);
    if (rankDiff !== 0) return rankDiff;
    if (a.status === 'COMPLETED') {
      return b.startTime.getTime() - a.startTime.getTime();
    }
    return a.startTime.getTime() - b.startTime.getTime();
  });

  let pendingLeaveTotal = 0;
  let totalHadirOrLate = 0;
  let totalAllRecords = 0;

  const sessions: PjTerritorySessionItem[] = schedules.map((s) => {
    const sess = s.attendanceSessions?.[0] || null;
    const records = sess?.records || [];
    const hadirCount = records.filter((r) => r.status === 'HADIR').length;
    const terlambatCount = records.filter((r) => r.status === 'TERLAMBAT').length;
    const izinCount = records.filter((r) => r.status === 'IZIN').length;
    const sakitCount = records.filter((r) => r.status === 'SAKIT').length;
    const alpaCount = records.filter((r) => r.status === 'ALPA').length;
    const pendingLeaveCount = records.filter(
      (r) => r.absenceConfirmation?.status === 'PENDING'
    ).length;

    pendingLeaveTotal += pendingLeaveCount;
    totalHadirOrLate += countEquivalentPresent({
      hadir: hadirCount,
      terlambat: terlambatCount,
      izin: izinCount,
      sakit: sakitCount,
    });
    totalAllRecords += records.length;

    return {
      scheduleId: s.id,
      sessionId: sess?.id ?? null,
      title: s.title,
      status: (s.status === 'ACTIVE' || s.status === 'COMPLETED' ? s.status : 'SCHEDULED') as
        | 'ACTIVE'
        | 'SCHEDULED'
        | 'COMPLETED',
      isSessionActive: Boolean(sess?.isActive),
      startTime: formatWibTime(s.startTime),
      endTime: formatWibTime(s.endTime),
      dateLabel: formatWibDate(s.startTime),
      venueName: s.venuePlaceName || 'Lokasi Pengajian',
      organizationId: s.organization.id,
      organizationName: s.organization.name,
      organizationType: s.organization.type,
      teacherNames: s.teachers.map((t) => getBaseDisplayName(t.teacher)),
      hadirCount,
      terlambatCount,
      izinCount,
      sakitCount,
      alpaCount,
      totalRecorded: records.length,
      pendingLeaveCount,
      cutoffMinutes: sess?.cutoffMinutes ?? 15,
    };
  });

  return {
    sessions,
    organizations,
    pendingLeaveTotal,
    summary: {
      activeCount: sessions.filter((s) => s.status === 'ACTIVE').length,
      scheduledCount: sessions.filter((s) => s.status === 'SCHEDULED').length,
      completedCount: sessions.filter((s) => s.status === 'COMPLETED').length,
      attendanceRate:
        totalAllRecords > 0 ? Math.round((totalHadirOrLate / totalAllRecords) * 100) : 0,
    },
  };
}
