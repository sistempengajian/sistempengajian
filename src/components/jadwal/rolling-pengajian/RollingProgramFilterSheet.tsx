'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FilterBottomSheetDialog,
  FilterPillSection,
  RegionTwoStepFilterSection,
} from '@/components/ui/FilterBottomSheetDialog';
import type { RollingScopedOrganization } from '../rolling-shared/rollingTheme';
import {
  type OrgScopeType,
  type TerritoryFilterAccent,
  resolveEffectiveRegionSelection,
} from '@/lib/territoryFilterHelpers';
import {
  type RollingProgramTargetFilter,
  buildRollingTargetScopeOptions,
  filterRollingPrograms,
} from './rollingProgramFilters';

interface RollingProgramFilterSheetProps {
  isOpen: boolean;
  onClose: () => void;
  scopedOrganizations: RollingScopedOrganization[];
  programs: any[];
  searchQuery: string;
  selectedOrgScopeType: OrgScopeType;
  selectedOrgId: string;
  selectedTargetScope: RollingProgramTargetFilter;
  onApply: (
    nextOrgScopeType: OrgScopeType,
    nextOrgId: string,
    nextTargetScope: RollingProgramTargetFilter
  ) => void;
  accent: TerritoryFilterAccent;
}

/**
 * Modal bottom-sheet filter Sasaran Program + Wilayah 2 langkah pada tab Program (`/jadwal/rolling-pengajian`).
 */
export default function RollingProgramFilterSheet({
  isOpen,
  onClose,
  scopedOrganizations,
  programs,
  searchQuery,
  selectedOrgScopeType,
  selectedOrgId,
  selectedTargetScope,
  onApply,
  accent,
}: RollingProgramFilterSheetProps) {
  const prevOpenRef = useRef(false);
  const [draftOrgScopeType, setDraftOrgScopeType] = useState<OrgScopeType>(selectedOrgScopeType);
  const [draftOrgId, setDraftOrgId] = useState<string>(selectedOrgId);
  const [draftTargetScope, setDraftTargetScope] =
    useState<RollingProgramTargetFilter>(selectedTargetScope);

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (!wasOpen && isOpen) {
      setDraftOrgScopeType(selectedOrgScopeType);
      setDraftOrgId(selectedOrgId);
      setDraftTargetScope(selectedTargetScope);
    }
  }, [isOpen, selectedOrgScopeType, selectedOrgId, selectedTargetScope]);

  const { effectiveScopeType: effectiveDraftScope, effectiveOrgId: effectiveDraftOrgId } =
    useMemo(
      () => resolveEffectiveRegionSelection(scopedOrganizations, draftOrgScopeType, draftOrgId),
      [scopedOrganizations, draftOrgScopeType, draftOrgId]
    );

  const targetScopeOptions = useMemo(
    () =>
      buildRollingTargetScopeOptions(programs, effectiveDraftScope, effectiveDraftOrgId).map(
        (opt) => ({ value: opt.value, label: opt.label })
      ),
    [programs, effectiveDraftScope, effectiveDraftOrgId]
  );

  const draftPreviewCount = useMemo(
    () =>
      filterRollingPrograms(
        programs,
        effectiveDraftScope,
        effectiveDraftOrgId,
        draftTargetScope,
        searchQuery
      ).length,
    [programs, effectiveDraftScope, effectiveDraftOrgId, draftTargetScope, searchQuery]
  );

  const hasRegionDraft = effectiveDraftScope !== 'ALL' || effectiveDraftOrgId !== 'ALL';
  const hasAnyDraft = draftTargetScope !== 'ALL' || hasRegionDraft;

  const handleSelectOrgScope = (nextScope: OrgScopeType) => {
    setDraftOrgScopeType(nextScope);
    if (nextScope === 'ALL') {
      setDraftOrgId('ALL');
      return;
    }
    const resolved = resolveEffectiveRegionSelection(scopedOrganizations, nextScope, draftOrgId);
    setDraftOrgId(resolved.effectiveOrgId);
  };

  return (
    <FilterBottomSheetDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Filter Program Rolling"
      subtitle="Pilih sasaran program atau lingkup & unit wilayah"
      resetDisabled={!hasAnyDraft}
      onReset={() => {
        setDraftOrgScopeType('ALL');
        setDraftOrgId('ALL');
        setDraftTargetScope('ALL');
      }}
      applyLabel={`Terapkan (${draftPreviewCount} Program)`}
      onApply={() => onApply(effectiveDraftScope, effectiveDraftOrgId, draftTargetScope)}
      accent={accent}
    >
      <FilterPillSection
        title="Sasaran Program"
        options={targetScopeOptions}
        selectedValue={draftTargetScope}
        onSelect={setDraftTargetScope}
        showResetBadge={draftTargetScope !== 'ALL'}
        onClearSection={() => setDraftTargetScope('ALL')}
        accent={accent}
      />

      <RegionTwoStepFilterSection
        organizations={scopedOrganizations}
        scopeType={effectiveDraftScope}
        orgId={effectiveDraftOrgId}
        onSelectScope={handleSelectOrgScope}
        onSelectOrg={setDraftOrgId}
        accent={accent}
      />
    </FilterBottomSheetDialog>
  );
}
