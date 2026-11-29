'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getDisplayName } from '@/lib/student-name';
import {
  AlertCircle,
  Book,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  Loader2,
  Lock,
  MessageSquare,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  ChecklistItemData,
  MaterialFilterScope,
  MaterialWithChecklists,
  MONTH_NAMES,
  SCORE_PILLS,
  StudentEvaluationStatus,
  StudentItem,
  TargetProgressDraftEntry,
} from './types';
import type { ItemStudentStatusDetails } from './EvaluationInfoModals';
import {
  getDisplayedChecklistItemsForMaterial,
  getMaterialCrossGenLockInfo,
} from './priorityHelpers';
import { AnchoredPopover } from '@/components/ui/AnchoredPopover';

interface MaterialChecklistSectionProps {
  students: StudentItem[];
  currentStudent?: StudentItem;
  isBulkMode: boolean;
  bulkSelectedStudentIds: string[];
  applyToAllGenerations: boolean;
  hasPriorityPlan: boolean;
  isInputFocused: boolean;
  footerDockHeightPx?: number;

  materialFilterScope: MaterialFilterScope;
  scopeCounts: Record<MaterialFilterScope, number>;
  onSelectScope: (scope: MaterialFilterScope) => void;
  onEnableCrossGeneration: () => void;
  onFocusMatchingStudents?: (studentIds: string[], generationName: string) => void;

  materialSearchQuery: string;
  onMaterialSearchQueryChange: (q: string) => void;
  onClearDebouncedSearch: () => void;
  debouncedSearch: string;
  isSearching: boolean;
  isLoadingMode: boolean;
  isLoadingMore: boolean;

  activeGenFilterIds: string[];
  activeMonthFilters: number[];
  activeStatusFilters: StudentEvaluationStatus[];
  totalActiveAdvancedFilters: number;
  availableGenerations: Array<{ id: string; name: string }>;
  onOpenAdvancedFilterModal: () => void;
  onRemoveGenFilter: (genId: string) => void;
  onRemoveMonthFilter: (monthNum: number) => void;
  onRemoveStatusFilter: (status: StudentEvaluationStatus) => void;
  onClearAllActiveFilters: () => void;

  filteredMaterials: MaterialWithChecklists[];
  loadedMaterialsCount: number;
  totalCount: number;
  hasMore: boolean;
  onLoadMore: () => void;
  sentinelRef: React.RefObject<HTMLDivElement | null>;

  expandedMaterialIds: string[];
  onSetExpandedMaterialIds: (ids: string[]) => void;
  onToggleMaterialAccordion: (materialId: string) => void;
  showAllChecklistByMatId: Record<string, boolean>;
  onToggleShowAllChecklistForMat: (matId: string) => void;

  plannedChecklistItemIds: string[];
  targetProgressMap: Record<string, TargetProgressDraftEntry>;
  invalidInProgressItemIds: string[];
  itemFeedbackInputRefs: React.MutableRefObject<Record<string, HTMLInputElement | null>>;

  canCompleteDaerah: boolean;
  canCompleteDesa: boolean;

  openAudienceTooltipMatId: string | null;
  onToggleAudienceTooltip: (matId: string) => void;
  openItemDetailTooltipId: string | null;
  onToggleItemDetailTooltip: (itemId: string) => void;

  getItemStatus: (itemId: string) => 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'MIXED';
  getItemStudentStatusDetails: (mat: MaterialWithChecklists, itemId: string) => ItemStudentStatusDetails;
  isItemInitiallyMixed: (itemId: string) => boolean;
  onCycleItemStatus: (itemId: string, mat: MaterialWithChecklists, completionTierLevel?: string) => void;
  onBatchCompleteMaterial: (mat: MaterialWithChecklists) => void;
  onResetItemToMixed: (itemId: string) => void;
  onScoreChange: (itemId: string, score: number) => void;
  onItemFeedbackChange: (itemId: string, text: string) => void;
}

/**
 * Daftar materi ramping tanpa pembungkus berlebih, mendukung VS Code Sticky Header saat scroll,
 * shortcut tutup cepat di pojok bawah, aksi batch per bab, dan progressive disclosure pada item Tuntas.
 */
export function MaterialChecklistSection({
  students,
  currentStudent,
  isBulkMode,
  bulkSelectedStudentIds,
  applyToAllGenerations,
  hasPriorityPlan,
  isInputFocused,
  footerDockHeightPx = 0,
  materialFilterScope,
  scopeCounts,
  onSelectScope,
  onEnableCrossGeneration,
  onFocusMatchingStudents,
  materialSearchQuery,
  onMaterialSearchQueryChange,
  onClearDebouncedSearch,
  debouncedSearch,
  isSearching,
  isLoadingMode,
  isLoadingMore,
  activeGenFilterIds,
  activeMonthFilters,
  activeStatusFilters,
  totalActiveAdvancedFilters,
  availableGenerations,
  onOpenAdvancedFilterModal,
  onRemoveGenFilter,
  onRemoveMonthFilter,
  onRemoveStatusFilter,
  onClearAllActiveFilters,
  filteredMaterials,
  loadedMaterialsCount,
  totalCount,
  hasMore,
  onLoadMore,
  sentinelRef,
  expandedMaterialIds,
  onSetExpandedMaterialIds,
  onToggleMaterialAccordion,
  showAllChecklistByMatId,
  onToggleShowAllChecklistForMat,
  plannedChecklistItemIds,
  targetProgressMap,
  invalidInProgressItemIds,
  itemFeedbackInputRefs,
  canCompleteDaerah,
  canCompleteDesa,
  openAudienceTooltipMatId,
  onToggleAudienceTooltip,
  openItemDetailTooltipId,
  onToggleItemDetailTooltip,
  getItemStatus,
  getItemStudentStatusDetails,
  isItemInitiallyMixed,
  onCycleItemStatus,
  onBatchCompleteMaterial,
  onResetItemToMixed,
  onScoreChange,
  onItemFeedbackChange,
}: MaterialChecklistSectionProps) {
  const [mounted, setMounted] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(800);
  const [isFilterScopeDropdownOpen, setIsFilterScopeDropdownOpen] = useState(false);
  const [openScorePickerIds, setOpenScorePickerIds] = useState<Record<string, boolean>>({});
  const [openCompletedNoteIds, setOpenCompletedNoteIds] = useState<Record<string, boolean>>({});
  const [isStickyHeaderVisible, setIsStickyHeaderVisible] = useState(false);

  const filterScopeTriggerRef = useRef<HTMLButtonElement>(null);
  const activeCardRef = useRef<HTMLDivElement | null>(null);
  const headerSentinelRef = useRef<HTMLDivElement | null>(null);
  const footerSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
    const updateVh = () => setViewportHeight(window.innerHeight);
    updateVh();
    window.addEventListener('resize', updateVh, { passive: true });
    return () => window.removeEventListener('resize', updateVh);
  }, []);

  const getLockInfo = useCallback(
    (mat: MaterialWithChecklists) =>
      getMaterialCrossGenLockInfo({
        mat,
        scope: materialFilterScope,
        isBulkMode,
        currentStudent,
        students,
        bulkSelectedStudentIds,
        applyToAllGenerations,
      }),
    [
      materialFilterScope,
      isBulkMode,
      currentStudent,
      students,
      bulkSelectedStudentIds,
      applyToAllGenerations,
    ]
  );

  const expandedMatId = expandedMaterialIds[0] || null;
  const expandedMat = useMemo(() => {
    if (!expandedMatId) return null;
    const found = filteredMaterials.find((m) => m.id === expandedMatId) || null;
    if (!found || getLockInfo(found).isLocked) return null;
    return found;
  }, [expandedMatId, filteredMaterials, getLockInfo]);

  const firstUnlockedMat = useMemo(
    () =>
      filteredMaterials.find((m) => m.checklistItems.length > 0 && !getLockInfo(m).isLocked) ||
      null,
    [filteredMaterials, getLockInfo]
  );

  // Sinkronisasi kelas body `jurnal-sticky-material` (menggeser AppHeader tanpa mengubah layout flow)
  useEffect(() => {
    if (!mounted) return;
    if (isStickyHeaderVisible && expandedMat) {
      document.body.classList.add('jurnal-sticky-material');
    } else {
      document.body.classList.remove('jurnal-sticky-material');
    }
    return () => {
      document.body.classList.remove('jurnal-sticky-material');
    };
  }, [mounted, isStickyHeaderVisible, expandedMat]);

  // Pantau posisi kartu materi yang sedang terbuka untuk VS Code-style Sticky Header
  useEffect(() => {
    if (!expandedMatId) {
      setIsStickyHeaderVisible(false);
      return;
    }

    let rafId = 0;
    const evaluateSticky = () => {
      rafId = 0;
      const headEl = headerSentinelRef.current;
      const footEl = footerSentinelRef.current;
      if (!headEl || !footEl) {
        setIsStickyHeaderVisible(false);
        return;
      }
      const headTop = headEl.getBoundingClientRect().top;
      const footBottom = footEl.getBoundingClientRect().bottom;
      const shouldShow = headTop < 8 && footBottom > 96;
      setIsStickyHeaderVisible((prev) => (prev === shouldShow ? prev : shouldShow));
    };

    const scheduleEval = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(evaluateSticky);
    };

    evaluateSticky();
    window.addEventListener('scroll', scheduleEval, { passive: true });
    window.addEventListener('resize', scheduleEval, { passive: true });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleEval);
      window.removeEventListener('resize', scheduleEval);
    };
  }, [expandedMatId, filteredMaterials.length]);

  const computeMaterialMetrics = useCallback(
    (mat: MaterialWithChecklists) => {
      const { items, hiddenNonPriorityCount, totalCount: totalChecklistCount } =
        getDisplayedChecklistItemsForMaterial({
          mat,
          scope: materialFilterScope,
          plannedChecklistItemIds,
          showAllItems: Boolean(showAllChecklistByMatId[mat.id]),
        });

      let completedCount = 0;
      let totalScoreSum = 0;
      let batchableCount = 0;

      items.forEach((item) => {
        const isLockedDaerah = item.completionTierLevel === 'DAERAH_ONLY' && !canCompleteDaerah;
        const isLockedDesa =
          item.completionTierLevel === 'DESA_AND_ABOVE' && !canCompleteDesa && !canCompleteDaerah;
        const isLocked = isLockedDaerah || isLockedDesa;
        const status = getItemStatus(item.id);

        if (!isLocked && (status === 'NOT_STARTED' || status === 'MIXED')) {
          batchableCount++;
        }

        if (isBulkMode) {
          const details = getItemStudentStatusDetails(mat, item.id);
          if (status === 'COMPLETED') completedCount++;
          if (details.completed.length > 0) {
            const avgItem =
              details.completed.reduce((sum, c) => sum + (c.score ?? 85), 0) / details.completed.length;
            if (details.relevantStudents.length > 0 && details.completed.length === details.relevantStudents.length) {
              totalScoreSum += avgItem;
            } else if (targetProgressMap[item.id]?.isModifiedSession && targetProgressMap[item.id]?.isCompleted) {
              totalScoreSum += targetProgressMap[item.id]?.score ?? 85;
            }
          } else if (targetProgressMap[item.id]?.isModifiedSession && targetProgressMap[item.id]?.isCompleted) {
            totalScoreSum += targetProgressMap[item.id]?.score ?? 85;
          }
        } else {
          const p = targetProgressMap[item.id];
          if (p?.isCompleted) {
            completedCount++;
            if (typeof p.score === 'number') totalScoreSum += p.score;
          }
        }
      });

      const pct = items.length > 0 ? Math.round((completedCount / items.length) * 100) : 0;
      const averageScore = items.length > 0 ? Math.round(totalScoreSum / items.length) : 0;
      return {
        items,
        hiddenNonPriorityCount,
        totalChecklistCount,
        completedCount,
        averageScore,
        pct,
        batchableCount,
      };
    },
    [
      materialFilterScope,
      plannedChecklistItemIds,
      showAllChecklistByMatId,
      canCompleteDaerah,
      canCompleteDesa,
      getItemStatus,
      isBulkMode,
      getItemStudentStatusDetails,
      targetProgressMap,
    ]
  );

  const handleCloseExpandedAndScroll = useCallback(() => {
    const cardEl = activeCardRef.current;
    onSetExpandedMaterialIds([]);
    requestAnimationFrame(() => {
      if (cardEl) {
        const rect = cardEl.getBoundingClientRect();
        if (rect.top < 16 || rect.top > window.innerHeight - 100) {
          cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    });
  }, [onSetExpandedMaterialIds]);

  const expandedMetrics = useMemo(
    () => (expandedMat ? computeMaterialMetrics(expandedMat) : null),
    [expandedMat, computeMaterialMetrics]
  );

  const scopeOptions: Array<{
    key: MaterialFilterScope;
    label: string;
    desc: string;
    isDefault?: boolean;
  }> = [
    ...(hasPriorityPlan || scopeCounts.PRIORITY > 0
      ? [
          {
            key: 'PRIORITY' as const,
            label: 'Prioritas',
            desc: 'Materi dengan capaian prioritas persiapan ajar sesi ini',
            isDefault: hasPriorityPlan,
          },
        ]
      : []),
    { key: 'ALL', label: 'Semua', desc: 'Semua materi semua jenjang' },
    {
      key: 'GENERATION',
      label: 'Jenjang',
      desc: `Semua materi sesuai jenjang santri yang dipilih (${currentStudent?.generationName || 'Santri'})`,
    },
    {
      key: 'MONTHLY',
      label: 'Bulanan',
      desc: 'Semua materi target bulan ini sesuai jenjang santri',
    },
    {
      key: 'SCHEDULED',
      label: 'Jadwal',
      desc: 'Materi target bulan ini + materi tambahan/umum dalam sesi ini',
      isDefault: !hasPriorityPlan,
    },
    { key: 'ADDITIONAL', label: 'Tambahan', desc: 'Materi tambahan/umum dalam sesi ini' },
  ];

  const activeScopeLabel = scopeOptions.find((s) => s.key === materialFilterScope);

  return (
    <div className="space-y-2.5">
      {/* Toolbar Pencarian, Cakupan & Filter Ramping (1 Baris Utama) */}
      <div className="bg-white rounded-2xl border border-slate-200/85 p-2.5 shadow-2xs space-y-2">
        <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
          <div className="relative flex-1 min-w-[140px]">
            <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-none">
              {isLoadingMore || isSearching ? (
                <Loader2 className="w-3.5 h-3.5 text-teal-600 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5 text-slate-400" />
              )}
            </div>
            <input
              type="text"
              aria-label="Cari materi pembelajaran"
              value={materialSearchQuery}
              onChange={(e) => onMaterialSearchQueryChange(e.target.value)}
              placeholder={
                materialFilterScope === 'PRIORITY'
                  ? 'Cari materi prioritas...'
                  : materialFilterScope === 'SCHEDULED'
                  ? 'Cari materi jadwal...'
                  : materialFilterScope === 'MONTHLY'
                  ? 'Cari materi bulanan...'
                  : materialFilterScope === 'ADDITIONAL'
                  ? 'Cari materi tambahan...'
                  : materialFilterScope === 'GENERATION'
                  ? `Cari materi ${currentStudent?.generationName || 'jenjang'}...`
                  : 'Cari semua materi...'
              }
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50/80 hover:bg-slate-50 focus:bg-white border border-slate-200/90 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all text-slate-800 placeholder:text-slate-400"
            />
            {materialSearchQuery && (
              <button
                type="button"
                onClick={onClearDebouncedSearch}
                aria-label="Hapus pencarian materi"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-500 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Popover Cakupan Materi */}
            <button
              ref={filterScopeTriggerRef}
              type="button"
              aria-expanded={isFilterScopeDropdownOpen}
              aria-haspopup="dialog"
              onClick={() => setIsFilterScopeDropdownOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer bg-slate-50 hover:bg-slate-100 border-slate-200 text-teal-800"
              title="Klik untuk memilih cakupan materi"
            >
              <Filter className="w-3.5 h-3.5 text-teal-600 shrink-0" />
              <span>
                {activeScopeLabel ? `${activeScopeLabel.label}(${scopeCounts[materialFilterScope]})` : 'Jadwal'}
              </span>
              <ChevronDown
                className={`w-3 h-3 text-slate-400 transition-transform duration-200 ${
                  isFilterScopeDropdownOpen ? 'rotate-180 text-teal-600' : ''
                }`}
              />
            </button>

            <AnchoredPopover
              isOpen={isFilterScopeDropdownOpen}
              onClose={() => setIsFilterScopeDropdownOpen(false)}
              triggerRef={filterScopeTriggerRef}
              preferredWidth={312}
              align="left"
              ariaLabel="Pilih cakupan materi"
              className="p-2 space-y-1"
            >
              <div className="px-2.5 py-1.5 border-b border-slate-100">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                  Cakupan Materi
                </span>
                <p className="text-xs text-slate-500">Pilih materi yang ingin ditampilkan</p>
              </div>
              <div className="pt-1 space-y-1">
                {scopeOptions.map((opt) => {
                  const active = materialFilterScope === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setIsFilterScopeDropdownOpen(false);
                        onSelectScope(opt.key);
                      }}
                      className={`w-full text-left p-2 rounded-xl transition-all flex items-start justify-between gap-2.5 cursor-pointer ${
                        active
                          ? 'bg-teal-50 border border-teal-200 text-teal-950 shadow-2xs'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`text-xs font-bold ${active ? 'text-teal-900' : 'text-slate-900'}`}>
                            {opt.label}
                          </span>
                          <span
                            className={`text-xs font-bold px-1.5 py-0.5 rounded-md ${
                              active ? 'bg-teal-200/70 text-teal-900' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {scopeCounts[opt.key]}
                          </span>
                          {opt.isDefault && (
                            <span className="text-xs font-bold text-teal-700 bg-teal-100 px-1 rounded">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 leading-snug">{opt.desc}</p>
                      </div>
                      {active && (
                        <div className="w-5 h-5 rounded-full bg-teal-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </AnchoredPopover>

            {/* Filter Lanjutan */}
            <button
              type="button"
              onClick={onOpenAdvancedFilterModal}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                totalActiveAdvancedFilters > 0
                  ? 'bg-teal-50 border-teal-300 text-teal-800 font-bold'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
              title="Filter materi berdasarkan jenjang, bulan, dan status penilaian"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-teal-600 shrink-0" />
              <span className="hidden sm:inline">Filter</span>
              {totalActiveAdvancedFilters > 0 && (
                <span className="inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full text-xs font-extrabold bg-teal-600 text-white">
                  {totalActiveAdvancedFilters}
                </span>
              )}
            </button>

            {/* Buka/Tutup Cepat */}
            {(expandedMaterialIds.length > 0 || firstUnlockedMat) && (
              <button
                type="button"
                onClick={() => {
                  if (expandedMaterialIds.length > 0) {
                    handleCloseExpandedAndScroll();
                  } else if (firstUnlockedMat) {
                    onSetExpandedMaterialIds([firstUnlockedMat.id]);
                  }
                }}
                className="p-1.5 rounded-xl text-teal-700 hover:text-teal-900 bg-teal-50/70 hover:bg-teal-100/70 border border-teal-200/70 transition-colors cursor-pointer"
                title={expandedMaterialIds.length > 0 ? 'Tutup Materi' : 'Buka Materi Pertama'}
                aria-label={expandedMaterialIds.length > 0 ? 'Tutup Materi' : 'Buka Materi Pertama'}
              >
                {expandedMaterialIds.length > 0 ? (
                  <Book className="w-3.5 h-3.5" />
                ) : (
                  <BookOpen className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Active Filter Chips */}
        {totalActiveAdvancedFilters > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-100">
            <span className="text-xs font-bold text-slate-500">Filter:</span>
            {activeGenFilterIds.map((genId) => {
              const genName = availableGenerations.find((g) => g.id === genId)?.name || 'Jenjang';
              return (
                <span
                  key={genId}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold bg-teal-50 text-teal-800 border border-teal-200"
                >
                  <span>{genName}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveGenFilter(genId)}
                    aria-label={`Hapus filter jenjang ${genName}`}
                    className="hover:text-teal-950 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            {activeMonthFilters.map((mNum) => (
              <span
                key={mNum}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200"
              >
                <span>{MONTH_NAMES[mNum - 1]}</span>
                <button
                  type="button"
                  onClick={() => onRemoveMonthFilter(mNum)}
                  aria-label={`Hapus filter bulan ${MONTH_NAMES[mNum - 1]}`}
                  className="hover:text-blue-950 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {activeStatusFilters.map((st) => {
              const label = st === 'NOT_STARTED' ? 'Belum Dinilai' : st === 'IN_PROGRESS' ? 'Proses' : 'Tuntas';
              return (
                <span
                  key={st}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200"
                >
                  <span>{label}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveStatusFilter(st)}
                    aria-label={`Hapus filter status ${label}`}
                    className="hover:text-amber-950 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            <button
              type="button"
              onClick={onClearAllActiveFilters}
              className="text-xs font-bold text-rose-600 hover:text-rose-700 underline cursor-pointer ml-1"
            >
              Reset
            </button>
          </div>
        )}
      </div>

      {/* Daftar Kartu Materi Ramping (Langsung tanpa pembungkus berlebih) */}
      {filteredMaterials.length === 0 ? (
        isLoadingMode ? (
          <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center space-y-2">
            <Loader2 className="w-5 h-5 animate-spin text-teal-600 mx-auto" />
            <p className="text-xs text-slate-600 font-medium">Memuat materi kurikulum...</p>
          </div>
        ) : (
          <div className="p-5 sm:p-6 rounded-2xl bg-white border border-dashed border-slate-200 text-center space-y-2">
            {materialFilterScope === 'PRIORITY' && !debouncedSearch ? (
              <div className="space-y-2 py-1">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto border border-indigo-200/60">
                  <Sparkles className="w-5 h-5" />
                </div>
                <p className="text-xs font-bold text-slate-800">
                  Tidak ada materi capaian prioritas yang sesuai dengan kriteria saat ini
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  Ganti cakupan materi ke Jadwal untuk melihat target bulanan dan materi sesi, atau bersihkan filter aktif.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onSelectScope('SCHEDULED')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Buka Target Bulanan (Jadwal)
                  </button>
                </div>
              </div>
            ) : materialFilterScope === 'SCHEDULED' && currentStudent?.generationName && !debouncedSearch ? (
              <div className="space-y-2 py-1">
                <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center mx-auto border border-teal-200/60">
                  <BookOpen className="w-5 h-5" />
                </div>
                <p className="text-xs font-bold text-slate-800">
                  Belum ada materi terjadwal khusus jenjang {currentStudent.generationName} pada sesi ini
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  Jadwal ini merupakan jadwal gabungan. Buka target kurikulum jenjang {currentStudent.generationName} atau lihat seluruh materi.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onSelectScope('GENERATION')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Buka Kurikulum {currentStudent.generationName}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectScope('ALL')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                  >
                    Lihat Semua Materi
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-xs font-bold text-slate-700">
                  {materialSearchQuery
                    ? `Tidak ada materi yang cocok dengan "${materialSearchQuery}"`
                    : totalActiveAdvancedFilters > 0
                    ? 'Tidak ada materi yang cocok dengan kombinasi filter yang dipilih.'
                    : 'Belum ada materi kurikulum aktif yang terdaftar.'}
                </p>
                {materialSearchQuery || totalActiveAdvancedFilters > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClearDebouncedSearch();
                      onClearAllActiveFilters();
                    }}
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800 underline cursor-pointer"
                  >
                    Reset Filter &amp; Pencarian
                  </button>
                ) : (
                  <p className="text-xs text-slate-500">
                    Coba ganti cakupan materi ke &quot;Semua&quot; untuk melihat materi jenjang lainnya.
                  </p>
                )}
              </>
            )}
          </div>
        )
      ) : (
        <div className="space-y-2.5">
          {filteredMaterials.map((mat) => {
            if (mat.checklistItems.length === 0) return null;
            const {
              items,
              hiddenNonPriorityCount,
              totalChecklistCount,
              completedCount,
              averageScore,
              pct,
              batchableCount,
            } = computeMaterialMetrics(mat);
            const lockInfo = getLockInfo(mat);
            const isExpanded = !lockInfo.isLocked && expandedMaterialIds.includes(mat.id);
            const hasPlannedItems = mat.checklistItems.some((item) => plannedChecklistItemIds.includes(item.id));
            const plannedItemsCount = mat.checklistItems.filter((item) => plannedChecklistItemIds.includes(item.id)).length;

            if (lockInfo.isLocked) {
              return (
                <div
                  key={mat.id}
                  className="relative overflow-hidden rounded-2xl border border-amber-300/90 bg-white shadow-2xs"
                >
                  {/* Lapisan Pratinjau Kartu Materi Ter-blur */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 p-3 sm:p-3.5 pointer-events-none select-none blur-[3px] opacity-45 space-y-2 overflow-hidden"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {hasPlannedItems && (
                        <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-1.5 py-0.5 rounded-md">
                          Prioritas ({plannedItemsCount})
                        </span>
                      )}
                      {mat.isMandatoryForTarget && (
                        <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.5 rounded-md">
                          Wajib
                        </span>
                      )}
                      <span className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                        {mat.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-blue-800">{lockInfo.materialGenName}</span>
                      <span className="text-slate-300">•</span>
                      <div className="flex-1 max-w-[110px] h-1.5 rounded-full bg-slate-200" />
                      <span className="font-bold text-slate-700">
                        {completedCount}/{items.length}
                      </span>
                    </div>
                    <div className="space-y-1.5 pt-1">
                      {items.slice(0, 2).map((item) => (
                        <div
                          key={item.id}
                          className="p-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 truncate"
                        >
                          {item.itemTitle}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Overlay Blok Terkunci dengan Pesan & Perintah Jelas */}
                  <div className="relative z-10 p-3.5 sm:p-4 bg-white/85 backdrop-blur-xs space-y-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 border border-amber-300/80 flex items-center justify-center shrink-0 mt-0.5">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-amber-900 bg-amber-100/90 border border-amber-300/80 px-2 py-0.5 rounded-md">
                            Terkunci Beda Jenjang
                          </span>
                          {hasPlannedItems && (
                            <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-1.5 py-0.5 rounded-md">
                              Prioritas ({plannedItemsCount})
                            </span>
                          )}
                        </div>
                        <h5 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug break-words">
                          {mat.title}{' '}
                          <span className="font-semibold text-blue-800">({lockInfo.materialGenName})</span>
                        </h5>
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed bg-amber-50/90 border border-amber-200/80 rounded-xl px-3 py-2">
                      {lockInfo.reason === 'SINGLE_MISMATCH' ? (
                        <>
                          Materi/capaian prioritas ini khusus jenjang{' '}
                          <strong className="text-slate-900">{lockInfo.materialGenName}</strong>, tidak sesuai dengan
                          jenjang santri saat ini (
                          <strong className="text-slate-900">
                            {lockInfo.currentStudentName || 'Santri'} — {lockInfo.currentStudentGenName}
                          </strong>
                          ). Aktifkan <strong className="text-teal-800">Terapkan lintas jenjang berbeda</strong> atau
                          klik <strong className="text-slate-900">Target Bulanan</strong> untuk menyesuaikan filter
                          jadwal/bulan santri.
                        </>
                      ) : lockInfo.reason === 'BULK_MIXED_GENERATIONS' ? (
                        <>
                          Materi/capaian prioritas ini terkhusus jenjang{' '}
                          <strong className="text-slate-900">{lockInfo.materialGenName}</strong>, sedangkan daftar
                          santri mode massal saat ini belum terkhusus jenjang {lockInfo.materialGenName} (
                          {lockInfo.matchingBulkCount} {lockInfo.materialGenName} dari {lockInfo.totalBulkCount}{' '}
                          santri terpilih). Pilih khusus jenjang {lockInfo.materialGenName}, aktifkan{' '}
                          <strong className="text-teal-800">Terapkan lintas jenjang berbeda</strong>, atau klik{' '}
                          <strong className="text-slate-900">Target Bulanan</strong>.
                        </>
                      ) : (
                        <>
                          Materi/capaian prioritas ini khusus jenjang{' '}
                          <strong className="text-slate-900">{lockInfo.materialGenName}</strong>, namun tidak ada
                          santri jenjang tersebut pada pilihan mode massal saat ini. Aktifkan{' '}
                          <strong className="text-teal-800">Terapkan lintas jenjang berbeda</strong> atau klik{' '}
                          <strong className="text-slate-900">Target Bulanan</strong> untuk filter jadwal/bulan santri.
                        </>
                      )}
                    </p>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={onEnableCrossGeneration}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer active:scale-95"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Aktifkan Lintas Jenjang</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectScope('SCHEDULED')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-bold shadow-2xs transition-colors cursor-pointer active:scale-95"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-teal-600" />
                        <span>Target Bulanan</span>
                      </button>
                      {isBulkMode &&
                        lockInfo.presentMatchingStudentIds.length > 0 &&
                        onFocusMatchingStudents && (
                          <button
                            type="button"
                            onClick={() =>
                              onFocusMatchingStudents(
                                lockInfo.presentMatchingStudentIds,
                                lockInfo.materialGenName
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold transition-colors cursor-pointer active:scale-95"
                          >
                            <Users className="w-3.5 h-3.5 text-indigo-600" />
                            <span>
                              {lockInfo.presentMatchingStudentIds.length === 1
                                ? `Pilih ${getDisplayName(students.find((s) => s.id === lockInfo.presentMatchingStudentIds[0])) || lockInfo.materialGenName}`
                                : `Khusus ${lockInfo.materialGenName} (${lockInfo.presentMatchingStudentIds.length})`}
                            </span>
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={mat.id}
                ref={isExpanded ? activeCardRef : undefined}
                className={`rounded-2xl border shadow-2xs transition-colors ${
                  isExpanded
                    ? 'border-teal-300/90 bg-white ring-1 ring-teal-500/15'
                    : hasPlannedItems
                    ? 'border-indigo-200/90 bg-white'
                    : 'border-slate-200/85 bg-white'
                }`}
              >
                {/* Header Kartu Materi Ramping (Tanpa overflow-hidden & tanpa circle besar) */}
                <div
                  className={`p-3 sm:p-3.5 rounded-t-2xl ${
                    isExpanded ? 'border-b border-slate-100 bg-slate-50/70' : 'rounded-b-2xl hover:bg-slate-50/60'
                  } flex items-center justify-between gap-2.5 transition-colors`}
                >
                  <button
                    type="button"
                    onClick={() => onToggleMaterialAccordion(mat.id)}
                    aria-expanded={isExpanded}
                    className="min-w-0 flex-1 text-left cursor-pointer select-none space-y-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded-lg"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {hasPlannedItems && (
                        <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-1.5 py-0.5 rounded-md">
                          Prioritas ({plannedItemsCount})
                        </span>
                      )}
                      {mat.isMandatoryForTarget && (
                        <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.5 rounded-md">
                          Wajib
                        </span>
                      )}
                      <h5 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug break-words">
                        {mat.title}
                      </h5>
                    </div>

                    {/* Baris Progres Tipis 1 Baris */}
                    <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                      <span className="font-semibold text-blue-800">
                        {mat.targetGeneration?.name || 'Umum'}
                      </span>
                      <span className="text-slate-300">•</span>
                      <div className="flex-1 min-w-[64px] max-w-[110px] h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            completedCount === items.length ? 'bg-emerald-500' : 'bg-teal-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span
                        className={`font-bold ${
                          completedCount === items.length ? 'text-emerald-700' : 'text-slate-700'
                        }`}
                      >
                        {completedCount}/{items.length}
                      </span>
                      {completedCount > 0 && averageScore > 0 && (
                        <span className="text-slate-500">• Rata {averageScore}</span>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isBulkMode && (
                      <button
                        type="button"
                        onClick={() => onToggleAudienceTooltip(mat.id)}
                        className={`px-2 py-1 rounded-lg border text-xs font-semibold transition-all inline-flex items-center gap-1 cursor-pointer active:scale-95 ${
                          openAudienceTooltipMatId === mat.id
                            ? 'bg-teal-700 text-white border-teal-800'
                            : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                        title="Info Sasaran Santri Materi Ini"
                      >
                        <Users className="w-3 h-3 text-teal-600 shrink-0" />
                        <span className="hidden sm:inline">Sasaran</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onToggleMaterialAccordion(mat.id)}
                      aria-label={isExpanded ? `Tutup ${mat.title}` : `Buka ${mat.title}`}
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                        isExpanded
                          ? 'bg-teal-50 text-teal-700 border border-teal-200 rotate-180'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Sentinel Atas untuk mendeteksi kapan header melewati top layar */}
                {isExpanded && <div ref={headerSentinelRef} className="h-0 w-full pointer-events-none" />}

                {/* Daftar Sub-Capaian Natural Flow (Bebas Nested Scroll!) */}
                {isExpanded && (
                  <div className="p-2.5 sm:p-3.5 space-y-2.5 bg-slate-50/55 rounded-b-2xl animate-fade-in">
                    {/* Subheader Bab: Deskripsi Singkat + Pintasan Batch */}
                    <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
                      <p className="text-xs text-slate-500 flex-1 min-w-0 truncate">
                        {hiddenNonPriorityCount > 0
                          ? `Menampilkan ${items.length} capaian prioritas dari ${totalChecklistCount} butir`
                          : mat.description
                          ? mat.description
                          : `${items.length} sub-capaian materi`}
                      </p>
                      {batchableCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onBatchCompleteMaterial(mat)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-50 text-teal-800 hover:text-emerald-800 border border-teal-200 text-xs font-bold shadow-2xs transition-colors cursor-pointer shrink-0 active:scale-95"
                        >
                          <CheckCheck className="w-3.5 h-3.5 text-teal-600" />
                          <span>Tuntaskan Semua ({batchableCount})</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {items.map((item) => {
                        const itemStatus = getItemStatus(item.id);
                        const state = targetProgressMap[item.id] || {
                          isCompleted: itemStatus === 'COMPLETED',
                          score: 85,
                          teacherFeedback: '',
                          pointsWeight: item.pointsWeight || 10,
                        };
                        const studentDetails = getItemStudentStatusDetails(mat, item.id);

                        const isLockedDaerah = item.completionTierLevel === 'DAERAH_ONLY' && !canCompleteDaerah;
                        const isLockedDesa =
                          item.completionTierLevel === 'DESA_AND_ABOVE' && !canCompleteDesa && !canCompleteDaerah;
                        const isLocked = isLockedDaerah || isLockedDesa;
                        const isMissingFeedback = invalidInProgressItemIds.includes(item.id);
                        const isScoreOpen = Boolean(openScorePickerIds[item.id]);
                        const isNoteOpen = Boolean(openCompletedNoteIds[item.id]);
                        const hasSavedFeedback = Boolean(state.teacherFeedback && state.teacherFeedback.trim() !== '');

                        return (
                          <div
                            key={item.id}
                            className={`p-2.5 sm:p-3 rounded-xl border bg-white space-y-2 transition-colors ${
                              isMissingFeedback ? 'border-rose-300 ring-1 ring-rose-500/20' : 'border-slate-200/85'
                            }`}
                          >
                            {/* Baris Judul Capaian & Switcher Status */}
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                                    {item.itemTitle}
                                  </span>
                                  {plannedChecklistItemIds.includes(item.id) && (
                                    <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                                      Prioritas
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500">
                                  <span className="font-medium text-amber-700">+{item.pointsWeight} poin</span>
                                  {isBulkMode && (() => {
                                    const prevCompletedCount = studentDetails.completed.filter((c) => !c.isJustModified).length;
                                    const justCompletedCount = studentDetails.completed.filter((c) => c.isJustModified).length;
                                    const pendingCount = studentDetails.notStarted.length + studentDetails.inProgress.length;

                                    if (itemStatus === 'MIXED') {
                                      return (
                                        <span>
                                          • <strong className="text-indigo-700">{studentDetails.completed.length} tetap</strong> • {pendingCount} belum
                                        </span>
                                      );
                                    }
                                    if (itemStatus === 'COMPLETED') {
                                      const updatingCount =
                                        justCompletedCount > 0 ? justCompletedCount : studentDetails.completed.length;
                                      return (
                                        <span>
                                          • <strong className="text-teal-700">{updatingCount} tuntas</strong>
                                          {prevCompletedCount > 0 ? ` (${prevCompletedCount} tetap)` : ''}
                                        </span>
                                      );
                                    }
                                    if (itemStatus === 'IN_PROGRESS') {
                                      return (
                                        <span>
                                          • <strong className="text-amber-700">{studentDetails.inProgress.length} proses</strong>
                                          {prevCompletedCount > 0 ? ` (${prevCompletedCount} tetap)` : ''}
                                        </span>
                                      );
                                    }
                                    if (prevCompletedCount > 0) {
                                      return <span>• {prevCompletedCount} sudah tuntas (tetap)</span>;
                                    }
                                    return <span>• {studentDetails.notStarted.length} belum dinilai</span>;
                                  })()}
                                </div>

                                {item.description && (
                                  <p className="text-xs text-slate-500 leading-relaxed pt-0.5">{item.description}</p>
                                )}
                              </div>

                              <div className="shrink-0 flex items-center gap-1">
                                {isLocked ? (
                                  <div
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-500 text-xs font-semibold cursor-not-allowed"
                                    title={
                                      isLockedDaerah
                                        ? 'Hanya dapat disahkan oleh Tim Penguji Tingkat Daerah'
                                        : 'Hanya dapat disahkan oleh Tim Penguji Tingkat Desa atau Daerah'
                                    }
                                  >
                                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span>{isLockedDaerah ? 'Daerah' : 'Desa'}</span>
                                  </div>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onCycleItemStatus(item.id, mat, item.completionTierLevel)}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs active:scale-95 ${
                                        itemStatus === 'COMPLETED'
                                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                          : itemStatus === 'IN_PROGRESS'
                                          ? 'bg-amber-500 text-white hover:bg-amber-600'
                                          : itemStatus === 'MIXED'
                                          ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200'
                                      }`}
                                    >
                                      {itemStatus === 'COMPLETED' ? (
                                        <>
                                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                          <span>Tuntas</span>
                                        </>
                                      ) : itemStatus === 'IN_PROGRESS' ? (
                                        <>
                                          <Clock className="w-3.5 h-3.5" />
                                          <span>Proses</span>
                                        </>
                                      ) : itemStatus === 'MIXED' ? (
                                        <>
                                          <Sparkles className="w-3.5 h-3.5" />
                                          <span>Perbarui</span>
                                        </>
                                      ) : (
                                        <span>Belum</span>
                                      )}
                                    </button>

                                    {isBulkMode && isItemInitiallyMixed(item.id) && targetProgressMap[item.id]?.isModifiedSession && (
                                      <button
                                        type="button"
                                        onClick={() => onResetItemToMixed(item.id)}
                                        className="p-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                                        title="Kembalikan ke kondisi bervariasi"
                                        aria-label="Kembalikan ke kondisi bervariasi"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                      </button>
                                    )}

                                    {isBulkMode && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onToggleItemDetailTooltip(item.id);
                                        }}
                                        aria-label={`Lihat status santri pada capaian ${item.itemTitle}`}
                                        className={`p-1.5 rounded-xl border transition-all cursor-pointer ${
                                          openItemDetailTooltipId === item.id
                                            ? 'bg-teal-700 text-white border-teal-800'
                                            : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
                                        }`}
                                        title="Detail status santri"
                                      >
                                        <User className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Progressive Disclosure untuk status TUNTAS */}
                            {itemStatus === 'COMPLETED' && (
                              <div className="pt-2 border-t border-slate-100 space-y-2">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOpenScorePickerIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                                      }
                                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                                        isScoreOpen
                                          ? 'bg-teal-600 text-white border-teal-600'
                                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                                      }`}
                                    >
                                      <span>Skor: {state.score}</span>
                                      <ChevronDown className={`w-3 h-3 transition-transform ${isScoreOpen ? 'rotate-180' : ''}`} />
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOpenCompletedNoteIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                                      }
                                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition-colors max-w-[200px] ${
                                        hasSavedFeedback
                                          ? 'bg-teal-50/80 text-teal-900 border-teal-200'
                                          : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
                                      }`}
                                    >
                                      <MessageSquare className="w-3 h-3 shrink-0 text-teal-600" />
                                      <span className="truncate">
                                        {hasSavedFeedback ? state.teacherFeedback : 'Catatan'}
                                      </span>
                                    </button>
                                  </div>
                                </div>

                                {isScoreOpen && (
                                  <div className="flex items-center gap-1 flex-wrap pt-0.5 animate-fade-in">
                                    {SCORE_PILLS.map((s) => (
                                      <button
                                        key={s}
                                        type="button"
                                        onClick={() => {
                                          onScoreChange(item.id, s);
                                          setOpenScorePickerIds((prev) => ({ ...prev, [item.id]: false }));
                                        }}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                                          state.score === s
                                            ? 'bg-teal-600 text-white font-bold shadow-2xs'
                                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200'
                                        }`}
                                      >
                                        {s}
                                      </button>
                                    ))}
                                  </div>
                                )}

                                {isNoteOpen && (
                                  <div className="pt-0.5 animate-fade-in">
                                    <label htmlFor={`item-feedback-${item.id}`} className="sr-only">
                                      Catatan Khusus untuk {item.itemTitle}
                                    </label>
                                    <input
                                      id={`item-feedback-${item.id}`}
                                      type="text"
                                      value={state.teacherFeedback}
                                      onChange={(e) => onItemFeedbackChange(item.id, e.target.value)}
                                      placeholder="Catatan khusus capaian (opsional)..."
                                      className="w-full px-3 py-2 rounded-lg bg-slate-50 focus:bg-white border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-teal-500 focus:border-teal-500"
                                    />
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Wajib Isi Catatan untuk Status DALAM PROSES */}
                            {itemStatus === 'IN_PROGRESS' && (
                              <div
                                className={`p-2.5 rounded-xl border space-y-1.5 transition-colors ${
                                  isMissingFeedback
                                    ? 'bg-rose-50/80 border-rose-300'
                                    : 'bg-amber-50/60 border-amber-200/80'
                                }`}
                              >
                                <label
                                  htmlFor={`item-feedback-${item.id}`}
                                  className={`text-xs font-bold flex items-center gap-1.5 ${
                                    isMissingFeedback ? 'text-rose-800' : 'text-amber-900'
                                  }`}
                                >
                                  <MessageSquare
                                    className={`w-3.5 h-3.5 ${
                                      isMissingFeedback ? 'text-rose-600' : 'text-amber-600'
                                    }`}
                                  />
                                  <span>
                                    Catatan Kemajuan <span className="text-rose-600">*</span>
                                  </span>
                                </label>
                                <input
                                  id={`item-feedback-${item.id}`}
                                  ref={(el) => {
                                    itemFeedbackInputRefs.current[item.id] = el;
                                  }}
                                  type="text"
                                  required
                                  aria-invalid={isMissingFeedback}
                                  aria-describedby={isMissingFeedback ? `item-feedback-error-${item.id}` : undefined}
                                  value={state.teacherFeedback}
                                  onChange={(e) => onItemFeedbackChange(item.id, e.target.value)}
                                  placeholder="Wajib diisi, mis: Sampai ayat 15, lanjut mad..."
                                  className={`w-full px-3 py-2 rounded-lg bg-white border text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none scroll-mt-20 scroll-mb-36 ${
                                    isMissingFeedback
                                      ? 'border-rose-500 hover:border-rose-600 hover:bg-rose-50/60 focus:ring-2 focus:ring-rose-500/30 focus:border-rose-600'
                                      : 'border-amber-300 hover:border-amber-400 focus:ring-1 focus:ring-amber-500 focus:border-amber-500'
                                  }`}
                                />
                                {isMissingFeedback && (
                                  <p
                                    id={`item-feedback-error-${item.id}`}
                                    role="alert"
                                    className="text-xs font-semibold text-rose-700 flex items-center gap-1"
                                  >
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>Wajib mengisi catatan kemajuan untuk status Dalam Proses.</span>
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {materialFilterScope === 'PRIORITY' &&
                      (hiddenNonPriorityCount > 0 || Boolean(showAllChecklistByMatId[mat.id])) && (
                        <button
                          type="button"
                          onClick={() => onToggleShowAllChecklistForMat(mat.id)}
                          className="w-full py-2 px-3 rounded-xl border border-dashed border-slate-300 bg-white/90 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          {showAllChecklistByMatId[mat.id] ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5 text-teal-600" />
                              <span>Fokus capaian prioritas saja</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5 text-teal-600" />
                              <span>Tampilkan {hiddenNonPriorityCount} butir lainnya di bab ini</span>
                            </>
                          )}
                        </button>
                      )}

                    {/* Sentinel Bawah untuk Sticky Header */}
                    <div ref={footerSentinelRef} className="h-0 w-full pointer-events-none" />
                  </div>
                )}
              </div>
            );
          })}

          {hasMore && materialFilterScope !== 'SCHEDULED' && materialFilterScope !== 'PRIORITY' && (
            <div className="pt-2 pb-1 flex flex-col items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={onLoadMore}
                disabled={isLoadingMore}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-teal-50 text-teal-800 border border-teal-200/90 shadow-2xs text-xs font-bold transition-all cursor-pointer disabled:opacity-60"
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                    <span>Memuat materi...</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-4 h-4 text-teal-600" />
                    <span>Lihat Lebih Banyak (+{Math.min(20, Math.max(0, totalCount - loadedMaterialsCount))})</span>
                  </>
                )}
              </button>
              <span className="text-xs text-slate-500">
                Menampilkan {loadedMaterialsCount} dari {totalCount} materi
              </span>
            </div>
          )}

          <div ref={sentinelRef} className="h-1 w-full pointer-events-none" />

          {!hasMore &&
            loadedMaterialsCount > 0 &&
            materialFilterScope !== 'SCHEDULED' &&
            materialFilterScope !== 'PRIORITY' && (
            <div className="text-center text-xs text-slate-500 py-2">
              <span>• Seluruh materi telah dimuat ({loadedMaterialsCount}) •</span>
            </div>
          )}
        </div>
      )}

      {/* Poin 4: VS Code-Style Sticky Material Header saat Scroll di dalam Accordion Terbuka */}
      {mounted &&
        isStickyHeaderVisible &&
        expandedMat &&
        expandedMetrics &&
        createPortal(
          <div className="fixed top-0 inset-x-0 z-[55] bg-white/95 backdrop-blur-md border-b border-slate-200/90 shadow-sm animate-fade-in">
            <div className="max-w-4xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 relative">
              <div className="min-w-0 flex-1">
                <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">{expandedMat.title}</p>
                <p className="text-xs text-slate-500 truncate">
                  {isBulkMode
                    ? `Massal (${bulkSelectedStudentIds.length})`
                    : getDisplayName(currentStudent) || 'Santri'}{' '}
                  •{' '}
                  <span className="font-bold text-teal-700">
                    {expandedMetrics.completedCount}/{expandedMetrics.items.length} Tuntas
                  </span>
                  {expandedMetrics.averageScore > 0 ? ` • Rata ${expandedMetrics.averageScore}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {expandedMetrics.batchableCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onBatchCompleteMaterial(expandedMat)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold cursor-pointer"
                    title="Tuntaskan semua capaian belum dinilai pada bab ini"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Tuntaskan ({expandedMetrics.batchableCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCloseExpandedAndScroll}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer active:scale-95 transition-all"
                  title="Tutup materi ini"
                >
                  <ChevronUp className="w-3.5 h-3.5 text-teal-300" />
                  <span>Tutup</span>
                </button>
              </div>

              {/* Hairline progress indicator di tepi bawah sticky header */}
              <div className="absolute bottom-0 inset-x-0 h-[2px] bg-slate-100">
                <div
                  className="h-full bg-teal-500 transition-all duration-300"
                  style={{ width: `${expandedMetrics.pct}%` }}
                />
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Poin 3: Mini Sticky Bottom Shortcut Pill untuk Menutup Accordion Terbuka (mengikuti tepi atas dock/modal) */}
      {mounted &&
        expandedMat &&
        !isInputFocused &&
        createPortal(
          <div
            style={
              footerDockHeightPx > 0
                ? {
                    bottom: `${Math.min(
                      footerDockHeightPx + 10,
                      Math.max(84, viewportHeight - 52)
                    )}px`,
                  }
                : undefined
            }
            className={`fixed inset-x-0 z-[59] pointer-events-none transition-[bottom] duration-150 ease-out ${
              footerDockHeightPx > 0
                ? ''
                : 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))] sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))]'
            }`}
          >
            <div className="max-w-4xl mx-auto px-3 sm:px-6 flex justify-end">
              <button
                type="button"
                onClick={handleCloseExpandedAndScroll}
                className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-lg border border-slate-700/70 active:scale-95 transition-all cursor-pointer"
                title={`Tutup materi ${expandedMat.title}`}
              >
                <ChevronUp className="w-3.5 h-3.5 text-teal-300" />
                <span>Tutup Bab</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
