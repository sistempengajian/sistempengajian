'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  AnalyticsFilterOptions,
  AnalyticsPeriod,
  AnalyticsScopeType,
  ScopeFilterOption,
} from '@/app/(protected)/analisis/types';
import {
  Calendar,
  Layers,
  Users,
  Eye,
  EyeOff,
  Filter,
  Check,
  ChevronDown,
  Sparkles,
  Search,
  X,
  Building2,
  GraduationCap,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import CustomSelect from '@/components/ui/CustomSelect';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { FormalNameWithNickname } from '@/components/ui/FormalNameWithNickname';
import { matchesNameQuery } from '@/lib/student-name';

interface AnalyticsFilterBarProps {
  filterOptions: AnalyticsFilterOptions;
  currentScopeType: AnalyticsScopeType;
  currentScopeId?: string;
  currentPeriod: AnalyticsPeriod;
  selectedStudentIds: string[];
  selectedClassIds?: string[];
  isPrivacyMode: boolean;
  onScopeChange: (
    type: AnalyticsScopeType,
    id?: string,
    studentIds?: string[],
    classIds?: string[]
  ) => void;
  onPeriodChange: (period: AnalyticsPeriod) => void;
  onTogglePrivacyMode: () => void;
  onOpenPresentation?: () => void;
  onOpenExportModal?: () => void;
  isPending?: boolean;
  activeScopeName?: string;
  activePeriodLabel?: string;
}

const SCOPE_TYPE_LABELS: Record<AnalyticsScopeType, { label: string; icon: React.FC<{ className?: string }> }> = {
  HOMEROOM_ALL: { label: 'Kelas Binaan', icon: GraduationCap },
  CLASS: { label: 'Kelas', icon: GraduationCap },
  GENERATION: { label: 'Jenjang Generasi', icon: Layers },
  KELOMPOK: { label: 'Kelompok Pengajian', icon: Users },
  DESA: { label: 'Desa', icon: Building2 },
  DAERAH: { label: 'Daerah', icon: Building2 },
  CUSTOM: { label: 'Santri Terpilih', icon: Sparkles },
};

const PERIOD_OPTIONS: { id: AnalyticsPeriod; label: string }[] = [
  { id: 'THIS_MONTH', label: 'Bulan Ini' },
  { id: 'LAST_MONTH', label: 'Bulan Lalu' },
  { id: 'THIS_SEMESTER', label: 'Semester Ini' },
  { id: 'ALL', label: 'Semua Periode' },
];

export const AnalyticsFilterBar: React.FC<AnalyticsFilterBarProps> = ({
  filterOptions,
  currentScopeType,
  currentScopeId,
  currentPeriod,
  selectedStudentIds,
  selectedClassIds = [],
  isPrivacyMode,
  onScopeChange,
  onPeriodChange,
  onTogglePrivacyMode,
  isPending = false,
  activeScopeName,
  activePeriodLabel,
}) => {
  const toast = useToast();
  const [isCustomStudentModalOpen, setIsCustomStudentModalOpen] = useState(false);
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [isClassDropdownOpen, setIsClassDropdownOpen] = useState(false);
  const [classSearchQuery, setClassSearchQuery] = useState('');
  const [draftClassIds, setDraftClassIds] = useState<string[]>([]);
  const [customSearchQuery, setCustomSearchQuery] = useState('');
  const [tempSelectedStudentIds, setTempSelectedStudentIds] = useState<string[]>(selectedStudentIds);
  const [mounted, setMounted] = useState(false);
  const customModalRef = useRef<HTMLDivElement>(null);
  const filterSheetRef = useRef<HTMLDivElement>(null);
  const classDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isCustomStudentModalOpen || isFilterSheetOpen);
  useFocusTrap(isFilterSheetOpen && !isCustomStudentModalOpen, filterSheetRef, () => setIsFilterSheetOpen(false));
  useFocusTrap(isCustomStudentModalOpen, customModalRef, () => setIsCustomStudentModalOpen(false));

  // Daftar opsi kelas untuk mode multi-select (HOMEROOM_ALL vs CLASS)
  const classSelectionPool = React.useMemo(() => {
    if (currentScopeType === 'HOMEROOM_ALL') {
      return (filterOptions.homeroomClasses || []).map((c) => ({
        id: c.id,
        name: c.name,
        subtitle: `${c.generationName || 'Jenjang'} • ${c.organizationName || 'Kelompok'}`,
        count: c.studentCount,
        isHomeroom: true,
        isTeachingHistory: false,
      }));
    }
    return filterOptions.classes.map((c) => ({
      id: c.id,
      name: c.name,
      subtitle: c.subtitle || '',
      count: c.count || 0,
      isHomeroom: Boolean(c.isHomeroom),
      isTeachingHistory: Boolean(c.isTeachingHistory),
    }));
  }, [currentScopeType, filterOptions.homeroomClasses, filterOptions.classes]);

  const effectiveSelectedClassIds = React.useMemo(() => {
    if (currentScopeType !== 'HOMEROOM_ALL' && currentScopeType !== 'CLASS') return [];
    const validIds = new Set(classSelectionPool.map((c) => c.id));
    const filtered = selectedClassIds.filter((id) => validIds.has(id));
    if (filtered.length > 0) return filtered;
    if (currentScopeType === 'HOMEROOM_ALL') {
      return classSelectionPool.map((c) => c.id);
    }
    if (currentScopeId && validIds.has(currentScopeId)) {
      return [currentScopeId];
    }
    return classSelectionPool[0] ? [classSelectionPool[0].id] : [];
  }, [currentScopeType, currentScopeId, selectedClassIds, classSelectionPool]);

  useEffect(() => {
    if (!isClassDropdownOpen && !isFilterSheetOpen) {
      setDraftClassIds(effectiveSelectedClassIds);
    }
  }, [effectiveSelectedClassIds, isClassDropdownOpen, isFilterSheetOpen]);

  useEffect(() => {
    if (isClassDropdownOpen || isFilterSheetOpen) {
      setDraftClassIds(effectiveSelectedClassIds);
      setClassSearchQuery('');
    }
  }, [isClassDropdownOpen, isFilterSheetOpen, effectiveSelectedClassIds]);

  useEffect(() => {
    if (!isClassDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (classDropdownRef.current && !classDropdownRef.current.contains(e.target as Node)) {
        setIsClassDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsClassDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isClassDropdownOpen]);

  // Get active items according to selected scope type (for non-multi-class scopes)
  const getScopeItems = (): ScopeFilterOption[] => {
    switch (currentScopeType) {
      case 'GENERATION':
        return filterOptions.generations;
      case 'KELOMPOK':
        return filterOptions.kelompoks;
      case 'DESA':
        return filterOptions.desas;
      case 'DAERAH':
        return filterOptions.daerahs;
      default:
        return [];
    }
  };

  const currentItems = getScopeItems();
  const activeItem = currentItems.find((i) => i.id === currentScopeId) || currentItems[0];
  const resolvedUnitLabel =
    activeScopeName ||
    (currentScopeType === 'CUSTOM'
      ? `${selectedStudentIds.length} Santri Terpilih`
      : activeItem?.name || SCOPE_TYPE_LABELS[currentScopeType]?.label || 'Pilih Unit');
  const resolvedPeriodLabel =
    activePeriodLabel || PERIOD_OPTIONS.find((p) => p.id === currentPeriod)?.label || 'Periode';

  const hasHomeroomShortcuts = Boolean(filterOptions.homeroomClasses && filterOptions.homeroomClasses.length > 0);
  const isPureTeacherView =
    filterOptions.daerahs.length === 0 &&
    filterOptions.desas.length === 0 &&
    filterOptions.kelompoks.length === 0;
  const hasTeacherClassShortcuts = !hasHomeroomShortcuts && isPureTeacherView && filterOptions.classes.length > 1;
  const totalHomeroomStudents =
    filterOptions.homeroomClasses?.reduce((acc, c) => acc + c.studentCount, 0) || 0;
  const totalTeacherClassesStudents =
    filterOptions.classes.reduce((acc, c) => acc + (c.count || 0), 0);

  const selectedPoolItems = classSelectionPool.filter((c) => effectiveSelectedClassIds.includes(c.id));
  const selectedPoolStudentsCount = selectedPoolItems.reduce((acc, c) => acc + (c.count || 0), 0);
  const multiClassSummaryLabel =
    selectedPoolItems.length === 0
      ? 'Pilih Kelas...'
      : selectedPoolItems.length === 1
        ? `${selectedPoolItems[0].name} (${selectedPoolItems[0].count} Santri)`
        : selectedPoolItems.length === classSelectionPool.length && classSelectionPool.length > 1
          ? `Semua (${selectedPoolItems.length} Kelas • ${selectedPoolStudentsCount} Santri)`
          : `${selectedPoolItems.length} Kelas Terpilih • ${selectedPoolStudentsCount} Santri`;

  const handleToggleDraftClass = (classId: string) => {
    setDraftClassIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId]
    );
  };

  const handleApplyMultiClasses = (idsToApply: string[], closeSheet = false) => {
    const validIds = new Set(classSelectionPool.map((c) => c.id));
    const cleanIds = Array.from(new Set(idsToApply.filter((id) => validIds.has(id))));
    if (cleanIds.length === 0) {
      toast.warning('Pilih minimal 1 kelas untuk dianalisis.');
      return;
    }
    const targetType: AnalyticsScopeType =
      currentScopeType === 'HOMEROOM_ALL' ? 'HOMEROOM_ALL' : 'CLASS';
    const nextId =
      cleanIds.length === 1
        ? cleanIds[0]
        : targetType === 'HOMEROOM_ALL'
          ? 'homeroom_all'
          : 'class_multi';
    setIsClassDropdownOpen(false);
    if (closeSheet) setIsFilterSheetOpen(false);
    onScopeChange(targetType, nextId, undefined, cleanIds);
  };

  const handleScopeTypeSelect = (type: AnalyticsScopeType) => {
    setIsClassDropdownOpen(false);
    if (type === 'CUSTOM') {
      setTempSelectedStudentIds(selectedStudentIds);
      setIsFilterSheetOpen(false);
      setIsCustomStudentModalOpen(true);
      return;
    }

    if (type === 'HOMEROOM_ALL') {
      const allHomeroomIds = (filterOptions.homeroomClasses || []).map((c) => c.id);
      const nextId = allHomeroomIds.length === 1 ? allHomeroomIds[0] : 'homeroom_all';
      onScopeChange('HOMEROOM_ALL', nextId, undefined, allHomeroomIds);
      return;
    }

    if (type === 'CLASS') {
      // Untuk Pengajar (non-manager) maupun guru yang memiliki kelas binaan/riwayat mengajar, default pilih seluruh kelas ajarnya sekaligus jika >=2 (maks 12 kelas)
      const teacherOwnedClasses = filterOptions.classes.filter((c) => c.isHomeroom || c.isTeachingHistory);
      let defaultIds: string[] = [];
      if (isPureTeacherView && filterOptions.classes.length > 0) {
        defaultIds = filterOptions.classes.map((c) => c.id);
      } else if (teacherOwnedClasses.length > 0) {
        defaultIds = teacherOwnedClasses.map((c) => c.id);
      } else if (filterOptions.classes[0]) {
        defaultIds = [filterOptions.classes[0].id];
      }
      const nextId = defaultIds.length === 1 ? defaultIds[0] : 'class_multi';
      onScopeChange('CLASS', nextId, undefined, defaultIds);
      return;
    }

    let defaultId: string | undefined;
    if (type === 'GENERATION' && filterOptions.generations[0]) defaultId = filterOptions.generations[0].id;
    else if (type === 'KELOMPOK' && filterOptions.kelompoks[0]) defaultId = filterOptions.kelompoks[0].id;
    else if (type === 'DESA' && filterOptions.desas[0]) defaultId = filterOptions.desas[0].id;
    else if (type === 'DAERAH' && filterOptions.daerahs[0]) defaultId = filterOptions.daerahs[0].id;

    onScopeChange(type, defaultId);
  };

  const filteredClassPool = classSelectionPool.filter(
    (c) =>
      c.name.toLowerCase().includes(classSearchQuery.toLowerCase()) ||
      c.subtitle.toLowerCase().includes(classSearchQuery.toLowerCase())
  );

  const handleEntitySelect = (id: string) => {
    onScopeChange(currentScopeType, id);
  };

  const toggleStudentSelection = (studentId: string) => {
    setTempSelectedStudentIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const handleApplyCustomStudents = () => {
    if (tempSelectedStudentIds.length === 0) {
      toast.warning('Pilih setidaknya 1 santri untuk cohort komparasi.');
      return;
    }
    setIsCustomStudentModalOpen(false);
    onScopeChange('CUSTOM', undefined, tempSelectedStudentIds);
  };

  const filteredCustomStudents = filterOptions.availableStudents.filter(
    (s) =>
      matchesNameQuery(s, customSearchQuery) ||
      s.className.toLowerCase().includes(customSearchQuery.toLowerCase()) ||
      s.organizationName.toLowerCase().includes(customSearchQuery.toLowerCase())
  );

  return (
    <>
      {/* 1. Mobile Compact Sticky Context Pill Bar (< md) */}
      <div
        className={`md:hidden sticky top-14 z-30 rounded-2xl border border-slate-200/80 bg-white/95 backdrop-blur-md px-2.5 py-2 shadow-xs transition-opacity ${
          isPending ? 'opacity-85' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setIsFilterSheetOpen(true)}
            className="flex-1 min-w-0 min-h-[40px] flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-left transition active:scale-[0.99] cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 border border-teal-200/70 flex items-center justify-center shrink-0">
                {isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" />
                ) : (
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 truncate">
                  {resolvedUnitLabel}
                </p>
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  {resolvedPeriodLabel} • Ketuk untuk ubah filter
                </p>
              </div>
            </div>
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onTogglePrivacyMode}
            title={isPrivacyMode ? 'Matikan Sensor Privasi' : 'Samarkan Nama Santri'}
            aria-label={isPrivacyMode ? 'Matikan Sensor Privasi' : 'Aktifkan Sensor Privasi'}
            className={`shrink-0 min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
              isPrivacyMode
                ? 'bg-amber-50 text-amber-800 border-amber-300 ring-1 ring-amber-200'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {isPrivacyMode ? (
              <>
                <EyeOff className="w-4 h-4 text-amber-600" />
                <span>Privasi</span>
              </>
            ) : (
              <>
                <Eye className="w-4 h-4 text-slate-500" />
                <span className="sr-only sm:not-sr-only">Sensor</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 2. Desktop / Tablet Unified Filter Bar (>= md) */}
      <div
        className={`hidden md:block rounded-3xl border border-slate-200/80 bg-white/95 backdrop-blur-md p-4 shadow-xs sticky top-16 z-30 transition-all ${
          isPending ? 'opacity-90' : ''
        }`}
      >
        <div className="flex flex-col gap-3">
          {/* Integrated Quick-Switch Row (desktop): Wali Kelas atau Pengajar Multi-Kelas */}
          {(hasHomeroomShortcuts || hasTeacherClassShortcuts) && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2.5 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0 mr-1 inline-flex items-center gap-1">
                <GraduationCap className="w-3.5 h-3.5 text-teal-600" />
                Pintas Kelas:
              </span>
              {hasHomeroomShortcuts ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleScopeTypeSelect('HOMEROOM_ALL')}
                    disabled={isPending}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                      currentScopeType === 'HOMEROOM_ALL' &&
                      effectiveSelectedClassIds.length === (filterOptions.homeroomClasses?.length || 0)
                        ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-2xs ring-2 ring-teal-500/20'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                    }`}
                  >
                    <Sparkles
                      className={`w-3.5 h-3.5 ${
                        currentScopeType === 'HOMEROOM_ALL' &&
                        effectiveSelectedClassIds.length === (filterOptions.homeroomClasses?.length || 0)
                          ? 'text-amber-300'
                          : 'text-teal-600'
                      }`}
                    />
                    <span>Semua Kelas Binaan</span>
                    <span
                      className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[11px] font-mono font-bold ${
                        currentScopeType === 'HOMEROOM_ALL' &&
                        effectiveSelectedClassIds.length === (filterOptions.homeroomClasses?.length || 0)
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200/80 text-slate-600'
                      }`}
                    >
                      {totalHomeroomStudents}
                    </span>
                  </button>

                  {filterOptions.homeroomClasses!.map((cls) => {
                    const isSelected =
                      (currentScopeType === 'CLASS' || currentScopeType === 'HOMEROOM_ALL') &&
                      effectiveSelectedClassIds.length === 1 &&
                      effectiveSelectedClassIds[0] === cls.id;
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => onScopeChange('HOMEROOM_ALL', cls.id, undefined, [cls.id])}
                        disabled={isPending}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                          isSelected
                            ? 'bg-teal-600 text-white shadow-2xs ring-2 ring-teal-500/20'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                        }`}
                      >
                        <span>{cls.name}</span>
                        <span
                          className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[11px] font-mono font-bold ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                          }`}
                        >
                          {cls.studentCount}
                        </span>
                      </button>
                    );
                  })}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleScopeTypeSelect('CLASS')}
                    disabled={isPending}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                      currentScopeType === 'CLASS' &&
                      effectiveSelectedClassIds.length === filterOptions.classes.length
                        ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-2xs ring-2 ring-teal-500/20'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                    }`}
                  >
                    <Sparkles
                      className={`w-3.5 h-3.5 ${
                        currentScopeType === 'CLASS' &&
                        effectiveSelectedClassIds.length === filterOptions.classes.length
                          ? 'text-amber-300'
                          : 'text-teal-600'
                      }`}
                    />
                    <span>Semua Kelas Diajar</span>
                    <span
                      className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[11px] font-mono font-bold ${
                        currentScopeType === 'CLASS' &&
                        effectiveSelectedClassIds.length === filterOptions.classes.length
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200/80 text-slate-600'
                      }`}
                    >
                      {totalTeacherClassesStudents}
                    </span>
                  </button>

                  {filterOptions.classes.map((cls) => {
                    const isSelected =
                      currentScopeType === 'CLASS' &&
                      effectiveSelectedClassIds.length === 1 &&
                      effectiveSelectedClassIds[0] === cls.id;
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => onScopeChange('CLASS', cls.id, undefined, [cls.id])}
                        disabled={isPending}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                          isSelected
                            ? 'bg-teal-600 text-white shadow-2xs ring-2 ring-teal-500/20'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                        }`}
                      >
                        <span>{cls.name}</span>
                        <span
                          className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[11px] font-mono font-bold ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                          }`}
                        >
                          {cls.count || 0}
                        </span>
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {/* Row 1: Scope Tabs & Entity Selector */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-2.5 border-b border-slate-100">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 no-scrollbar">
              <span className="text-xs font-bold text-slate-500 mr-1 inline-flex items-center gap-1 shrink-0">
                <Filter className="w-3.5 h-3.5 text-teal-600" />
                Lingkup:
              </span>
              {filterOptions.allowedScopeTypes.map((scopeType) => {
                const meta = SCOPE_TYPE_LABELS[scopeType] || { label: scopeType, icon: Filter };
                const Icon = meta.icon;
                const isActive = currentScopeType === scopeType;

                return (
                  <button
                    key={scopeType}
                    type="button"
                    onClick={() => handleScopeTypeSelect(scopeType)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-teal-600 text-white shadow-2xs ring-1 ring-teal-500'
                        : 'bg-slate-100 hover:bg-slate-200/80 text-slate-700'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                    <span>{meta.label}</span>
                    {scopeType === 'CUSTOM' && selectedStudentIds.length > 0 && (
                      <span className="ml-0.5 rounded-full bg-teal-800 px-1.5 py-0.2 text-[11px] text-teal-100 font-mono">
                        {selectedStudentIds.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {(currentScopeType === 'HOMEROOM_ALL' || currentScopeType === 'CLASS') && classSelectionPool.length > 0 && (
              <div className="relative" ref={classDropdownRef}>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => setIsClassDropdownOpen((prev) => !prev)}
                  aria-expanded={isClassDropdownOpen}
                  className="min-w-[240px] lg:min-w-[270px] flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-teal-50/70 hover:bg-teal-50 border border-teal-200 text-xs font-bold text-teal-900 shadow-2xs transition cursor-pointer"
                >
                  <span className="truncate">{multiClassSummaryLabel}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-teal-600 shrink-0 transition-transform ${
                      isClassDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isClassDropdownOpen && (
                  <div className="absolute right-0 mt-1.5 w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl z-50 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="text-xs font-extrabold text-slate-900">
                        {currentScopeType === 'HOMEROOM_ALL'
                          ? 'Pilih Kelas Binaan'
                          : 'Pilih Kelas (Multi-Pilih)'}
                      </span>
                      <div className="flex items-center gap-2 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setDraftClassIds(classSelectionPool.map((c) => c.id))}
                          className="text-teal-700 hover:underline cursor-pointer"
                        >
                          Pilih Semua
                        </button>
                        {currentScopeType === 'CLASS' && hasHomeroomShortcuts && (
                          <>
                            <span className="text-slate-300">•</span>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftClassIds(
                                  classSelectionPool.filter((c) => c.isHomeroom).map((c) => c.id)
                                )
                              }
                              className="text-emerald-700 hover:underline cursor-pointer"
                            >
                              Binaan
                            </button>
                          </>
                        )}
                        <span className="text-slate-300">•</span>
                        <button
                          type="button"
                          onClick={() => setDraftClassIds([])}
                          className="text-slate-500 hover:underline cursor-pointer"
                        >
                          Kosongkan
                        </button>
                      </div>
                    </div>

                    {classSelectionPool.length > 5 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={classSearchQuery}
                          onChange={(e) => setClassSearchQuery(e.target.value)}
                          placeholder="Cari nama kelas / kelompok..."
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-teal-500"
                        />
                      </div>
                    )}

                    <div className="max-h-60 overflow-y-auto space-y-1 pr-0.5">
                      {filteredClassPool.length === 0 ? (
                        <p className="text-center text-xs text-slate-500 py-4">Kelas tidak ditemukan.</p>
                      ) : (
                        filteredClassPool.map((cls) => {
                          const isChecked = draftClassIds.includes(cls.id);
                          return (
                            <button
                              key={cls.id}
                              type="button"
                              onClick={() => handleToggleDraftClass(cls.id)}
                              className={`w-full text-left flex items-center justify-between gap-2 p-2.5 rounded-xl border transition cursor-pointer ${
                                isChecked
                                  ? 'bg-teal-50/70 border-teal-300 text-teal-950'
                                  : 'bg-white border-slate-200/80 hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-slate-900 truncate">
                                    {cls.name}
                                  </span>
                                  {cls.isHomeroom && currentScopeType === 'CLASS' && (
                                    <span className="rounded-md bg-teal-100 px-1.5 py-0.5 text-[11px] font-bold text-teal-800">
                                      Binaan
                                    </span>
                                  )}
                                  {cls.isTeachingHistory && (
                                    <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-bold text-indigo-700">
                                      Riwayat
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                  {cls.subtitle} • {cls.count} Santri
                                </p>
                              </div>
                              <div
                                className={`w-5 h-5 shrink-0 rounded-lg flex items-center justify-center border transition ${
                                  isChecked
                                    ? 'bg-teal-600 border-teal-600 text-white'
                                    : 'border-slate-300 bg-white'
                                }`}
                              >
                                {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500">
                        {draftClassIds.length} kelas dipilih
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setIsClassDropdownOpen(false)}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyMultiClasses(draftClassIds, false)}
                          className="px-3.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-2xs cursor-pointer"
                        >
                          Terapkan ({draftClassIds.length})
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {currentScopeType !== 'CUSTOM' &&
              currentScopeType !== 'HOMEROOM_ALL' &&
              currentScopeType !== 'CLASS' &&
              currentItems.length > 0 && (
              <div className="min-w-[240px] lg:min-w-[260px]">
                <CustomSelect
                  value={currentScopeId || activeItem?.id || ''}
                  onChange={(val) => handleEntitySelect(val as string)}
                  disabled={isPending}
                  options={currentItems.map((item) => ({
                    value: item.id,
                    label: `${item.name}${item.subtitle ? ` (${item.subtitle})` : ''}${item.count ? ` • ${item.count} Santri` : ''}`,
                  }))}
                  size="sm"
                  searchable={currentItems.length > 5}
                  searchPlaceholder="Cari unit analisis..."
                  placeholder="Pilih Unit Analisis"
                />
              </div>
            )}

            {currentScopeType === 'CUSTOM' && (
              <button
                type="button"
                onClick={() => {
                  setTempSelectedStudentIds(selectedStudentIds);
                  setIsCustomStudentModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold transition cursor-pointer self-start lg:self-auto"
              >
                <Users className="w-3.5 h-3.5 text-teal-600" />
                <span>Pilih Ulang Santri ({selectedStudentIds.length})</span>
              </button>
            )}
          </div>

          {/* Row 2: Period Pills & Privacy Mode Toggle */}
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className="text-xs font-bold text-slate-500 mr-1 inline-flex items-center gap-1 shrink-0">
                <Calendar className="w-3.5 h-3.5 text-teal-600" />
                Periode:
              </span>
              {PERIOD_OPTIONS.map((periodOpt) => {
                const isSelected = currentPeriod === periodOpt.id;
                return (
                  <button
                    key={periodOpt.id}
                    type="button"
                    onClick={() => onPeriodChange(periodOpt.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50 text-teal-800 border border-teal-300 shadow-2xs'
                        : 'bg-slate-100 hover:bg-slate-200/70 text-slate-600'
                    }`}
                  >
                    {periodOpt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isPending && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-teal-50 text-teal-700 text-[11px] font-bold border border-teal-200/80 animate-pulse">
                  <Loader2 className="w-3 h-3 animate-spin text-teal-600" />
                  <span>Memperbarui...</span>
                </span>
              )}

              <button
                type="button"
                onClick={onTogglePrivacyMode}
                title={isPrivacyMode ? 'Matikan Sensor Privasi' : 'Aktifkan Sensor Privasi (Samarkan Nama Santri)'}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition border cursor-pointer ${
                  isPrivacyMode
                    ? 'bg-amber-50 text-amber-800 border-amber-300 shadow-2xs ring-1 ring-amber-200'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-2xs'
                }`}
              >
                {isPrivacyMode ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-amber-600" />
                    <span>Privasi Aktif</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                    <span>Sensor Nama</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Mobile Bottom Sheet Filter Drawer */}
      {isFilterSheetOpen &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-end md:items-center justify-center bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsFilterSheetOpen(false);
            }}
          >
            <div
              ref={filterSheetRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="mobile-filter-sheet-title"
              className="w-full max-w-lg rounded-t-3xl md:rounded-3xl border-t md:border border-slate-200 bg-white p-4 sm:p-6 shadow-2xl flex flex-col max-h-[88vh]"
            >
              {/* Drag indicator for mobile bottom sheet feel */}
              <div className="w-10 h-1 rounded-full bg-slate-200 mx-auto mb-3 md:hidden" />

              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-teal-600" />
                  <h3 id="mobile-filter-sheet-title" className="text-base font-extrabold text-slate-900">
                    Filter Unit &amp; Periode
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsFilterSheetOpen(false)}
                  aria-label="Tutup panel filter"
                  className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-0.5">
                {/* Quick Shortcuts (Mobile) */}
                {(hasHomeroomShortcuts || hasTeacherClassShortcuts) && (
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      {hasHomeroomShortcuts ? 'Pintas Kelas Binaan' : 'Pintas Kelas Diajar'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {hasHomeroomShortcuts ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              handleScopeTypeSelect('HOMEROOM_ALL');
                              setIsFilterSheetOpen(false);
                            }}
                            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                              currentScopeType === 'HOMEROOM_ALL' &&
                              effectiveSelectedClassIds.length === (filterOptions.homeroomClasses?.length || 0)
                                ? 'bg-teal-600 text-white shadow-2xs'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Semua Kelas ({totalHomeroomStudents})</span>
                          </button>

                          {filterOptions.homeroomClasses!.map((cls) => {
                            const isSelected =
                              (currentScopeType === 'CLASS' || currentScopeType === 'HOMEROOM_ALL') &&
                              effectiveSelectedClassIds.length === 1 &&
                              effectiveSelectedClassIds[0] === cls.id;
                            return (
                              <button
                                key={cls.id}
                                type="button"
                                onClick={() => {
                                  onScopeChange('HOMEROOM_ALL', cls.id, undefined, [cls.id]);
                                  setIsFilterSheetOpen(false);
                                }}
                                className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                                  isSelected
                                    ? 'bg-teal-600 text-white shadow-2xs'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                <span>{cls.name}</span>
                                <span className="font-mono text-[11px] opacity-80">({cls.studentCount})</span>
                              </button>
                            );
                          })}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              handleScopeTypeSelect('CLASS');
                              setIsFilterSheetOpen(false);
                            }}
                            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                              currentScopeType === 'CLASS' &&
                              effectiveSelectedClassIds.length === filterOptions.classes.length
                                ? 'bg-teal-600 text-white shadow-2xs'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Semua Kelas Diajar ({totalTeacherClassesStudents})</span>
                          </button>

                          {filterOptions.classes.map((cls) => {
                            const isSelected =
                              currentScopeType === 'CLASS' &&
                              effectiveSelectedClassIds.length === 1 &&
                              effectiveSelectedClassIds[0] === cls.id;
                            return (
                              <button
                                key={cls.id}
                                type="button"
                                onClick={() => {
                                  onScopeChange('CLASS', cls.id, undefined, [cls.id]);
                                  setIsFilterSheetOpen(false);
                                }}
                                className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                                  isSelected
                                    ? 'bg-teal-600 text-white shadow-2xs'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                <span>{cls.name}</span>
                                <span className="font-mono text-[11px] opacity-80">({cls.count || 0})</span>
                              </button>
                            );
                          })}
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Scope Types */}
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Lingkup Analisis
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {filterOptions.allowedScopeTypes.map((scopeType) => {
                      const meta = SCOPE_TYPE_LABELS[scopeType] || { label: scopeType, icon: Filter };
                      const Icon = meta.icon;
                      const isActive = currentScopeType === scopeType;
                      return (
                        <button
                          key={scopeType}
                          type="button"
                          onClick={() => handleScopeTypeSelect(scopeType)}
                          className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                            isActive
                              ? 'bg-teal-600 text-white shadow-2xs'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Multi-Class Picker (Mobile) */}
                {(currentScopeType === 'HOMEROOM_ALL' || currentScopeType === 'CLASS') && classSelectionPool.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        {currentScopeType === 'HOMEROOM_ALL'
                          ? 'Pilih Kelas Binaan'
                          : 'Pilih Kelas (Bisa > 1)'}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setDraftClassIds(classSelectionPool.map((c) => c.id))}
                          className="text-teal-700 hover:underline cursor-pointer"
                        >
                          Semua
                        </button>
                        <span className="text-slate-300">•</span>
                        <button
                          type="button"
                          onClick={() => setDraftClassIds([])}
                          className="text-slate-500 hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    {classSelectionPool.length > 5 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={classSearchQuery}
                          onChange={(e) => setClassSearchQuery(e.target.value)}
                          placeholder="Cari kelas..."
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-teal-500"
                        />
                      </div>
                    )}

                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
                      {filteredClassPool.map((cls) => {
                        const isChecked = draftClassIds.includes(cls.id);
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            onClick={() => handleToggleDraftClass(cls.id)}
                            className={`w-full text-left flex items-center justify-between gap-2 p-2.5 rounded-xl border transition cursor-pointer ${
                              isChecked
                                ? 'bg-teal-50/70 border-teal-300 text-teal-950'
                                : 'bg-white border-slate-200/80 text-slate-700'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 truncate">{cls.name}</span>
                                {cls.isTeachingHistory && (
                                  <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-bold text-indigo-700">
                                    Riwayat
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 truncate">
                                {cls.subtitle} • {cls.count} Santri
                              </p>
                            </div>
                            <div
                              className={`w-5 h-5 shrink-0 rounded-lg flex items-center justify-center border transition ${
                                isChecked
                                  ? 'bg-teal-600 border-teal-600 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleApplyMultiClasses(draftClassIds, true)}
                      disabled={isPending}
                      className="w-full min-h-[40px] rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold transition cursor-pointer"
                    >
                      Terapkan Pilihan Kelas ({draftClassIds.length} Terpilih)
                    </button>
                  </div>
                )}

                {/* Unit Picker (Non-Class Scopes) */}
                {currentScopeType !== 'CUSTOM' &&
                  currentScopeType !== 'HOMEROOM_ALL' &&
                  currentScopeType !== 'CLASS' &&
                  currentItems.length > 0 && (
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Pilih Unit
                    </p>
                    <CustomSelect
                      value={currentScopeId || activeItem?.id || ''}
                      onChange={(val) => handleEntitySelect(val as string)}
                      disabled={isPending}
                      options={currentItems.map((item) => ({
                        value: item.id,
                        label: `${item.name}${item.subtitle ? ` (${item.subtitle})` : ''}${item.count ? ` • ${item.count} Santri` : ''}`,
                      }))}
                      size="md"
                      searchable={currentItems.length > 5}
                      searchPlaceholder="Cari unit analisis..."
                      placeholder="Pilih Unit Analisis"
                    />
                  </div>
                )}

                {currentScopeType === 'CUSTOM' && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsFilterSheetOpen(false);
                      setTempSelectedStudentIds(selectedStudentIds);
                      setIsCustomStudentModalOpen(true);
                    }}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-teal-50 text-teal-800 border border-teal-200 text-xs font-bold cursor-pointer"
                  >
                    <Users className="w-4 h-4 text-teal-600" />
                    <span>Pilih Santri Cohort ({selectedStudentIds.length} Terpilih)</span>
                  </button>
                )}

                {/* Period Selection Grid */}
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Periode Data
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {PERIOD_OPTIONS.map((periodOpt) => {
                      const isSelected = currentPeriod === periodOpt.id;
                      return (
                        <button
                          key={periodOpt.id}
                          type="button"
                          onClick={() => onPeriodChange(periodOpt.id)}
                          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                            isSelected
                              ? 'bg-teal-50 text-teal-800 border-teal-400 ring-1 ring-teal-200'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {periodOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    if (
                      (currentScopeType === 'HOMEROOM_ALL' || currentScopeType === 'CLASS') &&
                      classSelectionPool.length > 0
                    ) {
                      const prevSorted = [...effectiveSelectedClassIds].sort().join(',');
                      const nextSorted = [...draftClassIds].sort().join(',');
                      if (prevSorted !== nextSorted) {
                        if (draftClassIds.length === 0) {
                          toast.warning('Pilih minimal 1 kelas untuk dianalisis.');
                          return;
                        }
                        handleApplyMultiClasses(draftClassIds, true);
                        return;
                      }
                    }
                    setIsFilterSheetOpen(false);
                  }}
                  className="w-full min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                >
                  Lihat Hasil ({resolvedUnitLabel} • {resolvedPeriodLabel})
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 4. Custom Multi-Student Selector Modal */}
      {isCustomStudentModalOpen &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsCustomStudentModalOpen(false);
            }}
          >
            <div
              ref={customModalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="custom-cohort-modal-title"
              className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl flex flex-col max-h-[88vh]"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-teal-600" />
                  <h3 id="custom-cohort-modal-title" className="font-bold text-slate-900 text-base">
                    Pilih Santri untuk Analisis Cohort
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCustomStudentModalOpen(false)}
                  aria-label="Tutup modal pemilihan santri"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="py-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    data-autofocus="true"
                    placeholder="Cari santri berdasarkan nama / kelas..."
                    value={customSearchQuery}
                    onChange={(e) => setCustomSearchQuery(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 px-1 py-1 border-b border-slate-100 mb-2">
                <span>
                  Terpilih: <strong className="text-teal-700 font-bold">{tempSelectedStudentIds.length}</strong> santri
                </span>
                <div className="flex gap-2 font-semibold">
                  <button
                    type="button"
                    onClick={() => setTempSelectedStudentIds(filterOptions.availableStudents.map((s) => s.id))}
                    className="text-teal-600 hover:underline cursor-pointer"
                  >
                    Pilih Semua
                  </button>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={() => setTempSelectedStudentIds([])}
                    className="text-slate-500 hover:underline cursor-pointer"
                  >
                    Kosongkan
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 max-h-[360px] scrollbar-thin scrollbar-thumb-slate-200">
                {filteredCustomStudents.length === 0 ? (
                  <p className="text-center text-xs text-slate-500 py-8">Santri tidak ditemukan.</p>
                ) : (
                  filteredCustomStudents.map((s) => {
                    const isChecked = tempSelectedStudentIds.includes(s.id);
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() => toggleStudentSelection(s.id)}
                        className={`w-full text-left flex items-center justify-between p-3 rounded-2xl border transition cursor-pointer ${
                          isChecked
                            ? 'bg-teal-50/70 border-teal-300 text-teal-950 font-medium'
                            : 'bg-white border-slate-200/80 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <p className="font-bold text-xs text-slate-900 truncate">
                            <FormalNameWithNickname
                              fullName={s.fullName}
                              nickname={s.nickname}
                            />
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5 truncate">
                            {s.className} • {s.organizationName}
                          </p>
                        </div>
                        <div
                          className={`w-5 h-5 shrink-0 rounded-lg flex items-center justify-center border transition ${
                            isChecked ? 'bg-teal-600 border-teal-600 text-white' : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100 mt-2">
                <button
                  type="button"
                  onClick={() => setIsCustomStudentModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleApplyCustomStudents}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white shadow-2xs cursor-pointer"
                >
                  Terapkan Filter ({tempSelectedStudentIds.length} Santri)
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
export default AnalyticsFilterBar;
