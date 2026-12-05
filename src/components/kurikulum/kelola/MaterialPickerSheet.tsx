'use client';

import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  Layers,
  Lock,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { WorkspaceMaterialItem } from '@/app/(protected)/kurikulum/actions';
import {
  FilterBottomSheetDialog,
  FilterPillSection,
} from '@/components/ui/FilterBottomSheetDialog';
import { KelolaBottomSheetDialog } from './KelolaBottomSheetDialog';
import {
  KURIKULUM_MONTHS,
  buildYearSelectOptions,
  formatFullMonthYearLabel,
} from '@/lib/kurikulum-month-helpers';
import {
  countActivePickerFilters,
  createDefaultMaterialPickerFilter,
  filterPickerMaterials,
  formatMaterialScheduleBadge,
  formatPickerFilterSummary,
  isPickerFilterDefault,
  type MaterialPickerCategoryFilter,
  type MaterialPickerFilterState,
} from '@/lib/kurikulum-picker-filter';
import type { KurikulumAccentTokens } from '@/lib/kurikulum-rbac';

interface GenerationOption {
  id: string;
  code: string;
  name: string;
}

interface MaterialPickerTriggerProps {
  label?: string;
  selectedMaterial: WorkspaceMaterialItem | null;
  placeholder?: string;
  totalAvailableCount: number;
  currentWibYear: number;
  userTierLabel?: string;
  showOwnershipBadge?: boolean;
  accentTokens: KurikulumAccentTokens;
  onOpen: () => void;
  disabled?: boolean;
}

/**
 * Kartu/tombol pemicu ringkas untuk membuka Bottom Sheet Pilih Materi,
 * menampilkan konteks materi aktif secara jelas tanpa dropdown tinggi.
 */
export function MaterialPickerTrigger({
  label,
  selectedMaterial,
  placeholder = 'Ketuk untuk memilih materi...',
  totalAvailableCount,
  currentWibYear,
  userTierLabel = 'Wilayah',
  showOwnershipBadge = false,
  accentTokens,
  onOpen,
  disabled = false,
}: MaterialPickerTriggerProps) {
  const scheduleBadge = selectedMaterial
    ? formatMaterialScheduleBadge(selectedMaterial.scheduledPeriods, currentWibYear)
    : null;
  const isScheduled = Boolean(selectedMaterial && selectedMaterial.scheduledPeriods.length > 0);

  return (
    <div className="space-y-1.5">
      {label && (
        <span className="block text-xs font-bold text-slate-700">{label}</span>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={onOpen}
        aria-haspopup="dialog"
        className={`w-full min-h-[54px] px-3.5 py-2.5 rounded-2xl border text-left transition-all flex items-center justify-between gap-3 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.995] ${
          selectedMaterial
            ? 'bg-slate-50/75 hover:bg-white border-slate-200 hover:border-slate-300 shadow-2xs'
            : 'bg-slate-50 hover:bg-slate-100/80 border-dashed border-slate-300'
        }`}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen
              className={`w-4 h-4 shrink-0 ${
                selectedMaterial ? accentTokens.iconText : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span
              className={`text-xs sm:text-sm font-bold truncate ${
                selectedMaterial ? 'text-slate-900' : 'text-slate-500 font-semibold'
              }`}
            >
              {selectedMaterial ? selectedMaterial.title : placeholder}
            </span>
          </div>

          {selectedMaterial ? (
            <div className="flex flex-wrap items-center gap-1.5 pl-6">
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${accentTokens.softBadge}`}
              >
                {selectedMaterial.targetGeneration.name}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                  isScheduled
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                {isScheduled && <CalendarDays className="w-2.5 h-2.5 shrink-0" />}
                <span>{scheduleBadge}</span>
              </span>
              <span className="text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                {selectedMaterial.checklistCount} butir
              </span>
              {showOwnershipBadge && (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                    selectedMaterial.isOwner
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-purple-50 text-purple-800 border-purple-200'
                  }`}
                >
                  {selectedMaterial.isOwner ? 'Milik Wilayah' : `Versi Lokal ${userTierLabel}`}
                </span>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500 pl-6">
              Cari & filter dari {totalAvailableCount} materi tersedia
            </p>
          )}
        </div>

        <span
          className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold ${accentTokens.softBtn}`}
        >
          <span>{selectedMaterial ? 'Ganti' : 'Pilih'}</span>
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      </button>
    </div>
  );
}

interface MaterialPickerSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  materials: readonly WorkspaceMaterialItem[];
  selectedMaterialId: string | null;
  onSelect: (materialId: string) => void;
  generations: readonly GenerationOption[];
  currentWibYear: number;
  currentWibMonth: number;
  accentTokens: KurikulumAccentTokens;
  showOwnershipBadge?: boolean;
  userTierLabel?: string;
}

/**
 * Bottom Sheet Pemilih Materi dengan Search Bar ringkas, tombol icon Filter di kanan
 * yang membuka Modal Filter (Jenjang + Kategori Umum / Target Bulanan + Pilihan Bulan).
 */
export default function MaterialPickerSheet({
  isOpen,
  onClose,
  title = 'Pilih Materi Kurikulum',
  materials,
  selectedMaterialId,
  onSelect,
  generations,
  currentWibYear,
  currentWibMonth,
  accentTokens,
  showOwnershipBadge = false,
  userTierLabel = 'Wilayah',
}: MaterialPickerSheetProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [appliedFilter, setAppliedFilter] = useState<MaterialPickerFilterState>(() =>
    createDefaultMaterialPickerFilter(currentWibYear)
  );

  // State modal filter bersarang
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [draftFilter, setDraftFilter] = useState<MaterialPickerFilterState>(() =>
    createDefaultMaterialPickerFilter(currentWibYear)
  );

  useEffect(() => {
    if (!isOpen) {
      setIsFilterModalOpen(false);
    }
  }, [isOpen]);

  const openFilterModal = () => {
    setDraftFilter(appliedFilter);
    setIsFilterModalOpen(true);
  };

  const filteredMaterials = useMemo(
    () => filterPickerMaterials(materials, deferredSearchQuery, appliedFilter),
    [materials, deferredSearchQuery, appliedFilter]
  );

  const draftMatchedCount = useMemo(
    () => filterPickerMaterials(materials, deferredSearchQuery, draftFilter).length,
    [materials, deferredSearchQuery, draftFilter]
  );

  const countByGen = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of materials) {
      const code = m.targetGeneration.code;
      map.set(code, (map.get(code) ?? 0) + 1);
    }
    return map;
  }, [materials]);

  const categoryOptions: ReadonlyArray<{
    value: MaterialPickerCategoryFilter;
    label: string;
  }> = useMemo(() => {
    const scoped =
      draftFilter.genCode === 'ALL'
        ? materials
        : materials.filter((m) => m.targetGeneration.code === draftFilter.genCode);
    const umumCount = scoped.filter((m) => (m.scheduledPeriods || []).length === 0).length;
    const bulananCount = scoped.length - umumCount;
    return [
      { value: 'ALL', label: `Semua Kategori (${scoped.length})` },
      { value: 'UMUM', label: `Umum • Belum Target (${umumCount})` },
      { value: 'BULANAN', label: `Target Bulanan (${bulananCount})` },
    ];
  }, [draftFilter.genCode, materials]);

  const activeFilterCount = countActivePickerFilters(appliedFilter, currentWibYear);
  const filterSummaryText = formatPickerFilterSummary(appliedFilter, generations);

  const handleResetFiltersAndSearch = () => {
    setSearchQuery('');
    setAppliedFilter(createDefaultMaterialPickerFilter(currentWibYear));
  };

  const handleSelectMaterial = (materialId: string) => {
    onSelect(materialId);
    onClose();
  };

  const genOptions = useMemo(
    () => [
      { value: 'ALL', label: `Semua Jenjang (${materials.length})` },
      ...generations.map((g) => ({
        value: g.code,
        label: `${g.name} (${countByGen.get(g.code) ?? 0})`,
      })),
    ],
    [countByGen, generations, materials.length]
  );

  const yearOptions = buildYearSelectOptions(currentWibYear, [draftFilter.year]);

  const headerSearchBar = (
    <div className="space-y-2">
      <search className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul atau deskripsi materi..."
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label="Cari materi kurikulum"
            className={`w-full min-h-[42px] pl-9 ${
              searchQuery ? 'pr-9' : 'pr-3'
            } py-2 rounded-xl bg-slate-50 border border-slate-200/90 text-base sm:text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 ${accentTokens.ringFocus}`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Hapus kata kunci pencarian"
              className="min-w-[38px] min-h-[38px] absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Tombol Icon Filter di sisi kanan search bar */}
        <button
          type="button"
          onClick={openFilterModal}
          aria-haspopup="dialog"
          aria-expanded={isFilterModalOpen}
          aria-label={
            activeFilterCount > 0
              ? `Buka filter materi (${activeFilterCount} filter aktif)`
              : 'Buka filter materi'
          }
          title="Filter Jenjang & Kategori"
          className={`min-w-[42px] min-h-[42px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1.5 text-xs font-bold transition-all cursor-pointer active:scale-95 shrink-0 ${
            activeFilterCount > 0
              ? accentTokens.filterAccent.softPill
              : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/90'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
          {activeFilterCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none tabular-nums ${accentTokens.filterAccent.countBadge}`}
            >
              {activeFilterCount}
            </span>
          )}
        </button>
      </search>

      {activeFilterCount > 0 && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
          <span className="text-slate-700 font-semibold truncate">
            Filter: {filterSummaryText}
          </span>
          <button
            type="button"
            onClick={() =>
              setAppliedFilter(createDefaultMaterialPickerFilter(currentWibYear))
            }
            className="text-xs font-bold text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <KelolaBottomSheetDialog
        isOpen={isOpen}
        onClose={onClose}
        title={title}
        subtitle={`Menampilkan ${filteredMaterials.length} dari ${materials.length} materi`}
        headerIcon={
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${accentTokens.softBadge}`}
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
          </div>
        }
        headerExtra={headerSearchBar}
        closeAriaLabel="Tutup pemilih materi"
        maxWidthClass="sm:!max-w-lg"
        bodyClassName="px-4 sm:px-5 py-3 space-y-2 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        {filteredMaterials.length === 0 ? (
          <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 space-y-2.5">
            <BookOpen className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-bold text-slate-800">
                Materi tidak ditemukan
              </p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Tidak ada materi yang sesuai dengan kata kunci atau filter aktif saat ini.
              </p>
            </div>
            {(searchQuery || activeFilterCount > 0) && (
              <button
                type="button"
                onClick={handleResetFiltersAndSearch}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset Filter &amp; Pencarian</span>
              </button>
            )}
          </div>
        ) : (
          filteredMaterials.map((mat) => {
            const isSelected = mat.id === selectedMaterialId;
            const scheduleLabel = formatMaterialScheduleBadge(
              mat.scheduledPeriods,
              appliedFilter.category === 'BULANAN' ? appliedFilter.year : currentWibYear
            );
            const hasSchedule = mat.scheduledPeriods.length > 0;

            return (
              <button
                key={mat.id}
                type="button"
                onClick={() => handleSelectMaterial(mat.id)}
                aria-pressed={isSelected}
                className={`w-full min-h-[58px] p-3.5 rounded-2xl border text-left transition-all flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] ${
                  isSelected
                    ? accentTokens.filterAccent.selectedChip
                    : 'bg-white border-slate-200/90 hover:border-slate-300 hover:bg-slate-50/70'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-start gap-1.5">
                    {mat.isMandatoryForTarget && (
                      <Lock
                        className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5"
                        aria-label="Materi wajib"
                      />
                    )}
                    <p className="text-xs sm:text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                      {mat.title}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${accentTokens.softBadge}`}
                    >
                      {mat.targetGeneration.name}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                        hasSchedule
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      {hasSchedule && <CalendarDays className="w-2.5 h-2.5 shrink-0" />}
                      <span>{scheduleLabel}</span>
                    </span>

                    <span className="text-[11px] font-semibold text-slate-600 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-md">
                      {mat.checklistCount} butir
                    </span>

                    {showOwnershipBadge && (
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                          mat.isOwner
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-purple-50 text-purple-800 border-purple-200'
                        }`}
                      >
                        {mat.isOwner ? 'Milik Wilayah' : `Versi Lokal ${userTierLabel}`}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                    isSelected
                      ? `${accentTokens.filterAccent.checkBadge} border-transparent`
                      : 'border-slate-300 bg-white'
                  }`}
                  aria-hidden="true"
                >
                  {isSelected && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                </div>
              </button>
            );
          })
        )}
      </KelolaBottomSheetDialog>

      {/* Modal Filter Jenjang + Kategori (Umum / Target Bulanan + Pilihan Bulan) */}
      <FilterBottomSheetDialog
        isOpen={isFilterModalOpen}
        onClose={() => setIsFilterModalOpen(false)}
        title="Filter Daftar Materi"
        subtitle="Saring materi berdasarkan jenjang generasi dan kategori jadwal"
        resetDisabled={isPickerFilterDefault(draftFilter, currentWibYear)}
        onReset={() => setDraftFilter(createDefaultMaterialPickerFilter(currentWibYear))}
        applyLabel={`Terapkan (${draftMatchedCount} Materi)`}
        onApply={() => setAppliedFilter(draftFilter)}
        accent={accentTokens.filterAccent}
      >
        <FilterPillSection
          title="Jenjang Generasi"
          options={genOptions}
          selectedValue={draftFilter.genCode}
          onSelect={(val) =>
            setDraftFilter((prev) => ({
              ...prev,
              genCode: val,
            }))
          }
          showResetBadge={draftFilter.genCode !== 'ALL'}
          onClearSection={() =>
            setDraftFilter((prev) => ({
              ...prev,
              genCode: 'ALL',
            }))
          }
          accent={accentTokens.filterAccent}
        />

        <div className="border-t border-slate-100" />

        <div className="space-y-3">
          <FilterPillSection
            title="Kategori Materi"
            options={categoryOptions}
            selectedValue={draftFilter.category}
            onSelect={(val) =>
              setDraftFilter((prev) => ({
                ...prev,
                category: val,
                month: val === 'BULANAN' ? prev.month : 'ALL',
              }))
            }
            showResetBadge={draftFilter.category !== 'ALL'}
            onClearSection={() =>
              setDraftFilter((prev) => ({
                ...prev,
                category: 'ALL',
                month: 'ALL',
                year: currentWibYear,
              }))
            }
            accent={accentTokens.filterAccent}
          />

          {draftFilter.category === 'UMUM' && (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-3 py-2 text-xs text-slate-600">
              Menampilkan materi silabus yang{' '}
              <strong className="font-semibold text-slate-800">
                belum dihubungkan dengan target bulanan
              </strong>{' '}
              mana pun.
            </p>
          )}

          {draftFilter.category === 'BULANAN' && (
            <div className="space-y-2.5 pt-2.5 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-bold text-slate-800">
                  Pilih Bulan Target
                </span>

                <div className="flex flex-wrap items-center gap-1">
                  {yearOptions.map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() =>
                        setDraftFilter((prev) => ({
                          ...prev,
                          year: yr,
                        }))
                      }
                      aria-pressed={draftFilter.year === yr}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                        draftFilter.year === yr
                          ? accentTokens.filterAccent.activeTab + ' border-transparent'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {yr}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  setDraftFilter((prev) => ({
                    ...prev,
                    month: 'ALL',
                  }))
                }
                aria-pressed={draftFilter.month === 'ALL'}
                className={`w-full min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-between gap-2 ${
                  draftFilter.month === 'ALL'
                    ? accentTokens.filterAccent.selectedChip
                    : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-slate-100'
                }`}
              >
                <span>Semua Bulan di Tahun {draftFilter.year}</span>
                {draftFilter.month === 'ALL' && (
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
              </button>

              <div className="grid grid-cols-4 gap-1.5">
                {KURIKULUM_MONTHS.map((m) => {
                  const isPicked = draftFilter.month === m.num;
                  const isWibNow =
                    m.num === currentWibMonth && draftFilter.year === currentWibYear;
                  return (
                    <button
                      key={m.num}
                      type="button"
                      onClick={() =>
                        setDraftFilter((prev) => ({
                          ...prev,
                          month: m.num,
                        }))
                      }
                      aria-pressed={isPicked}
                      className={`min-h-[38px] px-2 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        isPicked
                          ? accentTokens.filterAccent.selectedChip
                          : 'bg-white border-slate-200/80 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{m.short}</span>
                      {isWibNow && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isPicked ? 'bg-current' : 'bg-emerald-500'
                          }`}
                          title="Bulan berjalan"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-slate-500">
                {draftFilter.month === 'ALL'
                  ? `Menampilkan semua materi yang terjadwal target pada tahun ${draftFilter.year}.`
                  : `Menampilkan materi pada target ${formatFullMonthYearLabel(
                      draftFilter.month,
                      draftFilter.year
                    )}.`}
              </p>
            </div>
          )}
        </div>
      </FilterBottomSheetDialog>
    </>
  );
}
