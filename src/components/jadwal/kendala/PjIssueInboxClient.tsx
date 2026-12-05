'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Inbox } from 'lucide-react';
import IssueResolutionPanel, {
  type IssueReportRecordForPj,
} from './IssueResolutionPanel';
import JadwalSubpageHeader, {
  JADWAL_SUBPAGE_EMPTY_CLASS,
  JADWAL_SUBPAGE_TOOLBAR_CLASS,
} from '@/components/jadwal/shared/JadwalSubpageHeader';
import {
  ORG_SCOPE_LABELS,
  type OrgScopeType,
  type ScopedOrgOption,
  filterOrganizationsByScope,
  resolveEffectiveRegionSelection,
  resolveTerritoryFilterAccent,
} from '@/lib/territoryFilterHelpers';
import {
  DesktopScopePills,
  DesktopUnitPillsRow,
  MobileActiveFilterChips,
  type MobileActiveFilterChipItem,
  MobileFilterTriggerButton,
  SearchToolbarField,
} from '@/components/ui/FilterBottomSheetDialog';
import KendalaFilterSheet from './KendalaFilterSheet';
import {
  type KendalaFilterTab,
  buildKendalaStatusOptions,
  deriveFallbackOrgsFromReports,
  filterKendalaReports,
} from './kendalaFilters';

interface PjIssueInboxClientProps {
  reports: IssueReportRecordForPj[];
  organizations?: ScopedOrgOption[];
  roleCodes?: string[];
}

export default function PjIssueInboxClient({
  reports,
  organizations = [],
  roleCodes = [],
}: PjIssueInboxClientProps) {
  const router = useRouter();
  const accent = useMemo(() => resolveTerritoryFilterAccent(roleCodes), [roleCodes]);

  const effectiveOrganizations = useMemo(
    () => (organizations.length > 0 ? organizations : deriveFallbackOrgsFromReports(reports)),
    [organizations, reports]
  );

  const [filterTab, setFilterTab] = useState<KendalaFilterTab>('ACTIVE');
  const [selectedScopeType, setSelectedScopeType] = useState<OrgScopeType>('ALL');
  const [selectedOrgId, setSelectedOrgId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);

  const totalPendingCount = useMemo(
    () =>
      reports.filter((r) => r.status === 'PENDING' || r.status === 'ACKNOWLEDGED').length,
    [reports]
  );

  const {
    availableScopes,
    hasMultiScope,
    effectiveScopeType,
    scopedUnits,
    effectiveOrgId,
    selectedOrg,
  } = useMemo(
    () =>
      resolveEffectiveRegionSelection(
        effectiveOrganizations,
        selectedScopeType,
        selectedOrgId
      ),
    [effectiveOrganizations, selectedScopeType, selectedOrgId]
  );

  const statusOptions = useMemo(
    () => buildKendalaStatusOptions(reports, effectiveScopeType, effectiveOrgId),
    [reports, effectiveScopeType, effectiveOrgId]
  );

  const filteredReports = useMemo(
    () =>
      filterKendalaReports(
        reports,
        effectiveScopeType,
        effectiveOrgId,
        filterTab,
        searchQuery
      ),
    [reports, effectiveScopeType, effectiveOrgId, filterTab, searchQuery]
  );

  const hasRegionFilter = effectiveScopeType !== 'ALL' || effectiveOrgId !== 'ALL';
  const activeFilterCount = (hasRegionFilter ? 1 : 0) + (filterTab !== 'ACTIVE' ? 1 : 0);

  const activeStatusShortLabel =
    statusOptions.find((opt) => opt.id === filterTab)?.shortLabel || '';

  const mobileActiveChips: MobileActiveFilterChipItem[] = [];
  if (filterTab !== 'ACTIVE') {
    mobileActiveChips.push({
      key: 'status',
      label: activeStatusShortLabel,
      ariaLabel: `Kembalikan status ke Menunggu Tindakan (hapus ${activeStatusShortLabel})`,
      onRemove: () => setFilterTab('ACTIVE'),
    });
  }
  if (effectiveScopeType !== 'ALL') {
    mobileActiveChips.push({
      key: 'scope',
      label: `Lingkup: ${ORG_SCOPE_LABELS[effectiveScopeType]}`,
      ariaLabel: `Hapus filter lingkup ${ORG_SCOPE_LABELS[effectiveScopeType]}`,
      onRemove: () => {
        setSelectedScopeType('ALL');
        setSelectedOrgId('ALL');
      },
    });
  }
  if (effectiveOrgId !== 'ALL' && selectedOrg) {
    mobileActiveChips.push({
      key: 'org',
      label: selectedOrg.name,
      ariaLabel: `Hapus filter wilayah ${selectedOrg.name}`,
      onRemove: () => setSelectedOrgId('ALL'),
    });
  }

  const handleSelectDesktopScope = (nextScope: OrgScopeType) => {
    setSelectedScopeType(nextScope);
    if (nextScope === 'ALL') {
      setSelectedOrgId('ALL');
      return;
    }
    const matching = filterOrganizationsByScope(effectiveOrganizations, nextScope);
    if (!matching.some((o) => o.id === selectedOrgId)) {
      setSelectedOrgId('ALL');
    }
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <JadwalSubpageHeader
        backHref="/jadwal?role=manage"
        backLabel="Jadwal"
        breadcrumbLabel="Inbox Kendala PJ"
        title="Inbox Laporan Kendala Sesi"
        description="Tinjau laporan kendala dari Pengajar, Wali Kelas, Santri, maupun Orang Tua serta eksekusi penyesuaian jadwal 1-klik."
        titleBadge={
          totalPendingCount > 0 ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200/80 text-xs font-bold text-amber-900 shadow-2xs">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{totalPendingCount} Menunggu PJ</span>
            </span>
          ) : undefined
        }
      />

      {/* Filter Toolbar Ringkas (Mobile: Search + 1 Tombol Sheet; Desktop: Search + 2-Step Pill Wilayah + Pill Status) */}
      <div className={`${JADWAL_SUBPAGE_TOOLBAR_CLASS} space-y-2`}>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <SearchToolbarField
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Cari sesi, pelapor, kendala..."
            clearAriaLabel="Hapus pencarian laporan"
            ringFocusClass={accent.ringFocus}
          />

          <MobileFilterTriggerButton
            isOpen={isFilterSheetOpen}
            activeCount={activeFilterCount}
            ariaLabel="Buka filter wilayah dan status laporan kendala"
            title="Filter Wilayah & Kendala"
            onOpen={() => setIsFilterSheetOpen(true)}
            accent={accent}
          />

          {effectiveOrganizations.length > 1 && (
            <DesktopScopePills
              availableScopes={availableScopes}
              hasMultiScope={hasMultiScope}
              effectiveScopeType={effectiveScopeType}
              onSelectScope={handleSelectDesktopScope}
              ariaLabel="Filter lingkup wilayah laporan kendala"
              accent={accent}
            />
          )}
        </div>

        <DesktopUnitPillsRow
          organizationsCount={effectiveOrganizations.length}
          hasMultiScope={hasMultiScope}
          effectiveScopeType={effectiveScopeType}
          scopedUnits={scopedUnits}
          effectiveOrgId={effectiveOrgId}
          onSelectOrg={setSelectedOrgId}
          accent={accent}
        />

        <MobileActiveFilterChips chips={mobileActiveChips} accent={accent} />

        {/* Desktop/Tablet: Pill Status Laporan >= 38px */}
        <div className="hidden sm:block pt-2 border-t border-slate-100">
          <div
            role="group"
            aria-label="Filter status laporan kendala"
            className="hidden sm:inline-flex flex-wrap items-center gap-1 p-0.5 rounded-2xl bg-slate-100/90 border border-slate-200/70"
          >
            {statusOptions.map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilterTab(tab.id)}
                  className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? accent.activeTab
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                  }`}
                >
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Daftar Laporan */}
      <div className="space-y-3.5">
        {filteredReports.map((report) => (
          <IssueResolutionPanel
            key={report.id}
            report={report}
            onResolved={() => router.refresh()}
          />
        ))}

        {filteredReports.length === 0 && (
          <div className={JADWAL_SUBPAGE_EMPTY_CLASS}>
            {filterTab === 'ACTIVE' && !hasRegionFilter && !searchQuery.trim() ? (
              <CheckCircle2 className="w-9 h-9 text-emerald-500" />
            ) : (
              <Inbox className="w-9 h-9 text-slate-400" />
            )}
            <p className="text-sm font-bold text-slate-800">
              {filterTab === 'ACTIVE' && !hasRegionFilter && !searchQuery.trim()
                ? 'Semua laporan kendala sudah ditangani'
                : 'Belum ada laporan kendala yang cocok dengan filter'}
            </p>
            <p className="text-xs text-slate-500 max-w-sm">
              {filterTab === 'ACTIVE' && !hasRegionFilter && !searchQuery.trim()
                ? 'Laporan baru dari pengajar, wali kelas, santri, atau orang tua akan muncul otomatis di sini.'
                : 'Coba ubah kata kunci pencarian, lingkup/unit wilayah, atau status laporan di atas.'}
            </p>
          </div>
        )}
      </div>

      {/* Modal Bottom Sheet Filter Wilayah & Status Kendala */}
      <KendalaFilterSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        organizations={effectiveOrganizations}
        reports={reports}
        searchQuery={searchQuery}
        selectedScopeType={effectiveScopeType}
        selectedOrgId={effectiveOrgId}
        filterTab={filterTab}
        onApply={(nextScopeType, nextOrgId, nextFilterTab) => {
          setSelectedScopeType(nextScopeType);
          setSelectedOrgId(nextOrgId);
          setFilterTab(nextFilterTab);
        }}
        accent={accent}
      />
    </div>
  );
}
