'use client';

import React, { useEffect, useState } from 'react';
import {
  FilterBottomSheetDialog,
  FilterPillSection,
} from '@/components/ui/FilterBottomSheetDialog';
import {
  KURIKULUM_MONTHS,
  buildYearSelectOptions,
  formatFullMonthYearLabel,
  type KurikulumMonthFilterMode,
} from '@/lib/kurikulum-month-helpers';
import type { TerritoryFilterAccent } from '@/lib/territoryFilterHelpers';

export type KurikulumScopeOption =
  | 'ALL'
  | 'DAERAH'
  | 'DESA'
  | 'KELOMPOK'
  | 'MASTER'
  | 'CUSTOM';

export interface KurikulumFilterSheetValues {
  monthMode: KurikulumMonthFilterMode;
  month: number;
  year: number;
  scope: KurikulumScopeOption;
  filterOrgId: string | null;
}

interface SubOrgItem {
  id: string;
  name: string;
}

interface KurikulumFilterSheetProps {
  isOpen: boolean;
  onClose: () => void;
  accent: TerritoryFilterAccent;
  monthMode: KurikulumMonthFilterMode;
  month: number;
  year: number;
  currentWibYear: number;
  currentWibMonth: number;
  scope: KurikulumScopeOption;
  filterOrgId: string | null;
  subOrganizations?: SubOrgItem[];
  onApply: (next: KurikulumFilterSheetValues) => void;
}

const PERIOD_MODE_OPTIONS: ReadonlyArray<{
  value: KurikulumMonthFilterMode;
  label: string;
}> = [
  { value: 'MONTH', label: 'Target Bulanan' },
  { value: 'ALL', label: 'Semua Silabus' },
];

const SCOPE_OPTIONS: ReadonlyArray<{
  value: KurikulumScopeOption;
  label: string;
}> = [
  { value: 'ALL', label: 'Semua Tingkatan' },
  { value: 'DAERAH', label: 'Tingkat Daerah' },
  { value: 'DESA', label: 'Tingkat Desa' },
  { value: 'KELOMPOK', label: 'Tingkat Kelompok' },
  { value: 'MASTER', label: 'Materi Asli Daerah' },
  { value: 'CUSTOM', label: 'Sudah Disesuaikan' },
];

export default function KurikulumFilterSheet({
  isOpen,
  onClose,
  accent,
  monthMode,
  month,
  year,
  currentWibYear,
  currentWibMonth,
  scope,
  filterOrgId,
  subOrganizations = [],
  onApply,
}: KurikulumFilterSheetProps) {
  const [draftMonthMode, setDraftMonthMode] =
    useState<KurikulumMonthFilterMode>(monthMode);
  const [draftMonth, setDraftMonth] = useState<number>(month);
  const [draftYear, setDraftYear] = useState<number>(year);
  const [draftScope, setDraftScope] = useState<KurikulumScopeOption>(scope);
  const [draftFilterOrgId, setDraftFilterOrgId] = useState<string | null>(
    filterOrgId
  );

  useEffect(() => {
    if (!isOpen) return;
    setDraftMonthMode(monthMode);
    setDraftMonth(month);
    setDraftYear(year);
    setDraftScope(scope);
    setDraftFilterOrgId(filterOrgId);
  }, [isOpen, monthMode, month, year, scope, filterOrgId]);

  const isCustomMonthDraft =
    draftMonthMode === 'ALL' ||
    draftMonth !== currentWibMonth ||
    draftYear !== currentWibYear;

  const isDefaultState =
    !isCustomMonthDraft &&
    draftScope === 'ALL' &&
    draftFilterOrgId === null;

  const handleReset = () => {
    setDraftMonthMode('MONTH');
    setDraftMonth(currentWibMonth);
    setDraftYear(currentWibYear);
    setDraftScope('ALL');
    setDraftFilterOrgId(null);
  };

  const handleApply = () => {
    onApply({
      monthMode: draftMonthMode,
      month: draftMonth,
      year: draftYear,
      scope: draftScope,
      filterOrgId: draftFilterOrgId,
    });
  };

  const yearOptions = buildYearSelectOptions(currentWibYear, [draftYear]);

  const applySummaryLabel =
    draftMonthMode === 'ALL'
      ? 'Terapkan • Semua Silabus'
      : `Terapkan • ${formatFullMonthYearLabel(draftMonth, draftYear)}`;

  const subOrgOptions = [
    { value: 'ALL', label: `Semua Kelompok (${subOrganizations.length})` },
    ...subOrganizations.map((org) => ({
      value: org.id,
      label: org.name,
    })),
  ];

  return (
    <FilterBottomSheetDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Filter Kurikulum"
      subtitle="Atur periode bulan target, tingkatan materi, atau unit binaan"
      resetDisabled={isDefaultState}
      onReset={handleReset}
      applyLabel={applySummaryLabel}
      onApply={handleApply}
      accent={accent}
    >
      <div className="space-y-3">
        <FilterPillSection
          title="Periode Materi"
          options={PERIOD_MODE_OPTIONS}
          selectedValue={draftMonthMode}
          onSelect={(val) => setDraftMonthMode(val)}
          showResetBadge={isCustomMonthDraft}
          onClearSection={() => {
            setDraftMonthMode('MONTH');
            setDraftMonth(currentWibMonth);
            setDraftYear(currentWibYear);
          }}
          clearLabel="Bulan Ini"
          accent={accent}
        />

        {draftMonthMode === 'MONTH' && (
          <div className="space-y-2.5 pt-2.5 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {yearOptions.map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => setDraftYear(y)}
                    aria-pressed={draftYear === y}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                      draftYear === y
                        ? accent.activeTab + ' border-transparent'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {y}
                  </button>
                ))}
              </div>

              {(draftMonth !== currentWibMonth || draftYear !== currentWibYear) && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftMonth(currentWibMonth);
                    setDraftYear(currentWibYear);
                  }}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${accent.softPill}`}
                >
                  Bulan Ini
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {KURIKULUM_MONTHS.map((m) => {
                const isSelected = draftMonth === m.num;
                const isCurrentWib =
                  m.num === currentWibMonth && draftYear === currentWibYear;
                return (
                  <button
                    key={m.num}
                    type="button"
                    onClick={() => setDraftMonth(m.num)}
                    aria-pressed={isSelected}
                    className={`min-h-[38px] px-2 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                      isSelected
                        ? accent.selectedChip
                        : 'bg-white border-slate-200/80 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{m.short}</span>
                    {isCurrentWib && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isSelected ? 'bg-current' : 'bg-emerald-500'
                        }`}
                        title="Bulan berjalan saat ini"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-slate-100" />

      <FilterPillSection
        title="Tingkatan Materi"
        options={SCOPE_OPTIONS}
        selectedValue={draftScope}
        onSelect={(val) => setDraftScope(val)}
        showResetBadge={draftScope !== 'ALL'}
        onClearSection={() => setDraftScope('ALL')}
        accent={accent}
      />

      {subOrganizations.length > 0 && (
        <>
          <div className="border-t border-slate-100" />
          <FilterPillSection
            title="Kelompok Binaan"
            options={subOrgOptions}
            selectedValue={draftFilterOrgId || 'ALL'}
            onSelect={(val) => setDraftFilterOrgId(val === 'ALL' ? null : val)}
            showResetBadge={draftFilterOrgId !== null}
            onClearSection={() => setDraftFilterOrgId(null)}
            accent={accent}
          />
        </>
      )}
    </FilterBottomSheetDialog>
  );
}
