import prisma from '@/lib/prisma';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { buildDisambiguatedDisplayNameMap } from '@/lib/student-name';
import type {
  AttendanceStatus,
  ChecklistProgressStatus,
  Gender,
  StudentAbsenceType,
  TierLevel,
  UserRole,
} from '@prisma/client';
import type {
  ScheduleChecklistItemProgress,
  ScheduleMaterialProgress,
  StudentSessionAttendanceStatus,
} from '@/components/jadwal/detail/scheduleDetailTypes';

const DETAIL_MANAGER_ROLES: UserRole[] = [
  'ADMIN_MASTER',
  'PJ_DAERAH',
  'PJ_DESA',
  'PJ_KELOMPOK',
];

export interface NormalizedTargetClass {
  id: string;
  name: string;
  tierLevel: string;
  organizationId: string;
  generationId: string;
  generationName: string | null;
  homeroomTeacherId?: string | null;
}

export interface ScheduleCohortStudent {
  id: string;
  fullName: string;
  nickname: string | null;
  gender: Gender;
  organizationId: string | null;
  generationId: string | null;
  generationName: string | null;
  classId: string | null;
  className: string | null;
}

/**
 * Mengumpulkan ID organisasi induk beserta seluruh organisasi anak di bawahnya
 * (Desa -> Kelompok, Daerah -> Desa -> Kelompok).
 */
export async function resolveDescendantOrgIds(
  organizationId: string | null | undefined,
  tierOrOrgType: TierLevel | string | null | undefined
): Promise<string[]> {
  if (!organizationId) return [];
  const orgIds = [organizationId];

  if (tierOrOrgType === 'DESA') {
    const childOrgs = await prisma.organization.findMany({
      where: { parentId: organizationId },
      select: { id: true },
    });
    orgIds.push(...childOrgs.map((c) => c.id));
  } else if (tierOrOrgType === 'DAERAH') {
    const desaOrgs = await prisma.organization.findMany({
      where: { parentId: organizationId },
      select: { id: true },
    });
    const desaIds = desaOrgs.map((d) => d.id);
    orgIds.push(...desaIds);

    if (desaIds.length > 0) {
      const kelompokOrgs = await prisma.organization.findMany({
        where: { parentId: { in: desaIds } },
        select: { id: true },
      });
      orgIds.push(...kelompokOrgs.map((k) => k.id));
    }
  }

  return Array.from(new Set(orgIds));
}

/**
 * Mengekstrak daftar kelas target unik dari schedule (`targetClasses` atau fallback `class`).
 */
export function extractScheduleTargetClasses(schedule: {
  class?: {
    id: string;
    name: string;
    tierLevel: string;
    organizationId: string;
    generationId: string;
    homeroomTeacherId?: string | null;
    generation?: { name: string | null } | null;
  } | null;
  targetClasses?: Array<{
    class?: {
      id: string;
      name: string;
      tierLevel: string;
      organizationId: string;
      generationId: string;
      homeroomTeacherId?: string | null;
      generation?: { name: string | null } | null;
    } | null;
  }> | null;
}): NormalizedTargetClass[] {
  const seen = new Set<string>();
  const result: NormalizedTargetClass[] = [];

  if (schedule.targetClasses && schedule.targetClasses.length > 0) {
    for (const tc of schedule.targetClasses) {
      if (tc.class && !seen.has(tc.class.id)) {
        seen.add(tc.class.id);
        result.push({
          id: tc.class.id,
          name: tc.class.name,
          tierLevel: tc.class.tierLevel,
          organizationId: tc.class.organizationId,
          generationId: tc.class.generationId,
          generationName: tc.class.generation?.name || null,
          homeroomTeacherId: tc.class.homeroomTeacherId,
        });
      }
    }
  } else if (schedule.class && !seen.has(schedule.class.id)) {
    seen.add(schedule.class.id);
    result.push({
      id: schedule.class.id,
      name: schedule.class.name,
      tierLevel: schedule.class.tierLevel,
      organizationId: schedule.class.organizationId,
      generationId: schedule.class.generationId,
      generationName: schedule.class.generation?.name || null,
      homeroomTeacherId: schedule.class.homeroomTeacherId,
    });
  }

  return result;
}

/**
 * Memeriksa apakah santri dengan kombinasi organisasi & jenjang termasuk peserta jadwal.
 */
export function doesParticipantMatchScheduleScope(params: {
  schedule: {
    organizationId: string;
    targetScope: string;
    class?: { organizationId: string; generationId: string } | null;
    targetClasses?: Array<{
      class?: { organizationId: string; generationId: string } | null;
    }> | null;
    targetGenerations?: Array<{ generationId: string }> | null;
  };
  personOrgId?: string | null;
  personParentOrgId?: string | null;
  personGrandParentOrgId?: string | null;
  personGenId?: string | null;
}): boolean {
  const { schedule, personOrgId, personParentOrgId, personGrandParentOrgId, personGenId } = params;
  const personOrgSet = new Set(
    [personOrgId, personParentOrgId, personGrandParentOrgId].filter(Boolean) as string[]
  );
  if (personOrgSet.size === 0) return false;

  const scheduleClassList = [
    ...(schedule.targetClasses || []).map((tc) => tc.class).filter(Boolean),
    ...((schedule.targetClasses?.length ?? 0) === 0 && schedule.class ? [schedule.class] : []),
  ] as Array<{ organizationId: string; generationId: string }>;

  if (schedule.targetScope === 'KELAS' || scheduleClassList.length > 0) {
    return scheduleClassList.some(
      (cls) =>
        personOrgSet.has(cls.organizationId) &&
        (!cls.generationId || cls.generationId === personGenId)
    );
  }

  const scheduleGenIdSet = new Set<string>(
    (schedule.targetGenerations || []).map((tg) => tg.generationId)
  );
  if (schedule.targetScope === 'GENERASI' && scheduleGenIdSet.size > 0) {
    return (
      personOrgSet.has(schedule.organizationId) &&
      Boolean(personGenId && scheduleGenIdSet.has(personGenId))
    );
  }

  return personOrgSet.has(schedule.organizationId);
}

/**
 * Mengevaluasi otorisasi pemirsa jadwal (kolektif vs peserta/orang tua).
 */
export async function authorizeScheduleViewer(params: {
  schedule: {
    organizationId: string;
    tierLevel: TierLevel;
    targetScope: string;
    approvalStatus: string | null;
    requestedByUserId: string | null;
    teachers: Array<{ teacherId: string }>;
    class?: {
      id: string;
      organizationId: string;
      generationId: string;
      homeroomTeacherId?: string | null;
    } | null;
    targetClasses?: Array<{
      class?: {
        id: string;
        organizationId: string;
        generationId: string;
        homeroomTeacherId?: string | null;
      } | null;
    }> | null;
    targetGenerations?: Array<{ generationId: string }> | null;
  };
  actorUserId: string;
  allRoleCodes: UserRole[];
  userProfile: {
    id: string;
    organizationId: string | null;
    generationId: string | null;
    organization?: {
      parentId?: string | null;
      parent?: { parentId?: string | null } | null;
    } | null;
    children?: Array<{
      student: {
        id: string;
        organizationId: string | null;
        generationId: string | null;
        organization?: {
          parentId?: string | null;
          parent?: { parentId?: string | null } | null;
        } | null;
      } | null;
    }> | null;
  };
}) {
  const { schedule, actorUserId, allRoleCodes, userProfile } = params;
  const isApprovedOrDefault = !schedule.approvalStatus || schedule.approvalStatus === 'APPROVED';

  const isAllManager = allRoleCodes.some((r) => DETAIL_MANAGER_ROLES.includes(r));
  const scopedManageOrgIds = isAllManager
    ? await getScopedOrganizationIds(allRoleCodes, userProfile.organizationId || null)
    : null;
  const isInManagerOrgScope =
    isAllManager &&
    (scopedManageOrgIds === null || scopedManageOrgIds.includes(schedule.organizationId));

  const isAssignedTeacher = schedule.teachers.some((t) => t.teacherId === actorUserId);
  const isHomeroomTeacher =
    schedule.class?.homeroomTeacherId === actorUserId ||
    Boolean(schedule.targetClasses?.some((tc) => tc.class?.homeroomTeacherId === actorUserId));
  const isOwnerOfProposal = schedule.requestedByUserId === actorUserId;

  const isTeacherViewer = isApprovedOrDefault
    ? isAssignedTeacher || isHomeroomTeacher || isOwnerOfProposal
    : isOwnerOfProposal;

  const userOrgAncestors = [
    userProfile.organizationId,
    userProfile.organization?.parentId,
    userProfile.organization?.parent?.parentId,
  ].filter(Boolean) as string[];
  const isManagerParentOrgEventViewer =
    isApprovedOrDefault &&
    isAllManager &&
    schedule.tierLevel !== 'KELOMPOK' &&
    userOrgAncestors.includes(schedule.organizationId);

  const isCollectiveAuthorized =
    isInManagerOrgScope || isTeacherViewer || isManagerParentOrgEventViewer;

  const ownOrChildStudentIds = new Set<string>();
  const isAllSantriRole =
    allRoleCodes.includes('SANTRI') ||
    (Boolean(userProfile.generationId) &&
      Boolean(userProfile.organizationId) &&
      !isAllManager &&
      !allRoleCodes.some((r) => ['PENGAJAR', 'WALI_KELAS'].includes(r)));

  const isStudentViewer =
    isApprovedOrDefault &&
    isAllSantriRole &&
    doesParticipantMatchScheduleScope({
      schedule,
      personOrgId: userProfile.organizationId,
      personParentOrgId: userProfile.organization?.parentId,
      personGrandParentOrgId: userProfile.organization?.parent?.parentId,
      personGenId: userProfile.generationId,
    });
  if (isStudentViewer) {
    ownOrChildStudentIds.add(userProfile.id);
  }

  let isParentViewer = false;
  if (
    isApprovedOrDefault &&
    (allRoleCodes.includes('ORANG_TUA') || (userProfile.children?.length ?? 0) > 0)
  ) {
    for (const rel of userProfile.children || []) {
      const child = rel.student;
      if (!child) continue;
      const matches = doesParticipantMatchScheduleScope({
        schedule,
        personOrgId: child.organizationId,
        personParentOrgId: child.organization?.parentId,
        personGrandParentOrgId: child.organization?.parent?.parentId,
        personGenId: child.generationId,
      });
      if (matches) {
        isParentViewer = true;
        ownOrChildStudentIds.add(child.id);
      }
    }
  }

  return {
    isInManagerOrgScope,
    isTeacherViewer,
    isManagerParentOrgEventViewer,
    isCollectiveAuthorized,
    isStudentViewer,
    isParentViewer,
    isParticipantOrParent: isStudentViewer || isParentViewer,
    ownOrChildStudentIds,
  };
}

/**
 * Mengambil seluruh santri aktif sasaran jadwal beserta pemetaan kelas & jenjangnya.
 * Dapat dibatasi ke satu `classFilterId` atau `generationFilterId` untuk efisiensi query lazy.
 */
export async function resolveScheduleCohortStudents(
  schedule: {
    organizationId: string;
    tierLevel: TierLevel;
    targetScope: string;
    organization?: { type?: string | null } | null;
    class?: {
      id: string;
      name: string;
      tierLevel: string;
      organizationId: string;
      generationId: string;
      generation?: { name: string | null } | null;
    } | null;
    targetClasses?: Array<{
      class?: {
        id: string;
        name: string;
        tierLevel: string;
        organizationId: string;
        generationId: string;
        generation?: { name: string | null } | null;
      } | null;
    }> | null;
    targetGenerations?: Array<{ generationId: string }> | null;
  },
  options?: {
    classFilterId?: string | null;
    generationFilterId?: string | null;
  }
) {
  const rawTargetClasses = extractScheduleTargetClasses(schedule);
  const classStudentsMap = new Map<string, string[]>();
  const students: ScheduleCohortStudent[] = [];

  const targetClassId = options?.classFilterId || null;
  const targetGenId = options?.generationFilterId || null;

  if (rawTargetClasses.length > 0) {
    const selectedClasses = targetClassId
      ? rawTargetClasses.filter((cls) => cls.id === targetClassId)
      : targetGenId
        ? rawTargetClasses.filter((cls) => cls.generationId === targetGenId)
        : rawTargetClasses;

    if (selectedClasses.length > 0) {
      const classConditions = selectedClasses.map((cls) => ({
        organizationId: cls.organizationId,
        generationId: cls.generationId,
      }));

      const rows = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          roles: { some: { role: 'SANTRI' } },
          OR: classConditions,
        },
        select: {
          id: true,
          fullName: true,
          nickname: true,
          gender: true,
          organizationId: true,
          generationId: true,
          generation: { select: { name: true } },
        },
        orderBy: [{ fullName: 'asc' }],
      });

      selectedClasses.forEach((cls) => {
        const matching = rows.filter(
          (s) => s.organizationId === cls.organizationId && s.generationId === cls.generationId
        );
        classStudentsMap.set(
          cls.id,
          matching.map((s) => s.id)
        );
      });

      for (const s of rows) {
        const matchedCls = selectedClasses.find(
          (cls) => cls.organizationId === s.organizationId && cls.generationId === s.generationId
        );
        students.push({
          id: s.id,
          fullName: s.fullName,
          nickname: s.nickname,
          gender: s.gender,
          organizationId: s.organizationId,
          generationId: s.generationId,
          generationName: s.generation?.name || matchedCls?.generationName || null,
          classId: matchedCls?.id || null,
          className: matchedCls?.name || null,
        });
      }
    }
  } else {
    const orgIds = await resolveDescendantOrgIds(
      schedule.organizationId,
      schedule.organization?.type || schedule.tierLevel
    );
    const scheduleGenIds =
      schedule.targetScope === 'GENERASI' && (schedule.targetGenerations?.length ?? 0) > 0
        ? (schedule.targetGenerations || []).map((tg) => tg.generationId)
        : [];
    const effectiveGenIds = targetGenId
      ? scheduleGenIds.length > 0
        ? scheduleGenIds.filter((id) => id === targetGenId)
        : [targetGenId]
      : scheduleGenIds;

    const rows =
      orgIds.length > 0 && (!targetGenId || effectiveGenIds.length > 0)
        ? await prisma.user.findMany({
            where: {
              status: 'ACTIVE',
              organizationId: { in: orgIds },
              roles: { some: { role: 'SANTRI' } },
              ...(effectiveGenIds.length > 0 ? { generationId: { in: effectiveGenIds } } : {}),
            },
            select: {
              id: true,
              fullName: true,
              nickname: true,
              gender: true,
              organizationId: true,
              generationId: true,
              generation: { select: { name: true } },
            },
            orderBy: [{ fullName: 'asc' }],
          })
        : [];

    for (const s of rows) {
      students.push({
        id: s.id,
        fullName: s.fullName,
        nickname: s.nickname,
        gender: s.gender,
        organizationId: s.organizationId,
        generationId: s.generationId,
        generationName: s.generation?.name || null,
        classId: null,
        className: null,
      });
    }
  }

  const isCombinedClassSchedule = rawTargetClasses.length > 1;
  const activeTargetClasses = isCombinedClassSchedule
    ? rawTargetClasses.filter((cls) => (classStudentsMap.get(cls.id)?.length || 0) > 0)
    : rawTargetClasses;

  const displayNameMap = buildDisambiguatedDisplayNameMap(students);

  return {
    rawTargetClasses,
    activeTargetClasses,
    isCombinedClassSchedule,
    classStudentsMap,
    students,
    displayNameMap,
  };
}

/**
 * Menggabungkan materi eksplisit jadwal + target kurikulum bulanan aktif (WIB) secara konsisten.
 */
export async function resolveScheduleMaterialsForSession(params: {
  schedule: {
    id: string;
    startTime: Date;
    organizationId: string;
    class?: { generationId: string } | null;
    scheduleMaterials?: any[];
    targetGenerations?: Array<{ generationId: string }> | null;
  };
  activeTargetClasses: NormalizedTargetClass[];
  isCombinedClassSchedule: boolean;
}) {
  const { schedule, activeTargetClasses, isCombinedClassSchedule } = params;
  const sessionWibDate = new Date(
    schedule.startTime.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' })
  );
  const sessionYear = sessionWibDate.getFullYear();
  const sessionMonth = sessionWibDate.getMonth() + 1;

  const scheduleGenIds = new Set<string>();
  if (isCombinedClassSchedule) {
    activeTargetClasses.forEach((cls) => {
      if (cls.generationId) scheduleGenIds.add(cls.generationId);
    });
  } else {
    schedule.targetGenerations?.forEach((tg) => scheduleGenIds.add(tg.generationId));
    activeTargetClasses.forEach((cls) => {
      if (cls.generationId) scheduleGenIds.add(cls.generationId);
    });
    if (schedule.class?.generationId) {
      scheduleGenIds.add(schedule.class.generationId);
    }
  }

  const filteredExplicitMaterials = isCombinedClassSchedule
    ? (schedule.scheduleMaterials || []).filter((sm: any) => {
        const matGenId = sm.material?.targetGeneration?.id || sm.material?.targetGenerationId;
        return Boolean(matGenId && scheduleGenIds.has(matGenId));
      })
    : schedule.scheduleMaterials || [];

  const shouldFetchMonthlyTargets = !isCombinedClassSchedule || scheduleGenIds.size > 0;
  const monthlyTargets = shouldFetchMonthlyTargets
    ? await prisma.materialMonthlyTarget.findMany({
        where: {
          ...(scheduleGenIds.size > 0 ? { generationId: { in: Array.from(scheduleGenIds) } } : {}),
          year: sessionYear,
          month: sessionMonth,
          isActive: true,
          OR: [
            { organizationId: null },
            { tierLevel: 'DAERAH' },
            ...(schedule.organizationId ? [{ organizationId: schedule.organizationId }] : []),
          ],
        },
        include: {
          material: {
            include: {
              targetGeneration: {
                select: { id: true, name: true, code: true },
              },
              checklistItems: {
                select: {
                  id: true,
                  itemTitle: true,
                  description: true,
                  completionTierLevel: true,
                  pointsWeight: true,
                  orderIndex: true,
                },
                orderBy: { orderIndex: 'asc' },
              },
            },
          },
        },
        orderBy: { orderIndex: 'asc' },
      })
    : [];

  const existingMaterialIds = new Set(
    filteredExplicitMaterials.map((sm: any) => sm.material?.id).filter(Boolean)
  );

  const monthlyTargetItems = monthlyTargets
    .filter((mt) => !existingMaterialIds.has(mt.material.id))
    .map((mt, idx) => ({
      id: `monthly-${mt.id}`,
      slotIndex: filteredExplicitMaterials.length + idx,
      materialId: mt.materialId,
      scheduleId: schedule.id,
      isMonthlyTarget: true,
      material: mt.material,
    }));

  return [
    ...filteredExplicitMaterials.map((sm: any) => ({
      ...sm,
      isMonthlyTarget: false,
    })),
    ...monthlyTargetItems,
  ];
}

/**
 * Menyaring ID santri yang menjadi sasaran materi berdasarkan `targetGenerationId`.
 */
export function resolveMaterialTargetStudentIds(params: {
  materialGenerationId?: string | null;
  candidateStudentIds: string[];
  studentGenerationMap: Map<string, string | null>;
  isCombinedMultiGeneration: boolean;
}): string[] {
  const {
    materialGenerationId,
    candidateStudentIds,
    studentGenerationMap,
    isCombinedMultiGeneration,
  } = params;

  if (!materialGenerationId) {
    return candidateStudentIds;
  }

  const matched = candidateStudentIds.filter(
    (sId) => studentGenerationMap.get(sId) === materialGenerationId
  );

  if (matched.length > 0) {
    return matched;
  }

  // Pada sesi gabungan multi-jenjang, materi jenjang tertentu tidak dibebankan ke jenjang lain.
  return isCombinedMultiGeneration ? [] : candidateStudentIds;
}

/**
 * Menghitung agregat ketuntasan materi dan tiap sub-capaian untuk sekumpulan santri.
 */
export function computeCollectiveMaterialsProgress(params: {
  materials: any[];
  scopedStudentIds: string[];
  studentGenerationMap: Map<string, string | null>;
  isCombinedMultiGeneration: boolean;
  progressRecords: Array<{
    checklistItemId: string;
    studentId: string;
    score: number | null;
    isCompleted: boolean;
  }>;
}): Record<string, ScheduleMaterialProgress> {
  const {
    materials,
    scopedStudentIds,
    studentGenerationMap,
    isCombinedMultiGeneration,
    progressRecords,
  } = params;

  const result: Record<string, ScheduleMaterialProgress> = {};

  for (const mat of materials) {
    const items = mat.checklistItems || [];
    const totalItems = items.length;
    const matGenId = mat.targetGeneration?.id || mat.targetGenerationId || null;

    const relevantStudentIds = resolveMaterialTargetStudentIds({
      materialGenerationId: matGenId,
      candidateStudentIds: scopedStudentIds,
      studentGenerationMap,
      isCombinedMultiGeneration,
    });
    const studentSet = new Set(relevantStudentIds);
    const N = relevantStudentIds.length;
    const checklistItemsProgress: Record<string, ScheduleChecklistItemProgress> = {};

    if (N === 0 || totalItems === 0) {
      for (const item of items) {
        checklistItemsProgress[item.id] = {
          checklistItemId: item.id,
          totalStudents: N,
          completedCount: 0,
          percentage: 0,
          averageScore: 0,
        };
      }
      result[mat.id] = {
        materialId: mat.id,
        totalItems,
        completedItemsSum: 0,
        totalPossibleCompletions: totalItems * N,
        percentage: 0,
        averageScore: 0,
        totalStudents: N,
        completedStudents: 0,
        checklistItemsProgress,
      };
      continue;
    }

    let completedItemsSum = 0;
    const allMaterialScores: number[] = [];
    const studentCompletedItemCounts = new Map<string, number>();

    for (const item of items) {
      const itemRecords = progressRecords.filter(
        (p) => p.checklistItemId === item.id && studentSet.has(p.studentId)
      );

      let itemCompletedCount = 0;
      const itemScores: number[] = [];

      for (const rec of itemRecords) {
        if (rec.isCompleted) {
          itemCompletedCount++;
          studentCompletedItemCounts.set(
            rec.studentId,
            (studentCompletedItemCounts.get(rec.studentId) || 0) + 1
          );
          if (typeof rec.score === 'number' && rec.score > 0) {
            itemScores.push(rec.score);
            allMaterialScores.push(rec.score);
          }
        }
      }

      completedItemsSum += itemCompletedCount;
      const itemPercentage = N > 0 ? Math.round((itemCompletedCount / N) * 100) : 0;
      const itemAvgScore =
        itemScores.length > 0
          ? Math.round(itemScores.reduce((a, b) => a + b, 0) / itemScores.length)
          : 0;

      checklistItemsProgress[item.id] = {
        checklistItemId: item.id,
        totalStudents: N,
        completedCount: itemCompletedCount,
        percentage: itemPercentage,
        averageScore: itemAvgScore,
      };
    }

    const totalPossibleCompletions = totalItems * N;
    const materialPercentage =
      totalPossibleCompletions > 0
        ? Math.round((completedItemsSum / totalPossibleCompletions) * 100)
        : 0;

    const materialAvgScore =
      allMaterialScores.length > 0
        ? Math.round(allMaterialScores.reduce((a, b) => a + b, 0) / allMaterialScores.length)
        : 0;

    let completedStudents = 0;
    for (const sId of relevantStudentIds) {
      if ((studentCompletedItemCounts.get(sId) || 0) >= totalItems) {
        completedStudents++;
      }
    }

    result[mat.id] = {
      materialId: mat.id,
      totalItems,
      completedItemsSum,
      totalPossibleCompletions,
      percentage: materialPercentage,
      averageScore: materialAvgScore,
      totalStudents: N,
      completedStudents,
      checklistItemsProgress,
    };
  }

  return result;
}

/**
 * Mengonversi status catatan presensi mentah & status sesi menjadi label status yang akurat.
 */
export function resolveStudentSessionAttendanceStatus(params: {
  recordStatus?: AttendanceStatus | null;
  hasActiveSession: boolean;
  isScheduleEnded: boolean;
  scheduleStatus: string;
}): StudentSessionAttendanceStatus {
  const { recordStatus, hasActiveSession, isScheduleEnded, scheduleStatus } = params;

  if (recordStatus === 'HADIR' || recordStatus === 'TERLAMBAT') return recordStatus;
  if (recordStatus === 'SAKIT' || recordStatus === 'IZIN') return recordStatus;

  const isCompleted = scheduleStatus === 'COMPLETED';
  if (recordStatus === 'ALPA') {
    if (isCompleted || (!hasActiveSession && isScheduleEnded)) {
      return 'ALPA';
    }
    return 'BELUM_ABSEN';
  }

  if (isCompleted) {
    return 'ALPA';
  }

  return 'BELUM_ABSEN';
}

/**
 * Menormalkan status progres sub-capaian individu santri.
 */
export function normalizeChecklistProgressStatus(params: {
  isCompleted?: boolean;
  status?: ChecklistProgressStatus | null;
}): 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' {
  if (params.isCompleted || params.status === 'COMPLETED') return 'COMPLETED';
  if (params.status === 'IN_PROGRESS') return 'IN_PROGRESS';
  return 'NOT_STARTED';
}

export type PendingAbsenceMap = Map<string, StudentAbsenceType>;
