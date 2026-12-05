import type { PjTerritorySessionItem } from '@/app/(protected)/presensi/lib/presensi-queries';
import {
  ORG_SCOPE_LABELS,
  type OrgScopeOption,
  type OrgScopeType,
  VALID_ORG_SCOPES,
  buildAvailableOrgScopes,
  filterOrganizationsByScope,
} from '@/lib/territoryFilterHelpers';

export type PjStatusTab = 'ALL' | 'ACTIVE' | 'SCHEDULED' | 'COMPLETED' | 'PENDING_LEAVE';

export const VALID_PJ_STATUS_TABS: readonly PjStatusTab[] = [
  'ALL',
  'ACTIVE',
  'SCHEDULED',
  'COMPLETED',
  'PENDING_LEAVE',
];

export type PjOrgScope = OrgScopeType;
export const VALID_PJ_ORG_SCOPES = VALID_ORG_SCOPES;
export const PJ_ORG_SCOPE_LABELS = ORG_SCOPE_LABELS;
export type PjOrgScopeOption = OrgScopeOption;
export { buildAvailableOrgScopes, filterOrganizationsByScope };

export interface PjStatusOption {
  k: PjStatusTab;
  shortLabel: string;
  label: string;
}

/**
 * Filter daftar sesi wilayah berdasarkan lingkup, unit organisasi, status kategori, dan pencarian.
 */
export function filterTerritorySessions(
  sessions: PjTerritorySessionItem[],
  orgId: string,
  statusTab: PjStatusTab,
  searchQuery: string,
  scopeType: PjOrgScope = 'ALL'
): PjTerritorySessionItem[] {
  const effectiveStatus: PjStatusTab =
    statusTab === 'PENDING_LEAVE' && sessions.every((s) => s.pendingLeaveCount === 0)
      ? 'ALL'
      : statusTab;

  const q = searchQuery.trim().toLowerCase();
  return sessions.filter((s) => {
    if (scopeType !== 'ALL' && s.organizationType !== scopeType) return false;
    if (orgId !== 'ALL' && s.organizationId !== orgId) return false;
    if (effectiveStatus === 'PENDING_LEAVE') {
      if (s.pendingLeaveCount === 0) return false;
    } else if (effectiveStatus !== 'ALL' && s.status !== effectiveStatus) {
      return false;
    }
    if (q) {
      const hay = `${s.title} ${s.organizationName} ${s.venueName} ${s.teacherNames.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Menghitung opsi kategori status sesi beserta jumlah sesi pada lingkup & unit terpilih.
 */
export function buildTerritoryStatusOptions(
  sessions: PjTerritorySessionItem[],
  pendingLeaveTotal: number,
  orgId: string,
  scopeType: PjOrgScope = 'ALL'
): PjStatusOption[] {
  const scoped = sessions.filter((s) => {
    if (scopeType !== 'ALL' && s.organizationType !== scopeType) return false;
    if (orgId !== 'ALL' && s.organizationId !== orgId) return false;
    return true;
  });

  const activeCount = scoped.filter((s) => s.status === 'ACTIVE').length;
  const scheduledCount = scoped.filter((s) => s.status === 'SCHEDULED').length;
  const completedCount = scoped.filter((s) => s.status === 'COMPLETED').length;
  const scopedPendingLeaves =
    scopeType === 'ALL' && orgId === 'ALL'
      ? pendingLeaveTotal
      : scoped.reduce((sum, s) => sum + s.pendingLeaveCount, 0);

  return [
    { k: 'ALL', shortLabel: 'Semua', label: `Semua (${scoped.length})` },
    { k: 'ACTIVE', shortLabel: 'Berlangsung', label: `Berlangsung (${activeCount})` },
    { k: 'SCHEDULED', shortLabel: 'Terjadwal', label: `Terjadwal (${scheduledCount})` },
    { k: 'COMPLETED', shortLabel: 'Selesai', label: `Selesai (${completedCount})` },
    ...(pendingLeaveTotal > 0
      ? [
          {
            k: 'PENDING_LEAVE' as const,
            shortLabel: 'Izin Pending',
            label: `Izin Pending (${scopedPendingLeaves})`,
          },
        ]
      : []),
  ];
}
