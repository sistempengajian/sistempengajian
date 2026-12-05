'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { type RoleTabItem, type RoleTabId } from '@/components/navigation/RoleNavTabs';
import {
  useActiveRole,
  useSyncedPageRole,
} from '@/components/navigation/ActiveRoleContext';
import InteractiveCalendar from '@/components/jadwal/InteractiveCalendar';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import PageContainer from '@/components/ui/PageContainer';
import { getRoleTheme } from '@/lib/theme';
import { getScopedRoleCodesForTab } from '@/lib/role-context';
import {
  getCurrentWibYearMonth,
  getSurroundingYearMonths,
} from '@/app/(protected)/jadwal/lib/jadwal-window-utils';

export interface RoleConfigData {
  schedules: any[];
  loadedMonths?: string[];
  canManage: boolean;
  canPropose: boolean;
  userTierLevel: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  headerTitle: string;
  headerSubtitle: string;
}

interface JadwalClientWrapperProps {
  initialActiveRole: RoleTabId;
  availableRoles: RoleTabItem[];
  roleDataMap: Record<string, RoleConfigData>;
  teachers: any[];
  classes: any[];
  materials: any[];
  generations: any[];
  scopedOrganizations: any[];
  currentUserOrgId: string | null;
  currentUserId: string;
  roleCodes: any[];
  initialCenterMonth?: string;
  pendingIssuesTotalCount?: number;
}

export default function JadwalClientWrapper({
  initialActiveRole,
  roleDataMap,
  teachers,
  classes,
  materials,
  generations,
  scopedOrganizations,
  currentUserOrgId,
  currentUserId,
  roleCodes,
  initialCenterMonth,
  pendingIssuesTotalCount = 0,
}: JadwalClientWrapperProps) {
  const roleCtx = useActiveRole();
  const [clientRoleDataMap, setClientRoleDataMap] = useState<
    Record<string, RoleConfigData>
  >(roleDataMap);
  const [clientIssuesCount, setClientIssuesCount] = useState(
    pendingIssuesTotalCount
  );
  const inFlightRolesRef = useRef<Set<string>>(new Set());

  // Sinkronkan ketika SSR props (`router.refresh()`) mengirim data peran baru/terupdate
  useEffect(() => {
    setClientRoleDataMap((prev) => ({
      ...prev,
      ...roleDataMap,
    }));
  }, [roleDataMap]);

  useEffect(() => {
    setClientIssuesCount(pendingIssuesTotalCount);
  }, [pendingIssuesTotalCount]);

  // Pre-fetch lazy bila user berpindah ke tab peran yang belum dimuat pada SSR awal
  useEffect(() => {
    const targetRole = roleCtx?.activeRole;
    if (!targetRole || clientRoleDataMap[targetRole]) return;
    if (inFlightRolesRef.current.has(targetRole)) return;

    inFlightRolesRef.current.add(targetRole);
    const centerYm = initialCenterMonth || getCurrentWibYearMonth();
    const monthsQuery = getSurroundingYearMonths(centerYm, 1).join(',');

    fetch(
      `/api/jadwal/sessions?role=${encodeURIComponent(targetRole)}&months=${encodeURIComponent(monthsQuery)}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.ok && data.roleId) {
          setClientRoleDataMap((prev) => ({
            ...prev,
            [data.roleId]: {
              schedules: data.schedules || [],
              loadedMonths: data.loadedMonths || [],
              canManage: Boolean(data.canManage),
              canPropose: Boolean(data.canPropose),
              userTierLevel: data.userTierLevel ?? null,
              headerTitle: data.headerTitle || 'Jadwal Pengajian',
              headerSubtitle: data.headerSubtitle || '',
            },
          }));
          if (typeof data.pendingIssuesTotalCount === 'number') {
            setClientIssuesCount(data.pendingIssuesTotalCount);
          }
        }
      })
      .catch((err) => console.error('Gagal lazy-load peran jadwal:', err))
      .finally(() => {
        inFlightRolesRef.current.delete(targetRole);
      });
  }, [roleCtx?.activeRole, clientRoleDataMap, initialCenterMonth]);

  const mergedMap = useMemo(
    () => ({ ...clientRoleDataMap, ...roleDataMap }),
    [clientRoleDataMap, roleDataMap]
  );

  const activeRole = useSyncedPageRole(initialActiveRole, mergedMap);
  const scopedRoleCodes = getScopedRoleCodesForTab(
    activeRole,
    roleCodes as string[]
  );
  const theme = getRoleTheme(scopedRoleCodes);

  const currentRoleData = mergedMap[activeRole] ||
    mergedMap[initialActiveRole] || {
      schedules: [],
      loadedMonths: [],
      canManage: false,
      canPropose: false,
      userTierLevel: null,
      headerTitle: 'Jadwal Pengajian',
      headerSubtitle: '',
    };

  const isSwitchingUnloadedRole = Boolean(
    roleCtx?.activeRole && !mergedMap[roleCtx.activeRole]
  );

  return (
    <PageContainer
      variant="standard"
      className="space-y-3.5 sm:space-y-4 animate-fade-in"
    >
      {/* Top Header: Ringkas tanpa kotak, selaras dengan DashboardHero */}
      <header className="pt-1 pb-0.5 pr-12 sm:pr-0 pl-2 flex items-start justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">
            {currentRoleData.headerTitle}
          </h1>
          {currentRoleData.headerSubtitle && (
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              {currentRoleData.headerSubtitle}
            </p>
          )}
          {isSwitchingUnloadedRole && (
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-semibold animate-pulse shrink-0">
            Menyelaraskan peran...
          </span>
        )}
        </div>
        
      </header>

      {/* Interactive Calendar & Agenda View Component */}
      <ErrorBoundary sectionName="Kalender Pengajian">
        <InteractiveCalendar
          key={activeRole}
          schedules={currentRoleData.schedules}
          initialLoadedMonths={currentRoleData.loadedMonths}
          initialCenterMonth={initialCenterMonth}
          availableTeachers={teachers}
          availableClasses={classes}
          availableMaterials={materials}
          availableGenerations={generations}
          scopedOrganizations={scopedOrganizations}
          currentUserOrgId={currentUserOrgId}
          canManage={currentRoleData.canManage}
          canPropose={currentRoleData.canPropose}
          currentUserId={currentUserId}
          userTierLevel={currentRoleData.userTierLevel}
          roleCodes={roleCodes}
          activeRole={activeRole}
          theme={theme}
          pendingIssuesTotalCount={clientIssuesCount}
        />
      </ErrorBoundary>
    </PageContainer>
  );
}
