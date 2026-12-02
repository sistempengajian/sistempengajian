'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
import CircularProgressBar from '@/components/kurikulum/CircularProgressBar';
import { StickyAccordionPortal } from '@/components/ui/StickyAccordionPortal';
import { useStickyAccordion } from '@/hooks/useStickyAccordion';
import type {
  DetailAccentTokens,
  ScheduleProgressData,
  StudentPersonalData,
} from './scheduleDetailTypes';

interface ScheduleMaterialsSectionProps {
  scheduleMaterials: any[];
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
  scheduleMaterials = [],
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

  // Sinkronkan sub-tab & filter lokal setiap kali role/santri aktif berubah (mis. switch role tanpa remount)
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

  // Saring materi nyata sesuai tab jenjang Santri (mode gabungan) atau kelas terpilih (mode Pengajar/PJ)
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

  const accordion = useStickyAccordion({
    defaultExpandedId: null,
    recheckKey: visibleMaterials.length,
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
    setExpandedMaterialId,
  ]);

  const expandedEntry = useMemo(() => {
    if (!accordion.expandedId) return null;
    for (let idx = 0; idx < visibleMaterials.length; idx++) {
      const sm = visibleMaterials[idx];
      const materialId = sm.material?.id || sm.id || `mat-${idx}`;
      if (materialId === accordion.expandedId) {
        return { sm, materialId };
      }
    }
    return null;
  }, [accordion.expandedId, visibleMaterials]);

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
      statusText = `${matProgress.completedStudents}/${matProgress.totalStudents} Santri Tuntas`;
    }

    return {
      title: sm.material?.title || 'Materi Tanpa Judul',
      subtitle: statusText
        ? `${checklistItems.length} Target • ${statusText}`
        : `${checklistItems.length} Target`,
      progressPercent: ringPercent,
    };
  }, [expandedEntry, activeMaterialsProgress, activePersonalStudent, isPersonal]);

  const isFilteredByClassOrTab =
    (Boolean(selectedClassMeta) ||
      (hasStudentDualTabs &&
        (studentMaterialTab === 'MY_GEN' || selectedCombinedGenFilter !== 'ALL'))) &&
    visibleMaterials.length !== scheduleMaterials.length;

  return (
    <section className="rounded-3xl bg-white/90 backdrop-blur-md border border-white/90 shadow-[0_10px_28px_-8px_rgba(15,23,42,0.08)] overflow-hidden">
      {/* Header & Filter Bar */}
      <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
        <div className="flex items-center justify-between gap-2">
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
        </div>

        {/* Sub-tab khusus Santri pada Sesi Gabungan: Materi Sesuai Jenjang vs Jenjang Tergabung */}
        {hasStudentDualTabs ? (
          <div className="space-y-2.5">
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
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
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
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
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
                    className={`min-h-[34px] shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                      selectedCombinedGenFilter === 'ALL'
                        ? `${accent.activeTab} border-transparent`
                        : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span className="whitespace-nowrap">
                      Semua Jenjang ({scheduleMaterials.length})
                    </span>
                  </button>
                  {uniqueMaterialGenerations.map((gen) => (
                    <button
                      key={gen.id}
                      type="button"
                      onClick={() => setSelectedCombinedGenFilter(gen.id)}
                      className={`min-h-[34px] shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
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
                  className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 flex items-center gap-1.5 cursor-pointer ${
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
                className={`min-h-[36px] shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                  selectedClassFilter === 'ALL'
                    ? `${accent.activeTab} border-transparent`
                    : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="whitespace-nowrap">
                  Semua Kelas ({progressData.combined?.totalStudents || 0})
                </span>
              </button>
              {progressData.classesBreakdown.map((cls) => (
                <button
                  key={cls.classId}
                  type="button"
                  onClick={() => onSelectClassFilter(cls.classId)}
                  className={`min-h-[36px] shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                    selectedClassFilter === cls.classId
                      ? `${accent.activeTab} border-transparent`
                      : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50'
                  }`}
                >
                  <GraduationCap className="w-3.5 h-3.5 shrink-0" />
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

      {/* Flat Hairline Accordion List */}
      {visibleMaterials.length > 0 ? (
        <div className="divide-y divide-slate-100">
          {visibleMaterials.map((sm: any, idx: number) => {
            const materialId = sm.material?.id || sm.id || `mat-${idx}`;
            const isExpanded = accordion.isExpanded(materialId);
            const checklistItems = sm.material?.checklistItems || [];
            const matProgress = activeMaterialsProgress[materialId];
            const personalMat = activePersonalStudent?.materialsProgress?.[materialId];
            const ringPercent = isPersonal
              ? personalMat?.percentage
              : matProgress?.totalStudents > 0
                ? matProgress?.percentage
                : undefined;

            return (
              <div
                key={materialId}
                ref={accordion.getCardRef(materialId)}
                className={`transition-colors ${
                  isExpanded ? 'bg-slate-50/45' : 'hover:bg-slate-50/60'
                }`}
              >
                {/* Header Accordion */}
                <button
                  type="button"
                  onClick={() => accordion.toggle(materialId)}
                  aria-expanded={isExpanded}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer select-none"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {ringPercent !== undefined ? (
                      <div className="shrink-0">
                        <CircularProgressBar
                          value={ringPercent}
                          size={42}
                          strokeWidth={3.5}
                          showPercent={true}
                        />
                      </div>
                    ) : (
                      <div
                        className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${accent.softBadge}`}
                      >
                        <BookOpen className="w-4 h-4" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-bold text-xs sm:text-sm text-slate-900 leading-snug truncate">
                          {sm.material?.title || 'Materi Tanpa Judul'}
                        </h3>
                        {sm.material?.targetGeneration?.name && (
                          <span className="text-xs font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md shrink-0">
                            {sm.material.targetGeneration.name}
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-medium text-slate-600">
                          {sm.isMonthlyTarget
                            ? 'Target Bulanan'
                            : sm.slotIndex === 0
                              ? 'Materi Tambahan'
                              : `Slot #${sm.slotIndex + 1}`}
                        </span>
                        <span>·</span>
                        <span>{checklistItems.length} Target</span>

                        {isPersonal ? (
                          personalMat && (
                            <>
                              <span>·</span>
                              <span
                                className={`font-semibold ${
                                  personalMat.isCompleted
                                    ? 'text-emerald-700'
                                    : personalMat.completedItems > 0
                                      ? 'text-amber-700'
                                      : 'text-slate-500'
                                }`}
                              >
                                {personalMat.isCompleted
                                  ? '✓ Tuntas'
                                  : personalMat.completedItems > 0
                                    ? `${personalMat.completedItems}/${personalMat.totalItems} Capaian`
                                    : 'Belum Tuntas'}
                              </span>
                              {personalMat.completedItems > 0 &&
                                personalMat.averageScore > 0 && (
                                  <span className="font-semibold text-amber-700">
                                    ★ {personalMat.averageScore}
                                  </span>
                                )}
                            </>
                          )
                        ) : (
                          matProgress &&
                          matProgress.totalStudents > 0 && (
                            <>
                              <span>·</span>
                              <span className="font-semibold text-slate-700 tabular-nums">
                                {matProgress.completedStudents}/{matProgress.totalStudents}{' '}
                                Santri Tuntas
                              </span>
                              {matProgress.completedStudents > 0 &&
                                matProgress.averageScore > 0 && (
                                  <span className="font-semibold text-amber-600">
                                    ★ {matProgress.averageScore}
                                  </span>
                                )}
                            </>
                          )
                        )}
                      </div>
                    </div>
                  </div>

                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                      isExpanded ? `rotate-180 ${accent.iconText}` : 'text-slate-400'
                    }`}
                  />
                </button>

                {/* Body Accordion (Clean hairline divide-y) */}
                {isExpanded && (
                  <div
                    ref={accordion.headerSentinelRef}
                    className="!mt-0 h-0 w-full pointer-events-none"
                  />
                )}
                {isExpanded && (
                  <div className="px-4 sm:px-5 pb-4 pt-1 space-y-3 animate-in fade-in-50 duration-150">
                    {(sm.material?.description || sm.material?.fileUrl || sm.notes) && (
                      <div className="space-y-2 pt-1">
                        {sm.material?.description && (
                          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                            {sm.material.description}
                          </p>
                        )}

                        {sm.notes && (
                          <div className="p-3 rounded-2xl bg-amber-50/90 border border-amber-200/80 text-xs text-amber-900 flex items-start gap-2">
                            <FileText className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <span className="font-bold text-amber-950">
                                Catatan Khusus Materi:
                              </span>
                              <p className="leading-relaxed whitespace-pre-line">{sm.notes}</p>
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
                              <span>Buka E-Kitab / Dokumen Materi</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Daftar Target Capaian (Clean divide-y tanpa card bersarang) */}
                    {checklistItems.length > 0 ? (
                      <div className="pl-3 border-l-2 border-slate-200/90">
                        <div className="rounded-2xl bg-white/90 border border-slate-200/75 divide-y divide-slate-100 overflow-hidden">
                          {checklistItems.map((item: any, cIdx: number) => {
                            const isDaerah = item.completionTierLevel === 'DAERAH_ONLY';
                            const isDesa =
                              item.completionTierLevel === 'DESA_AND_ABOVE';
                            const itemProg = matProgress?.checklistItemsProgress?.[item.id];
                            const personalItemProg =
                              personalMat?.checklistItems?.[item.id];

                            return (
                              <div
                                key={item.id || `chk-${cIdx}`}
                                className="px-3.5 py-3 space-y-2"
                              >
                                <div className="flex items-start justify-between gap-2.5">
                                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                    <span
                                      className={`w-6 h-6 rounded-lg border text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${accent.softBadge}`}
                                    >
                                      {cIdx + 1}
                                    </span>
                                    <div className="min-w-0 flex-1 space-y-1">
                                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                                        <span className="text-xs sm:text-sm font-bold text-slate-800 leading-snug">
                                          {item.itemTitle}
                                        </span>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          {item.pointsWeight > 0 && (
                                            <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200/80 text-xs font-semibold">
                                              +{item.pointsWeight} Poin
                                            </span>
                                          )}
                                          {item.completionTierLevel && (
                                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-xs font-medium">
                                              {isDaerah
                                                ? 'Daerah'
                                                : isDesa
                                                  ? 'Desa+'
                                                  : 'Semua'}
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      {item.description && (
                                        <p className="text-xs text-slate-500 leading-relaxed whitespace-pre-line">
                                          {item.description}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {isPersonal ? (
                                  <div className="pl-8 space-y-1.5">
                                    <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                                      <div className="flex items-center gap-1.5">
                                        {personalItemProg?.isCompleted ? (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-xs font-semibold">
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                            <span>Tuntas</span>
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-xs font-medium">
                                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                                            <span>Belum Selesai</span>
                                          </span>
                                        )}
                                      </div>

                                      {personalItemProg?.isCompleted &&
                                        personalItemProg?.score !== null &&
                                        personalItemProg?.score !== undefined &&
                                        personalItemProg.score > 0 && (
                                          <span className="text-xs font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                                            Nilai: {personalItemProg.score}/100
                                          </span>
                                        )}
                                    </div>

                                    {personalItemProg?.teacherFeedback && (
                                      <div className="p-2.5 rounded-xl bg-teal-50/70 border border-teal-200/60 text-xs text-teal-950 flex items-start gap-2">
                                        <MessageSquare className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
                                        <p className="text-teal-900 leading-relaxed italic">
                                          &ldquo;{personalItemProg.teacherFeedback}&rdquo;
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  itemProg &&
                                  itemProg.totalStudents > 0 && (
                                    <div className="pl-8 space-y-1.5">
                                      <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                                        <span className="text-slate-600 font-medium tabular-nums">
                                          <strong className="text-slate-800 font-bold">
                                            {itemProg.completedCount}/{itemProg.totalStudents}
                                          </strong>{' '}
                                          Santri
                                        </span>
                                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                          {itemProg.completedCount > 0 &&
                                            itemProg.averageScore > 0 && (
                                              <span className="text-xs font-bold text-amber-700">
                                                ★ {itemProg.averageScore}
                                              </span>
                                            )}
                                          <span
                                            className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                                              itemProg.percentage >= 80
                                                ? 'bg-emerald-50 text-emerald-700'
                                                : itemProg.percentage >= 60
                                                  ? 'bg-amber-50 text-amber-700'
                                                  : 'bg-slate-100 text-slate-600'
                                            }`}
                                          >
                                            {itemProg.percentage}% Tuntas
                                          </span>
                                        </div>
                                      </div>
                                      <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                                        <div
                                          className={`h-full rounded-full transition-all duration-500 ${
                                            itemProg.percentage >= 80
                                              ? 'bg-emerald-500'
                                              : itemProg.percentage >= 60
                                                ? 'bg-amber-500'
                                                : 'bg-teal-500'
                                          }`}
                                          style={{ width: `${itemProg.percentage}%` }}
                                        />
                                      </div>
                                    </div>
                                  )
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="pl-3 border-l-2 border-slate-200/90 py-2 text-xs text-slate-500 flex items-center gap-2">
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
        isExpanded={Boolean(expandedEntry)}
        isStickyHeaderVisible={accordion.isStickyHeaderVisible}
        isInputFocused={accordion.isInputFocused}
        title={expandedPortalMeta?.title ?? ''}
        subtitle={expandedPortalMeta?.subtitle}
        progressPercent={expandedPortalMeta?.progressPercent}
        pillLabel="Tutup Materi"
        headerCloseLabel="Tutup"
        closeAriaLabel={
          expandedPortalMeta ? `Tutup materi ${expandedPortalMeta.title}` : 'Tutup materi'
        }
        onClose={accordion.closeAndScroll}
      />
    </section>
  );
}
