import React from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import prisma from '@/lib/prisma';
import PageContainer from '@/components/ui/PageContainer';
import ScheduleDetailView, {
  ScheduleProgressData,
  ClassProgressBreakdown,
  FilteredTargetClassItem,
  ScheduleRolePermissions,
  ScheduleMaterialProgress,
  ScheduleChecklistItemProgress,
  StudentPersonalData,
  StudentPersonalMaterialProgress,
  StudentPersonalChecklistItemProgress,
} from '@/components/jadwal/detail/ScheduleDetailView';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { UserRole } from '@prisma/client';
import { getEffectiveAuthUser } from '@/lib/auth';
import {
  buildGlobalRoleItems,
  getScopedRoleCodesForTab,
} from '@/lib/role-context';
import {
  buildDisambiguatedDisplayNameMap,
  getBaseDisplayName,
} from '@/lib/student-name';
import {
  getCachedUserRoleSignals,
  resolveGlobalActiveRole,
} from '@/lib/role-context-server';
import {
  generateStudentAbsenceRequestToken,
  generateTeacherLessonPlanToken,
} from '@/lib/studentAbsenceToken';
import { generateSubstituteRequestToken } from '@/lib/badalToken';
import { fetchJadwalFormData } from '../lib/jadwal-form-data';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = await params;
  const schedule = await prisma.schedule.findUnique({
    where: { id: resolvedParams.id },
    select: { title: true },
  });

  if (!schedule) {
    return {
      title: 'Jadwal Tidak Ditemukan | Sistem Pengajian',
    };
  }

  return {
    title: `${schedule.title} - Rincian Jadwal | Sistem Pengajian`,
    description: `Rincian lengkap sesi pengajian ${schedule.title}, materi kurikulum, pengajar, dan presensi santri.`,
  };
}

export default async function ScheduleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ role?: string; view?: string }>;
}) {
  const [resolvedParams, resolvedSearch] = await Promise.all([
    params,
    searchParams || Promise.resolve({} as { role?: string; view?: string }),
  ]);

  const { authUser: user, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!user) {
    redirect('/login');
  }

  if (!userProfile) {
    redirect('/login');
  }

  const allRoleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const roleSignals = await getCachedUserRoleSignals(userProfile.id);
  const { items: availableRoles } = buildGlobalRoleItems({
    roleCodes: allRoleCodes,
    hasChildren: roleSignals.hasChildren,
    hasHomeroomClasses: roleSignals.hasHomeroomClasses,
    hasScheduleAssignments: roleSignals.hasScheduleAssignments,
    generationId: userProfile.generationId,
    generationName: userProfile.generation?.name,
    organizationId: userProfile.organizationId,
  });

  const availableRoleIds = availableRoles.map((r) => r.id);
  const { activeRole } = await resolveGlobalActiveRole({
    searchParamRole: resolvedSearch?.role || resolvedSearch?.view,
    availableRoleIds,
  });

  const roleCodes = (
    availableRoleIds.length > 0
      ? getScopedRoleCodesForTab(activeRole, allRoleCodes)
      : allRoleCodes
  ) as UserRole[];

  const isPjDaerah = roleCodes.includes('PJ_DAERAH') || roleCodes.includes('ADMIN_MASTER');
  const isPjDesa = roleCodes.includes('PJ_DESA');
  const isPjKelompok = roleCodes.includes('PJ_KELOMPOK');
  const isManager = isPjDaerah || isPjDesa || isPjKelompok;

  let userTierLevel: 'DAERAH' | 'DESA' | 'KELOMPOK' | null = null;
  if (isPjDaerah) userTierLevel = 'DAERAH';
  else if (isPjDesa) userTierLevel = 'DESA';
  else if (isPjKelompok) userTierLevel = 'KELOMPOK';
  else if (userProfile.organization?.type) userTierLevel = userProfile.organization.type as any;

  // 2. Ambil data rincian jadwal lengkap
  const schedule = await prisma.schedule.findUnique({
    where: { id: resolvedParams.id },
    include: {
      teachers: {
        include: {
          teacher: {
            select: {
              id: true,
              fullName: true,
              nickname: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: [{ isPrimary: 'desc' }, { isSubstitute: 'asc' }],
      },
      organization: {
        include: {
          parent: {
            include: { parent: true },
          },
        },
      },
      class: {
        include: {
          generation: true,
          homeroomTeacher: { select: { id: true, fullName: true, nickname: true } },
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
      targetGenerations: {
        include: {
          generation: {
            select: {
              id: true,
              name: true,
              code: true,
              color: true,
            },
          },
        },
      },
      scheduleMaterials: {
        include: {
          material: {
            include: {
              targetGeneration: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                },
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
        orderBy: { slotIndex: 'asc' },
      },
      attendanceSessions: {
        include: {
          records: {
            select: {
              id: true,
              status: true,
              studentId: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
      rollingPengajian: {
        select: {
          id: true,
          name: true,
          tierLevel: true,
        },
      },
    },
  });

  if (!schedule) {
    notFound();
  }

  // Validasi akses halaman detail jadwal berdasarkan seluruh peran resmi user & scope wilayah
  const isAssignedTeacher = schedule.teachers.some((t) => t.teacherId === effectiveUserId);
  const isHomeroomTeacher =
    schedule.class?.homeroomTeacherId === effectiveUserId ||
    schedule.targetClasses.some((tc) => tc.class?.homeroomTeacherId === effectiveUserId);
  const isOwnerOfProposal = schedule.requestedByUserId === effectiveUserId;
  const isPendingProposal = schedule.approvalStatus === 'PENDING';
  const isRejectedProposal = schedule.approvalStatus === 'REJECTED';
  const isApprovedOrDefault = !schedule.approvalStatus || schedule.approvalStatus === 'APPROVED';

  const MANAGER_ROLE_CODES: UserRole[] = [
    'ADMIN_MASTER',
    'PJ_DAERAH',
    'PJ_DESA',
    'PJ_KELOMPOK',
  ];
  const isAllManager = allRoleCodes.some((r) => MANAGER_ROLE_CODES.includes(r));
  const allScopedManageOrgIds = isAllManager
    ? await getScopedOrganizationIds(allRoleCodes, userProfile.organizationId || null)
    : null;
  const isInManagerOrgScope =
    isAllManager &&
    (allScopedManageOrgIds === null || allScopedManageOrgIds.includes(schedule.organizationId));

  const scheduleGenIdSet = new Set<string>();
  schedule.targetGenerations?.forEach((tg) => scheduleGenIdSet.add(tg.generationId));
  if (schedule.class?.generationId) scheduleGenIdSet.add(schedule.class.generationId);
  schedule.targetClasses?.forEach((tc) => {
    if (tc.class?.generationId) scheduleGenIdSet.add(tc.class.generationId);
  });

  const scheduleClassList = [
    ...(schedule.targetClasses || []).map((tc) => tc.class).filter(Boolean),
    ...(schedule.targetClasses.length === 0 && schedule.class ? [schedule.class] : []),
  ];

  const doesParticipantMatchSchedule = (
    personOrgId?: string | null,
    personParentOrgId?: string | null,
    personGrandParentOrgId?: string | null,
    personGenId?: string | null
  ): boolean => {
    const personOrgSet = new Set(
      [personOrgId, personParentOrgId, personGrandParentOrgId].filter(Boolean) as string[]
    );
    if (personOrgSet.size === 0) return false;

    if (schedule.targetScope === 'KELAS' || scheduleClassList.length > 0) {
      return scheduleClassList.some(
        (cls) =>
          personOrgSet.has(cls.organizationId) &&
          (!cls.generationId || cls.generationId === personGenId)
      );
    }

    if (schedule.targetScope === 'GENERASI' && scheduleGenIdSet.size > 0) {
      return (
        personOrgSet.has(schedule.organizationId) &&
        Boolean(personGenId && scheduleGenIdSet.has(personGenId))
      );
    }

    return personOrgSet.has(schedule.organizationId);
  };

  const userOrgAncestors = [
    userProfile.organizationId,
    userProfile.organization?.parentId,
    userProfile.organization?.parent?.parentId,
  ].filter(Boolean) as string[];

  const isTeacherViewer =
    isApprovedOrDefault
      ? isAssignedTeacher || isHomeroomTeacher || isOwnerOfProposal
      : isOwnerOfProposal;

  const isParentViewer =
    isApprovedOrDefault &&
    (allRoleCodes.includes('ORANG_TUA') || (userProfile.children?.length ?? 0) > 0) &&
    (userProfile.children || []).some(
      (rel) =>
        rel.student &&
        doesParticipantMatchSchedule(
          rel.student.organizationId,
          rel.student.organization?.parentId,
          rel.student.organization?.parent?.parentId,
          rel.student.generationId
        )
    );

  const isAllSantriRole =
    allRoleCodes.includes('SANTRI') ||
    (Boolean(userProfile.generationId) &&
      Boolean(userProfile.organizationId) &&
      !isAllManager &&
      !allRoleCodes.some((r) => ['PENGAJAR', 'WALI_KELAS'].includes(r)));

  const isStudentViewer =
    isApprovedOrDefault &&
    isAllSantriRole &&
    doesParticipantMatchSchedule(
      userProfile.organizationId,
      userProfile.organization?.parentId,
      userProfile.organization?.parent?.parentId,
      userProfile.generationId
    );

  const isManagerParentOrgEventViewer =
    isApprovedOrDefault &&
    isAllManager &&
    schedule.tierLevel !== 'KELOMPOK' &&
    userOrgAncestors.includes(schedule.organizationId);

  const canViewSchedule =
    isInManagerOrgScope ||
    ((isPendingProposal || isRejectedProposal) ? isOwnerOfProposal : false) ||
    isTeacherViewer ||
    isParentViewer ||
    isStudentViewer ||
    isManagerParentOrgEventViewer;

  if (!canViewSchedule) {
    return (
      <PageContainer variant="medium" className="py-8">
        <div className="bg-white/90 backdrop-blur-md p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-xs text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center mx-auto border border-rose-200/70">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900">Akses Jadwal Ditolak</h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
            Anda tidak memiliki wewenang untuk membuka rincian sesi pengajian ini karena berada di luar wilayah binaan atau kepesertaan Anda.
          </p>
          <div className="pt-1">
            <Link
              href="/jadwal"
              className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Daftar Jadwal</span>
            </Link>
          </div>
        </div>
      </PageContainer>
    );
  }

  // Cek hak akses granular terikat dengan tab peran aktif di FloatingRoleSwitcher & scope organisasi
  const isManageTab = activeRole === 'manage';
  const isTeacherTab = activeRole === 'teacher';
  const isParentTab = activeRole === 'parent';
  const isStudentTab = activeRole === 'student';

  const isTeacherAssignedOrHomeroom = isAssignedTeacher || isHomeroomTeacher;
  const isTeacherWaliKelas =
    isHomeroomTeacher || (isAssignedTeacher && allRoleCodes.includes('WALI_KELAS'));
  const isTeacherPendingOwner = isOwnerOfProposal && isPendingProposal;

  const canManage = isManageTab && isManager && isInManagerOrgScope;
  const canDelegateBadal =
    canManage || (isTeacherTab && isTeacherWaliKelas);
  const canEdit =
    canManage || (isTeacherTab && isTeacherPendingOwner);
  const canDelete =
    canManage || (isTeacherTab && isTeacherPendingOwner);
  const canApprove = canManage && isPendingProposal;

  const isSantri = roleCodes.includes('SANTRI');
  const isOrangTua = roleCodes.includes('ORANG_TUA');
  const isPersonalView =
    isStudentTab ||
    isParentTab ||
    (!canManage && !isTeacherTab && (isSantri || isOrangTua));

  let userRoleCategory: 'SANTRI' | 'ORANG_TUA' | 'TEACHER' | 'PJ' = 'TEACHER';
  if (isPersonalView) {
    userRoleCategory = isParentTab || (!isStudentTab && isOrangTua && !isSantri) ? 'ORANG_TUA' : 'SANTRI';
  } else if (canManage) {
    userRoleCategory = 'PJ';
  }

  const isCancelledSchedule = schedule.status === 'CANCELLED';
  const isScheduleCompleted =
    schedule.status === 'COMPLETED' || isCancelledSchedule;

  const rolePermissions: ScheduleRolePermissions = {
    manage: {
      canManage: isInManagerOrgScope,
      canApprove: isInManagerOrgScope && isPendingProposal,
      canEdit: isInManagerOrgScope,
      canDelete: isInManagerOrgScope,
      canDelegateBadal: isInManagerOrgScope,
      canRequestBadal: isInManagerOrgScope && !isScheduleCompleted,
      canBroadcast: isInManagerOrgScope && !isScheduleCompleted,
      canOpenPresensi: isInManagerOrgScope,
    },
    teacher: {
      canEdit: isTeacherPendingOwner,
      canDelete: isTeacherPendingOwner,
      // Pengajar biasa hanya boleh mengajukan badal (/badal/ajukan); delegasi langsung khusus Wali Kelas / PJ
      canDelegateBadal: isTeacherWaliKelas,
      canRequestBadal: !isScheduleCompleted && isTeacherAssignedOrHomeroom,
      canBroadcast:
        !isScheduleCompleted && isApprovedOrDefault && isTeacherAssignedOrHomeroom,
      canOpenPresensi: isTeacherAssignedOrHomeroom,
      canOpenLessonPlan:
        isApprovedOrDefault && !isCancelledSchedule && isTeacherAssignedOrHomeroom,
      isAssignedOrHomeroom: isTeacherAssignedOrHomeroom,
    },
    parent: {
      canSubmitAbsence: !isScheduleCompleted && isParentViewer,
      canOpenPresensi: isParentViewer,
      isParticipant: isParentViewer,
    },
    student: {
      canSubmitAbsence: !isScheduleCompleted && isStudentViewer,
      canOpenPresensi: isStudentViewer,
      isParticipant: isStudentViewer,
    },
  };

  let studentAbsenceUrl: string | undefined;
  let badalRequestUrl: string | undefined;
  let teacherLessonPlanUrl: string | undefined;

  const canPotentiallyRequestStudentAbsence =
    availableRoleIds.includes('student') && isStudentViewer;
  const canPotentiallyRequestBadal = isInManagerOrgScope || isTeacherAssignedOrHomeroom;
  const canPotentiallyOpenLessonPlan =
    isApprovedOrDefault && !isCancelledSchedule && isTeacherAssignedOrHomeroom;

  if (canPotentiallyOpenLessonPlan) {
    try {
      const lessonPlanToken = generateTeacherLessonPlanToken(schedule.id, effectiveUserId, 72);
      teacherLessonPlanUrl = `/pengajar/sesi/${lessonPlanToken}`;
    } catch (err) {
      console.error('Failed to generate teacher lesson plan magic token:', err);
    }
  }

  if (!isScheduleCompleted) {
    if (canPotentiallyRequestStudentAbsence) {
      try {
        const absenceToken = generateStudentAbsenceRequestToken(
          schedule.id,
          userProfile.id,
          userProfile.id,
          'STUDENT',
          72
        );
        studentAbsenceUrl = `/izin/ajukan/${absenceToken}`;
      } catch (err) {
        console.error('Failed to generate student absence magic token:', err);
      }
    }

    if (canPotentiallyRequestBadal) {
      try {
        const badalToken = generateSubstituteRequestToken(schedule.id, effectiveUserId, 72);
        badalRequestUrl = `/badal/ajukan/${badalToken}`;
      } catch (err) {
        console.error('Failed to generate badal request magic token:', err);
      }
    }
  }

  // Jika ada requestedByUserId, cari info pemohon
  let requestedByUser = null;
  if (schedule.requestedByUserId) {
    requestedByUser = await prisma.user.findUnique({
      where: { id: schedule.requestedByUserId },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        avatarUrl: true,
      },
    });
  }

  // 3. Ambil data pendukung untuk modal edit/badal (tidak dimuat pada mode personal Santri/Ortu)
  const needFormData = !isPersonalView && (isInManagerOrgScope || isTeacherPendingOwner);
  const needTeachersOnly = !isPersonalView && !needFormData && isTeacherWaliKelas;
  const { teachers, classes, materials, generations, scopedOrganizations } =
    await fetchJadwalFormData({
      needFormData,
      needTeachersOnly,
      roleCodes,
      userOrgId: userProfile.organizationId || null,
      userId: effectiveUserId,
      fallbackScheduleOrgId: schedule.organizationId,
    });

  // 4. Hitung peserta santri per kelas lalu saring kelas kosong pada sesi gabungan
  const rawTargetClasses: Array<{
    id: string;
    name: string;
    tierLevel: string;
    organizationId: string;
    generationId: string;
    generationName: string | null;
  }> = [];

  if (schedule.targetClasses && schedule.targetClasses.length > 0) {
    schedule.targetClasses.forEach((tc) => {
      if (tc.class) {
        rawTargetClasses.push({
          id: tc.class.id,
          name: tc.class.name,
          tierLevel: tc.class.tierLevel,
          organizationId: tc.class.organizationId,
          generationId: tc.class.generationId,
          generationName: tc.class.generation?.name || null,
        });
      }
    });
  } else if (schedule.class) {
    rawTargetClasses.push({
      id: schedule.class.id,
      name: schedule.class.name,
      tierLevel: schedule.class.tierLevel,
      organizationId: schedule.class.organizationId,
      generationId: schedule.class.generationId,
      generationName: schedule.class.generation?.name || null,
    });
  }

  // Hitung seluruh santri sasaran jadwal sebelum resolusi materi jenjang & presensi
  let allTargetStudentIds: string[] = [];
  const classStudentsMap = new Map<string, string[]>();

  if (rawTargetClasses.length > 0) {
    const classConditions = rawTargetClasses.map((cls) => ({
      organizationId: cls.organizationId,
      generationId: cls.generationId,
    }));

    const students = await prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        roles: { some: { role: 'SANTRI' } },
        OR: classConditions,
      },
      select: {
        id: true,
        organizationId: true,
        generationId: true,
      },
    });

    rawTargetClasses.forEach((cls) => {
      const classStudentIds = students
        .filter(
          (s) => s.organizationId === cls.organizationId && s.generationId === cls.generationId
        )
        .map((s) => s.id);
      classStudentsMap.set(cls.id, classStudentIds);
    });

    allTargetStudentIds = Array.from(new Set(students.map((s) => s.id)));
  } else if (schedule.targetScope === 'GENERASI' && schedule.targetGenerations?.length > 0) {
    const genIds = schedule.targetGenerations.map((tg: any) => tg.generation.id);
    const orgId = schedule.organizationId;
    const orgConditions: any[] = [];
    if (orgId) {
      if (schedule.organization?.type === 'DESA') {
        const childOrgs = await prisma.organization.findMany({
          where: { parentId: orgId },
          select: { id: true },
        });
        orgConditions.push({ organizationId: { in: [orgId, ...childOrgs.map((c) => c.id)] } });
      } else {
        orgConditions.push({ organizationId: orgId });
      }
    }

    const students = await prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        generationId: { in: genIds },
        roles: { some: { role: 'SANTRI' } },
        ...(orgConditions.length > 0 ? { OR: orgConditions } : {}),
      },
      select: { id: true },
    });
    allTargetStudentIds = students.map((s) => s.id);
  } else {
    // WILAYAH_UMUM / fallback
    const orgId = schedule.organizationId;
    if (orgId) {
      const orgIds = [orgId];
      if (schedule.organization?.type === 'DESA') {
        const childOrgs = await prisma.organization.findMany({
          where: { parentId: orgId },
          select: { id: true },
        });
        orgIds.push(...childOrgs.map((c) => c.id));
      }
      const students = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          organizationId: { in: orgIds },
          roles: { some: { role: 'SANTRI' } },
        },
        select: { id: true },
      });
      allTargetStudentIds = students.map((s) => s.id);
    }
  }

  // Untuk jadwal gabungan kelas, saring kelas yang tidak memiliki peserta santri aktif
  const isCombinedClassSchedule = rawTargetClasses.length > 1;
  const activeTargetClasses = isCombinedClassSchedule
    ? rawTargetClasses.filter((cls) => (classStudentsMap.get(cls.id)?.length || 0) > 0)
    : rawTargetClasses;

  const filteredTargetClasses: FilteredTargetClassItem[] = activeTargetClasses.map((cls) => ({
    classId: cls.id,
    className: cls.name,
    tierLevel: cls.tierLevel,
    generationId: cls.generationId,
    generationName: cls.generationName,
    totalStudents: (classStudentsMap.get(cls.id) || []).length,
  }));

  // Resolusi target materi kurikulum bulanan sesuai bulan kalender sesi pengajian ini (zona waktu WIB)
  const sessionWibDate = new Date(schedule.startTime.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const sessionYear = sessionWibDate.getFullYear();
  const sessionMonth = sessionWibDate.getMonth() + 1;

  const scheduleGenIds = new Set<string>();
  if (isCombinedClassSchedule) {
    activeTargetClasses.forEach((cls) => {
      if (cls.generationId) scheduleGenIds.add(cls.generationId);
    });
  } else {
    if (schedule.targetGenerations && schedule.targetGenerations.length > 0) {
      schedule.targetGenerations.forEach((tg) => scheduleGenIds.add(tg.generationId));
    }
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

  const displayScheduleMaterials = [
    ...filteredExplicitMaterials.map((sm) => ({
      ...sm,
      isMonthlyTarget: false,
    })),
    ...monthlyTargetItems,
  ];

  // Ambil materi kurikulum tersaring dari jadwal (termasuk materi target bulanan aktif)
  const scheduleMaterialsList = displayScheduleMaterials
    .map((sm) => sm.material)
    .filter(Boolean);

  const allChecklistItemIds = scheduleMaterialsList.flatMap(
    (m) => m.checklistItems?.map((c: any) => c.id) || []
  );

  let progressData: ScheduleProgressData;

  if (isPersonalView) {
    // Mode Capaian Personal (Santri / Orang Tua)
    const personalStudents: Array<{
      id: string;
      fullName: string;
      avatarUrl?: string | null;
      generationId?: string | null;
      generationName?: string | null;
      absenceRequestUrl?: string;
    }> = [];

    if (isStudentTab || (!isParentTab && isSantri)) {
      personalStudents.push({
        id: userProfile.id,
        fullName: getBaseDisplayName(userProfile),
        avatarUrl: userProfile.avatarUrl,
        generationId: userProfile.generationId || null,
        generationName: userProfile.generation?.name || null,
        absenceRequestUrl: studentAbsenceUrl,
      });
    }

    if ((isParentTab || isOrangTua) && userProfile.children && userProfile.children.length > 0) {
      const childStudents = userProfile.children
        .map((c) => c.student)
        .filter(Boolean);

      const childDisplayNameMap = buildDisambiguatedDisplayNameMap(childStudents);

      const matchingChildren = childStudents.filter((cs) =>
        doesParticipantMatchSchedule(
          cs.organizationId,
          cs.organization?.parentId,
          cs.organization?.parent?.parentId,
          cs.generationId
        )
      );

      for (const cs of matchingChildren) {
        if (!personalStudents.some((p) => p.id === cs.id)) {
          let childAbsenceUrl: string | undefined;
          if (!isScheduleCompleted && isParentViewer) {
            try {
              const childToken = generateStudentAbsenceRequestToken(
                schedule.id,
                cs.id,
                userProfile.id,
                'PARENT',
                72
              );
              childAbsenceUrl = `/izin/ajukan/${childToken}`;
            } catch {
              // Abaikan jika gagal membentuk token tambahan anak
            }
          }
          personalStudents.push({
            id: cs.id,
            fullName: childDisplayNameMap.get(cs.id) || getBaseDisplayName(cs),
            avatarUrl: cs.avatarUrl,
            generationId: cs.generationId || null,
            generationName: cs.generation?.name || null,
            absenceRequestUrl: childAbsenceUrl,
          });
        }
      }
    }

    if (personalStudents.length === 0) {
      personalStudents.push({
        id: userProfile.id,
        fullName: getBaseDisplayName(userProfile),
        avatarUrl: userProfile.avatarUrl,
        generationId: userProfile.generationId || null,
        generationName: userProfile.generation?.name || null,
        absenceRequestUrl: studentAbsenceUrl,
      });
    }

    const personalStudentIds = personalStudents.map((s) => s.id);

    let personalProgressRecords: Array<{
      checklistItemId: string;
      studentId: string;
      score: number | null;
      teacherFeedback: string | null;
      feedbackTags: string[];
      isCompleted: boolean;
      evaluatedAt: Date;
    }> = [];

    if (personalStudentIds.length > 0 && allChecklistItemIds.length > 0) {
      personalProgressRecords = await prisma.materialChecklistProgress.findMany({
        where: {
          checklistItemId: { in: allChecklistItemIds },
          studentId: { in: personalStudentIds },
        },
        select: {
          checklistItemId: true,
          studentId: true,
          score: true,
          teacherFeedback: true,
          feedbackTags: true,
          isCompleted: true,
          evaluatedAt: true,
        },
      });
    }

    const studentsPersonal: StudentPersonalData[] = personalStudents.map((st) => {
      const materialsProgress: Record<string, StudentPersonalMaterialProgress> = {};

      for (const mat of scheduleMaterialsList) {
        const items = mat.checklistItems || [];
        const totalItems = items.length;
        let completedItems = 0;
        const scores: number[] = [];
        const checklistItemsMap: Record<string, StudentPersonalChecklistItemProgress> = {};

        for (const item of items) {
          const rec = personalProgressRecords.find(
            (p) => p.checklistItemId === item.id && p.studentId === st.id
          );

          const isCompleted = Boolean(rec?.isCompleted);
          const score = typeof rec?.score === 'number' && rec.score > 0 ? rec.score : null;
          if (isCompleted) {
            completedItems++;
            if (score !== null) {
              scores.push(score);
            }
          }

          checklistItemsMap[item.id] = {
            checklistItemId: item.id,
            isCompleted,
            score: isCompleted ? score : null,
            teacherFeedback: rec?.teacherFeedback || null,
            feedbackTags: rec?.feedbackTags || [],
            evaluatedAt: rec?.evaluatedAt ? rec.evaluatedAt.toISOString() : null,
          };
        }

        const percentage = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;
        const averageScore =
          scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
        const isMaterialCompleted = totalItems > 0 && completedItems >= totalItems;

        materialsProgress[mat.id] = {
          materialId: mat.id,
          totalItems,
          completedItems,
          percentage,
          averageScore,
          isCompleted: isMaterialCompleted,
          checklistItems: checklistItemsMap,
        };
      }

      return {
        studentId: st.id,
        studentName: st.fullName,
        avatarUrl: st.avatarUrl,
        generationId: st.generationId || null,
        generationName: st.generationName || null,
        absenceRequestUrl: st.absenceRequestUrl,
        materialsProgress,
      };
    });

    progressData = {
      mode: 'PERSONAL',
      totalTargetStudents: allTargetStudentIds.length,
      targetStudentIds: allTargetStudentIds,
      studentsPersonal,
      activeStudentId: studentsPersonal[0]?.studentId,
      userRoleCategory,
    };
  } else {
    // Mode Kolektif (Pengajar / Wali Kelas / PJ / Admin)
    let allProgressRecords: Array<{
      checklistItemId: string;
      studentId: string;
      score: number | null;
      isCompleted: boolean;
    }> = [];

    if (allTargetStudentIds.length > 0 && allChecklistItemIds.length > 0) {
      allProgressRecords = await prisma.materialChecklistProgress.findMany({
        where: {
          checklistItemId: { in: allChecklistItemIds },
          studentId: { in: allTargetStudentIds },
        },
        select: {
          checklistItemId: true,
          studentId: true,
          score: true,
          isCompleted: true,
        },
      });
    }

    function computeMaterialsProgress(
      studentIds: string[]
    ): Record<string, ScheduleMaterialProgress> {
      const studentSet = new Set(studentIds);
      const N = studentIds.length;
      const result: Record<string, ScheduleMaterialProgress> = {};

      for (const mat of scheduleMaterialsList) {
        const items = mat.checklistItems || [];
        const totalItems = items.length;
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
          const itemRecords = allProgressRecords.filter(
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
              // Hanya item yang tuntas dan memiliki skor valid yang dihitung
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
        for (const sId of studentIds) {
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

    const combinedProgress = computeMaterialsProgress(allTargetStudentIds);

    const classesBreakdown: ClassProgressBreakdown[] = activeTargetClasses.map((cls) => {
      const classStudentIds = classStudentsMap.get(cls.id) || [];
      return {
        classId: cls.id,
        className: cls.name,
        generationId: cls.generationId,
        totalStudents: classStudentIds.length,
        materialsProgress: computeMaterialsProgress(classStudentIds),
      };
    });

    progressData = {
      mode: 'COLLECTIVE',
      totalTargetStudents: allTargetStudentIds.length,
      targetStudentIds: allTargetStudentIds,
      combined: {
        totalStudents: allTargetStudentIds.length,
        scopeLabel:
          activeTargetClasses.length > 1
            ? `Seluruh Peserta Gabungan (${allTargetStudentIds.length} Santri)`
            : activeTargetClasses.length === 1
              ? activeTargetClasses[0].name
              : 'Seluruh Santri',
        materialsProgress: combinedProgress,
      },
      classesBreakdown,
      userRoleCategory,
    };
  }

  return (
    <ScheduleDetailView
      schedule={schedule as any}
      displayMaterials={displayScheduleMaterials}
      filteredTargetClasses={filteredTargetClasses}
      studentAbsenceUrl={studentAbsenceUrl}
      badalRequestUrl={badalRequestUrl}
      teacherLessonPlanUrl={teacherLessonPlanUrl}
      studentGenerationId={userProfile.generationId || null}
      studentGenerationName={userProfile.generation?.name || null}
      rolePermissions={rolePermissions}
      canManage={canManage}
      canDelegateBadal={canDelegateBadal}
      canEdit={canEdit}
      canDelete={canDelete}
      canApprove={canApprove}
      requestedByUser={requestedByUser}
      currentUserId={effectiveUserId}
      availableTeachers={teachers}
      availableClasses={classes as any}
      availableMaterials={materials as any}
      availableGenerations={generations as any}
      scopedOrganizations={scopedOrganizations as any}
      currentUserOrgId={userProfile.organizationId}
      userTierLevel={userTierLevel}
      roleCodes={roleCodes}
      allRoleCodes={allRoleCodes}
      initialActiveRole={activeRole}
      progressData={progressData}
    />
  );
}
