import type { ScheduleIssueReportStatus } from '@prisma/client';
import { getBaseDisplayName } from '@/lib/student-name';
import type { OrgScopeType, ScopedOrgOption } from '@/lib/territoryFilterHelpers';
import type { IssueReportRecordForPj } from './IssueResolutionPanel';

export type KendalaFilterTab = 'ACTIVE' | 'RESOLVED' | 'REJECTED' | 'ALL';

export const VALID_KENDALA_TABS: readonly KendalaFilterTab[] = [
  'ACTIVE',
  'RESOLVED',
  'REJECTED',
  'ALL',
];

export interface KendalaStatusOption {
  id: KendalaFilterTab;
  shortLabel: string;
  label: string;
  count: number;
}

const TIER_RANK: Record<string, number> = {
  DAERAH: 0,
  DESA: 1,
  KELOMPOK: 2,
};

/**
 * Fallback mengekstrak unit organisasi dari daftar laporan bila prop scopedOrganizations tidak disuplai.
 */
export function deriveFallbackOrgsFromReports(
  reports: IssueReportRecordForPj[]
): ScopedOrgOption[] {
  const byId = new Map<string, ScopedOrgOption>();
  for (const r of reports) {
    const org = r.schedule.organization;
    if (org && !byId.has(org.id)) {
      byId.set(org.id, { id: org.id, name: org.name, type: org.type });
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const tierDiff = (TIER_RANK[a.type] ?? 9) - (TIER_RANK[b.type] ?? 9);
    return tierDiff !== 0 ? tierDiff : a.name.localeCompare(b.name, 'id-ID');
  });
}

/**
 * Menyaring laporan kendala berdasarkan lingkup wilayah, unit, status laporan, dan pencarian.
 */
export function filterKendalaReports(
  reports: IssueReportRecordForPj[],
  orgScopeType: OrgScopeType,
  orgId: string,
  filterTab: KendalaFilterTab,
  searchQuery: string
): IssueReportRecordForPj[] {
  const q = searchQuery.trim().toLowerCase();
  return reports.filter((r) => {
    const org = r.schedule.organization;
    if (orgScopeType !== 'ALL' && org?.type !== orgScopeType) return false;
    if (orgId !== 'ALL' && org?.id !== orgId) return false;

    const matchesStatus =
      filterTab === 'ALL'
        ? true
        : filterTab === 'ACTIVE'
          ? r.status === 'PENDING' || r.status === 'ACKNOWLEDGED'
          : r.status === (filterTab as ScheduleIssueReportStatus);

    if (!matchesStatus) return false;
    if (!q) return true;

    const reporterName = getBaseDisplayName(r.reporter).toLowerCase();
    return (
      r.schedule.title.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      r.schedule.venuePlaceName.toLowerCase().includes(q) ||
      (org?.name || '').toLowerCase().includes(q) ||
      reporterName.includes(q)
    );
  });
}

/**
 * Menghitung jumlah status laporan kendala sesuai lingkup & unit wilayah aktif.
 */
export function buildKendalaStatusOptions(
  reports: IssueReportRecordForPj[],
  orgScopeType: OrgScopeType,
  orgId: string
): KendalaStatusOption[] {
  const scoped = reports.filter((r) => {
    const org = r.schedule.organization;
    if (orgScopeType !== 'ALL' && org?.type !== orgScopeType) return false;
    if (orgId !== 'ALL' && org?.id !== orgId) return false;
    return true;
  });

  let active = 0;
  let resolved = 0;
  let rejected = 0;
  for (const r of scoped) {
    if (r.status === 'PENDING' || r.status === 'ACKNOWLEDGED') active += 1;
    else if (r.status === 'RESOLVED') resolved += 1;
    else if (r.status === 'REJECTED') rejected += 1;
  }

  return [
    {
      id: 'ACTIVE',
      shortLabel: 'Menunggu Tindakan',
      label: `Menunggu Tindakan (${active})`,
      count: active,
    },
    {
      id: 'RESOLVED',
      shortLabel: 'Selesai',
      label: `Selesai (${resolved})`,
      count: resolved,
    },
    {
      id: 'REJECTED',
      shortLabel: 'Ditolak',
      label: `Ditolak (${rejected})`,
      count: rejected,
    },
    {
      id: 'ALL',
      shortLabel: 'Semua Status',
      label: `Semua (${scoped.length})`,
      count: scoped.length,
    },
  ];
}
