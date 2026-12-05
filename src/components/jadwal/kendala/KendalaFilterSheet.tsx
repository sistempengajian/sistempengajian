'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FilterBottomSheetDialog,
  FilterPillSection,
  RegionTwoStepFilterSection,
} from '@/components/ui/FilterBottomSheetDialog';
import {
  type OrgScopeType,
  type ScopedOrgOption,
  type TerritoryFilterAccent,
  resolveEffectiveRegionSelection,
} from '@/lib/territoryFilterHelpers';
import type { IssueReportRecordForPj } from './IssueResolutionPanel';
import {
  type KendalaFilterTab,
  buildKendalaStatusOptions,
  filterKendalaReports,
} from './kendalaFilters';

interface KendalaFilterSheetProps {
  isOpen: boolean;
  onClose: () => void;
  organizations: readonly ScopedOrgOption[];
  reports: IssueReportRecordForPj[];
  searchQuery: string;
  selectedScopeType: OrgScopeType;
  selectedOrgId: string;
  filterTab: KendalaFilterTab;
  onApply: (
    nextScopeType: OrgScopeType,
    nextOrgId: string,
    nextFilterTab: KendalaFilterTab
  ) => void;
  accent: TerritoryFilterAccent;
}

/**
 * Modal bottom-sheet filter Status Laporan + Wilayah 2 langkah pada halaman `/jadwal/kendala`.
 */
export default function KendalaFilterSheet({
  isOpen,
  onClose,
  organizations,
  reports,
  searchQuery,
  selectedScopeType,
  selectedOrgId,
  filterTab,
  onApply,
  accent,
}: KendalaFilterSheetProps) {
  const prevOpenRef = useRef(false);
  const [draftScopeType, setDraftScopeType] = useState<OrgScopeType>(selectedScopeType);
  const [draftOrgId, setDraftOrgId] = useState<string>(selectedOrgId);
  const [draftFilterTab, setDraftFilterTab] = useState<KendalaFilterTab>(filterTab);

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (!wasOpen && isOpen) {
      setDraftScopeType(selectedScopeType);
      setDraftOrgId(selectedOrgId);
      setDraftFilterTab(filterTab);
    }
  }, [isOpen, selectedScopeType, selectedOrgId, filterTab]);

  const { effectiveScopeType: effectiveDraftScope, effectiveOrgId: effectiveDraftOrgId } =
    useMemo(
      () => resolveEffectiveRegionSelection(organizations, draftScopeType, draftOrgId),
      [organizations, draftScopeType, draftOrgId]
    );

  const statusOptions = useMemo(
    () =>
      buildKendalaStatusOptions(reports, effectiveDraftScope, effectiveDraftOrgId).map(
        (opt) => ({ value: opt.id, label: opt.label })
      ),
    [reports, effectiveDraftScope, effectiveDraftOrgId]
  );

  const draftPreviewCount = useMemo(
    () =>
      filterKendalaReports(
        reports,
        effectiveDraftScope,
        effectiveDraftOrgId,
        draftFilterTab,
        searchQuery
      ).length,
    [reports, effectiveDraftScope, effectiveDraftOrgId, draftFilterTab, searchQuery]
  );

  const hasRegionDraft = effectiveDraftScope !== 'ALL' || effectiveDraftOrgId !== 'ALL';
  const hasNonDefaultDraft = draftFilterTab !== 'ACTIVE' || hasRegionDraft;

  const handleSelectScope = (nextScope: OrgScopeType) => {
    setDraftScopeType(nextScope);
    if (nextScope === 'ALL') {
      setDraftOrgId('ALL');
      return;
    }
    const resolved = resolveEffectiveRegionSelection(organizations, nextScope, draftOrgId);
    setDraftOrgId(resolved.effectiveOrgId);
  };

  return (
    <FilterBottomSheetDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Filter Kendala Sesi"
      subtitle="Pilih status laporan atau lingkup & unit wilayah"
      resetDisabled={!hasNonDefaultDraft}
      onReset={() => {
        setDraftScopeType('ALL');
        setDraftOrgId('ALL');
        setDraftFilterTab('ACTIVE');
      }}
      applyLabel={`Terapkan (${draftPreviewCount} Laporan)`}
      onApply={() => onApply(effectiveDraftScope, effectiveDraftOrgId, draftFilterTab)}
      accent={accent}
    >
      <FilterPillSection
        title="Status Laporan"
        options={statusOptions}
        selectedValue={draftFilterTab}
        onSelect={setDraftFilterTab}
        showResetBadge={draftFilterTab !== 'ACTIVE'}
        onClearSection={() => setDraftFilterTab('ACTIVE')}
        clearLabel="Reset"
        accent={accent}
      />

      <RegionTwoStepFilterSection
        organizations={organizations}
        scopeType={effectiveDraftScope}
        orgId={effectiveDraftOrgId}
        onSelectScope={handleSelectScope}
        onSelectOrg={setDraftOrgId}
        accent={accent}
      />
    </FilterBottomSheetDialog>
  );
}
