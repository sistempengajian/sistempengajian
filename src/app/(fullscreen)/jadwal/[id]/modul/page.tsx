import React from 'react';
import { notFound, redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { requireProtectedAuth } from '@/lib/auth';
import { generateTeacherLessonPlanToken } from '@/lib/studentAbsenceToken';
import { resolveMaterialsForSchedule } from '@/lib/curriculumVersionResolver';
import { checkTeacherScheduleAuthorization } from '@/app/(protected)/presensi/actions';
import type { UserRole } from '@prisma/client';
import {
  authorizeScheduleViewer,
  normalizeChecklistProgressStatus,
  resolveMaterialTargetStudentIds,
  resolveScheduleCohortStudents,
  resolveScheduleMaterialsForSession,
  resolveStudentSessionAttendanceStatus,
} from '@/app/(protected)/jadwal/lib/jadwal-detail-helpers';
import ScheduleDailyModuleView from './ScheduleDailyModuleView';
import { resolveModulNavigationTargets } from '@/lib/modul-navigation-helpers';
import {
  getTierRestrictionLabel,
  type ModuleCohortStudentSummary,
  type ModulePriorityItemCard,
  type ModuleStudentSessionEval,
} from './components/types';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return { title: 'Modul Ajar Tidak Ditemukan | Sistem Pengajian' };
  }
  const schedule = await prisma.schedule.findUnique({
    where: { id },
    select: { title: true },
  });

  if (!schedule) {
    return { title: 'Modul Ajar Tidak Ditemukan | Sistem Pengajian' };
  }

  return {
    title: `Modul Ajar: ${schedule.title} | Sistem Pengajian`,
    description: `Tampilan layar penuh capaian prioritas dan status target santri sesi ${schedule.title}.`,
  };
}

function formatModuleDateTime(start: Date, end: Date): string {
  const datePart = new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(start);
  const startTime = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(start);
  const endTime = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(end);

  return `${datePart} · ${startTime}–${endTime} WIB`;
}

export default async function ScheduleDailyModulePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ from?: string; tab?: string; role?: string }>;
}) {
  const [{ id: scheduleId }, resolvedSearch] = await Promise.all([
    params,
    searchParams || Promise.resolve({} as { from?: string; tab?: string; role?: string }),
  ]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scheduleId)) {
    notFound();
  }

  const { dbUser: userProfile, effectiveUserId } = await requireProtectedAuth('full');

  const schedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    include: {
      organization: {
        select: {
          id: true,
          name: true,
          type: true,
          parentId: true,
          parent: { select: { id: true, name: true } },
        },
      },
      teachers: { select: { teacherId: true } },
      class: {
        select: {
          id: true,
          name: true,
          tierLevel: true,
          organizationId: true,
          generationId: true,
          homeroomTeacherId: true,
          generation: { select: { id: true, name: true, code: true } },
        },
      },
      targetClasses: {
        include: {
          class: {
            select: {
              id: true,
              name: true,
              tierLevel: true,
              organizationId: true,
              generationId: true,
              homeroomTeacherId: true,
              generation: { select: { id: true, name: true, code: true } },
            },
          },
        },
      },
      targetGenerations: {
        include: {
          generation: { select: { id: true, name: true, code: true } },
        },
      },
      scheduleMaterials: {
        include: {
          material: {
            include: {
              targetGeneration: { select: { id: true, name: true, code: true } },
              checklistItems: {
                select: {
                  id: true,
                  itemTitle: true,
                  description: true,
                  pointsWeight: true,
                  orderIndex: true,
                },
                orderBy: { orderIndex: 'asc' },
              },
            },
          },
        },
        orderBy: { slotIndex: 'asc' },
      },
      attendanceSessions: {
        select: {
          id: true,
          isActive: true,
          records: {
            select: {
              studentId: true,
              status: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });

  if (!schedule) {
    notFound();
  }

  const actorUserId = effectiveUserId || userProfile.id;
  const allRoleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const access = await authorizeScheduleViewer({
    schedule,
    actorUserId,
    allRoleCodes,
    userProfile,
  });

  // Modul full-screen memuat status capaian seluruh santri -> hanya untuk peran kolektif
  if (!access.isCollectiveAuthorized) {
    redirect(`/jadwal/${schedule.id}`);
  }

  const {
    activeTargetClasses,
    isCombinedClassSchedule,
    students,
    displayNameMap,
  } = await resolveScheduleCohortStudents(schedule);

  const [displayMaterials, teacherAuth] = await Promise.all([
    resolveScheduleMaterialsForSession({
      schedule,
      activeTargetClasses,
      isCombinedClassSchedule,
    }),
    checkTeacherScheduleAuthorization(actorUserId, schedule.id),
  ]);

  const canEvaluate = teacherAuth.isAuthorized;
  const canCompleteDaerah =
    allRoleCodes.includes('ADMIN_MASTER') || allRoleCodes.includes('PJ_DAERAH');
  const canCompleteDesa = canCompleteDaerah || allRoleCodes.includes('PJ_DESA');

  const relevantOrgIds = [
    schedule.organizationId,
    schedule.organization?.parentId,
  ].filter(Boolean) as string[];

  const displayMaterialIds = Array.from(
    new Set(displayMaterials.map((sm: any) => sm.material?.id || sm.materialId).filter(Boolean))
  ) as string[];

  const rawMaterialsForCustomization =
    displayMaterialIds.length > 0
      ? await prisma.material.findMany({
          where: { id: { in: displayMaterialIds } },
          include: {
            targetGeneration: { select: { id: true, name: true, code: true } },
            checklistItems: {
              where: {
                OR: [
                  { organizationId: null },
                  { tierLevel: 'DAERAH' },
                  ...(relevantOrgIds.length > 0 ? [{ organizationId: { in: relevantOrgIds } }] : []),
                ],
              },
              orderBy: { orderIndex: 'asc' },
            },
            customizations:
              relevantOrgIds.length > 0
                ? { where: { organizationId: { in: relevantOrgIds } } }
                : undefined,
          },
        })
      : [];

  const resolvedList = resolveMaterialsForSchedule(rawMaterialsForCustomization as any, {
    scheduleTierLevel: schedule.tierLevel,
    scheduleOrganizationId: schedule.organizationId,
    parentOrganizationId: schedule.organization?.parentId || null,
    scheduleOrganizationName: schedule.organization?.name || '',
    parentOrganizationName: schedule.organization?.parent?.name || '',
  });
  const rawMatFileUrlMap = new Map<string, string | null>();
  for (const rm of rawMaterialsForCustomization) {
    const custs = Array.isArray(rm.customizations) ? rm.customizations : [];
    const kelompokCust =
      schedule.tierLevel === 'KELOMPOK'
        ? custs.find((c) => c.tierLevel === 'KELOMPOK' && c.organizationId === schedule.organizationId)
        : undefined;
    const desaCust =
      schedule.tierLevel === 'KELOMPOK' || schedule.tierLevel === 'DESA'
        ? custs.find(
            (c) =>
              c.tierLevel === 'DESA' &&
              (schedule.tierLevel === 'DESA'
                ? c.organizationId === schedule.organizationId
                : c.organizationId === schedule.organization?.parentId)
          )
        : undefined;
    rawMatFileUrlMap.set(
      rm.id,
      kelompokCust?.customFileUrl || desaCust?.customFileUrl || rm.fileUrl || null
    );
  }
  const resolvedMaterialMap = new Map(resolvedList.map((m) => [m.id, m]));

  const plannedSet = new Set(schedule.plannedChecklistItemIds || []);
  const plannedEntries: Array<{
    notes: string | null;
    fileUrl: string | null;
    material: (typeof resolvedList)[number];
    item: (typeof resolvedList)[number]['checklistItems'][number];
  }> = [];

  for (const sm of displayMaterials) {
    const matId = sm.material?.id || sm.materialId;
    const resolvedMat = resolvedMaterialMap.get(matId);
    if (!resolvedMat) continue;

    const fileUrl = rawMatFileUrlMap.get(matId) ?? sm.material?.fileUrl ?? null;
    for (const item of resolvedMat.checklistItems) {
      if (plannedSet.has(item.id)) {
        plannedEntries.push({
          notes: sm.notes || null,
          fileUrl,
          material: resolvedMat,
          item,
        });
      }
    }
  }

  const studentIds = students.map((s) => s.id);
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const studentGenMap = new Map(students.map((s) => [s.id, s.generationId]));
  const distinctGenCount = new Set(students.map((s) => s.generationId).filter(Boolean)).size;
  const isCombinedMultiGeneration = isCombinedClassSchedule || distinctGenCount > 1;

  const plannedChecklistIds = plannedEntries.map((entry) => entry.item.id);
  const [progressRecords, studentEvaluations] = await Promise.all([
    plannedChecklistIds.length > 0 && studentIds.length > 0
      ? prisma.materialChecklistProgress.findMany({
          where: {
            checklistItemId: { in: plannedChecklistIds },
            studentId: { in: studentIds },
          },
          select: {
            checklistItemId: true,
            studentId: true,
            isCompleted: true,
            status: true,
            score: true,
            teacherFeedback: true,
          },
        })
      : Promise.resolve([]),
    canEvaluate && studentIds.length > 0
      ? prisma.studentEvaluation.findMany({
          where: {
            scheduleId: schedule.id,
            studentId: { in: studentIds },
          },
          orderBy: { createdAt: 'desc' },
          select: {
            studentId: true,
            adabScore: true,
            keaktifanScore: true,
            teacherPrivateNote: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const progressLookup = new Map<string, (typeof progressRecords)[number]>();
  for (const prog of progressRecords) {
    progressLookup.set(`${prog.checklistItemId}__${prog.studentId}`, prog);
  }

  const initialStudentEvaluations: ModuleStudentSessionEval[] = [];
  const seenEvalStudents = new Set<string>();
  for (const ev of studentEvaluations) {
    if (!seenEvalStudents.has(ev.studentId)) {
      seenEvalStudents.add(ev.studentId);
      initialStudentEvaluations.push({
        studentId: ev.studentId,
        adabScore: ev.adabScore,
        keaktifanScore: ev.keaktifanScore,
        teacherPrivateNote: ev.teacherPrivateNote,
      });
    }
  }

  const latestSession = schedule.attendanceSessions[0];
  const hasActiveSession =
    schedule.status !== 'COMPLETED' &&
    schedule.status !== 'CANCELLED' &&
    Boolean(latestSession?.isActive);
  const isScheduleEnded = Date.now() >= new Date(schedule.endTime).getTime();
  const hasAttendanceSession = Boolean(latestSession && latestSession.records.length > 0);
  const attendanceMap = new Map(
    (latestSession?.records || []).map((r) => [r.studentId, r.status])
  );

  const cohortStudents: ModuleCohortStudentSummary[] = students.map((st) => ({
    studentId: st.id,
    nicknameDisplay: displayNameMap.get(st.id) || st.fullName,
    fullName: st.fullName,
    className: st.className,
    generationId: st.generationId,
    generationName: st.generationName,
    attendanceStatus: resolveStudentSessionAttendanceStatus({
      recordStatus: attendanceMap.get(st.id) || null,
      hasActiveSession,
      isScheduleEnded,
      scheduleStatus: schedule.status,
    }),
  }));

  const priorityItems: ModulePriorityItemCard[] = plannedEntries.map(
    ({ notes, fileUrl, material: mat, item }) => {
      const matGenId = mat.targetGeneration?.id || mat.targetGenerationId || null;

      const targetStudentIds = resolveMaterialTargetStudentIds({
        materialGenerationId: matGenId,
        candidateStudentIds: studentIds,
        studentGenerationMap: studentGenMap,
        isCombinedMultiGeneration,
      });

      const capsules = targetStudentIds.map((sId) => {
        const st = studentMap.get(sId)!;
        const prog = progressLookup.get(`${item.id}__${sId}`);
        const normStatus = normalizeChecklistProgressStatus({
          isCompleted: prog?.isCompleted,
          status: prog?.status,
        });

        return {
          studentId: sId,
          nicknameDisplay: displayNameMap.get(sId) || st.fullName,
          fullName: st.fullName,
          className: st.className,
          generationId: st.generationId,
          isCompleted: normStatus === 'COMPLETED',
          isInProgress: normStatus === 'IN_PROGRESS',
          score: normStatus === 'COMPLETED' ? (prog?.score ?? 85) : null,
          teacherFeedback: prog?.teacherFeedback || null,
          attendanceStatus: resolveStudentSessionAttendanceStatus({
            recordStatus: attendanceMap.get(sId) || null,
            hasActiveSession,
            isScheduleEnded,
            scheduleStatus: schedule.status,
          }),
        };
      });

      const tierLevel = item.completionTierLevel || 'ANY_TIER';
      const isTierLockedForTeacher =
        (tierLevel === 'DAERAH_ONLY' && !canCompleteDaerah) ||
        (tierLevel === 'DESA_AND_ABOVE' && !canCompleteDesa);

      return {
        checklistItemId: item.id,
        itemTitle: item.itemTitle,
        description: item.description || null,
        completionTierLevel: tierLevel,
        isTierLockedForTeacher,
        tierRestrictionLabel: isTierLockedForTeacher ? getTierRestrictionLabel(tierLevel) : null,
        pointsWeight: item.pointsWeight ?? 0,
        materialId: mat.id,
        materialTitle: mat.title,
        materialDescription: mat.description || null,
        materialFileUrl: fileUrl,
        materialNotes: notes,
        versionLabel: mat.isCustomized ? mat.versionLabel : null,
        generationId: matGenId,
        generationName: mat.targetGeneration?.name || null,
        students: capsules,
      };
    }
  );

  const isApprovedOrDefault = !schedule.approvalStatus || schedule.approvalStatus === 'APPROVED';
  let lessonPlanUrl: string | undefined;
  if (
    isApprovedOrDefault &&
    schedule.status !== 'CANCELLED' &&
    (access.isInManagerOrgScope || access.isTeacherViewer)
  ) {
    try {
      const token = generateTeacherLessonPlanToken(schedule.id, actorUserId, 72);
      lessonPlanUrl = `/pengajar/sesi/${token}?from=modul`;
    } catch {
      // Abaikan jika gagal membuat token
    }
  }

  const fullTitle =
    isCombinedClassSchedule && !schedule.title.toLowerCase().includes('gabungan')
      ? `${schedule.title} Gabungan`
      : schedule.title;

  const navTargets = resolveModulNavigationTargets({
    scheduleId: schedule.id,
    from: resolvedSearch?.from,
    tab: resolvedSearch?.tab,
    role: resolvedSearch?.role,
  });

  return (
    <ScheduleDailyModuleView
      scheduleId={schedule.id}
      scheduleTitle={fullTitle}
      dateTimeLabel={formatModuleDateTime(schedule.startTime, schedule.endTime)}
      venuePlaceName={schedule.venuePlaceName || 'Masjid Kelompok'}
      teacherBroadcastNote={schedule.teacherBroadcastNote || null}
      initialTeachingSummaryNotes={schedule.teachingSummaryNotes || null}
      hasAttendanceSession={hasAttendanceSession}
      canEvaluate={canEvaluate}
      canCompleteDaerah={canCompleteDaerah}
      canCompleteDesa={canCompleteDesa}
      allowCrossGenFallback={!isCombinedMultiGeneration}
      cohortStudents={cohortStudents}
      initialStudentEvaluations={initialStudentEvaluations}
      priorityItems={priorityItems}
      lessonPlanUrl={lessonPlanUrl}
      backHref={navTargets.backHref}
      backAriaLabel={navTargets.backAriaLabel}
      backEmptyLabel={navTargets.backEmptyLabel}
      jurnalHref={navTargets.jurnalHref}
    />
  );
}
