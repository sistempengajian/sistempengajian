'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  PjTerritoryOrgOption,
  PjTerritorySessionItem,
} from '@/app/(protected)/presensi/lib/presensi-queries';
import {
  FilterBottomSheetDialog,
  FilterPillSection,
  RegionTwoStepFilterSection,
} from '@/components/ui/FilterBottomSheetDialog';
import {
  type TerritoryFilterAccent,
  resolveEffectiveRegionSelection,
} from '@/lib/territoryFilterHelpers';
import {
  type PjOrgScope,
  type PjStatusTab,
  buildTerritoryStatusOptions,
  filterTerritorySessions,
} from './pjTerritoryFilters';

export type PjTerritoryFilterAccent = TerritoryFilterAccent;

interface PjTerritoryFilterSheetProps {
  isOpen: boolean;
  onClose: () => void;
  organizations: PjTerritoryOrgOption[];
  sessions: PjTerritorySessionItem[];
  pendingLeaveTotal: number;
  searchQuery: string;
  selectedScopeType: PjOrgScope;
  selectedOrgId: string;
  statusTab: PjStatusTab;
  onApply: (
    nextScopeType: PjOrgScope,
    nextOrgId: string,
    nextStatusTab: PjStatusTab
  ) => void;
  accent: TerritoryFilterAccent;
}

/**
 * Modal bottom-sheet filter Kategori Sesi + Wilayah 2 langkah untuk `/presensi?role=manage`.
 */
export default function PjTerritoryFilterSheet({
  isOpen,
  onClose,
  organizations,
  sessions,
  pendingLeaveTotal,
  searchQuery,
  selectedScopeType,
  selectedOrgId,
  statusTab,
  onApply,
  accent,
}: PjTerritoryFilterSheetProps) {
  const prevOpenRef = useRef(false);
  const [draftScopeType, setDraftScopeType] = useState<PjOrgScope>(selectedScopeType);
  const [draftOrgId, setDraftOrgId] = useState<string>(selectedOrgId);
  const [draftStatusTab, setDraftStatusTab] = useState<PjStatusTab>(statusTab);

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (!wasOpen && isOpen) {
      setDraftScopeType(selectedScopeType);
      setDraftOrgId(selectedOrgId);
      setDraftStatusTab(
        statusTab === 'PENDING_LEAVE' && pendingLeaveTotal === 0 ? 'ALL' : statusTab
      );
    }
  }, [isOpen, selectedScopeType, selectedOrgId, statusTab, pendingLeaveTotal]);

  const { effectiveScopeType: effectiveDraftScope, effectiveOrgId: effectiveDraftOrgId } =
    useMemo(
      () => resolveEffectiveRegionSelection(organizations, draftScopeType, draftOrgId),
      [organizations, draftScopeType, draftOrgId]
    );

  const effectiveDraftStatus: PjStatusTab =
    draftStatusTab === 'PENDING_LEAVE' && pendingLeaveTotal === 0 ? 'ALL' : draftStatusTab;

  const draftStatusOptions = useMemo(
    () =>
      buildTerritoryStatusOptions(
        sessions,
        pendingLeaveTotal,
        effectiveDraftOrgId,
        effectiveDraftScope
      ).map((opt) => ({ value: opt.k, label: opt.label })),
    [sessions, pendingLeaveTotal, effectiveDraftOrgId, effectiveDraftScope]
  );

  const draftPreviewCount = useMemo(
    () =>
      filterTerritorySessions(
        sessions,
        effectiveDraftOrgId,
        effectiveDraftStatus,
        searchQuery,
        effectiveDraftScope
      ).length,
    [sessions, effectiveDraftOrgId, effectiveDraftStatus, searchQuery, effectiveDraftScope]
  );

  const hasRegionDraft = effectiveDraftScope !== 'ALL' || effectiveDraftOrgId !== 'ALL';
  const hasAnyDraft = effectiveDraftStatus !== 'ALL' || hasRegionDraft;

  const handleSelectScope = (nextScope: PjOrgScope) => {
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
      title="Filter Wilayah & Sesi"
      subtitle="Pilih kategori sesi atau lingkup & unit wilayah"
      resetDisabled={!hasAnyDraft}
      onReset={() => {
        setDraftScopeType('ALL');
        setDraftOrgId('ALL');
        setDraftStatusTab('ALL');
      }}
      applyLabel={`Terapkan (${draftPreviewCount} Sesi)`}
      onApply={() => onApply(effectiveDraftScope, effectiveDraftOrgId, effectiveDraftStatus)}
      accent={accent}
    >
      <FilterPillSection
        title="Kategori Sesi"
        options={draftStatusOptions}
        selectedValue={effectiveDraftStatus}
        onSelect={setDraftStatusTab}
        showResetBadge={effectiveDraftStatus !== 'ALL'}
        onClearSection={() => setDraftStatusTab('ALL')}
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
