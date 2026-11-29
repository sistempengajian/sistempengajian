'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  CACHE_TTL_MS,
  MaterialFilterScope,
  MaterialWithChecklists,
  PresensiMaterialsCacheEntry,
  StudentEvaluationStatus,
  StudentItem,
  StudentProgressData,
  TargetProgressDraftEntry,
  buildMaterialsCacheKey,
  getMaterialMonths,
  getMaterialStudentStatus,
} from './types';
import {
  getMaterialCrossGenLockInfo,
  hasMaterialPlannedItems,
} from './priorityHelpers';

// In-memory cache lintas navigasi dalam sesi browser (TTL 5 menit)
const globalPresensiMaterialsCache: Record<string, PresensiMaterialsCacheEntry> = {};

interface UseEvaluationMaterialsParams {
  scheduleId: string;
  students: StudentItem[];
  currentStudent?: StudentItem;
  selectedStudentId: string;
  initialStudentId?: string;
  isBulkMode: boolean;
  bulkSelectedStudentIds: string[];
  applyToAllGenerations?: boolean;
  materials: MaterialWithChecklists[];
  plannedChecklistItemIds?: string[];
  initialProgress: StudentProgressData[];
  initialTotalMaterials?: number;
  initialHasMore?: boolean;
  initialScopeCounts?: Record<MaterialFilterScope, number>;
  generations: Array<{ id: string; name: string; code: string }>;
  currentMonth: number;
  targetProgressMap: Record<string, TargetProgressDraftEntry>;
}

/**
 * Custom hook pengelola materi kurikulum, cache per cakupan/santri, pencarian debounce, dan filter lanjutan.
 */
export function useEvaluationMaterials({
  scheduleId,
  students,
  currentStudent,
  selectedStudentId,
  initialStudentId,
  isBulkMode,
  bulkSelectedStudentIds,
  applyToAllGenerations = false,
  materials,
  plannedChecklistItemIds = [],
  initialProgress,
  initialTotalMaterials,
  initialHasMore,
  initialScopeCounts,
  generations,
  currentMonth,
  targetProgressMap,
}: UseEvaluationMaterialsParams) {
  const hasPriorityPlan = useMemo(
    () =>
      plannedChecklistItemIds.length > 0 &&
      materials.some((m) => hasMaterialPlannedItems(m, plannedChecklistItemIds)),
    [plannedChecklistItemIds, materials]
  );

  const initialScope: MaterialFilterScope = hasPriorityPlan ? 'PRIORITY' : 'SCHEDULED';

  const [materialFilterScope, setMaterialFilterScope] = useState<MaterialFilterScope>(initialScope);
  const [isFilterScopeDropdownOpen, setIsFilterScopeDropdownOpen] = useState<boolean>(false);

  // Filter Lanjutan (Modal Besar: Jenjang, Bulan, Status)
  const [isAdvancedFilterModalOpen, setIsAdvancedFilterModalOpen] = useState<boolean>(false);
  const [advancedFilterActiveTab, setAdvancedFilterActiveTab] = useState<'JENJANG' | 'BULAN' | 'STATUS'>('JENJANG');
  const [activeGenFilterIds, setActiveGenFilterIds] = useState<string[]>([]);
  const [activeMonthFilters, setActiveMonthFilters] = useState<number[]>([]);
  const [activeStatusFilters, setActiveStatusFilters] = useState<StudentEvaluationStatus[]>([]);
  const [draftGenFilterIds, setDraftGenFilterIds] = useState<string[]>([]);
  const [draftMonthFilters, setDraftMonthFilters] = useState<number[]>([]);
  const [draftStatusFilters, setDraftStatusFilters] = useState<StudentEvaluationStatus[]>([]);

  const [materialSearchQuery, setMaterialSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [isSearching, setIsSearching] = useState<boolean>(false);

  const resolvedInitialStudent = useMemo(
    () =>
      (initialStudentId ? students.find((s) => s.id === initialStudentId) : undefined) ||
      students[0],
    [initialStudentId, students]
  );

  const initialCacheKey = useMemo(() => {
    const targetGenId = resolvedInitialStudent?.generationId || null;
    const initialStuId = resolvedInitialStudent?.id || null;
    return buildMaterialsCacheKey({
      scheduleId,
      scope: initialScope,
      genId: targetGenId,
      studentId: initialStuId,
      isBulk: false,
    });
  }, [scheduleId, resolvedInitialStudent?.generationId, resolvedInitialStudent?.id, initialScope]);

  const cachedForInitial = globalPresensiMaterialsCache[initialCacheKey];
  const isInitialCachedValid = Boolean(
    cachedForInitial && Date.now() - cachedForInitial.timestamp < CACHE_TTL_MS
  );

  const [loadedMaterials, setLoadedMaterials] = useState<MaterialWithChecklists[]>(() =>
    isInitialCachedValid && cachedForInitial ? cachedForInitial.items : materials
  );
  const [totalCount, setTotalCount] = useState<number>(() =>
    isInitialCachedValid && cachedForInitial
      ? cachedForInitial.total
      : initialTotalMaterials ?? materials.length
  );
  const [hasMore, setHasMore] = useState<boolean>(() =>
    isInitialCachedValid && cachedForInitial ? cachedForInitial.hasMore : initialHasMore ?? false
  );
  const [page, setPage] = useState<number>(() =>
    isInitialCachedValid && cachedForInitial ? cachedForInitial.page : 1
  );
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [isLoadingMode, setIsLoadingMode] = useState<boolean>(false);
  const [allStudentProgress, setAllStudentProgress] = useState<StudentProgressData[]>(() =>
    isInitialCachedValid && cachedForInitial ? cachedForInitial.progress : initialProgress
  );
  const [scopeCounts, setScopeCounts] = useState<Record<MaterialFilterScope, number>>(() => ({
    PRIORITY: initialScopeCounts?.PRIORITY ?? 0,
    ALL: initialScopeCounts?.ALL ?? 0,
    GENERATION: initialScopeCounts?.GENERATION ?? 0,
    MONTHLY: initialScopeCounts?.MONTHLY ?? 0,
    SCHEDULED: initialScopeCounts?.SCHEDULED ?? 0,
    ADDITIONAL: initialScopeCounts?.ADDITIONAL ?? 0,
  }));

  const cacheRef = useRef<Record<string, PresensiMaterialsCacheEntry>>({
    ...globalPresensiMaterialsCache,
    [initialCacheKey]:
      isInitialCachedValid && cachedForInitial
        ? cachedForInitial
        : {
            items: materials,
            progress: initialProgress,
            total: initialTotalMaterials ?? materials.length,
            hasMore: initialHasMore ?? false,
            page: 1,
            timestamp: Date.now(),
            counts: initialScopeCounts,
          },
  });

  const prefetchBufferRef = useRef<Record<string, PresensiMaterialsCacheEntry>>({});
  const sentinelRef = useRef<HTMLDivElement>(null);
  const prevSearchRef = useRef<string>('');
  const prevSelectedStudentIdRef = useRef<string>(resolvedInitialStudent?.id || '');
  const wasBulkModeRef = useRef<boolean>(false);

  useEffect(() => {
    if (!globalPresensiMaterialsCache[initialCacheKey]) {
      const entry: PresensiMaterialsCacheEntry = {
        items: materials,
        progress: initialProgress,
        total: initialTotalMaterials ?? materials.length,
        hasMore: initialHasMore ?? false,
        page: 1,
        timestamp: Date.now(),
        counts: initialScopeCounts,
      };
      globalPresensiMaterialsCache[initialCacheKey] = entry;
      cacheRef.current[initialCacheKey] = entry;
    }
  }, [initialCacheKey, materials, initialProgress, initialTotalMaterials, initialHasMore, initialScopeCounts]);

  const mergeProgress = useCallback((newProgress: StudentProgressData[]) => {
    if (!newProgress || newProgress.length === 0) return;
    setAllStudentProgress((prev) => {
      const map = new Map(prev.map((p) => [`${p.studentId}_${p.checklistItemId}`, p]));
      newProgress.forEach((p) => {
        map.set(`${p.studentId}_${p.checklistItemId}`, p);
      });
      return Array.from(map.values());
    });
  }, []);

  const syncProgressToCache = useCallback(
    (schedId: string, updatedEntries: StudentProgressData[]) => {
      if (!updatedEntries || updatedEntries.length === 0) return;
      const prefix = `${schedId}_`;

      const patchStore = (store: Record<string, PresensiMaterialsCacheEntry>) => {
        Object.keys(store).forEach((key) => {
          if (!key.startsWith(prefix)) return;
          const entry = store[key];
          if (!entry) return;
          const map = new Map(
            entry.progress.map((p) => [`${p.studentId}_${p.checklistItemId}`, p])
          );
          updatedEntries.forEach((p) => {
            map.set(`${p.studentId}_${p.checklistItemId}`, p);
          });
          store[key] = { ...entry, progress: Array.from(map.values()) };
        });
      };

      patchStore(cacheRef.current);
      patchStore(globalPresensiMaterialsCache);
    },
    []
  );

  const availableGenerations = useMemo(() => {
    if (generations && generations.length > 0) {
      return generations.map((g) => ({ id: g.id, name: g.name }));
    }
    const map = new Map<string, { id: string; name: string }>();
    loadedMaterials.forEach((m) => {
      if (m.targetGenerationId && m.targetGeneration?.name) {
        map.set(m.targetGenerationId, {
          id: m.targetGenerationId,
          name: m.targetGeneration.name,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [generations, loadedMaterials]);

  const openAdvancedFilterModal = useCallback(() => {
    setDraftGenFilterIds([...activeGenFilterIds]);
    setDraftMonthFilters([...activeMonthFilters]);
    setDraftStatusFilters([...activeStatusFilters]);
    setIsAdvancedFilterModalOpen(true);
  }, [activeGenFilterIds, activeMonthFilters, activeStatusFilters]);

  const handleResetDraftFilters = useCallback(() => {
    setDraftGenFilterIds([]);
    setDraftMonthFilters([]);
    setDraftStatusFilters([]);
  }, []);

  const totalActiveAdvancedFilters =
    activeGenFilterIds.length + activeMonthFilters.length + activeStatusFilters.length;
  const totalDraftAdvancedFilters =
    draftGenFilterIds.length + draftMonthFilters.length + draftStatusFilters.length;

  // Sinkronisasi materi & progres ketika santri mandiri berubah atau baru keluar dari mode massal
  useEffect(() => {
    const exitedBulkMode = wasBulkModeRef.current && !isBulkMode;
    wasBulkModeRef.current = isBulkMode;

    if (isBulkMode || !selectedStudentId) return;

    const isDifferentStudent = prevSelectedStudentIdRef.current !== selectedStudentId;
    if (!isDifferentStudent && !exitedBulkMode) return;

    prevSelectedStudentIdRef.current = selectedStudentId;

    if (activeGenFilterIds.length > 0 || activeMonthFilters.length > 0) {
      let isCancelled = false;
      setIsLoadingMode(true);
      const fetchFilteredForStudent = async () => {
        try {
          const params = new URLSearchParams({
            scheduleId,
            scope: 'ALL',
            page: '1',
            limit: '100',
            studentId: selectedStudentId,
          });
          if (activeGenFilterIds.length > 0) params.set('generationIds', activeGenFilterIds.join(','));
          if (activeMonthFilters.length > 0) params.set('months', activeMonthFilters.join(','));

          const res = await fetch(`/api/presensi/materials?${params.toString()}`);
          const data = await res.json();
          if (!isCancelled && data.success) {
            setLoadedMaterials(data.items);
            setTotalCount(data.total);
            setHasMore(data.hasMore);
            setPage(1);
            mergeProgress(data.progress);
            if (data.counts) setScopeCounts(data.counts);
          }
        } catch (err) {
          console.error('Gagal memperbarui filter lanjutan untuk santri:', err);
        } finally {
          if (!isCancelled) setIsLoadingMode(false);
        }
      };
      fetchFilteredForStudent();
      return () => {
        isCancelled = true;
      };
    }

    const targetGenId = currentStudent?.generationId || null;
    const cacheKey = buildMaterialsCacheKey({
      scheduleId,
      scope: materialFilterScope,
      genId: targetGenId,
      studentId: selectedStudentId,
      isBulk: false,
    });
    const cached = cacheRef.current[cacheKey] || globalPresensiMaterialsCache[cacheKey];

    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      setLoadedMaterials(cached.items);
      setTotalCount(cached.total);
      setHasMore(cached.hasMore);
      setPage(cached.page);
      mergeProgress(cached.progress);
      if (cached.counts) setScopeCounts(cached.counts);
      return;
    }

    let isCancelled = false;
    setIsLoadingMode(true);

    const fetchStudentMaterials = async () => {
      try {
        const params = new URLSearchParams({
          scheduleId,
          scope: materialFilterScope,
          page: '1',
          limit: materialFilterScope === 'ALL' ? '20' : '100',
          studentId: selectedStudentId,
        });
        if (targetGenId) params.set('generationId', targetGenId);

        const res = await fetch(`/api/presensi/materials?${params.toString()}`);
        const data = await res.json();

        if (!isCancelled && data.success) {
          const entry: PresensiMaterialsCacheEntry = {
            items: data.items,
            progress: data.progress,
            total: data.total,
            hasMore: data.hasMore,
            page: 1,
            timestamp: Date.now(),
            counts: data.counts,
          };
          cacheRef.current[cacheKey] = entry;
          globalPresensiMaterialsCache[cacheKey] = entry;

          setLoadedMaterials(data.items);
          setTotalCount(data.total);
          setHasMore(data.hasMore);
          setPage(1);
          mergeProgress(data.progress);
          if (data.counts) setScopeCounts(data.counts);
        }
      } catch (err) {
        console.error('Gagal memuat materi santri terpilih:', err);
      } finally {
        if (!isCancelled) setIsLoadingMode(false);
      }
    };

    fetchStudentMaterials();

    return () => {
      isCancelled = true;
    };
  }, [
    selectedStudentId,
    currentStudent?.generationId,
    materialFilterScope,
    isBulkMode,
    scheduleId,
    activeGenFilterIds,
    activeMonthFilters,
    mergeProgress,
  ]);

  const handleSelectScope = useCallback(
    async (scope: MaterialFilterScope, options?: { forceBulk?: boolean }) => {
      setMaterialFilterScope(scope);
      setIsFilterScopeDropdownOpen(false);

      const effectiveBulk = options?.forceBulk !== undefined ? options.forceBulk : isBulkMode;
      const targetGenId = effectiveBulk ? undefined : currentStudent?.generationId;
      const stuId = effectiveBulk ? undefined : selectedStudentId;
      const cacheKey = buildMaterialsCacheKey({
        scheduleId,
        scope,
        genId: targetGenId,
        studentId: stuId,
        isBulk: effectiveBulk,
      });
      const cached = cacheRef.current[cacheKey] || globalPresensiMaterialsCache[cacheKey];

      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        setLoadedMaterials(cached.items);
        setTotalCount(cached.total);
        setHasMore(cached.hasMore);
        setPage(cached.page);
        mergeProgress(cached.progress);
        if (cached.counts) setScopeCounts(cached.counts);
        return;
      }

      setIsLoadingMode(true);
      try {
        const params = new URLSearchParams({
          scheduleId,
          scope,
          page: '1',
          limit: scope === 'ALL' ? '20' : '100',
        });
        if (targetGenId) params.set('generationId', targetGenId);
        if (stuId) params.set('studentId', stuId);
        if (effectiveBulk) params.set('includePresentProgress', 'true');

        const res = await fetch(`/api/presensi/materials?${params.toString()}`);
        const data = await res.json();
        if (data.success) {
          const entry: PresensiMaterialsCacheEntry = {
            items: data.items,
            progress: data.progress,
            total: data.total,
            hasMore: data.hasMore,
            page: 1,
            timestamp: Date.now(),
            counts: data.counts,
          };
          cacheRef.current[cacheKey] = entry;
          globalPresensiMaterialsCache[cacheKey] = entry;

          setLoadedMaterials(data.items);
          setTotalCount(data.total);
          setHasMore(data.hasMore);
          setPage(1);
          mergeProgress(data.progress);
          if (data.counts) setScopeCounts(data.counts);
        }
      } catch (err) {
        console.error('Gagal memuat materi cakupan:', err);
      } finally {
        setIsLoadingMode(false);
      }
    },
    [scheduleId, currentStudent?.generationId, selectedStudentId, isBulkMode, mergeProgress]
  );

  const syncAdvancedFiltersWithServer = useCallback(
    async (genIds: string[], monthIds: number[]) => {
      if (genIds.length === 0 && monthIds.length === 0) {
        await handleSelectScope(materialFilterScope);
        return;
      }

      setIsLoadingMode(true);
      try {
        const params = new URLSearchParams({
          scheduleId,
          scope: 'ALL',
          page: '1',
          limit: '100',
        });
        if (genIds.length > 0) params.set('generationIds', genIds.join(','));
        if (monthIds.length > 0) params.set('months', monthIds.join(','));
        if (isBulkMode) {
          params.set('includePresentProgress', 'true');
        } else if (selectedStudentId) {
          params.set('studentId', selectedStudentId);
        }

        const res = await fetch(`/api/presensi/materials?${params.toString()}`);
        const data = await res.json();
        if (data.success) {
          setLoadedMaterials(data.items);
          setTotalCount(data.total);
          setHasMore(data.hasMore);
          setPage(1);
          mergeProgress(data.progress);
          if (data.counts) setScopeCounts(data.counts);
        }
      } catch (err) {
        console.error('Gagal menerapkan filter lanjutan:', err);
      } finally {
        setIsLoadingMode(false);
      }
    },
    [scheduleId, isBulkMode, selectedStudentId, mergeProgress, handleSelectScope, materialFilterScope]
  );

  const handleApplyAdvancedFilters = useCallback(async () => {
    setActiveGenFilterIds(draftGenFilterIds);
    setActiveMonthFilters(draftMonthFilters);
    setActiveStatusFilters(draftStatusFilters);
    setIsAdvancedFilterModalOpen(false);
    await syncAdvancedFiltersWithServer(draftGenFilterIds, draftMonthFilters);
  }, [draftGenFilterIds, draftMonthFilters, draftStatusFilters, syncAdvancedFiltersWithServer]);

  const handleClearAllActiveFilters = useCallback(() => {
    setActiveGenFilterIds([]);
    setActiveMonthFilters([]);
    setActiveStatusFilters([]);
    handleSelectScope(materialFilterScope);
  }, [handleSelectScope, materialFilterScope]);

  const resetPrevSelectedStudent = useCallback(() => {
    prevSelectedStudentIdRef.current = '';
  }, []);

  const loadMore = useCallback(async () => {
    if (isLoadingMore || !hasMore || isLoadingMode || materialFilterScope !== 'ALL') return;

    setIsLoadingMore(true);
    const nextPage = page + 1;
    const baseKey = buildMaterialsCacheKey({
      scheduleId,
      scope: materialFilterScope,
      studentId: isBulkMode ? undefined : selectedStudentId,
      isBulk: isBulkMode,
      search: debouncedSearch,
    });
    const prefetchKey = `${baseKey}_P${nextPage}`;
    const prefetched = prefetchBufferRef.current[prefetchKey];

    if (prefetched && Date.now() - prefetched.timestamp < CACHE_TTL_MS) {
      setLoadedMaterials((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const newItems = prefetched.items.filter((m) => !existingIds.has(m.id));
        const updated = [...prev, ...newItems];

        const entry: PresensiMaterialsCacheEntry = {
          items: updated,
          progress: [...allStudentProgress, ...prefetched.progress],
          total: prefetched.total,
          hasMore: prefetched.hasMore,
          page: nextPage,
          timestamp: Date.now(),
        };
        cacheRef.current[baseKey] = entry;
        globalPresensiMaterialsCache[baseKey] = entry;
        return updated;
      });

      setHasMore(prefetched.hasMore);
      setPage(nextPage);
      setTotalCount(prefetched.total);
      mergeProgress(prefetched.progress);
      delete prefetchBufferRef.current[prefetchKey];
      setIsLoadingMore(false);
      return;
    }

    try {
      const params = new URLSearchParams({
        scheduleId,
        scope: 'ALL',
        page: String(nextPage),
        limit: '20',
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (isBulkMode) {
        params.set('includePresentProgress', 'true');
      } else if (selectedStudentId) {
        params.set('studentId', selectedStudentId);
      }

      const res = await fetch(`/api/presensi/materials?${params.toString()}`);
      const data = await res.json();

      if (data.success) {
        setLoadedMaterials((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const newItems = (data.items as MaterialWithChecklists[]).filter((m) => !existingIds.has(m.id));
          const updated = [...prev, ...newItems];

          const entry: PresensiMaterialsCacheEntry = {
            items: updated,
            progress: [...allStudentProgress, ...data.progress],
            total: data.total,
            hasMore: data.hasMore,
            page: nextPage,
            timestamp: Date.now(),
          };
          cacheRef.current[baseKey] = entry;
          globalPresensiMaterialsCache[baseKey] = entry;
          return updated;
        });

        setHasMore(data.hasMore);
        setPage(nextPage);
        setTotalCount(data.total);
        mergeProgress(data.progress);
      }
    } catch (err) {
      console.error('Failed to load more materials:', err);
    } finally {
      setIsLoadingMore(false);
    }
  }, [
    isLoadingMore,
    hasMore,
    isLoadingMode,
    materialFilterScope,
    page,
    scheduleId,
    isBulkMode,
    debouncedSearch,
    selectedStudentId,
    allStudentProgress,
    mergeProgress,
  ]);

  const prefetchNextBatch = useCallback(async () => {
    if (isLoadingMore || !hasMore || isLoadingMode || materialFilterScope !== 'ALL' || isSearching) return;

    const nextPage = page + 1;
    const prefetchKey = `${buildMaterialsCacheKey({
      scheduleId,
      scope: 'ALL',
      studentId: isBulkMode ? undefined : selectedStudentId,
      isBulk: isBulkMode,
      search: debouncedSearch,
    })}_P${nextPage}`;
    if (prefetchBufferRef.current[prefetchKey]) return;

    try {
      const params = new URLSearchParams({
        scheduleId,
        scope: 'ALL',
        page: String(nextPage),
        limit: '20',
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (isBulkMode) {
        params.set('includePresentProgress', 'true');
      } else if (selectedStudentId) {
        params.set('studentId', selectedStudentId);
      }

      const res = await fetch(`/api/presensi/materials?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        prefetchBufferRef.current[prefetchKey] = {
          items: data.items,
          progress: data.progress,
          total: data.total,
          hasMore: data.hasMore,
          page: nextPage,
          timestamp: Date.now(),
        };
        mergeProgress(data.progress);
      }
    } catch {
      // Abaikan error prefetch latar belakang
    }
  }, [
    isLoadingMore,
    hasMore,
    isLoadingMode,
    materialFilterScope,
    isSearching,
    page,
    scheduleId,
    isBulkMode,
    debouncedSearch,
    selectedStudentId,
    mergeProgress,
  ]);

  useEffect(() => {
    if (
      !hasMore ||
      isLoadingMore ||
      isLoadingMode ||
      materialFilterScope === 'SCHEDULED' ||
      materialFilterScope === 'PRIORITY'
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          prefetchNextBatch();
        }
      },
      { root: null, rootMargin: '150px', threshold: 0.1 }
    );

    const currentSentinel = sentinelRef.current;
    if (currentSentinel) observer.observe(currentSentinel);

    return () => {
      if (currentSentinel) observer.unobserve(currentSentinel);
      observer.disconnect();
    };
  }, [hasMore, isLoadingMore, isLoadingMode, materialFilterScope, prefetchNextBatch]);

  useEffect(() => {
    setIsSearching(true);
    const handler = setTimeout(() => {
      setDebouncedSearch(materialSearchQuery);
      setIsSearching(false);
    }, 300);

    return () => clearTimeout(handler);
  }, [materialSearchQuery]);

  useEffect(() => {
    let isCancelled = false;

    const performSearch = async () => {
      if (materialFilterScope === 'SCHEDULED' || materialFilterScope === 'PRIORITY') return;

      const targetGenId = !isBulkMode && materialFilterScope === 'GENERATION'
        ? currentStudent?.generationId
        : undefined;

      const baseCacheKey = buildMaterialsCacheKey({
        scheduleId,
        scope: materialFilterScope,
        genId: targetGenId,
        studentId: isBulkMode ? undefined : selectedStudentId,
        isBulk: isBulkMode,
      });

      if (!debouncedSearch) {
        if (prevSearchRef.current) {
          prevSearchRef.current = '';
          const cached = cacheRef.current[baseCacheKey] || globalPresensiMaterialsCache[baseCacheKey];
          if (cached) {
            setLoadedMaterials(cached.items);
            setTotalCount(cached.total);
            setHasMore(cached.hasMore);
            setPage(cached.page);
            mergeProgress(cached.progress);
          }
        }
        return;
      }
      prevSearchRef.current = debouncedSearch;

      const searchCacheKey = buildMaterialsCacheKey({
        scheduleId,
        scope: materialFilterScope,
        genId: targetGenId,
        studentId: isBulkMode ? undefined : selectedStudentId,
        isBulk: isBulkMode,
        search: debouncedSearch,
      });
      const cachedSearch = cacheRef.current[searchCacheKey] || globalPresensiMaterialsCache[searchCacheKey];
      if (cachedSearch && Date.now() - cachedSearch.timestamp < CACHE_TTL_MS) {
        setLoadedMaterials(cachedSearch.items);
        setTotalCount(cachedSearch.total);
        setHasMore(cachedSearch.hasMore);
        setPage(cachedSearch.page);
        mergeProgress(cachedSearch.progress);
        return;
      }

      setIsLoadingMore(true);
      try {
        const params = new URLSearchParams({
          scheduleId,
          scope: materialFilterScope,
          page: '1',
          limit: '20',
          search: debouncedSearch,
        });
        if (targetGenId) params.set('generationId', targetGenId);
        if (isBulkMode) {
          params.set('includePresentProgress', 'true');
        } else if (selectedStudentId) {
          params.set('studentId', selectedStudentId);
        }

        const res = await fetch(`/api/presensi/materials?${params.toString()}`);
        const data = await res.json();

        if (!isCancelled && data.success) {
          const entry: PresensiMaterialsCacheEntry = {
            items: data.items,
            progress: data.progress,
            total: data.total,
            hasMore: data.hasMore,
            page: 1,
            timestamp: Date.now(),
            counts: data.counts,
          };
          cacheRef.current[searchCacheKey] = entry;
          globalPresensiMaterialsCache[searchCacheKey] = entry;

          setLoadedMaterials(data.items);
          setTotalCount(data.total);
          setHasMore(data.hasMore);
          setPage(1);
          mergeProgress(data.progress);
        }
      } catch (err) {
        console.error('Failed to search materials:', err);
      } finally {
        if (!isCancelled) setIsLoadingMore(false);
      }
    };

    performSearch();

    return () => {
      isCancelled = true;
    };
  }, [
    debouncedSearch,
    materialFilterScope,
    currentStudent?.generationId,
    scheduleId,
    selectedStudentId,
    isBulkMode,
    mergeProgress,
  ]);

  useEffect(() => {
    const idleTimer = setTimeout(async () => {
      if (
        !isBulkMode &&
        (materialFilterScope === 'SCHEDULED' || materialFilterScope === 'PRIORITY') &&
        currentStudent?.generationId
      ) {
        const genKey = buildMaterialsCacheKey({
          scheduleId,
          scope: 'GENERATION',
          genId: currentStudent.generationId,
          studentId: selectedStudentId,
          isBulk: false,
        });
        if (!cacheRef.current[genKey] && !globalPresensiMaterialsCache[genKey]) {
          try {
            const params = new URLSearchParams({
              scheduleId,
              scope: 'GENERATION',
              generationId: currentStudent.generationId,
              page: '1',
              limit: '100',
            });
            if (selectedStudentId) params.set('studentId', selectedStudentId);
            const res = await fetch(`/api/presensi/materials?${params.toString()}`);
            const data = await res.json();
            if (data.success) {
              const entry: PresensiMaterialsCacheEntry = {
                items: data.items,
                progress: data.progress,
                total: data.total,
                hasMore: false,
                page: 1,
                timestamp: Date.now(),
                counts: data.counts,
              };
              cacheRef.current[genKey] = entry;
              globalPresensiMaterialsCache[genKey] = entry;
              mergeProgress(data.progress);
            }
          } catch {
            // Abaikan error prefetch latar belakang
          }
        }
        return;
      }

      if (materialFilterScope === 'ALL' && hasMore && !isLoadingMore && !isLoadingMode && !materialSearchQuery) {
        const nextPage = page + 1;
        const prefetchKey = `${buildMaterialsCacheKey({
          scheduleId,
          scope: 'ALL',
          studentId: isBulkMode ? undefined : selectedStudentId,
          isBulk: isBulkMode,
        })}_P${nextPage}`;
        if (!prefetchBufferRef.current[prefetchKey]) {
          try {
            const params = new URLSearchParams({
              scheduleId,
              scope: 'ALL',
              page: String(nextPage),
              limit: '20',
            });
            if (isBulkMode) {
              params.set('includePresentProgress', 'true');
            } else if (selectedStudentId) {
              params.set('studentId', selectedStudentId);
            }

            const res = await fetch(`/api/presensi/materials?${params.toString()}`);
            const data = await res.json();
            if (data.success) {
              prefetchBufferRef.current[prefetchKey] = {
                items: data.items,
                progress: data.progress,
                total: data.total,
                hasMore: data.hasMore,
                page: nextPage,
                timestamp: Date.now(),
              };
              mergeProgress(data.progress);
            }
          } catch {
            // Abaikan error prefetch latar belakang
          }
        }
      }
    }, 1800);

    return () => clearTimeout(idleTimer);
  }, [
    materialFilterScope,
    hasMore,
    isLoadingMore,
    isLoadingMode,
    materialSearchQuery,
    page,
    scheduleId,
    isBulkMode,
    currentStudent?.generationId,
    selectedStudentId,
    mergeProgress,
  ]);

  const filteredMaterials = useMemo(() => {
    let list = loadedMaterials;
    const isCustomGenOrMonthActive = activeGenFilterIds.length > 0 || activeMonthFilters.length > 0;

    if (!isCustomGenOrMonthActive) {
      if (materialFilterScope === 'PRIORITY') {
        list = list.filter((m) => hasMaterialPlannedItems(m, plannedChecklistItemIds));
      } else if (isBulkMode) {
        const selectedGenIds = new Set<string>();
        students.forEach((s) => {
          if (bulkSelectedStudentIds.includes(s.id) && s.generationId) {
            selectedGenIds.add(s.generationId);
          }
        });

        list = list.filter((m) => {
          if (!m.targetGenerationId) return true;
          return selectedGenIds.size === 0 || selectedGenIds.has(m.targetGenerationId);
        });

        if (materialFilterScope === 'MONTHLY') {
          list = list.filter((m) => m.isMonthlyTarget || getMaterialMonths(m).includes(currentMonth));
        } else if (materialFilterScope === 'ADDITIONAL') {
          list = list.filter(
            (m) =>
              !m.targetGenerationId ||
              (m.isScheduled && !m.isMonthlyTarget && !getMaterialMonths(m).includes(currentMonth))
          );
        }
      } else {
        if (materialFilterScope === 'SCHEDULED') {
          const scheduled = list.filter((m) => m.isScheduled);
          const baseScheduled = scheduled.length > 0 ? scheduled : list;
          if (currentStudent?.generationId) {
            list = baseScheduled.filter(
              (m) => !m.targetGenerationId || m.targetGenerationId === currentStudent.generationId
            );
          } else {
            list = baseScheduled;
          }
        } else if (materialFilterScope === 'MONTHLY') {
          if (currentStudent?.generationId) {
            list = list.filter(
              (m) =>
                (!m.targetGenerationId || m.targetGenerationId === currentStudent.generationId) &&
                (m.isMonthlyTarget || getMaterialMonths(m).includes(currentMonth))
            );
          } else {
            list = list.filter((m) => m.isMonthlyTarget || getMaterialMonths(m).includes(currentMonth));
          }
        } else if (materialFilterScope === 'ADDITIONAL') {
          list = list.filter(
            (m) =>
              !m.targetGenerationId ||
              (m.isScheduled && !m.isMonthlyTarget && !getMaterialMonths(m).includes(currentMonth))
          );
        } else if (materialFilterScope === 'GENERATION') {
          if (currentStudent?.generationId) {
            list = list.filter(
              (m) => !m.targetGenerationId || m.targetGenerationId === currentStudent.generationId
            );
          }
        }
      }
    }

    if (activeGenFilterIds.length > 0) {
      list = list.filter((m) => {
        if (!m.targetGenerationId) return true;
        return activeGenFilterIds.includes(m.targetGenerationId);
      });
    }

    if (activeMonthFilters.length > 0) {
      list = list.filter((m) => {
        const matMonths = getMaterialMonths(m);
        if (matMonths.length === 0) {
          return Boolean(m.isMonthlyTarget && activeMonthFilters.includes(currentMonth));
        }
        return matMonths.some((month) => activeMonthFilters.includes(month));
      });
    }

    if (activeStatusFilters.length > 0) {
      list = list.filter((m) => {
        const status = getMaterialStudentStatus(m, targetProgressMap);
        return activeStatusFilters.includes(status);
      });
    }

    const query = materialSearchQuery.trim().toLowerCase();
    if (query) {
      list = list.filter(
        (m) =>
          m.title.toLowerCase().includes(query) ||
          (m.description && m.description.toLowerCase().includes(query)) ||
          (m.targetGeneration?.name && m.targetGeneration.name.toLowerCase().includes(query)) ||
          m.checklistItems.some((item) => item.itemTitle.toLowerCase().includes(query))
      );
    }

    return [...list].sort((a, b) => {
      if (materialFilterScope === 'PRIORITY') {
        const lockA = getMaterialCrossGenLockInfo({
          mat: a,
          scope: materialFilterScope,
          isBulkMode,
          currentStudent,
          students,
          bulkSelectedStudentIds,
          applyToAllGenerations,
        }).isLocked;
        const lockB = getMaterialCrossGenLockInfo({
          mat: b,
          scope: materialFilterScope,
          isBulkMode,
          currentStudent,
          students,
          bulkSelectedStudentIds,
          applyToAllGenerations,
        }).isLocked;
        if (lockA !== lockB) return lockA ? 1 : -1;
      }

      const aIsGeneral = !a.targetGenerationId;
      const bIsGeneral = !b.targetGenerationId;
      if (aIsGeneral && !bIsGeneral) return -1;
      if (!aIsGeneral && bIsGeneral) return 1;

      if (aIsGeneral && bIsGeneral) {
        return (a.slotIndex ?? 0) - (b.slotIndex ?? 0);
      }

      const aGenName = a.targetGeneration?.name || '';
      const bGenName = b.targetGeneration?.name || '';
      if (aGenName !== bGenName) {
        return aGenName.localeCompare(bGenName);
      }

      return a.isMandatoryForTarget ? -1 : 1;
    });
  }, [
    loadedMaterials,
    materialFilterScope,
    plannedChecklistItemIds,
    activeGenFilterIds,
    activeMonthFilters,
    activeStatusFilters,
    materialSearchQuery,
    currentStudent,
    isBulkMode,
    bulkSelectedStudentIds,
    students,
    applyToAllGenerations,
    currentMonth,
    targetProgressMap,
  ]);

  return {
    hasPriorityPlan,
    materialFilterScope,
    isFilterScopeDropdownOpen,
    setIsFilterScopeDropdownOpen,
    isAdvancedFilterModalOpen,
    setIsAdvancedFilterModalOpen,
    advancedFilterActiveTab,
    setAdvancedFilterActiveTab,
    activeGenFilterIds,
    setActiveGenFilterIds,
    activeMonthFilters,
    setActiveMonthFilters,
    activeStatusFilters,
    setActiveStatusFilters,
    draftGenFilterIds,
    setDraftGenFilterIds,
    draftMonthFilters,
    setDraftMonthFilters,
    draftStatusFilters,
    setDraftStatusFilters,
    totalActiveAdvancedFilters,
    totalDraftAdvancedFilters,
    openAdvancedFilterModal,
    handleResetDraftFilters,
    syncAdvancedFiltersWithServer,
    handleApplyAdvancedFilters,
    handleClearAllActiveFilters,
    materialSearchQuery,
    setMaterialSearchQuery,
    debouncedSearch,
    setDebouncedSearch,
    isSearching,
    loadedMaterials,
    filteredMaterials,
    totalCount,
    hasMore,
    isLoadingMore,
    isLoadingMode,
    allStudentProgress,
    mergeProgress,
    syncProgressToCache,
    scopeCounts,
    availableGenerations,
    handleSelectScope,
    loadMore,
    sentinelRef,
    resetPrevSelectedStudent,
  };
}
