'use client';

import React, { useMemo, useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  BookCheck,
  BookOpen,
  CheckCircle2,
  Clock,
  ChevronRight,
  GraduationCap,
  Layers,
  MessageCircle,
  Search,
  Sparkles,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type {
  AnalyticsPeriod,
  PerformerStudentItem,
  TeachingRecapData,
  TeachingRecapItem,
  TeachingRecapSource,
} from '@/app/(protected)/analisis/types';
import { maskStudentName } from './privacyUtils';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { FormalNameWithNickname } from '@/components/ui/FormalNameWithNickname';
import { getBaseDisplayName } from '@/lib/student-name';
import { useActiveRole } from '@/components/navigation/ActiveRoleContext';
import { isOneOf } from '@/lib/filter-storage';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';

interface TeachingRecapSectionProps {
  recap?: TeachingRecapData;
  students: PerformerStudentItem[];
  isPrivacyMode: boolean;
  period?: AnalyticsPeriod;
}

type SourceFilter = 'ALL' | TeachingRecapSource;
type ModalTab = 'TAUGHT' | 'UNTAUGHT' | 'PRIOR';

interface TeachingRecapPersistedFilters extends Record<string, unknown> {
  sourceFilter: SourceFilter;
  searchQuery: string;
  includeUntaughtItems: boolean;
}

const VALID_SOURCE_FILTERS: readonly SourceFilter[] = [
  'ALL',
  'UMUM',
  'BULANAN',
  'LINTAS_JENJANG',
];

const SOURCE_BADGE_MAP: Record<
  TeachingRecapSource,
  { label: string; badgeClass: string }
> = {
  UMUM: {
    label: 'Materi Umum',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  BULANAN: {
    label: 'Target Bulanan',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  LINTAS_JENJANG: {
    label: 'Prioritas Lintas Jenjang',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
};

const PAGE_LIMIT_DEFAULT = 4;

interface MaterialGroup {
  materialId: string;
  materialTitle: string;
  targetGenerationName: string;
  taughtItemsCount: number;
  untaughtItemsCount: number;
  totalTaughtStudentEvents: number;
  items: TeachingRecapItem[];
}

export const TeachingRecapSection: React.FC<TeachingRecapSectionProps> = ({
  recap,
  students,
  isPrivacyMode,
  period = 'THIS_MONTH',
}) => {
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [includeUntaughtItems, setIncludeUntaughtItems] = useState(false);
  const [showAllCards, setShowAllCards] = useState(false);
  const [selectedItem, setSelectedItem] = useState<TeachingRecapItem | null>(null);
  const [modalTab, setModalTab] = useState<ModalTab>('TAUGHT');
  const [mounted, setMounted] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  const activeRoleCtx = useActiveRole();

  useEffect(() => {
    setMounted(true);
  }, []);

  usePersistedSessionFilters<TeachingRecapPersistedFilters>({
    scopeKey: `analisis_teaching_recap:${activeRoleCtx?.activeRole || 'default'}`,
    currentState: {
      sourceFilter,
      searchQuery,
      includeUntaughtItems,
    },
    onRestore: (saved) => {
      if (isOneOf(saved.sourceFilter, VALID_SOURCE_FILTERS)) setSourceFilter(saved.sourceFilter);
      if (typeof saved.searchQuery === 'string') setSearchQuery(saved.searchQuery);
      if (typeof saved.includeUntaughtItems === 'boolean') {
        setIncludeUntaughtItems(saved.includeUntaughtItems);
      }
    },
  });

  useEffect(() => {
    setShowAllCards(false);
    setSelectedItem(null);
  }, [recap, sourceFilter]);

  useBodyModalLock(Boolean(selectedItem));
  useFocusTrap(Boolean(selectedItem), dialogRef, () => setSelectedItem(null));

  const studentMap = useMemo(
    () => new Map(students.map((s) => [s.studentId, s])),
    [students]
  );

  const filteredItems = useMemo(() => {
    const rawItems = recap?.items || [];
    const q = searchQuery.trim().toLowerCase();

    return rawItems.filter((item) => {
      if (!includeUntaughtItems && item.taughtCount === 0) return false;
      if (sourceFilter !== 'ALL' && !item.sources.includes(sourceFilter)) return false;
      if (q) {
        return (
          item.itemTitle.toLowerCase().includes(q) ||
          (item.itemDescription && item.itemDescription.toLowerCase().includes(q)) ||
          item.materialTitle.toLowerCase().includes(q) ||
          item.targetGenerationName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [recap?.items, includeUntaughtItems, sourceFilter, searchQuery]);

  const groupedMaterials = useMemo<MaterialGroup[]>(() => {
    const groupMap = new Map<string, MaterialGroup>();

    filteredItems.forEach((item) => {
      let group = groupMap.get(item.materialId);
      if (!group) {
        group = {
          materialId: item.materialId,
          materialTitle: item.materialTitle,
          targetGenerationName: item.targetGenerationName,
          taughtItemsCount: 0,
          untaughtItemsCount: 0,
          totalTaughtStudentEvents: 0,
          items: [],
        };
        groupMap.set(item.materialId, group);
      }

      if (item.taughtCount > 0) {
        group.taughtItemsCount += 1;
        group.totalTaughtStudentEvents += item.taughtCount;
      } else {
        group.untaughtItemsCount += 1;
      }
      group.items.push(item);
    });

    const groups = Array.from(groupMap.values());
    groups.forEach((group) => {
      group.items.sort((a, b) => {
        if (a.taughtCount > 0 && b.taughtCount === 0) return -1;
        if (a.taughtCount === 0 && b.taughtCount > 0) return 1;
        const orderDiff = (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
        if (orderDiff !== 0) return orderDiff;
        return a.itemTitle.localeCompare(b.itemTitle);
      });
    });

    groups.sort((a, b) => {
      if (a.taughtItemsCount > 0 && b.taughtItemsCount === 0) return -1;
      if (a.taughtItemsCount === 0 && b.taughtItemsCount > 0) return 1;
      if (b.totalTaughtStudentEvents !== a.totalTaughtStudentEvents) {
        return b.totalTaughtStudentEvents - a.totalTaughtStudentEvents;
      }
      return a.materialTitle.localeCompare(b.materialTitle);
    });

    return groups;
  }, [filteredItems]);

  if (!recap) return null;

  const visibleGroups = showAllCards
    ? groupedMaterials
    : groupedMaterials.slice(0, PAGE_LIMIT_DEFAULT);

  const hasUntaughtTargets = recap.totals.untaughtPlannedOrMonthlyItems > 0;

  const openDetailModal = (item: TeachingRecapItem, initialTab: ModalTab = 'TAUGHT') => {
    setSelectedItem(item);
    setModalTab(item.taughtCount === 0 && item.untaughtCount > 0 ? 'UNTAUGHT' : initialTab);
  };

  const buildWaLink = (student: PerformerStudentItem, itemTitle: string) => {
    if (!student.parentPhone) return '#';
    const digits = student.parentPhone.replace(/[^0-9]/g, '');
    const formatted = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
    const text = encodeURIComponent(
      `Assalamu'alaikum Wr. Wb. Bapak/Ibu ${student.parentName || 'Wali Santri'} dari ananda *${getBaseDisplayName(student)}*. Menginformasikan materi capaian *"${itemTitle}"* pada pengajian periode ini masih perlu pendampingan agar ananda dapat menuntaskannya. Jazakumullahu khaira.`
    );
    return `https://wa.me/${formatted}?text=${text}`;
  };

  return (
    <div className="rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-xs space-y-3.5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 border-b border-slate-100 pb-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-200/70 shrink-0">
              <BookCheck className="h-4 w-4" />
            </span>
            <h3 className="font-bold text-slate-900 text-sm sm:text-base">
              Rekap Capaian Diajarkan
            </h3>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
              {recap.totals.taughtItems} Butir Diajarkan
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Cakupan: <span className="font-semibold text-slate-700">{recap.authorityLabel}</span>
          </p>
        </div>

        {hasUntaughtTargets && (
          <button
            type="button"
            onClick={() => setIncludeUntaughtItems((prev) => !prev)}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer self-start sm:self-auto ${
              includeUntaughtItems
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              {includeUntaughtItems
                ? 'Hanya yang Diajarkan'
                : `+ Belum Diajarkan (${recap.totals.untaughtPlannedOrMonthlyItems})`}
            </span>
          </button>
        )}
      </div>

      {/* Filter Pills + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
          {(
            [
              ['ALL', `Semua (${includeUntaughtItems ? recap.items.length : recap.totals.taughtItems})`],
              ['UMUM', `Materi Umum (${recap.totals.totalUmum})`],
              ['BULANAN', `Target Bulanan (${recap.totals.totalBulanan})`],
              ['LINTAS_JENJANG', `Lintas Jenjang (${recap.totals.totalLintasJenjang})`],
            ] as Array<[SourceFilter, string]>
          ).map(([key, label]) => {
            const active = sourceFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSourceFilter(key)}
                className={`min-h-[36px] px-3 py-1 rounded-xl border text-xs font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'bg-teal-600 text-white border-teal-700 shadow-2xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari butir capaian / materi..."
            className="w-full h-9 pl-8 pr-8 rounded-xl border border-slate-200 bg-slate-50/80 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Hapus pencarian capaian"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Recap Item List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center space-y-1.5">
          <p className="text-xs font-bold text-slate-700">
            Belum ada capaian yang diajarkan pada kategori &amp; periode ini
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {hasUntaughtTargets && !includeUntaughtItems
              ? 'Aktifkan tombol "Belum Diajarkan" di atas untuk melihat daftar target materi yang belum tersentuh pada periode ini.'
              : 'Penilaian checklist yang diisi pada Tab Jurnal / Presensi akan otomatis direkap di sini.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {visibleGroups.map((group) => (
            <div
              key={group.materialId}
              className="rounded-2xl border border-slate-200/85 bg-slate-50/45 overflow-hidden shadow-2xs"
            >
              {/* Material Category Header */}
              <div className="px-3.5 py-2.5 sm:px-4 bg-white border-b border-slate-200/75 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-teal-700 border border-teal-200/70 shrink-0">
                    <BookOpen className="w-3.5 h-3.5" />
                  </span>
                  <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                    {group.materialTitle}
                  </h4>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200/80 shrink-0">
                    <Layers className="w-3 h-3 text-blue-600" />
                    {group.targetGenerationName}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs shrink-0">
                  <span className="px-2 py-0.5 rounded-full font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/70">
                    {group.taughtItemsCount} Diajarkan
                  </span>
                  {includeUntaughtItems && group.untaughtItemsCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full font-bold bg-amber-50 text-amber-800 border border-amber-200/70">
                      {group.untaughtItemsCount} Belum
                    </span>
                  )}
                </div>
              </div>

              {/* Achievement Item Cards (No Redundant Material Name) */}
              <div className="p-2.5 sm:p-3 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {group.items.map((item) => {
                  const totalRelevant = item.taughtCount + item.untaughtCount;
                  const pct =
                    totalRelevant > 0
                      ? Math.min(100, Math.round((item.taughtCount / totalRelevant) * 100))
                      : item.taughtCount > 0
                      ? 100
                      : 0;

                  return (
                    <button
                      key={item.checklistItemId}
                      type="button"
                      onClick={() => openDetailModal(item)}
                      className="w-full text-left rounded-xl border border-slate-200/85 bg-white hover:border-teal-300 p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-2.5 shadow-2xs active:scale-[0.99]"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {item.sources.map((src) => (
                            <span
                              key={src}
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${SOURCE_BADGE_MAP[src].badgeClass}`}
                            >
                              {SOURCE_BADGE_MAP[src].label}
                            </span>
                          ))}
                        </div>

                        <p className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                          {item.itemTitle}
                        </p>

                        {item.itemDescription && (
                          <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                            {item.itemDescription}
                          </p>
                        )}
                      </div>

                      <div className="space-y-2 pt-0.5">
                        {/* Progress Track */}
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-teal-600 transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        {/* Counts Footer */}
                        <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-emerald-700 inline-flex items-center gap-1">
                              <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                              {item.taughtCount} Sudah
                              {item.inProgressCount > 0 ? ` (${item.inProgressCount} proses)` : ''}
                            </span>
                            <span className="text-slate-300">•</span>
                            <span
                              className={`font-bold inline-flex items-center gap-1 ${
                                item.untaughtCount > 0 ? 'text-rose-700' : 'text-slate-500'
                              }`}
                            >
                              <UserX className="w-3.5 h-3.5" />
                              {item.untaughtCount} Belum
                            </span>
                            {item.crossGenCount > 0 && (
                              <span className="text-indigo-700 font-semibold">
                                • +{item.crossGenCount} Lintas
                              </span>
                            )}
                          </div>

                          <span className="font-bold text-teal-700 inline-flex items-center gap-0.5 shrink-0">
                            Rincian
                            <ChevronRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {groupedMaterials.length > PAGE_LIMIT_DEFAULT && (
            <button
              type="button"
              onClick={() => setShowAllCards((prev) => !prev)}
              className="w-full min-h-[40px] py-2 px-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
            >
              {showAllCards
                ? 'Ringkas Daftar Materi'
                : `Tampilkan Semua (${groupedMaterials.length} Materi • ${filteredItems.length} Butir)`}
            </button>
          )}
        </div>
      )}

      {/* Detail Bottom Sheet / Modal: Daftar Santri Sudah vs Belum Diajarkan */}
      {mounted &&
        selectedItem &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedItem(null);
            }}
          >
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="teaching-recap-modal-title"
              onClick={(e) => e.stopPropagation()}
              className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl flex flex-col max-h-[88vh] sm:max-h-[82vh] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150"
            >
              <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
                <div className="w-10 h-1 rounded-full bg-slate-300" />
              </div>

              {/* Modal Header */}
              <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex items-start justify-between gap-2.5 shrink-0">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200">
                      Jenjang: {selectedItem.targetGenerationName}
                    </span>
                    {selectedItem.sources.map((src) => (
                      <span
                        key={src}
                        className={`px-2 py-0.5 rounded-md text-xs font-bold border ${SOURCE_BADGE_MAP[src].badgeClass}`}
                      >
                        {SOURCE_BADGE_MAP[src].label}
                      </span>
                    ))}
                  </div>
                  <h4
                    id="teaching-recap-modal-title"
                    className="text-sm sm:text-base font-bold text-slate-900 leading-snug"
                  >
                    {selectedItem.itemTitle}
                  </h4>
                  <p className="text-xs font-semibold text-teal-700">{selectedItem.materialTitle}</p>
                  {selectedItem.itemDescription && (
                    <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200/75 rounded-xl px-2.5 py-2 mt-1">
                      {selectedItem.itemDescription}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  aria-label="Tutup rincian santri capaian"
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Segmented Tabs */}
              <div className="px-4 sm:px-5 pt-3 pb-2 bg-slate-50/70 border-b border-slate-100 shrink-0">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setModalTab('TAUGHT')}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                      modalTab === 'TAUGHT'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Sudah Diajarkan ({selectedItem.taughtCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalTab('UNTAUGHT')}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                      modalTab === 'UNTAUGHT'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Belum Diajarkan ({selectedItem.untaughtCount})
                  </button>
                  {selectedItem.priorCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setModalTab('PRIOR')}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                        modalTab === 'PRIOR'
                          ? 'bg-slate-800 text-white shadow-2xs'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Tuntas Sebelumnya ({selectedItem.priorCount})
                    </button>
                  )}
                </div>
              </div>

              {/* Modal Scrollable Student List */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-2.5 text-xs">
                {modalTab === 'TAUGHT' && (
                  <>
                    {selectedItem.taughtCount === 0 ? (
                      <div className="py-8 text-center text-slate-500 border border-dashed border-slate-200 rounded-2xl">
                        Belum ada santri yang diajarkan untuk butir ini pada periode terpilih.
                      </div>
                    ) : (
                      <>
                        {selectedItem.completedEntries.map((entry) => {
                          const st = studentMap.get(entry.studentId);
                          if (!st) return null;
                          return (
                            <div
                              key={`comp-${entry.studentId}`}
                              className="p-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/40 flex items-center justify-between gap-2.5"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-slate-900">
                                    <FormalNameWithNickname
                                      fullName={st.fullName}
                                      nickname={st.nickname}
                                      isPrivacyMode={isPrivacyMode}
                                    />
                                  </span>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Tuntas
                                  </span>
                                  {entry.isCrossGen && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 font-bold">
                                      <Sparkles className="w-3 h-3" />
                                      Lintas Jenjang
                                    </span>
                                  )}
                                </div>
                                <p className="text-slate-500">
                                  {st.generationName} • {st.organizationName} •{' '}
                                  {new Date(entry.evaluatedAt).toLocaleDateString('id-ID', {
                                    day: 'numeric',
                                    month: 'short',
                                    timeZone: 'Asia/Jakarta',
                                  })}
                                </p>
                              </div>
                              <Link
                                href={`/laporan?studentId=${st.studentId}&period=${period}`}
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold hover:border-teal-400 hover:text-teal-700 shrink-0"
                              >
                                <GraduationCap className="w-3.5 h-3.5 text-teal-600" />
                                <span>Rapor</span>
                              </Link>
                            </div>
                          );
                        })}

                        {selectedItem.inProgressEntries.map((entry) => {
                          const st = studentMap.get(entry.studentId);
                          if (!st) return null;
                          return (
                            <div
                              key={`prog-${entry.studentId}`}
                              className="p-3 rounded-2xl border border-amber-200/80 bg-amber-50/40 flex items-start justify-between gap-2.5"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-slate-900">
                                    <FormalNameWithNickname
                                      fullName={st.fullName}
                                      nickname={st.nickname}
                                      isPrivacyMode={isPrivacyMode}
                                    />
                                  </span>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 font-bold">
                                    <Clock className="w-3 h-3" />
                                    Dalam Proses
                                  </span>
                                  {entry.isCrossGen && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 font-bold">
                                      <Sparkles className="w-3 h-3" />
                                      Lintas Jenjang
                                    </span>
                                  )}
                                </div>
                                <p className="text-slate-500">
                                  {st.generationName} • {st.organizationName}
                                </p>
                                {entry.feedback && (
                                  <p className="text-amber-900 bg-white/90 border border-amber-200/70 rounded-lg px-2.5 py-1">
                                    Catatan: {entry.feedback}
                                  </p>
                                )}
                              </div>
                              <Link
                                href={`/laporan?studentId=${st.studentId}&period=${period}`}
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold hover:border-teal-400 hover:text-teal-700 shrink-0"
                              >
                                <GraduationCap className="w-3.5 h-3.5 text-teal-600" />
                                <span>Rapor</span>
                              </Link>
                            </div>
                          );
                        })}
                      </>
                    )}
                  </>
                )}

                {modalTab === 'UNTAUGHT' && (
                  <>
                    {selectedItem.untaughtStudentIds.length === 0 ? (
                      <div className="py-8 px-4 text-center text-slate-500 border border-dashed border-slate-200 rounded-2xl space-y-1">
                        <p className="font-bold text-slate-700">
                          {selectedItem.targetGenStudentCount === 0
                            ? `Tidak ada santri jenjang ${selectedItem.targetGenerationName} dalam filter saat ini`
                            : `Seluruh santri jenjang ${selectedItem.targetGenerationName} sudah diajarkan!`}
                        </p>
                      </div>
                    ) : (
                      selectedItem.untaughtStudentIds.map((studentId) => {
                        const st = studentMap.get(studentId);
                        if (!st) return null;
                        return (
                          <div
                            key={`untaught-${studentId}`}
                            className="p-3 rounded-2xl border border-rose-200/75 bg-rose-50/35 flex items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="font-bold text-slate-900 truncate">
                                <FormalNameWithNickname
                                  fullName={st.fullName}
                                  nickname={st.nickname}
                                  isPrivacyMode={isPrivacyMode}
                                />
                              </p>
                              <p className="text-slate-500 truncate">
                                {st.generationName} • {st.organizationName}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {!isPrivacyMode && st.parentPhone && (
                                <a
                                  href={buildWaLink(st, selectedItem.itemTitle)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold hover:bg-emerald-100"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>WA</span>
                                </a>
                              )}
                              <Link
                                href={`/laporan?studentId=${st.studentId}&period=${period}`}
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold hover:border-teal-400 hover:text-teal-700"
                              >
                                <GraduationCap className="w-3.5 h-3.5 text-teal-600" />
                                <span>Rapor</span>
                              </Link>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </>
                )}

                {modalTab === 'PRIOR' && (
                  <>
                    <p className="text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                      Santri jenjang <strong>{selectedItem.targetGenerationName}</strong> yang sudah
                      menuntaskan capaian ini sebelum periode terpilih atau dituntaskan di sesi pengajar lain:
                    </p>
                    {selectedItem.priorStudentIds.map((studentId) => {
                      const st = studentMap.get(studentId);
                      if (!st) return null;
                      return (
                        <div
                          key={`prior-${studentId}`}
                          className="p-3 rounded-2xl border border-slate-200 bg-white flex items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">
                              <FormalNameWithNickname
                                fullName={st.fullName}
                                nickname={st.nickname}
                                isPrivacyMode={isPrivacyMode}
                              />
                            </p>
                            <p className="text-slate-500 truncate">
                              {st.generationName} • {st.organizationName}
                            </p>
                          </div>
                          <Link
                            href={`/laporan?studentId=${st.studentId}&period=${period}`}
                            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-bold hover:border-teal-400 hover:text-teal-700 shrink-0"
                          >
                            <GraduationCap className="w-3.5 h-3.5 text-teal-600" />
                            <span>Rapor</span>
                          </Link>
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default TeachingRecapSection;
