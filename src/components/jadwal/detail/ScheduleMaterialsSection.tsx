'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Users,
  GraduationCap,
  Sparkles,
  User,
  ChevronDown,
  FileText,
  ExternalLink,
  Target,
  CheckCircle2,
  Clock,
  MessageSquare,
  Layers,
  Maximize2,
} from 'lucide-react';
import { StickyAccordionPortal } from '@/components/ui/StickyAccordionPortal';
import { useStickyAccordion } from '@/hooks/useStickyAccordion';
import { getScheduleMaterialStudentTargetsAction } from '@/app/(protected)/jadwal/actions';
import StudentTargetsSheetModal, {
  type ActiveStudentTargetSheet,
} from './StudentTargetsSheetModal';
import type {
  DetailAccentTokens,
  ScheduleMaterialStudentTargetsResult,
  ScheduleProgressData,
  StudentPersonalData,
} from './scheduleDetailTypes';

interface ScheduleMaterialsSectionProps {
  scheduleId: string;
  scheduleMaterials: any[];
  plannedChecklistItemIds?: string[];
  canOpenModuleView?: boolean;
  isPersonal: boolean;
  isStudentMode?: boolean;
  isCombinedSession?: boolean;
  studentGenerationId?: string | null;
  studentGenerationName?: string | null;
  canManage: boolean;
  progressData?: ScheduleProgressData;
  selectedChildId: string;
  onSelectChild: (studentId: string) => void;
  selectedClassFilter: 'ALL' | string;
  onSelectClassFilter: (classId: 'ALL' | string) => void;
  activePersonalStudent: StudentPersonalData | null;
  activeMaterialsProgress: Record<string, any>;
  accent: DetailAccentTokens;
  onOpenEditModal: () => void;
}

export default function ScheduleMaterialsSection({
  scheduleId,
  scheduleMaterials = [],
  plannedChecklistItemIds = [],
  canOpenModuleView = false,
  isPersonal,
  isStudentMode = false,
  isCombinedSession = false,
  studentGenerationId: fallbackStudentGenId = null,
  studentGenerationName: fallbackStudentGenName = null,
  canManage,
  progressData,
  selectedChildId,
  onSelectChild,
  selectedClassFilter,
  onSelectClassFilter,
  activePersonalStudent,
  activeMaterialsProgress,
  accent,
  onOpenEditModal,
}: ScheduleMaterialsSectionProps) {
  const studentGenerationId = activePersonalStudent?.generationId ?? fallbackStudentGenId;
  const studentGenerationName = activePersonalStudent?.generationName ?? fallbackStudentGenName;

  const uniqueMaterialGenerations = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    scheduleMaterials.forEach((sm: any) => {
      const gen = sm.material?.targetGeneration;
      if (gen?.id) {
        const existing = map.get(gen.id);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(gen.id, {
            id: gen.id,
            name: gen.name || 'Jenjang',
            count: 1,
          });
        }
      }
    });
    return Array.from(map.values());
  }, [scheduleMaterials]);

  const hasStudentDualTabs =
    Boolean(isPersonal && isStudentMode) &&
    (Boolean(isCombinedSession) || uniqueMaterialGenerations.length > 1);

  const myGenerationMaterials = useMemo(() => {
    if (!studentGenerationId) return [];
    return scheduleMaterials.filter(
      (sm: any) => sm.material?.targetGeneration?.id === studentGenerationId
    );
  }, [scheduleMaterials, studentGenerationId]);

  const [studentMaterialTab, setStudentMaterialTab] = useState<'MY_GEN' | 'COMBINED'>(() =>
    studentGenerationId && myGenerationMaterials.length > 0 ? 'MY_GEN' : 'COMBINED'
  );
  const [selectedCombinedGenFilter, setSelectedCombinedGenFilter] = useState<'ALL' | string>('ALL');

  useEffect(() => {
    setStudentMaterialTab(
      studentGenerationId && myGenerationMaterials.length > 0 ? 'MY_GEN' : 'COMBINED'
    );
    setSelectedCombinedGenFilter('ALL');
  }, [isPersonal, isStudentMode, studentGenerationId, myGenerationMaterials.length]);

  const selectedClassMeta = useMemo(() => {
    if (isPersonal || selectedClassFilter === 'ALL') return null;
    return (
      progressData?.classesBreakdown?.find((c) => c.classId === selectedClassFilter) ||
      null
    );
  }, [isPersonal, selectedClassFilter, progressData?.classesBreakdown]);

  const visibleMaterials = useMemo(() => {
    if (hasStudentDualTabs) {
      if (studentMaterialTab === 'MY_GEN') {
        return myGenerationMaterials;
      }
      if (selectedCombinedGenFilter !== 'ALL') {
        return scheduleMaterials.filter(
          (sm: any) => sm.material?.targetGeneration?.id === selectedCombinedGenFilter
        );
      }
      return scheduleMaterials;
    }

    if (!selectedClassMeta?.generationId) {
      return scheduleMaterials;
    }
    return scheduleMaterials.filter((sm: any) => {
      const matGenId = sm.material?.targetGeneration?.id;
      return !matGenId || matGenId === selectedClassMeta.generationId;
    });
  }, [
    hasStudentDualTabs,
    studentMaterialTab,
    myGenerationMaterials,
    selectedCombinedGenFilter,
    scheduleMaterials,
    selectedClassMeta,
  ]);

  const plannedSet = useMemo(
    () => new Set(plannedChecklistItemIds || []),
    [plannedChecklistItemIds]
  );

  const [materialScopeFilter, setMaterialScopeFilter] = useState<'ALL' | 'PRIORITY'>('ALL');
  const [activeSheet, setActiveSheet] = useState<ActiveStudentTargetSheet | null>(null);
  const [materialTargetsCache, setMaterialTargetsCache] = useState<
    Record<string, ScheduleMaterialStudentTargetsResult>
  >({});
  const [loadingTargetKeys, setLoadingTargetKeys] = useState<Record<string, boolean>>({});
  const [targetErrors, setTargetErrors] = useState<Record<string, string>>({});

  const priorityMaterialsCount = useMemo(() => {
    if (plannedSet.size === 0) return 0;
    return visibleMaterials.filter((sm: any) =>
      (sm.material?.checklistItems || []).some((item: any) => plannedSet.has(item.id))
    ).length;
  }, [visibleMaterials, plannedSet]);

  const displayedMaterials = useMemo(() => {
    const withOrder = visibleMaterials.map((sm: any, idx: number) => {
      const plannedCount = (sm.material?.checklistItems || []).filter((item: any) =>
        plannedSet.has(item.id)
      ).length;
      return { sm, idx, plannedCount };
    });

    withOrder.sort((a, b) => {
      const aHas = a.plannedCount > 0 ? 1 : 0;
      const bHas = b.plannedCount > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      return a.idx - b.idx;
    });

    const filtered =
      materialScopeFilter === 'PRIORITY' && priorityMaterialsCount > 0
        ? withOrder.filter((entry) => entry.plannedCount > 0)
        : withOrder;

    return filtered.map((entry) => entry.sm);
  }, [visibleMaterials, plannedSet, materialScopeFilter, priorityMaterialsCount]);

  useEffect(() => {
    if (materialScopeFilter === 'PRIORITY' && priorityMaterialsCount === 0) {
      setMaterialScopeFilter('ALL');
    }
  }, [materialScopeFilter, priorityMaterialsCount]);

  useEffect(() => {
    setActiveSheet(null);
  }, [isPersonal, selectedClassFilter]);

  const ensureMaterialTargetsLoaded = useCallback(
    async (materialId: string, forceRefresh = false) => {
      if (isPersonal) return;
      const cacheKeyStr = `${materialId}::${selectedClassFilter}`;
      if (!forceRefresh && (materialTargetsCache[cacheKeyStr] || loadingTargetKeys[cacheKeyStr])) {
        return;
      }

      setLoadingTargetKeys((prev) => ({ ...prev, [cacheKeyStr]: true }));
      setTargetErrors((prev) => {
        const next = { ...prev };
        delete next[cacheKeyStr];
        return next;
      });

      try {
        const res = await getScheduleMaterialStudentTargetsAction({
          scheduleId,
          materialId,
          classFilterId: selectedClassFilter,
        });
        if (res.error || !res.data) {
          setTargetErrors((prev) => ({
            ...prev,
            [cacheKeyStr]: res.error || 'Gagal memuat status target santri.',
          }));
        } else {
          setMaterialTargetsCache((prev) => ({
            ...prev,
            [cacheKeyStr]: res.data!,
          }));
        }
      } catch (err: any) {
        setTargetErrors((prev) => ({
          ...prev,
          [cacheKeyStr]: err?.message || 'Gagal memuat status target santri.',
        }));
      } finally {
        setLoadingTargetKeys((prev) => ({ ...prev, [cacheKeyStr]: false }));
      }
    },
    [
      isPersonal,
      selectedClassFilter,
      materialTargetsCache,
      loadingTargetKeys,
      scheduleId,
    ]
  );

  const handleOpenMaterialSheet = (material: any) => {
    if (!material?.id || isPersonal) return;
    setActiveSheet({
      type: 'material',
      materialId: material.id,
      materialTitle: material.title || 'Materi Tanpa Judul',
      generationName: material.targetGeneration?.name || null,
    });
    ensureMaterialTargetsLoaded(material.id);
  };

  const handleOpenItemSheet = (material: any, item: any) => {
    if (!material?.id || !item?.id || isPersonal) return;
    setActiveSheet({
      type: 'item',
      materialId: material.id,
      materialTitle: material.title || 'Materi Tanpa Judul',
      checklistItemId: item.id,
      itemTitle: item.itemTitle,
    });
    ensureMaterialTargetsLoaded(material.id);
  };

  const accordion = useStickyAccordion({
    defaultExpandedId: null,
    recheckKey: displayedMaterials.length,
  });
  const { setExpandedId: setExpandedMaterialId } = accordion;

  useEffect(() => {
    setExpandedMaterialId(null);
  }, [
    isPersonal,
    isStudentMode,
    studentGenerationId,
    myGenerationMaterials.length,
    studentMaterialTab,
    selectedCombinedGenFilter,
    selectedClassFilter,
    selectedChildId,
    materialScopeFilter,
    setExpandedMaterialId,
  ]);

  const expandedEntry = useMemo(() => {
    if (!accordion.expandedId) return null;
    for (let idx = 0; idx < displayedMaterials.length; idx++) {
      const sm = displayedMaterials[idx];
      const materialId = sm.material?.id || sm.id || `mat-${idx}`;
      if (materialId === accordion.expandedId) {
        return { sm, materialId };
      }
    }
    return null;
  }, [accordion.expandedId, displayedMaterials]);

  const expandedPortalMeta = useMemo(() => {
    if (!expandedEntry) return null;
    const { sm, materialId } = expandedEntry;
    const checklistItems = sm.material?.checklistItems || [];
    const matProgress = activeMaterialsProgress[materialId];
    const personalMat = activePersonalStudent?.materialsProgress?.[materialId];
    const ringPercent = isPersonal
      ? personalMat?.percentage
      : matProgress?.totalStudents > 0
        ? matProgress?.percentage
        : undefined;

    let statusText: string | null = null;
    if (isPersonal && personalMat) {
      statusText = personalMat.isCompleted
        ? '✓ Tuntas'
        : personalMat.completedItems > 0
          ? `${personalMat.completedItems}/${personalMat.totalItems} Capaian`
          : 'Belum Tuntas';
    } else if (!isPersonal && matProgress && matProgress.totalStudents > 0) {
      statusText = `${matProgress.completedStudents}/${matProgress.totalStudents} Tuntas`;
    }

    return {
      title: sm.material?.title || 'Materi Tanpa Judul',
      subtitle: statusText
        ? `${checklistItems.length} Target · ${statusText}`
        : `${checklistItems.length} Target`,
      progressPercent: ringPercent,
    };
  }, [expandedEntry, activeMaterialsProgress, activePersonalStudent, isPersonal]);

  const isFilteredByClassOrTab =
    (Boolean(selectedClassMeta) ||
      (hasStudentDualTabs &&
        (studentMaterialTab === 'MY_GEN' || selectedCombinedGenFilter !== 'ALL'))) &&
    visibleMaterials.length !== scheduleMaterials.length;

  const activeSheetCacheKey = activeSheet
    ? `${activeSheet.materialId}::${selectedClassFilter}`
    : null;
  const activeSheetData = activeSheetCacheKey
    ? materialTargetsCache[activeSheetCacheKey] || null
    : null;
  const activeSheetLoading = activeSheetCacheKey
    ? Boolean(loadingTargetKeys[activeSheetCacheKey])
    : false;
  const activeSheetError = activeSheetCacheKey
    ? targetErrors[activeSheetCacheKey] || null
    : null;
  const showClassTagInModal =
    selectedClassFilter === 'ALL' &&
    (progressData?.classesBreakdown?.length || 0) > 1;

  return (
    <section className="rounded-3xl bg-white/95 border border-slate-200/80 shadow-[0_10px_28px_-8px_rgba(15,23,42,0.08)] overflow-hidden">
      {/* Header & Filter Bar (Kompak, Sejajar, Minimalis) */}
      <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className={`w-4 h-4 shrink-0 ${accent.iconText}`} />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              Materi Pengajian
            </h2>
            <span
              className={`text-xs font-semibold border px-2 py-0.5 rounded-full tabular-nums shrink-0 ${accent.softBadge}`}
            >
              {isFilteredByClassOrTab
                ? `${visibleMaterials.length}/${scheduleMaterials.length}`
                : visibleMaterials.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {priorityMaterialsCount > 0 && visibleMaterials.length > 0 && (
              <div
                role="group"
                aria-label="Filter materi prioritas"
                className="inline-flex items-center p-0.5 rounded-xl bg-slate-100/90 border border-slate-200/75"
              >
                <button
                  type="button"
                  onClick={() => setMaterialScopeFilter('ALL')}
                  className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    materialScopeFilter === 'ALL'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua
                </button>
                <button
                  type="button"
                  onClick={() => setMaterialScopeFilter('PRIORITY')}
                  className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1 cursor-pointer ${
                    materialScopeFilter === 'PRIORITY'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-indigo-700 hover:text-indigo-900'
                  }`}
                >
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>Prioritas ({priorityMaterialsCount})</span>
                </button>
              </div>
            )}

            {canOpenModuleView && scheduleMaterials.length > 0 && (
              <Link
                href={`/jadwal/${scheduleId}/modul`}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all active:scale-95 shrink-0 ${accent.outlinePill}`}
                title="Buka tampilan layar penuh modul ajar prioritas sesi ini"
              >
                <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                <span>Modul Ajar</span>
              </Link>
            )}
          </div>
        </div>

        {/* Sub-tab khusus Santri pada Sesi Gabungan */}
        {hasStudentDualTabs ? (
          <div className="space-y-2">
            <div
              role="tablist"
              aria-label="Filter materi santri sesuai jenjang atau gabungan"
              className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100/90 border border-slate-200/60"
            >
              <button
                type="button"
                role="tab"
                aria-selected={studentMaterialTab === 'MY_GEN'}
                onClick={() => setStudentMaterialTab('MY_GEN')}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  studentMaterialTab === 'MY_GEN'
                    ? accent.activeTab
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {studentGenerationName
                    ? `Jenjang ${studentGenerationName}`
                    : 'Sesuai Jenjang'}{' '}
                  ({myGenerationMaterials.length})
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={studentMaterialTab === 'COMBINED'}
                onClick={() => setStudentMaterialTab('COMBINED')}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  studentMaterialTab === 'COMBINED'
                    ? accent.activeTab
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Jenjang Tergabung ({scheduleMaterials.length})
                </span>
              </button>
            </div>

            {studentMaterialTab === 'COMBINED' && uniqueMaterialGenerations.length > 1 && (
              <div className="relative">
                <div className="flex items-center gap-1.5 pr-8 overflow-x-auto tab-scrollbar pb-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedCombinedGenFilter('ALL')}
                    className={`min-h-[32px] shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                      selectedCombinedGenFilter === 'ALL'
                        ? `${accent.activeTab} border-transparent`
                        : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50'
                    }`}
                  >
                    <span className="whitespace-nowrap">
                      Semua Jenjang ({scheduleMaterials.length})
                    </span>
                  </button>
                  {uniqueMaterialGenerations.map((gen) => (
                    <button
                      key={gen.id}
                      type="button"
                      onClick={() => setSelectedCombinedGenFilter(gen.id)}
                      className={`min-h-[32px] shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                        selectedCombinedGenFilter === gen.id
                          ? `${accent.activeTab} border-transparent`
                          : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50'
                      }`}
                    >
                      <span className="whitespace-nowrap">
                        {gen.name} ({gen.count})
                      </span>
                    </button>
                  ))}
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-white/95 via-white/75 to-transparent"
                />
              </div>
            )}
          </div>
        ) : isPersonal &&
          progressData?.studentsPersonal &&
          progressData.studentsPersonal.length > 1 ? (
          <div className="relative">
            <div className="flex items-center gap-1.5 p-1 pr-7 bg-slate-100/90 rounded-2xl overflow-x-auto tab-scrollbar border border-slate-200/60">
              <span className="text-xs font-semibold text-slate-500 px-2.5 shrink-0 flex items-center gap-1">
                <Users className={`w-3.5 h-3.5 ${accent.iconText}`} />
                <span>Ananda:</span>
              </span>
              {progressData.studentsPersonal.map((st) => (
                <button
                  key={st.studentId}
                  type="button"
                  onClick={() => onSelectChild(st.studentId)}
                  className={`min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 flex items-center gap-1.5 cursor-pointer ${
                    selectedChildId === st.studentId
                      ? accent.activeTab
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                  }`}
                >
                  <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                  <span>{st.studentName}</span>
                </button>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-0.5 top-0.5 bottom-0.5 w-7 rounded-r-2xl bg-gradient-to-l from-slate-100 via-slate-100/80 to-transparent"
            />
          </div>
        ) : !isPersonal &&
          progressData?.classesBreakdown &&
          progressData.classesBreakdown.length > 1 ? (
          <div className="relative">
            <div className="flex items-center gap-1.5 pr-8 overflow-x-auto tab-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => onSelectClassFilter('ALL')}
                className={`min-h-[32px] shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                  selectedClassFilter === 'ALL'
                    ? `${accent.activeTab} border-transparent`
                    : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50'
                }`}
              >
                <span className="whitespace-nowrap">
                  Semua Kelas ({progressData.combined?.totalStudents || 0})
                </span>
              </button>
              {progressData.classesBreakdown.map((cls) => (
                <button
                  key={cls.classId}
                  type="button"
                  onClick={() => onSelectClassFilter(cls.classId)}
                  className={`min-h-[32px] shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                    selectedClassFilter === cls.classId
                      ? `${accent.activeTab} border-transparent`
                      : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50'
                  }`}
                >
                  <span className="whitespace-nowrap">
                    {cls.className} ({cls.totalStudents})
                  </span>
                </button>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-white/95 via-white/75 to-transparent"
            />
          </div>
        ) : null}
      </div>

      {/* Daftar Kartu Materi Ramping & Modern (Mengadopsi Pola Jurnal Presensi) */}
      {displayedMaterials.length > 0 ? (
        <div className="p-3 sm:p-4 space-y-2.5 bg-slate-50/40">
          {displayedMaterials.map((sm: any, idx: number) => {
            const materialId = sm.material?.id || sm.id || `mat-${idx}`;
            const isExpanded = accordion.isExpanded(materialId);
            const rawChecklistItems = sm.material?.checklistItems || [];
            const plannedItemsCount = rawChecklistItems.filter((item: any) =>
              plannedSet.has(item.id)
            ).length;
            const hasPlannedItems = plannedItemsCount > 0;
            const checklistItems = hasPlannedItems
              ? [...rawChecklistItems].sort((a: any, b: any) => {
                  const aP = plannedSet.has(a.id) ? 1 : 0;
                  const bP = plannedSet.has(b.id) ? 1 : 0;
                  if (aP !== bP) return bP - aP;
                  return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
                })
              : rawChecklistItems;

            const matProgress = activeMaterialsProgress[materialId];
            const personalMat = activePersonalStudent?.materialsProgress?.[materialId];

            const progressPercent = isPersonal
              ? personalMat?.percentage ?? 0
              : matProgress?.percentage ?? 0;
            const isAllCompleted = isPersonal
              ? Boolean(personalMat?.isCompleted)
              : Boolean(
                  matProgress &&
                    matProgress.totalStudents > 0 &&
                    matProgress.completedStudents >= matProgress.totalStudents
                );

            const canShowMaterialStudentSheetBtn =
              !isPersonal &&
              checklistItems.length > 0 &&
              (matProgress?.totalStudents ?? 0) > 0;

            return (
              <div
                key={materialId}
                ref={accordion.getCardRef(materialId)}
                className={`rounded-2xl border shadow-2xs transition-colors bg-white ${
                  isExpanded
                    ? accent.accordionActive
                    : hasPlannedItems
                      ? 'border-indigo-200/90 hover:border-indigo-300'
                      : 'border-slate-200/85 hover:border-slate-300/80'
                }`}
              >
                {/* Header Kartu Materi Ramping (1-Baris Progres + Ikon Users + Tutup/Expand) */}
                <div
                  className={`p-3 sm:p-3.5 rounded-t-2xl ${
                    isExpanded
                      ? 'border-b border-slate-100 bg-white'
                      : 'rounded-b-2xl hover:bg-slate-50/50'
                  } flex items-center justify-between gap-2.5 transition-colors`}
                >
                  <button
                    type="button"
                    onClick={() => accordion.toggle(materialId)}
                    aria-expanded={isExpanded}
                    className="min-w-0 flex-1 text-left cursor-pointer select-none space-y-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded-lg"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {hasPlannedItems && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-1.5 py-0.5 rounded-md shrink-0">
                          Prioritas ({plannedItemsCount})
                        </span>
                      )}
                      {sm.material?.isMandatoryForTarget && (
                        <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.5 rounded-md shrink-0">
                          Wajib
                        </span>
                      )}
                      <h3 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug break-words">
                        {sm.material?.title || 'Materi Tanpa Judul'}
                      </h3>
                    </div>

                    {/* Baris Ringkas Jenjang + Progress Tipis */}
                    <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap tabular-nums">
                      <span className="font-semibold text-blue-800">
                        {sm.material?.targetGeneration?.name || 'Umum'}
                      </span>

                      {!sm.isMonthlyTarget && (
                        <>
                          <span className="text-slate-300">•</span>
                          <span className="text-slate-600 font-medium">Tambahan</span>
                        </>
                      )}

                      {isPersonal ? (
                        personalMat ? (
                          <>
                            <span className="text-slate-300">•</span>
                            <div className="flex-1 min-w-[56px] max-w-[100px] h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  isAllCompleted ? 'bg-emerald-500' : 'bg-teal-500'
                                }`}
                                style={{ width: `${progressPercent}%` }}
                              />
                            </div>
                            <span
                              className={`font-bold ${
                                isAllCompleted
                                  ? 'text-emerald-700'
                                  : personalMat.completedItems > 0
                                    ? 'text-amber-700'
                                    : 'text-slate-600'
                              }`}
                            >
                              {isAllCompleted
                                ? 'Tuntas'
                                : `${personalMat.completedItems}/${personalMat.totalItems}`}
                            </span>
                            {personalMat.completedItems > 0 &&
                              personalMat.averageScore > 0 && (
                                <span className="text-amber-700 font-semibold">
                                  · ★ {personalMat.averageScore}
                                </span>
                              )}
                          </>
                        ) : (
                          <>
                            <span className="text-slate-300">•</span>
                            <span>{checklistItems.length} Target</span>
                          </>
                        )
                      ) : matProgress && matProgress.totalStudents > 0 ? (
                        <>
                          <span className="text-slate-300">•</span>
                          <div className="flex-1 min-w-[56px] max-w-[100px] h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                isAllCompleted ? 'bg-emerald-500' : 'bg-teal-500'
                              }`}
                              style={{ width: `${progressPercent}%` }}
                            />
                          </div>
                          <span
                            className={`font-bold ${
                              isAllCompleted ? 'text-emerald-700' : 'text-slate-700'
                            }`}
                          >
                            {matProgress.completedStudents}/{matProgress.totalStudents}
                          </span>
                          {matProgress.completedStudents > 0 &&
                            matProgress.averageScore > 0 && (
                              <span className="text-slate-500 font-medium">
                                · ★ {matProgress.averageScore}
                              </span>
                            )}
                        </>
                      ) : (
                        <>
                          <span className="text-slate-300">•</span>
                          <span>{checklistItems.length} Capaian</span>
                        </>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {canShowMaterialStudentSheetBtn && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenMaterialSheet(sm.material);
                        }}
                        aria-label={`Lihat daftar santri target materi ${sm.material?.title}`}
                        title="Lihat status santri target materi ini"
                        className={`w-8 h-8 rounded-full border transition-all inline-flex items-center justify-center cursor-pointer active:scale-95 ${
                          activeSheet?.type === 'material' &&
                          activeSheet.materialId === materialId
                            ? `${accent.activeTab} border-transparent`
                            : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200/90'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => accordion.toggle(materialId)}
                      aria-label={
                        isExpanded
                          ? `Tutup ${sm.material?.title || 'materi'}`
                          : `Buka ${sm.material?.title || 'materi'}`
                      }
                      className={`h-8 rounded-full inline-flex items-center justify-center gap-1 transition-all cursor-pointer active:scale-95 ${
                        isExpanded
                          ? `px-2.5 border text-xs font-bold ${accent.softBadge}`
                          : 'w-8 bg-slate-100/90 text-slate-600 hover:bg-slate-200 border border-slate-200/60'
                      }`}
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-200 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                      {isExpanded && <span className="hidden sm:inline">Tutup</span>}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div
                    ref={accordion.headerSentinelRef}
                    className="!mt-0 h-0 w-full pointer-events-none"
                  />
                )}

                {/* Isi Accordion Materi (Clean & Ringkas) */}
                {isExpanded && (
                  <div className="p-3 sm:p-3.5 space-y-2.5 animate-in fade-in-50 duration-150">
                    {(sm.material?.description || sm.material?.fileUrl || sm.notes) && (
                      <div className="space-y-2">
                        {sm.material?.description && (
                          <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                            {sm.material.description}
                          </p>
                        )}

                        {sm.notes && (
                          <div className="p-2.5 rounded-xl bg-amber-50/90 border border-amber-200/80 text-xs text-amber-900 flex items-start gap-2">
                            <FileText className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            <div className="space-y-0.5 min-w-0">
                              <span className="font-bold text-amber-950">Catatan Sesi: </span>
                              <span className="leading-relaxed whitespace-pre-line">{sm.notes}</span>
                            </div>
                          </div>
                        )}

                        {sm.material?.fileUrl && (
                          <div>
                            <a
                              href={sm.material.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${accent.outlinePill}`}
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Buka E-Kitab / Dokumen</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Daftar Sub-Capaian */}
                    {checklistItems.length > 0 ? (
                      <div className="space-y-2">
                        {checklistItems.map((item: any, cIdx: number) => {
                          const isDaerah = item.completionTierLevel === 'DAERAH_ONLY';
                          const isDesa = item.completionTierLevel === 'DESA_AND_ABOVE';
                          const itemProg = matProgress?.checklistItemsProgress?.[item.id];
                          const personalItemProg = personalMat?.checklistItems?.[item.id];
                          const isItemPriority = plannedSet.has(item.id);
                          const canShowItemSheetBtn =
                            !isPersonal && itemProg && itemProg.totalStudents > 0;

                          return (
                            <div
                              key={item.id || `chk-${cIdx}`}
                              className={`p-2.5 sm:p-3 rounded-xl border transition-colors space-y-1.5 ${
                                isItemPriority
                                  ? 'border-indigo-200/85 bg-indigo-50/20'
                                  : 'border-slate-200/80 bg-slate-50/40'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2.5">
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                                      {cIdx + 1}. {item.itemTitle}
                                    </span>
                                    {isItemPriority && (
                                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold shrink-0">
                                        Prioritas
                                      </span>
                                    )}
                                    {(isDaerah || isDesa) && (
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium shrink-0">
                                        {isDaerah ? 'Daerah' : 'Desa+'}
                                      </span>
                                    )}
                                    {item.pointsWeight > 0 && (
                                      <span className="text-[11px] font-semibold text-amber-700 shrink-0 tabular-nums">
                                        +{item.pointsWeight}p
                                      </span>
                                    )}
                                  </div>

                                  {item.description && (
                                    <p className="text-xs text-slate-500 leading-relaxed whitespace-pre-line">
                                      {item.description}
                                    </p>
                                  )}

                                  {isPersonal ? (
                                    <div className="pt-0.5 space-y-1.5">
                                      <div className="flex items-center gap-2 flex-wrap text-xs">
                                        {personalItemProg?.isCompleted ? (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-semibold">
                                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                            <span>Tuntas</span>
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[11px] font-medium">
                                            <Clock className="w-3 h-3 text-slate-400" />
                                            <span>Belum Selesai</span>
                                          </span>
                                        )}

                                        {personalItemProg?.isCompleted &&
                                          personalItemProg?.score !== null &&
                                          personalItemProg?.score !== undefined &&
                                          personalItemProg.score > 0 && (
                                            <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 tabular-nums">
                                              Nilai: {personalItemProg.score}/100
                                            </span>
                                          )}
                                      </div>

                                      {personalItemProg?.teacherFeedback && (
                                        <div className="p-2 rounded-lg bg-teal-50/75 border border-teal-200/60 text-xs text-teal-900 flex items-start gap-1.5">
                                          <MessageSquare className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
                                          <p className="leading-relaxed italic">
                                            &ldquo;{personalItemProg.teacherFeedback}&rdquo;
                                          </p>
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    itemProg &&
                                    itemProg.totalStudents > 0 && (
                                      <div className="flex items-center gap-2 pt-0.5 text-xs text-slate-500 flex-wrap tabular-nums">
                                        <div className="w-20 sm:w-24 h-1.5 rounded-full bg-slate-200/80 overflow-hidden shrink-0">
                                          <div
                                            className={`h-full rounded-full transition-all duration-300 ${
                                              itemProg.percentage >= 80
                                                ? 'bg-emerald-500'
                                                : itemProg.percentage >= 60
                                                  ? 'bg-amber-500'
                                                  : 'bg-teal-500'
                                            }`}
                                            style={{ width: `${itemProg.percentage}%` }}
                                          />
                                        </div>
                                        <span className="font-semibold text-slate-700">
                                          {itemProg.completedCount}/{itemProg.totalStudents} Tuntas
                                        </span>
                                        <span
                                          className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                                            itemProg.percentage >= 80
                                              ? 'bg-emerald-50 text-emerald-700'
                                              : itemProg.percentage >= 60
                                                ? 'bg-amber-50 text-amber-700'
                                                : 'bg-slate-100 text-slate-600'
                                          }`}
                                        >
                                          {itemProg.percentage}%
                                        </span>
                                        {itemProg.completedCount > 0 &&
                                          itemProg.averageScore > 0 && (
                                            <span className="text-amber-700 font-semibold">
                                              · ★ {itemProg.averageScore}
                                            </span>
                                          )}
                                      </div>
                                    )
                                  )}
                                </div>

                                {canShowItemSheetBtn && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenItemSheet(sm.material, item);
                                    }}
                                    aria-label={`Lihat status santri pada capaian ${item.itemTitle}`}
                                    title="Lihat daftar santri target capaian ini"
                                    className={`w-8 h-8 rounded-full border transition-all inline-flex items-center justify-center shrink-0 cursor-pointer active:scale-95 ${
                                      activeSheet?.type === 'item' &&
                                      activeSheet.checklistItemId === item.id
                                        ? `${accent.activeTab} border-transparent`
                                        : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200/90'
                                    }`}
                                  >
                                    <User className="w-3.5 h-3.5 shrink-0" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-2 text-xs text-slate-500 flex items-center gap-2">
                        <Target className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>
                          Belum ada butir capaian spesifik pada materi ini (kajian umum/tematik).
                        </span>
                      </div>
                    )}

                    <div
                      ref={accordion.footerSentinelRef}
                      className="!mt-0 h-0 w-full pointer-events-none"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : hasStudentDualTabs && studentMaterialTab === 'MY_GEN' ? (
        <div className="p-6 text-center text-xs text-slate-500 flex flex-col items-center justify-center gap-2.5">
          <GraduationCap className="w-7 h-7 text-slate-300" />
          <span className="font-semibold text-slate-700">
            {studentGenerationName
              ? `Tidak ada materi khusus jenjang ${studentGenerationName} pada sesi gabungan ini.`
              : 'Akun ini belum terhubung ke jenjang santri di kelas gabungan sesi ini.'}
          </span>
          <button
            type="button"
            onClick={() => setStudentMaterialTab('COMBINED')}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${accent.outlinePill}`}
          >
            Lihat Materi Jenjang Tergabung ({scheduleMaterials.length})
          </button>
        </div>
      ) : scheduleMaterials.length > 0 && selectedClassMeta ? (
        <div className="p-6 text-center text-xs text-slate-500 flex flex-col items-center justify-center gap-2.5">
          <BookOpen className="w-7 h-7 text-slate-300" />
          <span className="font-semibold text-slate-700">
            Tidak ada materi khusus untuk jenjang kelas {selectedClassMeta.className}.
          </span>
          <button
            type="button"
            onClick={() => onSelectClassFilter('ALL')}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${accent.outlinePill}`}
          >
            Tampilkan Semua Materi
          </button>
        </div>
      ) : (
        <div className="p-6 text-center text-xs text-slate-500 flex flex-col items-center justify-center gap-2.5">
          <BookOpen className="w-7 h-7 text-slate-300" />
          <span className="font-semibold text-slate-700">
            Belum ada materi kurikulum aktif untuk peserta sesi ini.
          </span>
          {canManage && (
            <button
              type="button"
              onClick={onOpenEditModal}
              className={`font-bold hover:underline cursor-pointer ${accent.iconText}`}
            >
              + Edit Jadwal untuk Memilih Materi
            </button>
          )}
        </div>
      )}

      <StickyAccordionPortal
        containerVariant="medium"
        accent={accent.stickyAccent}
        isExpanded={Boolean(expandedEntry)}
        isStickyHeaderVisible={accordion.isStickyHeaderVisible}
        isInputFocused={accordion.isInputFocused}
        title={expandedPortalMeta?.title ?? ''}
        subtitle={expandedPortalMeta?.subtitle}
        progressPercent={expandedPortalMeta?.progressPercent}
        headerActions={
          expandedEntry &&
          !isPersonal &&
          (expandedEntry.sm.material?.checklistItems?.length ?? 0) > 0 &&
          (activeMaterialsProgress[expandedEntry.materialId]?.totalStudents ?? 0) > 0 ? (
            <button
              type="button"
              onClick={() => handleOpenMaterialSheet(expandedEntry.sm.material)}
              aria-label={`Lihat daftar santri target materi ${expandedEntry.sm.material?.title || ''}`}
              title="Lihat status santri target materi ini"
              className="min-h-[44px] sm:min-h-[38px] px-2.5 rounded-full border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer active:scale-95"
            >
              <Users className={`w-3.5 h-3.5 shrink-0 ${accent.iconText}`} />
              <span className="hidden sm:inline">Santri</span>
            </button>
          ) : null
        }
        pillLabel="Tutup Materi"
        headerCloseLabel="Tutup"
        closeAriaLabel={
          expandedPortalMeta ? `Tutup materi ${expandedPortalMeta.title}` : 'Tutup materi'
        }
        onClose={accordion.closeAndScroll}
      />

      {!isPersonal && (
        <StudentTargetsSheetModal
          activeSheet={activeSheet}
          data={activeSheetData}
          isLoading={activeSheetLoading}
          error={activeSheetError}
          showClassTag={showClassTagInModal}
          onRetry={() => {
            if (activeSheet) {
              ensureMaterialTargetsLoaded(activeSheet.materialId, true);
            }
          }}
          onClose={() => setActiveSheet(null)}
        />
      )}
    </section>
  );
}
