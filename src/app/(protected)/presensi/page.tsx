import React from 'react';
import Link from 'next/link';
import { ShieldCheck, ArrowLeft } from 'lucide-react';
import type { UserRole } from '@prisma/client';
import { requireProtectedAuth } from '@/lib/auth';
import { resolveGlobalActiveRole } from '@/lib/role-context-server';
import { buildGlobalRoleItems } from '@/lib/role-context';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import PageContainer from '@/components/ui/PageContainer';
import {
  loadDirectSchedule,
  isUserAssignedTeacher,
  buildAvailablePresensiRoles,
} from './lib/presensi-queries';
import TeacherCockpitServer from './views/TeacherCockpitServer';
import StudentScannerServer from './views/StudentScannerServer';
import ParentMonitorServer from './views/ParentMonitorServer';
import PjMonitorServer from './views/PjMonitorServer';

export default async function PresensiPage({
  searchParams,
}: {
  searchParams?: Promise<{
    scheduleId?: string;
    studentId?: string;
    tab?: string;
    role?: string;
    mode?: string;
  }>;
}) {
  const resolvedParams = searchParams ? await searchParams : {};
  const requestedScheduleId = resolvedParams.scheduleId;
  const { dbUser: userProfile } = await requireProtectedAuth('full');

  const directSchedule = await loadDirectSchedule(requestedScheduleId);
  const roleCodes = userProfile.roles.map((r) => r.role);

  const isAssignedTeacherOfRequestedSchedule = isUserAssignedTeacher(
    directSchedule,
    userProfile.id
  );

  const capabilities = buildGlobalRoleItems({
    roleCodes,
    hasChildren: userProfile.children.length > 0,
    hasHomeroomClasses: userProfile.homeroomClasses.length > 0,
    hasScheduleAssignments: userProfile.scheduleAssignments.length > 0,
    generationId: userProfile.generationId,
    generationName: userProfile.generation?.name,
    organizationId: userProfile.organizationId,
  });

  const isPengajar =
    capabilities.isTeacher || Boolean(directSchedule && isAssignedTeacherOfRequestedSchedule);
  const isSantri = capabilities.isSantri;
  const isOrangTua = capabilities.isParent;
  const isPjOrAdmin = capabilities.isManager;
  const hasDualRole = isPengajar && isSantri;

  let isAuthorizedPjOrAdminForSchedule = false;
  if (isPjOrAdmin && directSchedule) {
    const scopedOrgIds = await getScopedOrganizationIds(
      roleCodes as UserRole[],
      userProfile.organizationId
    );
    isAuthorizedPjOrAdminForSchedule =
      scopedOrgIds === null || scopedOrgIds.includes(directSchedule.organizationId);
  }

  const explicitRoleParam = resolvedParams.role || resolvedParams.mode;

  const availablePresensiRoles = buildAvailablePresensiRoles({
    roleCodes,
    isPjOrAdmin,
    isPengajar,
    isOrangTua,
    isSantri,
    requestedScheduleId,
  });

  const { activeRole } = await resolveGlobalActiveRole({
    searchParamRole: explicitRoleParam,
    availableRoleIds: availablePresensiRoles.map((r) => r.id),
  });

  const isParentIntent = activeRole === 'parent' && isOrangTua;
  const isStudentIntent = activeRole === 'student' && isSantri;

  // Guard akses cockpit untuk ?scheduleId=... ketika user tidak memilih mode orang tua / santri
  if (
    requestedScheduleId &&
    !isParentIntent &&
    !isStudentIntent &&
    !(isAssignedTeacherOfRequestedSchedule || isAuthorizedPjOrAdminForSchedule)
  ) {
    return (
      <PageContainer variant="standard" className="space-y-4">
        <div className="bg-white/75 backdrop-blur-md p-6 rounded-3xl border border-slate-200/70 shadow-xs text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center mx-auto border border-rose-200/60">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">Akses Ditolak</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {directSchedule
              ? 'Anda tidak memiliki hak otorisasi pengajar ataupun kewenangan wilayah atas sesi jadwal ini.'
              : 'Sesi jadwal tidak ditemukan atau telah dihapus.'}
          </p>
          <Link
            href="/presensi"
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali ke Presensi Saya
          </Link>
        </div>
      </PageContainer>
    );
  }

  const shouldRenderCockpit =
    (activeRole === 'teacher' && isPengajar && !isParentIntent && !isStudentIntent) ||
    (Boolean(requestedScheduleId) &&
      !isParentIntent &&
      !isStudentIntent &&
      (isAssignedTeacherOfRequestedSchedule || isAuthorizedPjOrAdminForSchedule));

  if (shouldRenderCockpit) {
    return (
      <TeacherCockpitServer
        userProfile={userProfile}
        directSchedule={directSchedule}
        roleCodes={roleCodes}
        isPengajar={isPengajar}
        isPjOrAdmin={isPjOrAdmin}
        hasDualRole={hasDualRole}
        availablePresensiRoles={availablePresensiRoles}
        activePresensiRole={activeRole}
        tabParam={resolvedParams.tab}
      />
    );
  }

  if (isStudentIntent) {
    return (
      <StudentScannerServer
        userProfile={userProfile}
        requestedScheduleId={requestedScheduleId}
        tabParam={resolvedParams.tab}
        availablePresensiRoles={availablePresensiRoles}
      />
    );
  }

  if (isParentIntent) {
    return (
      <ParentMonitorServer
        userProfile={userProfile}
        availablePresensiRoles={availablePresensiRoles}
        preselectedScheduleId={
          typeof resolvedParams.scheduleId === 'string'
            ? resolvedParams.scheduleId
            : undefined
        }
        preselectedStudentId={
          typeof resolvedParams.studentId === 'string'
            ? resolvedParams.studentId
            : undefined
        }
        tabParam={resolvedParams.tab}
      />
    );
  }

  if (isPjOrAdmin) {
    return (
      <PjMonitorServer
        roleCodes={roleCodes as UserRole[]}
        organizationId={userProfile.organizationId}
        availablePresensiRoles={availablePresensiRoles}
      />
    );
  }

  if (isPengajar) {
    return (
      <TeacherCockpitServer
        userProfile={userProfile}
        directSchedule={directSchedule}
        roleCodes={roleCodes}
        isPengajar={isPengajar}
        isPjOrAdmin={isPjOrAdmin}
        hasDualRole={hasDualRole}
        availablePresensiRoles={availablePresensiRoles}
        activePresensiRole={activeRole}
        tabParam={resolvedParams.tab}
      />
    );
  }

  if (isOrangTua) {
    return (
      <ParentMonitorServer
        userProfile={userProfile}
        availablePresensiRoles={availablePresensiRoles}
        preselectedScheduleId={
          typeof resolvedParams.scheduleId === 'string'
            ? resolvedParams.scheduleId
            : undefined
        }
        preselectedStudentId={
          typeof resolvedParams.studentId === 'string'
            ? resolvedParams.studentId
            : undefined
        }
        tabParam={resolvedParams.tab}
      />
    );
  }

  return (
    <StudentScannerServer
      userProfile={userProfile}
      requestedScheduleId={requestedScheduleId}
      tabParam={resolvedParams.tab}
      availablePresensiRoles={availablePresensiRoles}
    />
  );
}
