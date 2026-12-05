'use client';

import React, { useState, useEffect, useRef, useTransition, useCallback, useId } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import MaterialCard, { MaterialData, ChecklistItemData } from './MaterialCard';
import DeleteConfirmModal from './DeleteConfirmModal';
import StudentProgressInspectorModal, {
  type StudentProgressInspectorTarget,
} from './StudentProgressInspectorModal';
import KurikulumFilterSheet, {
  type KurikulumScopeOption,
  type KurikulumFilterSheetValues,
} from './KurikulumFilterSheet';
import {
  getMaterialsPaginated,
  deleteMaterial,
  deleteChecklistItem,
  deleteMaterialVersion,
} from '@/app/(protected)/kurikulum/actions';
import { useToast } from '@/components/ui/Toast';
import { StickyAccordionPortal } from '@/components/ui/StickyAccordionPortal';
import {
  SearchToolbarField,
  MobileFilterTriggerButton,
} from '@/components/ui/FilterBottomSheetDialog';
import { useStickyAccordion } from '@/hooks/useStickyAccordion';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';
import { acquireBodyClass, releaseBodyClass } from '@/lib/body-class-registry';
import { isOneOf, isValidIdInList } from '@/lib/filter-storage';
import {
  buildKurikulumCacheKey,
  formatFullMonthYearLabel,
  getCurrentWibMonthYear,
  type KurikulumMonthFilterMode,
} from '@/lib/kurikulum-month-helpers';
import {
  resolveKurikulumAccentTokens,
  type KurikulumAccentTokens,
} from '@/lib/kurikulum-rbac';
import type { RoleTabId } from '@/lib/role-context';
import {
  X,
  BookOpen,
  Plus,
  Loader2,
  ChevronDown,
  SlidersHorizontal,
  Check,
  CalendarCheck,
  CalendarDays,
} from 'lucide-react';

export interface GenerationMetadata {
  id: string;
  code: string;
  name: string;
  minAge?: number;
  maxAge?: number;
  description?: string | null;
}

export interface AvailableStudentItem {
  id: string;
  fullName: string;
  avatarUrl?: string | null;
  generationCode?: string | null;
  generationName?: string;
}

export interface HomeroomClassItem {
  id: string;
  name: string;
  academicYear: string;
  organizationId: string;
  organizationName: string;
  generationId: string;
  generationCode: string;
  generationName: string;
  students: AvailableStudentItem[];
}

export interface SubOrganizationItem {
  id: string;
  name: string;
}

interface KurikulumInfiniteListProps {
  activeRole?: RoleTabId;
  accentTokens?: KurikulumAccentTokens;
  initialMaterials: MaterialData[];
  initialTotal: number;
  initialHasMore: boolean;
  currentGenCode: string;
  generations: GenerationMetadata[];
  canManage: boolean;
  userTierLevel?: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  userOrganizationId?: string | null;
  userOrganizationName?: string;
  parentOrganizationName?: string;
  scopedOrgIds?: string[] | null;
  activeStudentId?: string | null;
  availableStudents?: AvailableStudentItem[];
  userRoleCategory?: 'SANTRI' | 'ORANG_TUA' | 'TEACHER' | 'PJ';
  homeroomClasses?: HomeroomClassItem[];
  activeClassId?: string | null;
  subOrganizations?: SubOrganizationItem[];
  activeFilterOrgId?: string | null;
  priorityMaterialId?: string | null;
  initialMonthMode?: KurikulumMonthFilterMode;
  initialMonth?: number;
  initialYear?: number;
  currentWibYear?: number;
  currentWibMonth?: number;
}

interface GenerationCacheEntry {
  items: MaterialData[];
  total: number;
  hasMore: boolean;
  page: number;
  timestamp: number;
}

// Global in-memory cache antar navigasi halaman (SPA navigation dalam sesi browser aktif)
const globalKurikulumCache: Record<string, GenerationCacheEntry> = {};
const CACHE_TTL_MS = 10 * 60 * 1000;

export default function KurikulumInfiniteList({
  activeRole = 'manage',
  accentTokens: accentTokensProp,
  initialMaterials,
  initialTotal,
  initialHasMore,
  currentGenCode,
  generations,
  canManage,
  userTierLevel,
  userOrganizationId,
  userOrganizationName = '',
  parentOrganizationName = '',
  scopedOrgIds = null,
  activeStudentId = null,
  availableStudents = [],
  userRoleCategory = 'PJ',
  homeroomClasses = [],
  activeClassId = null,
  subOrganizations = [],
  activeFilterOrgId = null,
  priorityMaterialId = null,
  initialMonthMode = 'MONTH',
  initialMonth,
  initialYear,
  currentWibYear: currentWibYearProp,
  currentWibMonth: currentWibMonthProp,
}: KurikulumInfiniteListProps) {
  const router = useRouter();
  const toast = useToast();
  const accentTokens = accentTokensProp || resolveKurikulumAccentTokens([]);

  const fallbackWib = getCurrentWibMonthYear();
  const currentWibYear = currentWibYearProp ?? fallbackWib.year;
  const currentWibMonth = currentWibMonthProp ?? fallbackWib.month;

  const resolvedInitialYear = initialYear ?? currentWibYear;
  const resolvedInitialMonth = initialMonth ?? currentWibMonth;

  const initialMonthKey =
    initialMonthMode === 'ALL'
      ? 'all'
      : `${resolvedInitialYear}-${resolvedInitialMonth}`;

  const initialKey = buildKurikulumCacheKey({
    activeRole,
    studentId: activeStudentId,
    classId: activeClassId,
    filterOrgId: activeFilterOrgId,
    genCode: currentGenCode,
    monthKey: initialMonthKey,
  });

  const cachedForCurrent = globalKurikulumCache[initialKey];
  const hasPriorityInCache =
    !priorityMaterialId ||
    Boolean(cachedForCurrent?.items?.some((m) => m.id === priorityMaterialId));
  const isCachedValid = Boolean(
    cachedForCurrent &&
      Date.now() - cachedForCurrent.timestamp < CACHE_TTL_MS &&
      hasPriorityInCache
  );

  const [activeGenCode, setActiveGenCode] = useState<string>(currentGenCode);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    activeStudentId || null
  );
  const [selectedClassId, setSelectedClassId] = useState<string | null>(
    activeClassId || (homeroomClasses && homeroomClasses[0]?.id) || null
  );
  const [selectedFilterOrgId, setSelectedFilterOrgId] = useState<string | null>(
    activeFilterOrgId || null
  );

  const [monthMode, setMonthMode] =
    useState<KurikulumMonthFilterMode>(initialMonthMode);
  const [filterMonth, setFilterMonth] = useState<number>(resolvedInitialMonth);
  const [filterYear, setFilterYear] = useState<number>(resolvedInitialYear);

  const [materials, setMaterials] = useState<MaterialData[]>(() => {
    return isCachedValid && cachedForCurrent ? cachedForCurrent.items : initialMaterials;
  });
  const [totalCount, setTotalCount] = useState<number>(() => {
    return isCachedValid && cachedForCurrent ? cachedForCurrent.total : initialTotal;
  });
  const [hasMore, setHasMore] = useState<boolean>(() => {
    return isCachedValid && cachedForCurrent ? cachedForCurrent.hasMore : initialHasMore;
  });
  const [page, setPage] = useState<number>(() => {
    return isCachedValid && cachedForCurrent ? cachedForCurrent.page : 1;
  });
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [isLoadingTab, setIsLoadingTab] = useState<boolean>(false);

  // Bottom sheets & modals state
  const [isChildModalOpen, setIsChildModalOpen] = useState(false);
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [inspectorTarget, setInspectorTarget] =
    useState<StudentProgressInspectorTarget | null>(null);

  const childDialogRef = useRef<HTMLDialogElement>(null);
  const childSheetTitleId = useId();

  // Refs untuk memusatkan tab jenjang yang aktif ke tengah layar
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasCenteredTabsRef = useRef(false);

  useEffect(() => {
    const container = tabContainerRef.current;
    const activeTabEl = tabButtonRefs.current[activeGenCode];
    if (!container || !activeTabEl) return;

    const frameId = requestAnimationFrame(() => {
      const targetLeft = Math.max(
        0,
        activeTabEl.offsetLeft - container.clientWidth / 2 + activeTabEl.offsetWidth / 2
      );
      container.scrollTo({
        left: targetLeft,
        behavior: hasCenteredTabsRef.current ? 'smooth' : 'auto',
      });
      hasCenteredTabsRef.current = true;
    });

    return () => cancelAnimationFrame(frameId);
  }, [activeGenCode]);

  // Sinkronisasi native <dialog> untuk Bottom-Sheet Ganti Anak (Orang Tua)
  useEffect(() => {
    const dialog = childDialogRef.current;
    if (!dialog) return;

    if (!isChildModalOpen) {
      if (dialog.open) dialog.close();
      return;
    }

    if (!dialog.open) {
      dialog.showModal();
    }
    acquireBodyClass('modal-open');

    return () => {
      releaseBodyClass('modal-open');
    };
  }, [isChildModalOpen]);

  useEffect(() => {
    const dialog = childDialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      setIsChildModalOpen(false);
    };
    dialog.addEventListener('close', handleClose);

    let cleanupOutside: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      const handlePointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const handlePointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
      cleanupOutside = () => {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupOutside?.();
    };
  }, []);

  const cacheRef = useRef<Record<string, GenerationCacheEntry>>({
    ...globalKurikulumCache,
    [initialKey]:
      isCachedValid && cachedForCurrent
        ? cachedForCurrent
        : {
            items: initialMaterials,
            total: initialTotal,
            hasMore: initialHasMore,
            page: 1,
            timestamp: Date.now(),
          },
  });

  const setCacheEntry = useCallback((key: string, entry: GenerationCacheEntry) => {
    cacheRef.current[key] = entry;
    globalKurikulumCache[key] = entry;
  }, []);

  const prefetchedNextPageRef = useRef<{
    key: string;
    page: number;
    items: MaterialData[];
    total: number;
    hasMore: boolean;
  } | null>(null);
  const isPrefetchingRef = useRef<boolean>(false);

  // Search & Filter states
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [scopeFilter, setScopeFilter] = useState<KurikulumScopeOption>('ALL');

  const activeMonthKey =
    monthMode === 'ALL' ? 'all' : `${filterYear}-${filterMonth}`;

  const getActiveCacheKey = useCallback(
    (overrides?: {
      genCode?: string;
      studentId?: string | null;
      classId?: string | null;
      filterOrgId?: string | null;
      mKey?: string;
    }) =>
      buildKurikulumCacheKey({
        activeRole,
        studentId:
          overrides && 'studentId' in overrides ? overrides.studentId : selectedStudentId,
        classId: overrides && 'classId' in overrides ? overrides.classId : selectedClassId,
        filterOrgId:
          overrides && 'filterOrgId' in overrides
            ? overrides.filterOrgId
            : selectedFilterOrgId,
        genCode: overrides?.genCode ?? activeGenCode,
        monthKey: overrides?.mKey ?? activeMonthKey,
      }),
    [
      activeRole,
      selectedStudentId,
      selectedClassId,
      selectedFilterOrgId,
      activeGenCode,
      activeMonthKey,
    ]
  );

  const syncUrlParams = useCallback(
    (next: {
      gen: string;
      studentId: string | null;
      classId: string | null;
      filterOrgId: string | null;
      monthMode: KurikulumMonthFilterMode;
      month: number;
      year: number;
    }) => {
      if (typeof window === 'undefined') return;
      const url = new URL(window.location.href);
      url.searchParams.set('gen', next.gen);
      if (next.studentId) url.searchParams.set('studentId', next.studentId);
      else url.searchParams.delete('studentId');
      if (next.classId) url.searchParams.set('classId', next.classId);
      else url.searchParams.delete('classId');
      if (next.filterOrgId) url.searchParams.set('filterOrgId', next.filterOrgId);
      else url.searchParams.delete('filterOrgId');

      if (next.monthMode === 'ALL') {
        url.searchParams.set('month', 'all');
        url.searchParams.delete('year');
      } else if (next.month === currentWibMonth && next.year === currentWibYear) {
        url.searchParams.delete('month');
        url.searchParams.delete('year');
      } else {
        url.searchParams.set('month', String(next.month));
        url.searchParams.set('year', String(next.year));
      }

      window.history.replaceState(null, '', url.toString());
    },
    [currentWibMonth, currentWibYear]
  );

  const buildKelolaHref = useCallback(
    (
      tab: 'materi' | 'capaian' | 'target',
      extra?: { materialId?: string; itemId?: string; local?: string }
    ) => {
      const qs = new URLSearchParams();
      qs.set('tab', tab);
      qs.set('gen', activeGenCode);
      if (monthMode === 'MONTH') {
        qs.set('month', String(filterMonth));
        qs.set('year', String(filterYear));
      } else {
        qs.set('month', String(currentWibMonth));
        qs.set('year', String(currentWibYear));
      }
      if (extra?.materialId) qs.set('materialId', extra.materialId);
      if (extra?.itemId) qs.set('itemId', extra.itemId);
      if (extra?.local) qs.set('local', extra.local);
      return `/kurikulum/kelola?${qs.toString()}`;
    },
    [activeGenCode, monthMode, filterMonth, filterYear, currentWibMonth, currentWibYear]
  );

  usePersistedSessionFilters<{
    activeGenCode: string;
    selectedStudentId: string | null;
    selectedClassId: string | null;
    selectedFilterOrgId: string | null;
    searchQuery: string;
    scopeFilter: KurikulumScopeOption;
  }>({
    scopeKey: `kurikulum:${userRoleCategory}:${activeRole}`,
    currentState: {
      activeGenCode,
      selectedStudentId,
      selectedClassId,
      selectedFilterOrgId,
      searchQuery,
      scopeFilter,
    },
    onRestore: (saved) => {
      const params =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const hasUrlContext =
        Boolean(priorityMaterialId) ||
        Boolean(
          params?.get('gen') ||
            params?.get('studentId') ||
            params?.get('classId') ||
            params?.get('filterOrgId') ||
            params?.get('materialId')
        );

      if (
        isOneOf(saved.scopeFilter, [
          'ALL',
          'DAERAH',
          'DESA',
          'KELOMPOK',
          'MASTER',
          'CUSTOM',
        ] as const)
      ) {
        setScopeFilter(saved.scopeFilter);
      }
      if (typeof saved.searchQuery === 'string' && saved.searchQuery !== '') {
        setSearchQuery(saved.searchQuery);
        setDebouncedSearch(saved.searchQuery);
      }

      if (hasUrlContext) return;

      const allowedGenCodes = generations.map((g) => g.code);
      const allowedClassIds = homeroomClasses.map((c) => c.id);
      const allowedOrgIds = subOrganizations.map((o) => o.id);

      let nextClassId = selectedClassId;
      if (
        homeroomClasses.length > 0 &&
        isValidIdInList(saved.selectedClassId, allowedClassIds)
      ) {
        nextClassId = saved.selectedClassId;
        setSelectedClassId(nextClassId);
      }

      const allowedStudentIds = availableStudents.map((s) => s.id);
      let nextStudentId = selectedStudentId;
      if (saved.selectedStudentId === null && userRoleCategory !== 'ORANG_TUA') {
        nextStudentId = null;
        setSelectedStudentId(null);
      } else if (
        userRoleCategory === 'ORANG_TUA' &&
        isValidIdInList(saved.selectedStudentId, allowedStudentIds)
      ) {
        nextStudentId = saved.selectedStudentId;
        setSelectedStudentId(nextStudentId);
      }

      let nextFilterOrgId = selectedFilterOrgId;
      if (subOrganizations.length > 0) {
        if (saved.selectedFilterOrgId === null) {
          nextFilterOrgId = null;
          setSelectedFilterOrgId(null);
        } else if (isValidIdInList(saved.selectedFilterOrgId, allowedOrgIds)) {
          nextFilterOrgId = saved.selectedFilterOrgId;
          setSelectedFilterOrgId(nextFilterOrgId);
        }
      }

      let nextGenCode = activeGenCode;
      if (isValidIdInList(saved.activeGenCode, allowedGenCodes)) {
        nextGenCode = saved.activeGenCode;
        setActiveGenCode(nextGenCode);
      }

      if (
        nextGenCode !== activeGenCode ||
        nextStudentId !== selectedStudentId ||
        nextClassId !== selectedClassId ||
        nextFilterOrgId !== selectedFilterOrgId
      ) {
        syncUrlParams({
          gen: nextGenCode,
          studentId: nextStudentId,
          classId: nextClassId,
          filterOrgId: nextFilterOrgId,
          monthMode,
          month: filterMonth,
          year: filterYear,
        });
      }
    },
  });

  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    type: 'MATERIAL' | 'ITEM' | 'VERSION';
    id: string;
    materialId?: string;
    title: string;
  } | null>(null);

  const accordion = useStickyAccordion({
    defaultExpandedId: null,
    recheckKey: materials.length,
  });
  const { setExpandedId: setExpandedMaterialId } = accordion;

  useBodyModalLock(Boolean(deleteConfirm?.isOpen));

  // Auto-open materi dari query ?materialId= atau #hash sekali saja
  const handledTargetRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined' || materials.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const paramId = params.get('materialId');
    const rawHash = window.location.hash;
    const hashId = rawHash.startsWith('#material-')
      ? rawHash.slice('#material-'.length)
      : rawHash.startsWith('#')
        ? rawHash.slice(1)
        : null;
    const targetId = paramId || hashId;
    if (!targetId || handledTargetRef.current === targetId) return;

    const matched = materials.find((m) => m.id === targetId);
    if (!matched) return;

    handledTargetRef.current = targetId;
    setExpandedMaterialId(targetId);
    requestAnimationFrame(() => {
      document.getElementById(`material-${targetId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
  }, [materials, setExpandedMaterialId]);

  const [isDeleting, startDeleteTransition] = useTransition();
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Prefetch halaman berikutnya di latar belakang
  const prefetchNextPage = useCallback(
    async (
      targetGen: string,
      studentId: string | null,
      classId: string | null,
      filterOrgId: string | null,
      mMode: KurikulumMonthFilterMode,
      mMonth: number,
      mYear: number,
      nextPageNum: number
    ) => {
      const mKey = mMode === 'ALL' ? 'all' : `${mYear}-${mMonth}`;
      const key = buildKurikulumCacheKey({
        activeRole,
        studentId,
        classId,
        filterOrgId,
        genCode: targetGen,
        monthKey: mKey,
      });
      if (isPrefetchingRef.current) return;
      if (
        prefetchedNextPageRef.current?.key === key &&
        prefetchedNextPageRef.current?.page === nextPageNum
      ) {
        return;
      }

      isPrefetchingRef.current = true;
      try {
        const res = await getMaterialsPaginated({
          genCode: targetGen,
          page: nextPageNum,
          limit: 5,
          scope: 'ALL',
          monthMode: mMode,
          month: mMonth,
          year: mYear,
          activeRole,
          studentId: studentId || undefined,
          classId: classId || undefined,
          filterOrgId: filterOrgId || undefined,
        });

        prefetchedNextPageRef.current = {
          key,
          page: nextPageNum,
          items: res.items as MaterialData[],
          total: res.total,
          hasMore: res.hasMore,
        };
      } catch (err) {
        console.warn('Background prefetch notice:', err);
      } finally {
        isPrefetchingRef.current = false;
      }
    },
    [activeRole]
  );

  useEffect(() => {
    if (!debouncedSearch && scopeFilter === 'ALL' && hasMore && !isLoadingTab) {
      const timer = setTimeout(() => {
        prefetchNextPage(
          activeGenCode,
          selectedStudentId,
          selectedClassId,
          selectedFilterOrgId,
          monthMode,
          filterMonth,
          filterYear,
          page + 1
        );
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [
    activeGenCode,
    selectedStudentId,
    selectedClassId,
    selectedFilterOrgId,
    monthMode,
    filterMonth,
    filterYear,
    page,
    hasMore,
    debouncedSearch,
    scopeFilter,
    isLoadingTab,
    prefetchNextPage,
  ]);

  const handleSwitchGeneration = (newGenCode: string) => {
    if (newGenCode === activeGenCode) return;

    setExpandedMaterialId(null);
    setActiveGenCode(newGenCode);
    setSearchQuery('');
    setDebouncedSearch('');
    setScopeFilter('ALL');

    const matchedHomeroom =
      userRoleCategory === 'TEACHER'
        ? homeroomClasses.find(
            (c) => c.generationCode === newGenCode && c.students && c.students.length > 0
          ) || null
        : null;
    const nextClassId = matchedHomeroom ? matchedHomeroom.id : null;
    if (userRoleCategory === 'TEACHER' && nextClassId !== selectedClassId) {
      setSelectedClassId(nextClassId);
    }

    syncUrlParams({
      gen: newGenCode,
      studentId: selectedStudentId,
      classId: nextClassId,
      filterOrgId: selectedFilterOrgId,
      monthMode,
      month: filterMonth,
      year: filterYear,
    });

    const key = getActiveCacheKey({
      genCode: newGenCode,
      classId: nextClassId,
    });
    const cached = cacheRef.current[key] || globalKurikulumCache[key];
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      setMaterials(cached.items);
      setTotalCount(cached.total);
      setHasMore(cached.hasMore);
      setPage(cached.page);
    }
  };

  const handleSwitchStudent = (
    newStudentId: string | null,
    newGenCode?: string | null
  ) => {
    setExpandedMaterialId(null);
    setSelectedStudentId(newStudentId);
    setSearchQuery('');
    setDebouncedSearch('');
    setScopeFilter('ALL');

    const targetGen = (newGenCode || activeGenCode) as string;
    if (newGenCode && newGenCode !== activeGenCode) {
      setActiveGenCode(targetGen);
    }

    syncUrlParams({
      gen: targetGen,
      studentId: newStudentId,
      classId: selectedClassId,
      filterOrgId: selectedFilterOrgId,
      monthMode,
      month: filterMonth,
      year: filterYear,
    });

    const key = getActiveCacheKey({
      genCode: targetGen,
      studentId: newStudentId,
    });
    const cached = cacheRef.current[key] || globalKurikulumCache[key];
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      setMaterials(cached.items);
      setTotalCount(cached.total);
      setHasMore(cached.hasMore);
      setPage(cached.page);
    }
  };

  const handleApplyFilters = (next: KurikulumFilterSheetValues) => {
    setExpandedMaterialId(null);
    setMonthMode(next.monthMode);
    setFilterMonth(next.month);
    setFilterYear(next.year);
    setScopeFilter(next.scope);
    setSelectedFilterOrgId(next.filterOrgId);

    syncUrlParams({
      gen: activeGenCode,
      studentId: selectedStudentId,
      classId: selectedClassId,
      filterOrgId: next.filterOrgId,
      monthMode: next.monthMode,
      month: next.month,
      year: next.year,
    });

    if (!debouncedSearch && next.scope === 'ALL') {
      const nextMKey =
        next.monthMode === 'ALL' ? 'all' : `${next.year}-${next.month}`;
      const key = getActiveCacheKey({
        filterOrgId: next.filterOrgId,
        mKey: nextMKey,
      });
      const cached = cacheRef.current[key] || globalKurikulumCache[key];
      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        setMaterials(cached.items);
        setTotalCount(cached.total);
        setHasMore(cached.hasMore);
        setPage(cached.page);
      }
    }
  };

  useEffect(() => {
    if (searchQuery === debouncedSearch) {
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    const handler = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setIsSearching(false);
    }, 350);

    return () => clearTimeout(handler);
  }, [searchQuery, debouncedSearch]);

  useEffect(() => {
    let isCancelled = false;

    const loadFilteredMaterials = async () => {
      const key = getActiveCacheKey();
      const isCleanFilter = debouncedSearch === '' && scopeFilter === 'ALL';

      if (isCleanFilter) {
        const cached = cacheRef.current[key] || globalKurikulumCache[key];
        if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
          if (materials !== cached.items) {
            if (
              accordion.expandedId &&
              !cached.items.some((m) => m.id === accordion.expandedId)
            ) {
              setExpandedMaterialId(null);
            }
            setMaterials(cached.items);
            setTotalCount(cached.total);
            setHasMore(cached.hasMore);
            setPage(cached.page);
          }
          return;
        }
      }

      setIsLoadingTab(true);
      try {
        const res = await getMaterialsPaginated({
          genCode: activeGenCode,
          page: 1,
          limit: 5,
          search: debouncedSearch,
          scope: scopeFilter,
          monthMode,
          month: filterMonth,
          year: filterYear,
          activeRole,
          studentId: selectedStudentId || undefined,
          classId: selectedClassId || undefined,
          filterOrgId: selectedFilterOrgId || undefined,
        });

        if (!isCancelled) {
          const nextItems = res.items as MaterialData[];
          if (
            accordion.expandedId &&
            !nextItems.some((m) => m.id === accordion.expandedId)
          ) {
            setExpandedMaterialId(null);
          }

          if (isCleanFilter) {
            setCacheEntry(key, {
              items: nextItems,
              total: res.total,
              hasMore: res.hasMore,
              page: 1,
              timestamp: Date.now(),
            });
          }

          setMaterials(nextItems);
          setTotalCount(res.total);
          setHasMore(res.hasMore);
          setPage(1);
        }
      } catch (err) {
        console.error('Failed to load curriculum materials:', err);
      } finally {
        if (!isCancelled) {
          setIsLoadingTab(false);
        }
      }
    };

    loadFilteredMaterials();

    return () => {
      isCancelled = true;
    };
  }, [
    debouncedSearch,
    activeGenCode,
    scopeFilter,
    monthMode,
    filterMonth,
    filterYear,
    selectedStudentId,
    selectedClassId,
    selectedFilterOrgId,
    activeRole,
    getActiveCacheKey,
    setCacheEntry,
  ]);

  const loadMore = useCallback(async () => {
    if (isLoadingMore || !hasMore || isLoadingTab) return;

    const nextPage = page + 1;
    const currentKey = getActiveCacheKey();

    if (
      !debouncedSearch &&
      scopeFilter === 'ALL' &&
      prefetchedNextPageRef.current &&
      prefetchedNextPageRef.current.key === currentKey &&
      prefetchedNextPageRef.current.page === nextPage
    ) {
      const prefetched = prefetchedNextPageRef.current;
      prefetchedNextPageRef.current = null;

      setMaterials((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const newItems = prefetched.items.filter((m) => !existingIds.has(m.id));
        const updated = [...prev, ...newItems];

        setCacheEntry(currentKey, {
          items: updated,
          total: prefetched.total,
          hasMore: prefetched.hasMore,
          page: nextPage,
          timestamp: Date.now(),
        });

        return updated;
      });

      setHasMore(prefetched.hasMore);
      setPage(nextPage);
      setTotalCount(prefetched.total);

      if (prefetched.hasMore) {
        prefetchNextPage(
          activeGenCode,
          selectedStudentId,
          selectedClassId,
          selectedFilterOrgId,
          monthMode,
          filterMonth,
          filterYear,
          nextPage + 1
        );
      }
      return;
    }

    setIsLoadingMore(true);
    try {
      const res = await getMaterialsPaginated({
        genCode: activeGenCode,
        page: nextPage,
        limit: 5,
        search: debouncedSearch,
        scope: scopeFilter,
        monthMode,
        month: filterMonth,
        year: filterYear,
        activeRole,
        studentId: selectedStudentId || undefined,
        classId: selectedClassId || undefined,
        filterOrgId: selectedFilterOrgId || undefined,
      });

      setMaterials((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const newItems = (res.items as MaterialData[]).filter(
          (m) => !existingIds.has(m.id)
        );
        const updated = [...prev, ...newItems];

        if (!debouncedSearch && scopeFilter === 'ALL') {
          setCacheEntry(currentKey, {
            items: updated,
            total: res.total,
            hasMore: res.hasMore,
            page: nextPage,
            timestamp: Date.now(),
          });
        }

        return updated;
      });

      setHasMore(res.hasMore);
      setPage(nextPage);
      setTotalCount(res.total);

      if (!debouncedSearch && scopeFilter === 'ALL' && res.hasMore) {
        prefetchNextPage(
          activeGenCode,
          selectedStudentId,
          selectedClassId,
          selectedFilterOrgId,
          monthMode,
          filterMonth,
          filterYear,
          nextPage + 1
        );
      }
    } catch (err) {
      console.error('Failed to load more materials:', err);
    } finally {
      setIsLoadingMore(false);
    }
  }, [
    isLoadingMore,
    hasMore,
    isLoadingTab,
    page,
    activeGenCode,
    debouncedSearch,
    scopeFilter,
    monthMode,
    filterMonth,
    filterYear,
    activeRole,
    selectedStudentId,
    selectedClassId,
    selectedFilterOrgId,
    getActiveCacheKey,
    prefetchNextPage,
    setCacheEntry,
  ]);

  useEffect(() => {
    if (!hasMore || isLoadingMore || isLoadingTab) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadMore();
        }
      },
      {
        root: null,
        rootMargin: '120px',
        threshold: 0.1,
      }
    );

    const currentSentinel = sentinelRef.current;
    if (currentSentinel) {
      observer.observe(currentSentinel);
    }

    return () => {
      if (currentSentinel) {
        observer.unobserve(currentSentinel);
      }
      observer.disconnect();
    };
  }, [hasMore, isLoadingMore, isLoadingTab, loadMore]);

  const refreshList = async () => {
    try {
      const currentKey = getActiveCacheKey();
      const res = await getMaterialsPaginated({
        genCode: activeGenCode,
        page: 1,
        limit: Math.max(page * 5, 5),
        search: debouncedSearch,
        scope: scopeFilter,
        monthMode,
        month: filterMonth,
        year: filterYear,
        activeRole,
        studentId: selectedStudentId || undefined,
        classId: selectedClassId || undefined,
        filterOrgId: selectedFilterOrgId || undefined,
      });

      const updated = res.items as MaterialData[];
      if (accordion.expandedId && !updated.some((m) => m.id === accordion.expandedId)) {
        setExpandedMaterialId(null);
      }
      setMaterials(updated);
      setTotalCount(res.total);
      setHasMore(res.hasMore);

      (Object.keys(globalKurikulumCache) as string[]).forEach((cacheKey) => {
        if (cacheKey !== currentKey) {
          delete globalKurikulumCache[cacheKey];
          delete cacheRef.current[cacheKey];
        }
      });
      prefetchedNextPageRef.current = null;

      if (!debouncedSearch && scopeFilter === 'ALL') {
        setCacheEntry(currentKey, {
          items: updated,
          total: res.total,
          hasMore: res.hasMore,
          page,
          timestamp: Date.now(),
        });
      }
    } catch (err) {
      console.error('Failed to refresh materials list:', err);
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteConfirm) return;

    startDeleteTransition(async () => {
      if (deleteConfirm.type === 'MATERIAL') {
        const res = await deleteMaterial(deleteConfirm.id);
        if (res.error) {
          toast.error(res.error);
        } else {
          toast.success('Materi berhasil dihapus');
          setDeleteConfirm(null);
          await refreshList();
        }
      } else if (deleteConfirm.type === 'VERSION') {
        const res = await deleteMaterialVersion(deleteConfirm.id);
        if (res.error) {
          toast.error(res.error);
        } else {
          toast.success('Versi materi berhasil dihapus');
          setDeleteConfirm(null);
          await refreshList();
        }
      } else if (deleteConfirm.type === 'ITEM') {
        const res = await deleteChecklistItem(deleteConfirm.id);
        if (res.error) {
          toast.error(res.error);
        } else {
          toast.success('Butir capaian berhasil dihapus');
          setDeleteConfirm(null);
          await refreshList();
        }
      }
    });
  };

  const selectedGen =
    generations.find((g) => g.code === activeGenCode) || generations[0];
  const activeChild =
    availableStudents.find((c) => c.id === selectedStudentId) ||
    availableStudents[0];
  const expandedMaterial =
    materials.find((m) => m.id === accordion.expandedId) || null;

  const isCustomMonth =
    monthMode === 'ALL' ||
    filterMonth !== currentWibMonth ||
    filterYear !== currentWibYear;

  const activeFilterCount =
    (isCustomMonth ? 1 : 0) +
    (scopeFilter !== 'ALL' ? 1 : 0) +
    (selectedFilterOrgId !== null ? 1 : 0);

  const periodSummaryLabel =
    monthMode === 'ALL'
      ? 'Seluruh Silabus'
      : `Target ${formatFullMonthYearLabel(filterMonth, filterYear)}`;

  const showStudentInspector = userRoleCategory === 'TEACHER';
  const homeroomGenCodes = new Set(
    homeroomClasses
      .filter((c) => c.students && c.students.length > 0)
      .map((c) => c.generationCode)
      .filter(Boolean)
  );
  const activeHomeroomClass =
    userRoleCategory === 'TEACHER'
      ? homeroomClasses.find(
          (c) =>
            c.students &&
            c.students.length > 0 &&
            (c.id === selectedClassId || c.generationCode === activeGenCode)
        ) || null
      : null;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 1. Switcher Anak (Khusus Orang Tua) */}
      {userRoleCategory === 'ORANG_TUA' && availableStudents.length > 0 && (
        <div
          className={`bg-white/95 backdrop-blur-md p-3 rounded-2xl border shadow-2xs flex items-center justify-between gap-2.5 animate-fade-in ${accentTokens.softPanelBorder}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border font-extrabold flex items-center justify-center shrink-0 text-sm shadow-2xs ${accentTokens.softBadge}`}
            >
              {activeChild?.fullName
                ? activeChild.fullName.slice(0, 2).toUpperCase()
                : 'AN'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {activeChild?.fullName}
                </p>
                {activeChild?.generationName && (
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${accentTokens.softBadge}`}
                  >
                    {activeChild.generationName}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 truncate">{periodSummaryLabel}</p>
            </div>
          </div>

          {availableStudents.length > 1 && (
            <button
              type="button"
              onClick={() => setIsChildModalOpen(true)}
              className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${accentTokens.outlinePill}`}
            >
              <span>Ganti Anak</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* 2. Generation Tabs (Otomatis Scroll Tengah saat Aktif + Indikator Jenjang Binaan Wali Kelas) */}
      <div
        ref={tabContainerRef}
        role="tablist"
        aria-label="Jenjang usia santri"
        className="bg-slate-100/85 p-1 rounded-2xl border border-slate-200/75 flex overflow-x-auto gap-1 no-scrollbar shadow-2xs"
      >
        {generations.map((gen) => {
          const isActive = gen.code === activeGenCode;
          const isHomeroomGen =
            userRoleCategory === 'TEACHER' && homeroomGenCodes.has(gen.code);
          const matchedClassNames = isHomeroomGen
            ? homeroomClasses
                .filter(
                  (c) =>
                    c.generationCode === gen.code &&
                    c.students &&
                    c.students.length > 0
                )
                .map((c) => c.name)
                .join(', ')
            : '';

          return (
            <button
              key={gen.id}
              ref={(el) => {
                tabButtonRefs.current[gen.code] = el;
              }}
              role="tab"
              aria-selected={isActive}
              type="button"
              onClick={() => handleSwitchGeneration(gen.code)}
              title={
                isHomeroomGen
                  ? `${gen.name} (Kelas Binaan: ${matchedClassNames})`
                  : gen.name
              }
              className={`min-h-[40px] flex-1 min-w-[116px] px-3 py-2 rounded-xl text-xs font-bold transition-all duration-150 flex items-center justify-center gap-1.5 text-center cursor-pointer border shrink-0 ${
                isActive
                  ? accentTokens.activeGenTab
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <span>{gen.name}</span>
              {isHomeroomGen && (
                <span
                  aria-label="Jenjang binaan"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isActive
                      ? 'bg-white ring-2 ring-white/35'
                      : 'bg-teal-500 ring-2 ring-teal-500/20'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* 3. Ringkas Sticky Toolbar: Cari, Filter Bottom-Sheet, & CTA Kelola */}
      <div className="bg-white/95 backdrop-blur-md p-2.5 sm:p-3 rounded-2xl border border-slate-200/80 shadow-2xs space-y-2 sticky top-0 z-20">
        <div className="flex items-center gap-2">
          <SearchToolbarField
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Cari materi atau topik silabus..."
            clearAriaLabel="Hapus pencarian materi"
            ringFocusClass={accentTokens.ringFocus}
            className="flex-1 min-w-0"
          />

          <MobileFilterTriggerButton
            isOpen={isFilterSheetOpen}
            activeCount={activeFilterCount}
            ariaLabel="Buka filter periode bulan dan tingkatan materi"
            onOpen={() => setIsFilterSheetOpen(true)}
            accent={accentTokens.filterAccent}
          />

          <button
            type="button"
            onClick={() => setIsFilterSheetOpen(true)}
            className={`hidden sm:inline-flex min-h-[40px] items-center gap-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer shrink-0 active:scale-95 ${
              activeFilterCount > 0
                ? accentTokens.filterAccent.softPill
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/80'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none tabular-nums ${accentTokens.filterAccent.countBadge}`}
              >
                {activeFilterCount}
              </span>
            )}
          </button>

          {canManage && (
            <div className="hidden md:flex items-center gap-1.5 shrink-0">
              <Link
                href={buildKelolaHref('target')}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold text-xs shadow-2xs transition-all active:scale-95 shrink-0 ${accentTokens.softBtn}`}
              >
                <CalendarCheck className="w-4 h-4 shrink-0" />
                <span>Target Bulanan</span>
              </Link>
              <Link
                href={buildKelolaHref('materi')}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl border font-bold text-xs shadow-xs transition-all active:scale-95 shrink-0 ${accentTokens.primaryBtn}`}
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Tambah Materi</span>
              </Link>
            </div>
          )}
        </div>

        {/* Baris Aksi Kelola Khusus Mobile/Tablet untuk PJ & Admin */}
        {canManage && (
          <div className="flex md:hidden items-center justify-end gap-1.5 pt-0.5">
            <Link
              href={buildKelolaHref('target')}
              className={`min-h-[38px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold text-xs shadow-2xs transition-all active:scale-95 ${accentTokens.softBtn}`}
            >
              <CalendarCheck className="w-4 h-4 shrink-0" />
              <span>Target Bulanan</span>
            </Link>
            <Link
              href={buildKelolaHref('materi')}
              className={`min-h-[38px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold text-xs shadow-xs transition-all active:scale-95 ${accentTokens.primaryBtn}`}
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Tambah Materi</span>
            </Link>
          </div>
        )}
      </div>

      {/* Ringkasan Periode & Jumlah Materi */}
      <div className="flex items-center justify-between gap-2 px-1 text-xs text-slate-500">
        <span className="font-semibold text-slate-600 flex items-center gap-1.5 truncate">
          <BookOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="truncate">
            {periodSummaryLabel}
            {selectedGen ? ` • ${selectedGen.name}` : ''}
            {activeHomeroomClass ? ` (${activeHomeroomClass.name})` : ''}
          </span>
        </span>
        <span className="tabular-nums font-semibold shrink-0">
          {isSearching || isLoadingTab ? (
            <span className={`inline-flex items-center gap-1 ${accentTokens.iconText}`}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            </span>
          ) : (
            `${materials.length} / ${totalCount}`
          )}
        </span>
      </div>

      {/* 4. Daftar Materi Cards */}
      <div className="space-y-3">
        {isLoadingTab ? (
          <div className="p-10 text-center bg-white rounded-2xl border border-slate-200/80 shadow-2xs space-y-2.5">
            <Loader2 className={`w-6 h-6 animate-spin mx-auto ${accentTokens.iconText}`} />
            <p className="text-xs text-slate-500 font-medium">
              Memuat materi kurikulum...
            </p>
          </div>
        ) : (
          materials.map((mat) => {
            const isMatExpanded = accordion.isExpanded(mat.id);
            return (
              <MaterialCard
                key={mat.id}
                material={mat}
                canManage={canManage}
                userTierLevel={userTierLevel}
                userOrganizationId={userOrganizationId}
                userOrganizationName={userOrganizationName}
                parentOrganizationName={parentOrganizationName}
                scopedOrgIds={scopedOrgIds}
                accentTokens={accentTokens}
                isExpanded={isMatExpanded}
                onToggleExpand={() => accordion.toggle(mat.id)}
                cardRef={accordion.getCardRef(mat.id)}
                headerSentinelRef={
                  isMatExpanded ? accordion.headerSentinelRef : undefined
                }
                footerSentinelRef={
                  isMatExpanded ? accordion.footerSentinelRef : undefined
                }
                onEditMaterial={(m) => {
                  router.push(buildKelolaHref('materi', { materialId: m.id }));
                }}
                onDeleteMaterial={(id, title) => {
                  setDeleteConfirm({
                    isOpen: true,
                    type: 'MATERIAL',
                    id,
                    title: `Hapus Materi "${title}"?`,
                  });
                }}
                onDeleteVersion={(id, title) => {
                  setDeleteConfirm({
                    isOpen: true,
                    type: 'VERSION',
                    id,
                    title: `Hapus Seluruh Versi Wilayah "${title}"?`,
                  });
                }}
                onAddChecklistItem={(materialId, isLocal) => {
                  router.push(
                    buildKelolaHref('capaian', {
                      materialId,
                      local: isLocal ? '1' : undefined,
                    })
                  );
                }}
                onEditChecklistItem={(materialId, item) => {
                  router.push(
                    buildKelolaHref('capaian', {
                      materialId,
                      itemId: item.id,
                    })
                  );
                }}
                onDeleteChecklistItem={(itemId, title) => {
                  setDeleteConfirm({
                    isOpen: true,
                    type: 'ITEM',
                    id: itemId,
                    materialId: mat.id,
                    title: `Hapus Target Capaian "${title}"?`,
                  });
                }}
                onInspectMaterialStudents={
                  showStudentInspector
                    ? (materialId, materialTitle) =>
                        setInspectorTarget({
                          type: 'MATERIAL',
                          materialId,
                          materialTitle,
                        })
                    : undefined
                }
                onInspectChecklistStudents={
                  showStudentInspector
                    ? (materialId, checklistItemId, materialTitle, itemTitle) =>
                        setInspectorTarget({
                          type: 'CHECKLIST_ITEM',
                          materialId,
                          checklistItemId,
                          materialTitle,
                          itemTitle,
                        })
                    : undefined
                }
                onRefresh={refreshList}
              />
            );
          })
        )}

        {/* Empty State (Opsi A untuk Bulan Kosong + Search/Filter kosong) */}
        {!isLoadingTab && materials.length === 0 && !isLoadingMore && (
          <div className="p-7 sm:p-10 text-center bg-white rounded-2xl border border-dashed border-slate-200 shadow-2xs space-y-3.5">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border shadow-2xs ${accentTokens.softBadge}`}
            >
              {monthMode === 'MONTH' && !debouncedSearch && scopeFilter === 'ALL' ? (
                <CalendarDays className="w-6 h-6" />
              ) : (
                <BookOpen className="w-6 h-6" />
              )}
            </div>

            <div className="space-y-1">
              <h4 className="text-sm font-bold text-slate-900">
                {debouncedSearch
                  ? `Tidak ada materi yang cocok dengan "${debouncedSearch}"`
                  : scopeFilter !== 'ALL' || selectedFilterOrgId
                    ? 'Belum ada materi pada filter yang dipilih'
                    : monthMode === 'MONTH'
                      ? `Belum Ada Target Materi untuk ${formatFullMonthYearLabel(
                          filterMonth,
                          filterYear
                        )}`
                      : 'Belum Ada Materi untuk Jenjang Ini'}
              </h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                {debouncedSearch || scopeFilter !== 'ALL' || selectedFilterOrgId
                  ? 'Coba ubah kata kunci pencarian, periode bulan, atau reset filter di tombol Filter.'
                  : monthMode === 'MONTH'
                    ? `Jenjang ${selectedGen?.name || activeGenCode} belum memiliki jadwal target di bulan ini. Anda dapat melihat seluruh silabus atau mengatur target bulanan.`
                    : canManage
                      ? 'Mulai susun silabus kurikulum dengan menekan tombol Tambah Materi di bawah.'
                      : 'Silabus kurikulum resmi untuk jenjang ini sedang disiapkan oleh pengurus kurikulum.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {(debouncedSearch || scopeFilter !== 'ALL' || selectedFilterOrgId) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setDebouncedSearch('');
                    handleApplyFilters({
                      monthMode,
                      month: filterMonth,
                      year: filterYear,
                      scope: 'ALL',
                      filterOrgId: null,
                    });
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all cursor-pointer"
                >
                  <span>Reset Filter</span>
                </button>
              )}

              {monthMode === 'MONTH' && (
                <button
                  type="button"
                  onClick={() =>
                    handleApplyFilters({
                      monthMode: 'ALL',
                      month: filterMonth,
                      year: filterYear,
                      scope: scopeFilter,
                      filterOrgId: selectedFilterOrgId,
                    })
                  }
                  className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border font-bold text-xs shadow-2xs transition-all active:scale-95 cursor-pointer ${accentTokens.outlinePill}`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Lihat Semua Materi</span>
                </button>
              )}

              {canManage &&
                monthMode === 'MONTH' &&
                !debouncedSearch &&
                scopeFilter === 'ALL' && (
                  <Link
                    href={buildKelolaHref('target')}
                    className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border font-bold text-xs shadow-xs transition-all active:scale-95 ${accentTokens.primaryBtn}`}
                  >
                    <CalendarCheck className="w-4 h-4" />
                    <span>Atur Target Bulan Ini</span>
                  </Link>
                )}

              {canManage &&
                monthMode === 'ALL' &&
                !debouncedSearch &&
                scopeFilter === 'ALL' && (
                  <Link
                    href={buildKelolaHref('materi')}
                    className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border font-bold text-xs shadow-xs transition-all active:scale-95 ${accentTokens.primaryBtn}`}
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    <span>Tambah Materi Pertama</span>
                  </Link>
                )}
            </div>
          </div>
        )}
      </div>

      {/* Sentinel Infinite Scroll */}
      <div ref={sentinelRef} className="py-2 flex flex-col items-center justify-center">
        {isLoadingMore && (
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-slate-200 text-slate-600 text-xs font-semibold shadow-2xs animate-fade-in">
            <Loader2 className={`w-3.5 h-3.5 animate-spin ${accentTokens.iconText}`} />
            <span>Memuat materi berikutnya...</span>
          </div>
        )}

        {!hasMore && materials.length > 0 && (
          <div className="text-center text-xs text-slate-500 py-3">
            <span>• Seluruh materi kurikulum telah dimuat ({materials.length} modul) •</span>
          </div>
        )}
      </div>

      {/* Filter Bottom-Sheet Native <dialog> */}
      <KurikulumFilterSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        accent={accentTokens.filterAccent}
        monthMode={monthMode}
        month={filterMonth}
        year={filterYear}
        currentWibYear={currentWibYear}
        currentWibMonth={currentWibMonth}
        scope={scopeFilter}
        filterOrgId={selectedFilterOrgId}
        subOrganizations={subOrganizations}
        onApply={handleApplyFilters}
      />

      {/* Modal Inspeksi Progres Santri (Khusus Wali Kelas & Pengajar) */}
      <StudentProgressInspectorModal
        isOpen={Boolean(inspectorTarget)}
        onClose={() => setInspectorTarget(null)}
        target={inspectorTarget}
        genCode={activeGenCode}
        classId={selectedClassId}
        accentTokens={accentTokens}
      />

      {/* Modal Konfirmasi Hapus */}
      <DeleteConfirmModal
        isOpen={Boolean(deleteConfirm?.isOpen)}
        title={deleteConfirm?.title || 'Konfirmasi Hapus'}
        description={
          deleteConfirm?.type === 'MATERIAL'
            ? 'Materi ini beserta seluruh target capaian di dalamnya akan dihapus secara permanen dari silabus.'
            : deleteConfirm?.type === 'VERSION'
              ? 'Seluruh penyesuaian judul, deskripsi khusus, serta capaian tambahan lokal untuk materi ini akan dihapus secara permanen dan dikembalikan ke materi baku asli.'
              : 'Target capaian ini akan dihapus dari materi kurikulum.'
        }
        isPending={isDeleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteConfirm(null)}
      />

      {/* Native <dialog> Bottom Sheet - Ganti Data Anak Khusus Orang Tua */}
      <dialog
        ref={childDialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby={childSheetTitleId}
        className="sheet-dialog sheet-dialog-slide outline-none"
      >
        <div className="bg-white rounded-t-3xl sm:rounded-3xl border-t border-x sm:border border-slate-200/90 shadow-2xl overflow-hidden flex flex-col max-h-[85dvh] text-slate-900">
          <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
            <div className="w-10 h-1 rounded-full bg-slate-300" />
          </div>

          <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h1
                id={childSheetTitleId}
                className="text-sm sm:text-base font-extrabold text-slate-900"
              >
                Ganti Data Anak
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Pilih ananda untuk meninjau materi dan capaian belajar
              </p>
            </div>
            <button
              type="button"
              onClick={() => childDialogRef.current?.close()}
              className="min-w-[40px] min-h-[40px] rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer transition-colors"
              aria-label="Tutup dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
            {availableStudents.map((child) => {
              const isSelected = child.id === selectedStudentId;
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => {
                    handleSwitchStudent(child.id, child.generationCode);
                    childDialogRef.current?.close();
                  }}
                  className={`w-full min-h-[60px] p-3.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all active:scale-[0.98] cursor-pointer ${
                    isSelected
                      ? accentTokens.filterAccent.selectedChip
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center font-extrabold text-sm shrink-0 border ${
                        isSelected ? accentTokens.primaryBtn : accentTokens.softBadge
                      }`}
                    >
                      {child.fullName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 truncate">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {child.fullName}
                      </p>
                      {child.generationName && (
                        <span className="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200/60 mt-1">
                          {child.generationName}
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    className={`flex-shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${
                      isSelected
                        ? `${accentTokens.filterAccent.checkBadge} border-transparent`
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="shrink-0 border-t border-slate-100 px-4 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] bg-white">
            <button
              type="button"
              onClick={() => childDialogRef.current?.close()}
              className="w-full min-h-[42px] py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold transition-colors cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </dialog>

      <StickyAccordionPortal
        containerVariant="standard"
        isExpanded={Boolean(expandedMaterial)}
        isStickyHeaderVisible={accordion.isStickyHeaderVisible}
        isInputFocused={accordion.isInputFocused}
        title={expandedMaterial?.title ?? ''}
        subtitle={
          expandedMaterial
            ? expandedMaterial.progressSummary &&
              expandedMaterial.progressSummary.totalItems > 0
              ? expandedMaterial.progressSummary.isGroupView
                ? `${expandedMaterial.progressSummary.completedStudents || 0}/${expandedMaterial.progressSummary.totalStudents || 0} Santri Tuntas`
                : `${expandedMaterial.progressSummary.completedItems}/${expandedMaterial.progressSummary.totalItems} Capaian`
              : `${expandedMaterial.checklistItems.length} Target Capaian`
            : undefined
        }
        progressPercent={
          expandedMaterial?.progressSummary?.totalItems
            ? expandedMaterial.progressSummary.percentage
            : undefined
        }
        pillLabel="Tutup Materi"
        headerCloseLabel="Tutup"
        closeAriaLabel={
          expandedMaterial ? `Tutup materi ${expandedMaterial.title}` : 'Tutup materi'
        }
        onClose={accordion.closeAndScroll}
      />
    </div>
  );
}
