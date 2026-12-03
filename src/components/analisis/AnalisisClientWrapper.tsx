'use client';

import React, { useState, useTransition, useEffect, useRef } from 'react';
import {
  AnalyticsFilterOptions,
  AnalyticsDashboardData,
  AnalyticsPeriod,
  AnalyticsScopeType,
} from '@/app/(protected)/analisis/types';
import { getAnalyticsDashboardData } from '@/app/(protected)/analisis/actions';
import { AnalyticsFilterBar } from './AnalyticsFilterBar';
import { ExecutiveKPIBanner } from './ExecutiveKPIBanner';
import { AttendanceTrendChart } from './AttendanceTrendChart';
import { CurriculumMasteryBreakdown } from './CurriculumMasteryBreakdown';
import { CharacterRadarChart } from './CharacterRadarChart';
import { BenchmarkComparisonTable } from './BenchmarkComparisonTable';
import { StudentCohortTable } from './StudentCohortTable';
import { ParentEngagementCard } from './ParentEngagementCard';
import { TeachingRecapSection } from './TeachingRecapSection';
import { PresentationModeModal } from './PresentationModeModal';
import { ExportReportModal } from './ExportReportModal';
import { maskStudentName } from './privacyUtils';
import PageContainer from '@/components/ui/PageContainer';
import { FormalNameWithNickname } from '@/components/ui/FormalNameWithNickname';
import {
  Sparkles,
  Presentation,
  Printer,
  GraduationCap,
  Loader2,
  MoreVertical,
  AlertTriangle,
  ChevronRight,
  Eye,
  EyeOff,
  BarChart3,
  BookOpen,
  Users,
  GitCompare,
} from 'lucide-react';
import Link from 'next/link';
import { useToast } from '@/components/ui/Toast';
import {
  readSessionFilter,
  writeSessionFilter,
  filterValidIds,
  isOneOf,
  isValidIdInList,
} from '@/lib/filter-storage';

interface AnalisisPersistedFilters extends Record<string, unknown> {
  scopeType: AnalyticsScopeType;
  scopeId?: string;
  period: AnalyticsPeriod;
  selectedStudentIds: string[];
  selectedClassIds: string[];
  isPrivacyMode: boolean;
  activeMobileTab: MobileSectionTab;
  cohortStatusFilter: CohortFilterStatus;
}

const VALID_ANALYTICS_PERIODS: readonly AnalyticsPeriod[] = [
  'THIS_MONTH',
  'LAST_MONTH',
  'THIS_SEMESTER',
  'ALL',
];
const VALID_MOBILE_TABS: readonly MobileSectionTab[] = [
  'ringkasan',
  'kurikulum',
  'santri',
  'komparasi',
];
const VALID_COHORT_STATUSES: readonly CohortFilterStatus[] = [
  'ALL',
  'TOP',
  'STABLE',
  'AT_RISK',
];

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== b.length) return false;
  return b.every((item) => setA.has(item));
}

interface AnalisisClientWrapperProps {
  userId: string;
  filterOptions: AnalyticsFilterOptions;
  initialData: AnalyticsDashboardData;
  roleMode?: 'manage' | 'teacher';
}

type MobileSectionTab = 'ringkasan' | 'kurikulum' | 'santri' | 'komparasi';
type CohortFilterStatus = 'ALL' | 'TOP' | 'STABLE' | 'AT_RISK';

export const AnalisisClientWrapper: React.FC<AnalisisClientWrapperProps> = ({
  userId,
  filterOptions,
  initialData,
  roleMode,
}) => {
  const toast = useToast();
  const initialPeriod: AnalyticsPeriod = initialData.scopeInfo.period || 'THIS_MONTH';
  const [data, setData] = useState<AnalyticsDashboardData>(initialData);
  const [scopeType, setScopeType] = useState<AnalyticsScopeType>(initialData.scopeInfo.type);
  const [scopeId, setScopeId] = useState<string | undefined>(
    initialData.scopeInfo.type !== 'CUSTOM' ? initialData.scopeInfo.id : undefined
  );
  const [period, setPeriod] = useState<AnalyticsPeriod>(initialPeriod);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>(
    initialData.scopeInfo.type === 'CUSTOM' ? initialData.allStudents.map((s) => s.studentId) : []
  );
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>(
    initialData.scopeInfo.selectedClassIds ||
      filterOptions.defaultScope.classIds ||
      (initialData.scopeInfo.type === 'CLASS' &&
      initialData.scopeInfo.id &&
      initialData.scopeInfo.id !== 'class_multi'
        ? [initialData.scopeInfo.id]
        : [])
  );

  const [isPrivacyMode, setIsPrivacyMode] = useState<boolean>(false);
  const [isPresentationOpen, setIsPresentationOpen] = useState<boolean>(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState<boolean>(false);
  const [activeMobileTab, setActiveMobileTab] = useState<MobileSectionTab>('ringkasan');
  const [cohortStatusFilter, setCohortStatusFilter] = useState<CohortFilterStatus>('ALL');
  const headerMenuRef = useRef<HTMLDivElement>(null);

  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!isHeaderMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(event.target as Node)) {
        setIsHeaderMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsHeaderMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isHeaderMenuOpen]);

  const getCacheKey = (
    sScopeType: AnalyticsScopeType,
    sScopeId?: string,
    sPeriod?: AnalyticsPeriod,
    sStudents?: string[],
    sClassIds?: string[]
  ) => {
    return `${sScopeType}-${sScopeId || 'none'}-${sPeriod || 'THIS_MONTH'}-${[...(sStudents || [])].sort().join(',')}-${[...(sClassIds || [])].sort().join(',')}`;
  };

  const [cacheMap, setCacheMap] = useState<Record<string, AnalyticsDashboardData>>({
    [getCacheKey(
      initialData.scopeInfo.type,
      initialData.scopeInfo.id,
      initialPeriod,
      initialData.scopeInfo.type === 'CUSTOM' ? initialData.allStudents.map((s) => s.studentId) : [],
      initialData.scopeInfo.selectedClassIds || filterOptions.defaultScope.classIds || []
    )]: initialData,
  });

  const loadData = (
    newScopeType: AnalyticsScopeType,
    newScopeId?: string,
    newPeriod: AnalyticsPeriod = period,
    newStudentIds: string[] = selectedStudentIds,
    newClassIds: string[] = selectedClassIds
  ) => {
    const key = getCacheKey(newScopeType, newScopeId, newPeriod, newStudentIds, newClassIds);
    if (cacheMap[key]) {
      setData(cacheMap[key]);
      return;
    }

    startTransition(async () => {
      try {
        const result = await getAnalyticsDashboardData(userId, {
          scopeType: newScopeType,
          scopeId: newScopeId,
          selectedClassIds:
            newScopeType === 'CLASS' || newScopeType === 'HOMEROOM_ALL' ? newClassIds : undefined,
          period: newPeriod,
          customStudentIds: newStudentIds,
          roleMode,
        });

        setData(result);
        setCacheMap((prev) => ({ ...prev, [key]: result }));
      } catch (err: any) {
        console.error('Failed to load analytics dashboard data:', err);
        toast.error(err?.message || 'Gagal memuat data analitika. Silakan coba lagi.');
      }
    });
  };

  const handleScopeChange = (
    newType: AnalyticsScopeType,
    newId?: string,
    newStudentIds?: string[],
    newClassIds?: string[]
  ) => {
    setScopeType(newType);
    setScopeId(newId);
    if (newStudentIds) {
      setSelectedStudentIds(newStudentIds);
    }
    const nextClassIds =
      newClassIds !== undefined
        ? newClassIds
        : newType === 'CLASS' || newType === 'HOMEROOM_ALL'
          ? selectedClassIds
          : [];
    if (newClassIds !== undefined || (newType !== 'CLASS' && newType !== 'HOMEROOM_ALL')) {
      setSelectedClassIds(nextClassIds);
    }
    loadData(newType, newId, period, newStudentIds || selectedStudentIds, nextClassIds);
  };

  const handlePeriodChange = (newPeriod: AnalyticsPeriod) => {
    setPeriod(newPeriod);
    loadData(scopeType, scopeId, newPeriod, selectedStudentIds, selectedClassIds);
  };

  const storageScope = `analisis:${roleMode || 'manage'}`;
  const activeStorageId = `${userId}:${storageScope}`;
  const [hydratedStorageId, setHydratedStorageId] = useState<string | null>(null);
  const loadDataRef = useRef(loadData);
  loadDataRef.current = loadData;

  useEffect(() => {
    if (hydratedStorageId === activeStorageId) return;

    const search =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const hasUrlFilter = Boolean(
      search?.get('scopeType') || search?.get('scopeId') || search?.get('period')
    );

    const saved = readSessionFilter<AnalisisPersistedFilters>(storageScope, userId);

    if (saved) {
      if (typeof saved.isPrivacyMode === 'boolean') {
        setIsPrivacyMode(saved.isPrivacyMode);
      }
      if (isOneOf(saved.activeMobileTab, VALID_MOBILE_TABS)) {
        setActiveMobileTab(saved.activeMobileTab);
      }
      if (isOneOf(saved.cohortStatusFilter, VALID_COHORT_STATUSES)) {
        setCohortStatusFilter(saved.cohortStatusFilter);
      }

      if (!hasUrlFilter) {
        const nextPeriod = isOneOf(saved.period, VALID_ANALYTICS_PERIODS)
          ? saved.period
          : period;

        const allowedClassIds = [
          ...filterOptions.classes.map((c) => c.id),
          ...(filterOptions.homeroomClasses || []).map((c) => c.id),
        ];
        const allowedGenIds = filterOptions.generations.map((g) => g.id);
        const allowedKelompokIds = filterOptions.kelompoks.map((k) => k.id);
        const allowedDesaIds = filterOptions.desas.map((d) => d.id);
        const allowedDaerahIds = filterOptions.daerahs.map((d) => d.id);
        const allowedStudentIds = filterOptions.availableStudents.map((s) => s.id);

        let nextScopeType = scopeType;
        let nextScopeId = scopeId;
        let nextStudentIds = selectedStudentIds;
        let nextClassIds = selectedClassIds;

        if (
          typeof saved.scopeType === 'string' &&
          filterOptions.allowedScopeTypes.includes(saved.scopeType as AnalyticsScopeType)
        ) {
          const candType = saved.scopeType as AnalyticsScopeType;
          if (candType === 'CUSTOM') {
            const validStudents = filterValidIds(saved.selectedStudentIds, allowedStudentIds);
            if (validStudents.length > 0) {
              nextScopeType = 'CUSTOM';
              nextScopeId = undefined;
              nextStudentIds = validStudents;
              nextClassIds = [];
            }
          } else if (candType === 'CLASS') {
            if (saved.scopeId === 'class_multi') {
              const validClasses = filterValidIds(saved.selectedClassIds, allowedClassIds);
              if (validClasses.length > 0) {
                nextScopeType = 'CLASS';
                nextScopeId = 'class_multi';
                nextClassIds = validClasses;
                nextStudentIds = [];
              }
            } else if (isValidIdInList(saved.scopeId, allowedClassIds)) {
              nextScopeType = 'CLASS';
              nextScopeId = saved.scopeId;
              nextClassIds = [saved.scopeId];
              nextStudentIds = [];
            }
          } else if (candType === 'HOMEROOM_ALL') {
            nextScopeType = 'HOMEROOM_ALL';
            nextScopeId = typeof saved.scopeId === 'string' ? saved.scopeId : undefined;
            nextClassIds = filterValidIds(saved.selectedClassIds, allowedClassIds);
            nextStudentIds = [];
          } else if (candType === 'GENERATION' && isValidIdInList(saved.scopeId, allowedGenIds)) {
            nextScopeType = 'GENERATION';
            nextScopeId = saved.scopeId;
            nextClassIds = [];
            nextStudentIds = [];
          } else if (candType === 'KELOMPOK' && isValidIdInList(saved.scopeId, allowedKelompokIds)) {
            nextScopeType = 'KELOMPOK';
            nextScopeId = saved.scopeId;
            nextClassIds = [];
            nextStudentIds = [];
          } else if (candType === 'DESA' && isValidIdInList(saved.scopeId, allowedDesaIds)) {
            nextScopeType = 'DESA';
            nextScopeId = saved.scopeId;
            nextClassIds = [];
            nextStudentIds = [];
          } else if (candType === 'DAERAH' && isValidIdInList(saved.scopeId, allowedDaerahIds)) {
            nextScopeType = 'DAERAH';
            nextScopeId = saved.scopeId;
            nextClassIds = [];
            nextStudentIds = [];
          }
        }

        const isChanged =
          nextScopeType !== scopeType ||
          (nextScopeId || undefined) !== (scopeId || undefined) ||
          nextPeriod !== period ||
          !areStringArraysEqual(nextStudentIds, selectedStudentIds) ||
          !areStringArraysEqual(nextClassIds, selectedClassIds);

        if (isChanged) {
          setScopeType(nextScopeType);
          setScopeId(nextScopeId);
          setPeriod(nextPeriod);
          setSelectedStudentIds(nextStudentIds);
          setSelectedClassIds(nextClassIds);
          loadDataRef.current(
            nextScopeType,
            nextScopeId,
            nextPeriod,
            nextStudentIds,
            nextClassIds
          );
        }
      }
    }

    setHydratedStorageId(activeStorageId);
  }, [
    hydratedStorageId,
    activeStorageId,
    storageScope,
    userId,
    filterOptions,
    scopeType,
    scopeId,
    period,
    selectedStudentIds,
    selectedClassIds,
  ]);

  useEffect(() => {
    if (hydratedStorageId !== activeStorageId) return;
    writeSessionFilter<AnalisisPersistedFilters>(
      storageScope,
      {
        scopeType,
        scopeId,
        period,
        selectedStudentIds,
        selectedClassIds,
        isPrivacyMode,
        activeMobileTab,
        cohortStatusFilter,
      },
      userId
    );
  }, [
    hydratedStorageId,
    activeStorageId,
    storageScope,
    userId,
    scopeType,
    scopeId,
    period,
    selectedStudentIds,
    selectedClassIds,
    isPrivacyMode,
    activeMobileTab,
    cohortStatusFilter,
  ]);

  const hasBenchmark = Boolean(data.benchmarkComparison && data.benchmarkComparison.length > 0);
  const hasParentEngagement = Boolean(
    data.parentEngagement && data.parentEngagement.hasVerificationTasks
  );
  const showComparisonTab = hasBenchmark || hasParentEngagement;
  const effectiveMobileTab: MobileSectionTab =
    activeMobileTab === 'komparasi' && !showComparisonTab ? 'ringkasan' : activeMobileTab;

  const jumpToAtRiskStudents = () => {
    setCohortStatusFilter('AT_RISK');
    setActiveMobileTab('santri');
  };

  return (
    <PageContainer variant="wide" className="space-y-3.5 sm:space-y-6 pb-20 sm:pb-16">
      {/* 1. Compact Header Card */}
      <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs p-3.5 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-teal-600 to-emerald-600 text-white font-black flex items-center justify-center shadow-xs border-2 border-white shrink-0">
              <Presentation className="h-5 w-5 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-2xl font-black text-slate-900 tracking-tight truncate">
                  Analitika Eksekutif
                </h1>
                {isPending && (
                  <Loader2 className="h-4 w-4 animate-spin text-teal-600 shrink-0" />
                )}
              </div>
              <p className="hidden sm:block text-xs sm:text-sm text-slate-500 mt-0.5">
                Pemantauan multi-skop santri, tren presensi, rekap capaian, adab, dan proyeksi musyawarah
              </p>
              <p className="sm:hidden text-[11px] font-medium text-slate-500 truncate">
                {data.summary.totalStudents} Santri • {data.summary.completedSessionsCount} Sesi Terlaksana
              </p>
            </div>
          </div>

          {/* Desktop Quick Actions */}
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <Link
              href="/laporan"
              aria-label="Buka Halaman Rapor Santri"
              title="Buka Halaman Rapor Santri"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold border border-slate-200 shadow-2xs transition-all active:scale-95 cursor-pointer"
            >
              <GraduationCap className="h-4 w-4 text-teal-600" />
              <span>Rapor Santri</span>
            </Link>

            <button
              type="button"
              onClick={() => setIsExportModalOpen(true)}
              aria-label="Cetak dan Ekspor Laporan"
              title="Cetak dan Ekspor Laporan"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold border border-slate-200 shadow-2xs transition-all active:scale-95 cursor-pointer"
            >
              <Printer className="h-4 w-4 text-slate-600" />
              <span>Cetak / Ekspor</span>
            </button>

            <button
              type="button"
              onClick={() => setIsPresentationOpen(true)}
              aria-label="Buka Mode Rapat Musyawarah 16:9"
              title="Buka Mode Rapat Musyawarah 16:9"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white text-xs font-bold shadow-2xs transition-all active:scale-95 cursor-pointer"
            >
              <Presentation className="h-4 w-4" />
              <span>Mode Rapat (16:9)</span>
            </button>
          </div>

          {/* Mobile Compact Actions: Primary CTA + Overflow Menu */}
          <div className="flex sm:hidden items-center gap-1.5 shrink-0" ref={headerMenuRef}>
            <button
              type="button"
              onClick={() => setIsPresentationOpen(true)}
              aria-label="Buka Mode Rapat 16:9"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 text-white text-xs font-bold shadow-2xs active:scale-95 cursor-pointer"
            >
              <Presentation className="h-3.5 w-3.5" />
              <span>Rapat</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setIsHeaderMenuOpen((prev) => !prev)}
                aria-label="Menu aksi lainnya"
                aria-expanded={isHeaderMenuOpen}
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80 transition cursor-pointer"
              >
                <MoreVertical className="h-4 w-4" />
              </button>

              {isHeaderMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl z-40">
                  <Link
                    href="/laporan"
                    onClick={() => setIsHeaderMenuOpen(false)}
                    className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <GraduationCap className="h-4 w-4 text-teal-600" />
                    <span>Buka Rapor Santri</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      setIsExportModalOpen(true);
                    }}
                    className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 text-left cursor-pointer"
                  >
                    <Printer className="h-4 w-4 text-slate-600" />
                    <span>Cetak / Ekspor Laporan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPrivacyMode((prev) => !prev);
                      setIsHeaderMenuOpen(false);
                    }}
                    className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 text-left cursor-pointer"
                  >
                    {isPrivacyMode ? (
                      <>
                        <EyeOff className="h-4 w-4 text-amber-600" />
                        <span>Matikan Sensor Privasi</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-4 w-4 text-slate-500" />
                        <span>Aktifkan Sensor Privasi</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Filter Navigation Bar (Desktop Inline + Mobile Slim Context Bar with Bottom Sheet) */}
      <AnalyticsFilterBar
        filterOptions={filterOptions}
        currentScopeType={scopeType}
        currentScopeId={scopeId}
        currentPeriod={period}
        selectedStudentIds={selectedStudentIds}
        selectedClassIds={selectedClassIds}
        isPrivacyMode={isPrivacyMode}
        onScopeChange={handleScopeChange}
        onPeriodChange={handlePeriodChange}
        onTogglePrivacyMode={() => setIsPrivacyMode(!isPrivacyMode)}
        isPending={isPending}
        activeScopeName={data.scopeInfo.name}
        activePeriodLabel={data.scopeInfo.periodLabel}
      />

      {/* 2b. Mobile & Tablet Segmented Navigation Tabs (< lg ONLY) */}
      <div className="lg:hidden">
        <div
          className={`grid gap-1 p-1 rounded-2xl bg-slate-100/90 border border-slate-200/80 ${
            showComparisonTab ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveMobileTab('ringkasan')}
            className={`min-h-[40px] flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              effectiveMobileTab === 'ringkasan'
                ? 'bg-white text-teal-800 shadow-xs border border-slate-200/60'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Ringkasan</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveMobileTab('kurikulum')}
            className={`min-h-[40px] flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              effectiveMobileTab === 'kurikulum'
                ? 'bg-white text-teal-800 shadow-xs border border-slate-200/60'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Kurikulum</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveMobileTab('santri')}
            className={`min-h-[40px] flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              effectiveMobileTab === 'santri'
                ? 'bg-white text-teal-800 shadow-xs border border-slate-200/60'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Santri</span>
            {data.atRiskStudents.length > 0 && (
              <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" aria-hidden="true" />
            )}
          </button>

          {showComparisonTab && (
            <button
              type="button"
              onClick={() => setActiveMobileTab('komparasi')}
              className={`min-h-[40px] flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                effectiveMobileTab === 'komparasi'
                  ? 'bg-white text-teal-800 shadow-xs border border-slate-200/60'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Komparasi</span>
            </button>
          )}
        </div>
      </div>

      {/* 3. Executive KPI Summary Cards (Mobile: Ringkasan, Desktop: Always) */}
      <div className={effectiveMobileTab === 'ringkasan' ? 'block' : 'hidden lg:block'}>
        <ExecutiveKPIBanner summary={data.summary} scopeInfo={data.scopeInfo} />
      </div>

      {/* 3b. Mobile-Only Compact At-Risk Teaser in Ringkasan (jumps to Santri -> Perlu Bina) */}
      {effectiveMobileTab === 'ringkasan' && data.atRiskStudents.length > 0 && (
        <div className="lg:hidden rounded-2xl border border-rose-200/80 bg-rose-50/40 p-3.5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-extrabold text-slate-900 truncate">
                  Butuh Pembinaan Segera ({data.atRiskStudents.length})
                </h3>
                <p className="text-[11px] text-slate-500 truncate">
                  Sorotan prioritas dari skop ini
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={jumpToAtRiskStudents}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-rose-200 text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
            >
              <span>Lihat Semua</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-1.5">
            {data.atRiskStudents.slice(0, 3).map((student) => (
              <div
                key={student.studentId}
                className="flex items-center justify-between gap-2 rounded-xl bg-white border border-rose-100 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    <FormalNameWithNickname
                      fullName={student.fullName}
                      nickname={student.nickname}
                      isPrivacyMode={isPrivacyMode}
                    />
                  </p>
                  <p className="text-[11px] text-rose-700 truncate">
                    {student.reasons?.[0] || `Hadir ${student.attendanceRate}% • Kurikulum ${student.curriculumRate}%`}
                  </p>
                </div>
                <span className="shrink-0 rounded-lg bg-rose-100 px-2 py-0.5 text-[11px] font-mono font-bold text-rose-800">
                  {student.compositeScore}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Visual Charts Row 1: Attendance Trend (Ringkasan) + Curriculum Mastery (Kurikulum) */}
      <div
        className={
          effectiveMobileTab === 'ringkasan' || effectiveMobileTab === 'kurikulum'
            ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6'
            : 'hidden lg:grid lg:grid-cols-2 gap-6'
        }
      >
        <div className={effectiveMobileTab === 'ringkasan' ? 'block' : 'hidden lg:block'}>
          <AttendanceTrendChart
            trends={data.attendanceTrends}
            completedSessionsCount={data.summary.completedSessionsCount}
          />
        </div>
        <div className={effectiveMobileTab === 'kurikulum' ? 'block' : 'hidden lg:block'}>
          <CurriculumMasteryBreakdown
            categories={data.curriculumCategories}
            period={period}
            periodLabel={data.scopeInfo.periodLabel}
          />
        </div>
      </div>

      {/* 4b. Rekap Capaian Diajarkan (Umum, Target Bulanan & Lintas Jenjang) */}
      <div className={effectiveMobileTab === 'kurikulum' ? 'block' : 'hidden lg:block'}>
        <TeachingRecapSection
          recap={data.teachingRecap}
          students={data.allStudents}
          isPrivacyMode={isPrivacyMode}
          period={period}
        />
      </div>

      {/* 5. Character Radar (Kurikulum) & Benchmark Comparison (Komparasi) */}
      <div
        className={
          effectiveMobileTab === 'kurikulum' || effectiveMobileTab === 'komparasi'
            ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6'
            : 'hidden lg:grid lg:grid-cols-2 gap-6'
        }
      >
        <div className={effectiveMobileTab === 'kurikulum' ? 'block' : 'hidden lg:block'}>
          <CharacterRadarChart dimensions={data.characterRadar} />
        </div>

        {hasBenchmark ? (
          <div className={effectiveMobileTab === 'komparasi' ? 'block' : 'hidden lg:block'}>
            <BenchmarkComparisonTable
              benchmarks={data.benchmarkComparison}
              scopeType={scopeType}
              scopeName={data.scopeInfo.name}
              onSelectUnit={(unitId) => {
                const foundClass =
                  filterOptions.classes.find((c) => c.id === unitId) ||
                  filterOptions.homeroomClasses?.find((c) => c.id === unitId);
                if (foundClass) {
                  handleScopeChange('CLASS', unitId, undefined, [unitId]);
                  return;
                }
                const foundKelompok = filterOptions.kelompoks.find((k) => k.id === unitId);
                if (foundKelompok) {
                  handleScopeChange('KELOMPOK', unitId);
                  return;
                }
                const foundDesa = filterOptions.desas.find((d) => d.id === unitId);
                if (foundDesa) {
                  handleScopeChange('DESA', unitId);
                  return;
                }
                const foundGen = filterOptions.generations.find((g) => g.id === unitId);
                if (foundGen) {
                  handleScopeChange('GENERATION', unitId);
                  return;
                }
              }}
            />
          </div>
        ) : (
          <div className="hidden lg:flex rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xs flex-col justify-center items-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 mb-3 border border-indigo-200/70 shadow-2xs">
              <Sparkles className="h-6 w-6" />
            </div>
            <h4 className="font-bold text-slate-900 text-base">Benchmark Perbandingan Unit</h4>
            <p className="text-xs text-slate-500 mt-1 max-w-md">
              {scopeType === 'HOMEROOM_ALL'
                ? 'Belum ada data rekaman presensi kelas binaan untuk diperbandingkan pada periode ini.'
                : ['KELOMPOK', 'DESA', 'DAERAH'].includes(scopeType)
                ? `Belum ada data rekaman presensi kelas/sub-unit pada ${data.scopeInfo.name || 'unit'} ini untuk diperbandingkan pada periode terpilih.`
                : 'Pilih skop Semua Kelas Binaan, Kelompok, Desa, atau Daerah pada bilah filter di atas untuk melihat tabel komparasi performa presensi dan kurikulum antar sub-unit.'}
            </p>
          </div>
        )}
      </div>

      {/* 5b. Keaktifan Paraf Tugas Orang Tua (Mobile: Komparasi, Desktop: Always when active) */}
      {hasParentEngagement && data.parentEngagement && (
        <div className={effectiveMobileTab === 'komparasi' ? 'block' : 'hidden lg:block'}>
          <ParentEngagementCard
            engagement={data.parentEngagement}
            isPrivacyMode={isPrivacyMode}
          />
        </div>
      )}

      {/* 6. Unified Student Cohort & Segmentation Table (Mobile: Santri, Desktop: Always) */}
      <div className={effectiveMobileTab === 'santri' ? 'block' : 'hidden lg:block'}>
        <StudentCohortTable
          students={data.allStudents}
          isPrivacyMode={isPrivacyMode}
          period={period}
          scopeName={data.scopeInfo.name}
          statusFilter={cohortStatusFilter}
          onStatusFilterChange={setCohortStatusFilter}
        />
      </div>

      {/* Presentation Fullscreen Modal */}
      <PresentationModeModal
        isOpen={isPresentationOpen}
        onClose={() => setIsPresentationOpen(false)}
        data={data}
        isPrivacyMode={isPrivacyMode}
        onTogglePrivacyMode={() => setIsPrivacyMode(!isPrivacyMode)}
      />

      {/* Export / Print Modal */}
      <ExportReportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        data={data}
        isPrivacyMode={isPrivacyMode}
      />
    </PageContainer>
  );
};
export default AnalisisClientWrapper;
