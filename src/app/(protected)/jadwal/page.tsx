import React from 'react';
import JadwalClientWrapper, {
  RoleConfigData,
} from '@/components/jadwal/JadwalClientWrapper';
import { requireProtectedAuth } from '@/lib/auth';
import { resolveGlobalActiveRole } from '@/lib/role-context-server';
import { fetchJadwalFormData } from './lib/jadwal-form-data';
import {
  buildUserJadwalContext,
  getCachedPendingScheduleIssuesCount,
  getCachedRoleSchedulesForMonths,
} from './lib/jadwal-queries';
import {
  getCurrentWibYearMonth,
  getSurroundingYearMonths,
  parseYearMonth,
} from './lib/jadwal-window-utils';

export const metadata = {
  title: 'Jadwal Pengajian | Sistem Pengajian Terstruktur',
  description:
    'Kalender sesi pengajian, agenda wilayah, delegasi ustadz badal, laporan kendala, dan peluncur presensi QR.',
};

export default async function JadwalPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; view?: string; month?: string }>;
}) {
  const resolvedParams = await searchParams;
  const { dbUser: userProfile, effectiveUserId } =
    await requireProtectedAuth('full');

  const ctx = await buildUserJadwalContext(userProfile, effectiveUserId);

  const { activeRole: initialActiveRole } = await resolveGlobalActiveRole({
    searchParamRole: resolvedParams.role || resolvedParams.view,
    availableRoleIds: ctx.availableRoles.map((r) => r.id),
  });

  const initialCenterMonth =
    parseYearMonth(resolvedParams.month)?.key || getCurrentWibYearMonth();
  const initialWindowMonths = getSurroundingYearMonths(initialCenterMonth, 1);

  const activeConfig = ctx.roleConfigs[initialActiveRole];
  const anyCanManage = ctx.availableRoles.some(
    (r) => ctx.roleConfigs[r.id]?.canManage
  );
  const anyCanPropose = ctx.availableRoles.some(
    (r) => ctx.roleConfigs[r.id]?.canPropose
  );
  const needFormData = anyCanManage || anyCanPropose;

  // Hanya fetch 1 peran aktif + window ±1 bulan secara ter-cache agar SSR ringan & instan
  const [windowBundle, formData, pendingIssuesTotalCount] = await Promise.all([
    getCachedRoleSchedulesForMonths({
      roleId: initialActiveRole,
      config: activeConfig,
      actorUserId: effectiveUserId,
      yearMonths: initialWindowMonths,
    }),
    fetchJadwalFormData({
      needFormData,
      roleCodes: ctx.roleCodes,
      userOrgId: userProfile?.organizationId || null,
      userId: effectiveUserId,
      precomputedManagerScopedOrgIds: ctx.scopedOrgIds,
    }),
    getCachedPendingScheduleIssuesCount({
      isManager: ctx.isManager,
      scopedOrgIds: ctx.scopedOrgIds,
    }),
  ]);

  const roleDataMap: Record<string, RoleConfigData> = {
    [initialActiveRole]: {
      schedules: windowBundle.schedules,
      loadedMonths: windowBundle.loadedMonths,
      canManage: activeConfig.canManage,
      canPropose: activeConfig.canPropose,
      userTierLevel: activeConfig.userTierLevel,
      headerTitle: activeConfig.headerTitle,
      headerSubtitle: activeConfig.headerSubtitle,
    },
  };

  return (
    <JadwalClientWrapper
      initialActiveRole={initialActiveRole}
      availableRoles={ctx.availableRoles}
      roleDataMap={roleDataMap}
      teachers={formData.teachers}
      classes={formData.classes as any}
      materials={formData.materials as any}
      generations={formData.generations as any}
      scopedOrganizations={formData.scopedOrganizations as any}
      currentUserOrgId={userProfile?.organizationId || null}
      currentUserId={effectiveUserId}
      roleCodes={ctx.roleCodes}
      initialCenterMonth={initialCenterMonth}
      pendingIssuesTotalCount={pendingIssuesTotalCount}
    />
  );
}
