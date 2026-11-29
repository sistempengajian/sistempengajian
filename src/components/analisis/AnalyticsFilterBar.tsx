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
  isPrivacyMode: boolean;
  onScopeChange: (type: AnalyticsScopeType, id?: string, studentIds?: string[]) => void;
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
  const [customSearchQuery, setCustomSearchQuery] = useState('');
  const [tempSelectedStudentIds, setTempSelectedStudentIds] = useState<string[]>(selectedStudentIds);
  const [mounted, setMounted] = useState(false);
  const customModalRef = useRef<HTMLDivElement>(null);
  const filterSheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isCustomStudentModalOpen || isFilterSheetOpen);
  useFocusTrap(isFilterSheetOpen && !isCustomStudentModalOpen, filterSheetRef, () => setIsFilterSheetOpen(false));
  useFocusTrap(isCustomStudentModalOpen, customModalRef, () => setIsCustomStudentModalOpen(false));

  // Get active items according to selected scope type
  const getScopeItems = (): ScopeFilterOption[] => {
    switch (currentScopeType) {
      case 'HOMEROOM_ALL':
        return [
          {
            id: 'homeroom_all',
            name: 'Semua Kelas Binaan',
            type: 'HOMEROOM_ALL',
            subtitle: `${filterOptions.homeroomClasses?.length || 0} Kelas Binaan Aktif`,
            count: filterOptions.homeroomClasses?.reduce((acc, c) => acc + c.studentCount, 0) || 0,
          },
        ];
      case 'CLASS':
        return filterOptions.classes;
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
  const totalHomeroomStudents =
    filterOptions.homeroomClasses?.reduce((acc, c) => acc + c.studentCount, 0) || 0;

  const handleScopeTypeSelect = (type: AnalyticsScopeType) => {
    if (type === 'CUSTOM') {
      setTempSelectedStudentIds(selectedStudentIds);
      setIsFilterSheetOpen(false);
      setIsCustomStudentModalOpen(true);
      return;
    }

    let defaultId: string | undefined;
    if (type === 'HOMEROOM_ALL') defaultId = 'homeroom_all';
    else if (type === 'CLASS' && filterOptions.classes[0]) defaultId = filterOptions.classes[0].id;
    else if (type === 'GENERATION' && filterOptions.generations[0]) defaultId = filterOptions.generations[0].id;
    else if (type === 'KELOMPOK' && filterOptions.kelompoks[0]) defaultId = filterOptions.kelompoks[0].id;
    else if (type === 'DESA' && filterOptions.desas[0]) defaultId = filterOptions.desas[0].id;
    else if (type === 'DAERAH' && filterOptions.daerahs[0]) defaultId = filterOptions.daerahs[0].id;

    onScopeChange(type, defaultId);
  };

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
          {/* Integrated Homeroom Quick-Switch Row (desktop) */}
          {hasHomeroomShortcuts && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2.5 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0 mr-1 inline-flex items-center gap-1">
                <GraduationCap className="w-3.5 h-3.5 text-teal-600" />
                Pintas Kelas:
              </span>
              <button
                type="button"
                onClick={() => handleScopeTypeSelect('HOMEROOM_ALL')}
                disabled={isPending}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                  currentScopeType === 'HOMEROOM_ALL'
                    ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-2xs ring-2 ring-teal-500/20'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                }`}
              >
                <Sparkles
                  className={`w-3.5 h-3.5 ${currentScopeType === 'HOMEROOM_ALL' ? 'text-amber-300' : 'text-teal-600'}`}
                />
                <span>Semua Kelas Binaan</span>
                <span
                  className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[11px] font-mono font-bold ${
                    currentScopeType === 'HOMEROOM_ALL' ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                  }`}
                >
                  {totalHomeroomStudents}
                </span>
              </button>

              {filterOptions.homeroomClasses!.map((cls) => {
                const isSelected = currentScopeType === 'CLASS' && currentScopeId === cls.id;
                return (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => onScopeChange('CLASS', cls.id)}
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

            {currentScopeType === 'HOMEROOM_ALL' && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200/80 text-teal-800 text-xs font-semibold self-start lg:self-auto shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-teal-500 animate-pulse" />
                <span>
                  Semua Kelas Binaan ({filterOptions.homeroomClasses?.length || 0} Kelas • {totalHomeroomStudents} Santri)
                </span>
              </div>
            )}

            {currentScopeType !== 'CUSTOM' && currentScopeType !== 'HOMEROOM_ALL' && currentItems.length > 0 && (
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
                {/* Homeroom Quick Shortcuts */}
                {hasHomeroomShortcuts && (
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Pintas Kelas Binaan
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          handleScopeTypeSelect('HOMEROOM_ALL');
                          setIsFilterSheetOpen(false);
                        }}
                        className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                          currentScopeType === 'HOMEROOM_ALL'
                            ? 'bg-teal-600 text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Semua Kelas ({totalHomeroomStudents})</span>
                      </button>

                      {filterOptions.homeroomClasses!.map((cls) => {
                        const isSelected = currentScopeType === 'CLASS' && currentScopeId === cls.id;
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            onClick={() => {
                              onScopeChange('CLASS', cls.id);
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

                {/* Unit Picker */}
                {currentScopeType !== 'CUSTOM' && currentScopeType !== 'HOMEROOM_ALL' && currentItems.length > 0 && (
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
                  onClick={() => setIsFilterSheetOpen(false)}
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
