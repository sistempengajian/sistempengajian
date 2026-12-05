'use client';

import React from 'react';
import { type RoleTabItem, type RoleTabId } from '@/components/navigation/RoleNavTabs';
import { useSyncedPageRole } from '@/components/navigation/ActiveRoleContext';
import KurikulumInfiniteList from '@/components/kurikulum/KurikulumInfiniteList';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import PageContainer from '@/components/ui/PageContainer';
import { MaterialData } from '@/components/kurikulum/MaterialCard';
import { getScopedRoleCodesForTab } from '@/lib/role-context';
import { resolveKurikulumAccentTokens } from '@/lib/kurikulum-rbac';
import type { KurikulumMonthFilterMode } from '@/lib/kurikulum-month-helpers';

export interface KurikulumRoleConfigData {
  userRoleCategory: 'SANTRI' | 'ORANG_TUA' | 'TEACHER' | 'PJ';
  canManage: boolean;
  activeStudentId: string | null;
  activeClassId: string | null;
  availableStudents: {
    id: string;
    fullName: string;
    avatarUrl?: string | null;
    generationCode?: string | null;
    generationName?: string;
  }[];
  currentGenCode: string;
  headerTitle: string;
  headerSubtitle: string;
  initialPaginatedData: {
    items: any[];
    total: number;
    hasMore: boolean;
  };
}

interface KurikulumClientWrapperProps {
  initialActiveRole: RoleTabId;
  availableRoles: RoleTabItem[];
  roleDataMap: Record<string, KurikulumRoleConfigData>;
  allRoleCodes?: string[];
  generations: {
    id: string;
    code: string;
    name: string;
    minAge: number;
    maxAge: number;
    description: string | null;
  }[];
  userTierLevel: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  userOrganizationId: string | null;
  userOrganizationName: string;
  parentOrganizationName: string;
  scopedOrgIds?: string[] | null;
  homeroomClasses: any[];
  subOrganizations: any[];
  activeFilterOrgId: string | null;
  priorityMaterialId?: string | null;
  initialMonthMode?: KurikulumMonthFilterMode;
  initialMonth?: number;
  initialYear?: number;
  currentWibYear?: number;
  currentWibMonth?: number;
  userName?: string;
}

export default function KurikulumClientWrapper({
  initialActiveRole,
  availableRoles: _availableRoles,
  roleDataMap,
  allRoleCodes = [],
  generations,
  userTierLevel,
  userOrganizationId,
  userOrganizationName,
  parentOrganizationName,
  scopedOrgIds = null,
  homeroomClasses,
  subOrganizations,
  activeFilterOrgId,
  priorityMaterialId = null,
  initialMonthMode = 'MONTH',
  initialMonth,
  initialYear,
  currentWibYear,
  currentWibMonth,
  userName: _userName,
}: KurikulumClientWrapperProps) {
  const activeRole = useSyncedPageRole(initialActiveRole, roleDataMap);

  const currentRoleData = roleDataMap[activeRole] || roleDataMap[initialActiveRole];
  const scopedRoleCodes = getScopedRoleCodesForTab(activeRole, allRoleCodes);
  const accentTokens = resolveKurikulumAccentTokens(scopedRoleCodes);

  return (
    <PageContainer variant="standard" className="space-y-3.5 sm:space-y-4 animate-fade-in pb-20 sm:pb-8">
      {/* Top Header: Ringkas tanpa kotak, selaras dengan halaman /jadwal */}
      {currentRoleData && (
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
          </div>
        </header>
      )}

      {/* Kurikulum Client Container: Tabs, Filter Bulan, Caching & Infinite Scroll List */}
      {currentRoleData && (
        <ErrorBoundary sectionName="Daftar Kurikulum">
          <KurikulumInfiniteList
            key={activeRole}
            activeRole={activeRole}
            accentTokens={accentTokens}
            initialMaterials={currentRoleData.initialPaginatedData.items as MaterialData[]}
            initialTotal={currentRoleData.initialPaginatedData.total}
            initialHasMore={currentRoleData.initialPaginatedData.hasMore}
            currentGenCode={currentRoleData.currentGenCode}
            generations={generations}
            canManage={currentRoleData.canManage}
            userTierLevel={userTierLevel}
            userOrganizationId={userOrganizationId}
            userOrganizationName={userOrganizationName}
            parentOrganizationName={parentOrganizationName}
            scopedOrgIds={scopedOrgIds}
            activeStudentId={currentRoleData.activeStudentId}
            availableStudents={currentRoleData.availableStudents}
            userRoleCategory={currentRoleData.userRoleCategory}
            homeroomClasses={homeroomClasses}
            activeClassId={currentRoleData.activeClassId}
            subOrganizations={subOrganizations}
            activeFilterOrgId={activeFilterOrgId}
            priorityMaterialId={priorityMaterialId}
            initialMonthMode={initialMonthMode}
            initialMonth={initialMonth}
            initialYear={initialYear}
            currentWibYear={currentWibYear}
            currentWibMonth={currentWibMonth}
          />
        </ErrorBoundary>
      )}
    </PageContainer>
  );
}
