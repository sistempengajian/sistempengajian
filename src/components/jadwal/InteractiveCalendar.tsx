'use client';

import React, { useState, useTransition, useMemo, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Plus,
  CalendarDays,
  List,
  Search,
  SlidersHorizontal,
  CalendarCheck,
  QrCode,
  X,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { TierLevel, ScheduleStatus } from '@prisma/client';
import { deleteSchedule, updateScheduleStatus } from '@/app/(protected)/jadwal/actions';
import ScheduleCard, { ScheduleItem } from './ScheduleCard';
import type { ScheduleNotificationData } from './ScheduleChangeNotificationModal';
import JadwalFilterSheet from './JadwalFilterSheet';
import SessionListSheet from './SessionListSheet';
import {
  AGENDA_TIME_FILTER_OPTIONS,
  CALENDAR_ACCENT_MAP,
  EMPTY_JADWAL_FILTERS,
  JadwalFilterState,
  ROLE_SCOPE_FILTER_OPTIONS,
  STATUS_FILTER_OPTIONS,
  TIER_FILTER_OPTIONS,
  type AgendaTimeFilterValue,
  applyScheduleFilters,
  countActiveFilters,
  filterAndSortAgendaSchedules,
  getStartOfTodayWibMs,
} from './jadwalFilterUtils';
import { getRoleRollingTheme, getRoleTheme, type RoleTheme } from '@/lib/theme';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';
import { filterValidIds, isOneOf } from '@/lib/filter-storage';
import { formatWibDateInput } from '@/lib/schedule-wib';
import {
  mergeScheduleItemsById,
  parseYearMonth,
  shiftYearMonth,
} from '@/app/(protected)/jadwal/lib/jadwal-window-utils';

interface JadwalPersistedFilters extends Record<string, unknown> {
  yearMonth: string;
  selectedDay: number;
  viewMode: 'calendar' | 'agenda';
  agendaTimeFilter: AgendaTimeFilterValue;
  searchQuery: string;
  appliedFilters: JadwalFilterState;
}

const VALID_JADWAL_VIEW_MODES = ['calendar', 'agenda'] as const;
const VALID_AGENDA_TIME_VALUES = AGENDA_TIME_FILTER_OPTIONS.map((o) => o.value);
const VALID_TIER_VALUES = TIER_FILTER_OPTIONS.map((o) => o.value);
const VALID_STATUS_VALUES = STATUS_FILTER_OPTIONS.map((o) => o.value);
const VALID_ROLE_SCOPE_VALUES = ROLE_SCOPE_FILTER_OPTIONS.map((o) => o.value);

const ScheduleFormModal = dynamic(() => import('./ScheduleFormModal'), {
  ssr: false,
});
const ScheduleChangeNotificationModal = dynamic(
  () => import('./ScheduleChangeNotificationModal'),
  { ssr: false }
);
const ReportScheduleIssueModal = dynamic(
  () => import('./ReportScheduleIssueModal'),
  { ssr: false }
);
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmModal';

export interface AvailableTeacher {
  id: string;
  fullName: string;
  nickname?: string | null;
  organizationId?: string | null;
}

export interface AvailableClass {
  id: string;
  name: string;
  tierLevel: TierLevel;
  organizationId?: string;
  organizationName?: string | null;
  generationId?: string | null;
  studentCount?: number;
  generation?: {
    id?: string;
    name: string;
  } | null;
}

export interface AvailableMaterial {
  id: string;
  title: string;
  targetGeneration?: {
    id?: string;
    name: string;
  } | null;
}

export interface AvailableGeneration {
  id: string;
  name: string;
  code: string;
  color?: string | null;
}

export interface ScopedOrganization {
  id: string;
  name: string;
  type: TierLevel;
  parentId?: string | null;
}

interface InteractiveCalendarProps {
  schedules: ScheduleItem[];
  initialLoadedMonths?: string[];
  initialCenterMonth?: string;
  availableTeachers?: AvailableTeacher[];
  availableClasses?: AvailableClass[];
  availableMaterials?: AvailableMaterial[];
  availableGenerations?: AvailableGeneration[];
  scopedOrganizations?: ScopedOrganization[];
  currentUserOrgId?: string | null;
  canManage?: boolean;
  canPropose?: boolean;
  currentUserId?: string | null;
  userTierLevel?: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  roleCodes?: string[];
  activeRole?: 'manage' | 'teacher' | 'parent' | 'student';
  theme?: RoleTheme;
  pendingIssuesTotalCount?: number;
}

const AGENDA_DATE_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Jakarta',
});

interface FloatingCreateScheduleFabProps {
  anchorRef: React.RefObject<HTMLDivElement | null>;
  hidden: boolean;
  canManage: boolean;
  buttonClassName: string;
  onClick: () => void;
}

/**
 * Tombol FAB mobile terisolasi agar IntersectionObserver saat scroll
 * tidak memicu re-render daftar kalender atau ratusan kartu Agenda.
 */
const FloatingCreateScheduleFab = React.memo(function FloatingCreateScheduleFab({
  anchorRef,
  hidden,
  canManage,
  buttonClassName,
  onClick,
}: FloatingCreateScheduleFabProps) {
  const [isScrolledPast, setIsScrolledPast] = useState(false);

  useEffect(() => {
    const target = anchorRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        const nextVisible = !entry.isIntersecting && entry.boundingClientRect.top < 80;
        setIsScrolledPast((prev) => (prev === nextVisible ? prev : nextVisible));
      },
      { rootMargin: '-64px 0px 0px 0px', threshold: 0 }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [anchorRef]);

  const visible = isScrolledPast && !hidden;

  return (
    <div
      aria-hidden={!visible}
      className={`fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom)+var(--pwa-banner-clearance,0px))] right-4 sm:hidden z-30 transition-[transform,opacity] duration-200 ease-out will-change-transform ${
        visible
          ? 'opacity-100 translate-y-0 pointer-events-auto'
          : 'opacity-0 translate-y-4 pointer-events-none'
      }`}
    >
      <button
        type="button"
        tabIndex={visible ? 0 : -1}
        onClick={onClick}
        className={`min-h-[44px] flex items-center gap-2 px-4 py-2.5 ${buttonClassName} text-white rounded-2xl font-bold text-xs shadow-lg border active:scale-95 transition-transform cursor-pointer`}
      >
        <Plus className="w-4 h-4" />
        <span>{canManage ? 'Buat Jadwal' : 'Ajukan Jadwal'}</span>
      </button>
    </div>
  );
});

export default function InteractiveCalendar({
  schedules = [],
  initialLoadedMonths = [],
  initialCenterMonth,
  availableTeachers = [],
  availableClasses = [],
  availableMaterials = [],
  availableGenerations = [],
  scopedOrganizations = [],
  currentUserOrgId = null,
  canManage = false,
  canPropose = false,
  currentUserId = null,
  userTierLevel,
  roleCodes = [],
  activeRole,
  theme,
  pendingIssuesTotalCount = 0,
}: InteractiveCalendarProps) {
  const router = useRouter();
  const [currentDate, setCurrentDate] = useState(() => {
    const parsed = parseYearMonth(initialCenterMonth);
    if (parsed) {
      return new Date(parsed.year, parsed.month - 1, 1);
    }
    return new Date();
  });
  const [selectedDay, setSelectedDay] = useState<number>(new Date().getDate());
  const [viewMode, setViewMode] = useState<'calendar' | 'agenda'>('calendar');
  const [agendaTimeFilter, setAgendaTimeFilter] = useState<AgendaTimeFilterValue>('UPCOMING');
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [isSessionSheetExpanded, setIsSessionSheetExpanded] = useState(false);

  // Client Month-Window Cache + Cursor Agenda State
  const [scheduleItems, setScheduleItems] = useState<ScheduleItem[]>(schedules);
  const loadedMonthsRef = useRef<Set<string>>(new Set(initialLoadedMonths));
  const inFlightMonthsRef = useRef<Set<string>>(new Set());
  const [isLoadingMonthWindow, setIsLoadingMonthWindow] = useState(false);
  const navDirectionRef = useRef<-1 | 1>(1);
  const agendaSentinelRef = useRef<HTMLDivElement>(null);
  const [hasMorePastAgenda, setHasMorePastAgenda] = useState(true);
  const [hasMoreUpcomingAgenda, setHasMoreUpcomingAgenda] = useState(true);
  const [isLoadingMoreAgenda, setIsLoadingMoreAgenda] = useState(false);
  const inFlightAgendaRef = useRef(false);
  const hasAutoFetchedPastRef = useRef(false);

  const resolvedTheme = theme || getRoleTheme(roleCodes);
  const accent = CALENDAR_ACCENT_MAP[resolvedTheme.roleKey] || CALENDAR_ACCENT_MAP.PENGAJAR;
  const rollingTheme = getRoleRollingTheme(roleCodes);

  // Filter States (Multi-select bergaya Shopee)
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<JadwalFilterState>(EMPTY_JADWAL_FILTERS);

  // Modal & Mobile FAB Anchor States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [scheduleToEdit, setScheduleToEdit] = useState<ScheduleItem | null>(null);
  const [scheduleToDuplicate, setScheduleToDuplicate] = useState<ScheduleItem | null>(null);
  const [issueScheduleTarget, setIssueScheduleTarget] = useState<ScheduleItem | null>(null);
  const [notificationModalData, setNotificationModalData] =
    useState<ScheduleNotificationData | null>(null);
  const topActionsRef = useRef<HTMLDivElement>(null);
  const [, startTransition] = useTransition();
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const { open: openConfirm, ConfirmModalComponent } = useConfirm();

  // Prefetch Program Rolling Hub agar transisi 1-pintu dari kalender instan
  useEffect(() => {
    if (canManage) {
      router.prefetch('/jadwal/rolling-pengajian');
      router.prefetch('/jadwal/rolling-jadwal');
    }
  }, [canManage, router]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  // Calendar calculations
  const firstDayOfMonth = new Date(year, month, 1).getDay(); // 0 is Sunday
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const today = new Date();
  const isCurrentMonthThisMonth =
    today.getFullYear() === year && today.getMonth() === month;

  const showRoleScopeFilter = useMemo(() => {
    if (!currentUserId) return false;
    if (activeRole === 'teacher') return true;
    if (activeRole === 'student' || activeRole === 'parent') return false;
    return scheduleItems.some((sch) => {
      const isUserTeaching = sch.teachers?.some((t) => t.teacher?.id === currentUserId);
      const isUserHomeroom =
        sch.class?.homeroomTeacherId === currentUserId ||
        sch.targetClasses?.some((tc) => tc.class.homeroomTeacherId === currentUserId);
      return Boolean(isUserTeaching || isUserHomeroom);
    });
  }, [scheduleItems, currentUserId, activeRole]);

  const activeFilterCount = useMemo(
    () => countActiveFilters(appliedFilters, showRoleScopeFilter),
    [appliedFilters, showRoleScopeFilter]
  );

  const persistedYearMonth = `${year}-${String(month + 1).padStart(2, '0')}`;
  usePersistedSessionFilters<JadwalPersistedFilters>({
    scopeKey: `jadwal:${activeRole || 'default'}`,
    userId: currentUserId || undefined,
    currentState: {
      yearMonth: persistedYearMonth,
      selectedDay,
      viewMode,
      agendaTimeFilter,
      searchQuery,
      appliedFilters,
    },
    onRestore: (saved) => {
      let targetYear = year;
      let targetMonthIndex = month;

      if (typeof saved.yearMonth === 'string') {
        const match = /^(\d{4})-(\d{2})$/.exec(saved.yearMonth);
        if (match) {
          const parsedYear = Number(match[1]);
          const parsedMonth = Number(match[2]);
          if (parsedYear >= 2020 && parsedYear <= 2035 && parsedMonth >= 1 && parsedMonth <= 12) {
            targetYear = parsedYear;
            targetMonthIndex = parsedMonth - 1;
            setCurrentDate(new Date(targetYear, targetMonthIndex, 1));
          }
        }
      }

      if (typeof saved.selectedDay === 'number' && Number.isFinite(saved.selectedDay)) {
        const maxDay = new Date(targetYear, targetMonthIndex + 1, 0).getDate();
        const clampedDay = Math.min(Math.max(1, Math.trunc(saved.selectedDay)), maxDay);
        setSelectedDay(clampedDay);
      }

      if (isOneOf(saved.viewMode, VALID_JADWAL_VIEW_MODES)) {
        setViewMode(saved.viewMode);
      }

      if (isOneOf(saved.agendaTimeFilter, VALID_AGENDA_TIME_VALUES)) {
        setAgendaTimeFilter(saved.agendaTimeFilter);
      }

      if (typeof saved.searchQuery === 'string') {
        setSearchQuery(saved.searchQuery);
      }

      if (saved.appliedFilters && typeof saved.appliedFilters === 'object') {
        const raw = saved.appliedFilters as Partial<JadwalFilterState>;
        const allowedRoleScopes = showRoleScopeFilter ? VALID_ROLE_SCOPE_VALUES : [];
        setAppliedFilters({
          tiers: filterValidIds(raw.tiers, VALID_TIER_VALUES) as TierLevel[],
          statuses: filterValidIds(raw.statuses, VALID_STATUS_VALUES) as JadwalFilterState['statuses'],
          roleScopes: filterValidIds(
            raw.roleScopes,
            allowedRoleScopes
          ) as JadwalFilterState['roleScopes'],
        });
      }
    },
  });

  // Filtered schedules berdasarkan search & multi-select filter (OR dalam jenis, AND lintas jenis)
  const filteredSchedules = useMemo(
    () =>
      applyScheduleFilters(
        scheduleItems,
        searchQuery,
        appliedFilters,
        currentUserId,
        showRoleScopeFilter
      ),
    [scheduleItems, searchQuery, appliedFilters, currentUserId, showRoleScopeFilter]
  );

  const scheduleMap = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    filteredSchedules.forEach((sch) => {
      const d = new Date(sch.startTime);
      const dateKey = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      const existing = map.get(dateKey) || [];
      existing.push(sch);
      map.set(dateKey, existing);
    });
    return map;
  }, [filteredSchedules]);

  const selectedDateKey = `${year}-${month + 1}-${selectedDay}`;
  const selectedDaySchedules = scheduleMap.get(selectedDateKey) || [];

  const agendaFilteredSchedules = useMemo(
    () => filterAndSortAgendaSchedules(filteredSchedules, agendaTimeFilter),
    [filteredSchedules, agendaTimeFilter]
  );

  const agendaCounts = useMemo(
    () => ({
      UPCOMING: filterAndSortAgendaSchedules(filteredSchedules, 'UPCOMING').length,
      PAST: filterAndSortAgendaSchedules(filteredSchedules, 'PAST').length,
      ALL: filteredSchedules.length,
    }),
    [filteredSchedules]
  );

  const agendaGrouped = useMemo(() => {
    const groups: { dateKey: string; dateObj: Date; items: ScheduleItem[] }[] = [];
    agendaFilteredSchedules.forEach((sch) => {
      const d = new Date(sch.startTime);
      const key = formatWibDateInput(d);
      let group = groups.find((g) => g.dateKey === key);
      if (!group) {
        group = { dateKey: key, dateObj: d, items: [] };
        groups.push(group);
      }
      group.items.push(sch);
    });
    return groups;
  }, [agendaFilteredSchedules]);

  const fetchMonthsFromServer = useCallback(
    async (
      monthsToFetch: string[],
      opts?: { background?: boolean; force?: boolean }
    ) => {
      const candidates = Array.from(new Set(monthsToFetch)).filter((ym) => {
        if (!parseYearMonth(ym)) return false;
        if (inFlightMonthsRef.current.has(ym)) return false;
        if (!opts?.force && loadedMonthsRef.current.has(ym)) return false;
        return true;
      });
      if (candidates.length === 0) return;

      for (const ym of candidates) {
        inFlightMonthsRef.current.add(ym);
      }
      if (!opts?.background) {
        setIsLoadingMonthWindow(true);
      }

      try {
        const res = await fetch(
          `/api/jadwal/sessions?role=${encodeURIComponent(
            activeRole || 'manage'
          )}&months=${encodeURIComponent(candidates.join(','))}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (data?.ok) {
          for (const ym of data.loadedMonths || candidates) {
            loadedMonthsRef.current.add(ym);
          }
          setScheduleItems((prev) =>
            mergeScheduleItemsById(prev, data.schedules || [])
          );
        }
      } catch (err) {
        console.error('Gagal memuat bulan jadwal:', err);
      } finally {
        for (const ym of candidates) {
          inFlightMonthsRef.current.delete(ym);
        }
        if (!opts?.background) {
          setIsLoadingMonthWindow(false);
        }
      }
    },
    [activeRole]
  );

  // Sinkronkan ketika SSR props (`router.refresh()`) mengirim data baru
  useEffect(() => {
    const initialSet = new Set(initialLoadedMonths);
    loadedMonthsRef.current = initialSet;
    setScheduleItems(schedules);
    if (!initialSet.has(persistedYearMonth)) {
      void fetchMonthsFromServer([persistedYearMonth], { force: true });
    }
  }, [schedules, initialLoadedMonths]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pastikan bulan aktif ter-load + silent prefetch bulan berikutnya sesuai arah navigasi + sinkron ?month=
  useEffect(() => {
    void fetchMonthsFromServer([persistedYearMonth]);
    const neighborYm = shiftYearMonth(persistedYearMonth, navDirectionRef.current);
    if (!loadedMonthsRef.current.has(neighborYm)) {
      void fetchMonthsFromServer([neighborYm], { background: true });
    }

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      const currentMonthParam = url.searchParams.get('month');
      if (
        persistedYearMonth !== initialCenterMonth ||
        (currentMonthParam && currentMonthParam !== persistedYearMonth)
      ) {
        url.searchParams.set('month', persistedYearMonth);
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    }
  }, [persistedYearMonth, initialCenterMonth, fetchMonthsFromServer]);

  const loadMoreAgendaBatch = useCallback(
    async (direction: 'PAST' | 'UPCOMING') => {
      if (inFlightAgendaRef.current) return;
      inFlightAgendaRef.current = true;
      setIsLoadingMoreAgenda(true);

      try {
        const startTodayWibMs = getStartOfTodayWibMs();
        let cursorStartTime: string | null = null;
        let cursorId: string | null = null;

        if (direction === 'PAST') {
          const pastSorted = scheduleItems
            .filter(
              (s) => new Date(s.endTime || s.startTime).getTime() < startTodayWibMs
            )
            .sort((a, b) => {
              const diff =
                new Date(a.startTime).getTime() - new Date(b.startTime).getTime();
              return diff !== 0 ? diff : a.id.localeCompare(b.id);
            });
          const oldest = pastSorted[0];
          if (oldest) {
            cursorStartTime = new Date(oldest.startTime).toISOString();
            cursorId = oldest.id;
          }
        } else {
          const upcomingSorted = scheduleItems
            .filter(
              (s) => new Date(s.endTime || s.startTime).getTime() >= startTodayWibMs
            )
            .sort((a, b) => {
              const diff =
                new Date(a.startTime).getTime() - new Date(b.startTime).getTime();
              return diff !== 0 ? diff : a.id.localeCompare(b.id);
            });
          const latest = upcomingSorted[upcomingSorted.length - 1];
          if (latest) {
            cursorStartTime = new Date(latest.startTime).toISOString();
            cursorId = latest.id;
          }
        }

        const qs = new URLSearchParams({
          role: activeRole || 'manage',
          timeRange: direction,
          limit: '20',
        });
        if (cursorStartTime && cursorId) {
          qs.set('cursorStartTime', cursorStartTime);
          qs.set('cursorId', cursorId);
        }

        const res = await fetch(`/api/jadwal/agenda?${qs.toString()}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data?.ok) {
          setScheduleItems((prev) =>
            mergeScheduleItemsById(prev, data.items || [])
          );
          if (direction === 'PAST') {
            setHasMorePastAgenda(Boolean(data.hasMore));
          } else {
            setHasMoreUpcomingAgenda(Boolean(data.hasMore));
          }
        }
      } catch (err) {
        console.error('Gagal memuat batch agenda:', err);
      } finally {
        inFlightAgendaRef.current = false;
        setIsLoadingMoreAgenda(false);
      }
    },
    [activeRole, scheduleItems]
  );

  // Otomatis muat sesi lampau pertama saat user membuka tab Lampau / Semua
  useEffect(() => {
    if (viewMode !== 'agenda') return;
    if (
      (agendaTimeFilter === 'PAST' || agendaTimeFilter === 'ALL') &&
      !hasAutoFetchedPastRef.current &&
      hasMorePastAgenda
    ) {
      hasAutoFetchedPastRef.current = true;
      void loadMoreAgendaBatch('PAST');
    }
  }, [viewMode, agendaTimeFilter, hasMorePastAgenda, loadMoreAgendaBatch]);

  // Infinite scroll otomatis di bagian bawah daftar Agenda
  useEffect(() => {
    if (viewMode !== 'agenda') return;
    const sentinel = agendaSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;

    const canFetchMore =
      agendaTimeFilter === 'PAST'
        ? hasMorePastAgenda
        : agendaTimeFilter === 'UPCOMING'
          ? hasMoreUpcomingAgenda
          : hasMorePastAgenda || hasMoreUpcomingAgenda;

    if (!canFetchMore) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || inFlightAgendaRef.current) return;
        if (agendaTimeFilter === 'PAST' && hasMorePastAgenda) {
          void loadMoreAgendaBatch('PAST');
        } else if (agendaTimeFilter === 'UPCOMING' && hasMoreUpcomingAgenda) {
          void loadMoreAgendaBatch('UPCOMING');
        } else if (agendaTimeFilter === 'ALL') {
          if (hasMoreUpcomingAgenda) {
            void loadMoreAgendaBatch('UPCOMING');
          } else if (hasMorePastAgenda) {
            void loadMoreAgendaBatch('PAST');
          }
        }
      },
      { rootMargin: '240px 0px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    viewMode,
    agendaTimeFilter,
    hasMorePastAgenda,
    hasMoreUpcomingAgenda,
    loadMoreAgendaBatch,
  ]);

  const handlePrevMonth = () => {
    navDirectionRef.current = -1;
    setCurrentDate(new Date(year, month - 1, 1));
    setSelectedDay(1);
  };

  const handleNextMonth = () => {
    navDirectionRef.current = 1;
    setCurrentDate(new Date(year, month + 1, 1));
    setSelectedDay(1);
  };

  const handleJumpToToday = () => {
    navDirectionRef.current = 1;
    const now = new Date();
    setCurrentDate(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDay(now.getDate());
  };

  const handleShiftSelectedDay = (deltaDays: -1 | 1) => {
    navDirectionRef.current = deltaDays;
    const nextDate = new Date(year, month, selectedDay + deltaDays);
    setCurrentDate(new Date(nextDate.getFullYear(), nextDate.getMonth(), 1));
    setSelectedDay(nextDate.getDate());
  };

  const handleOpenCreateModal = useCallback((specificDay?: number) => {
    setScheduleToEdit(null);
    setScheduleToDuplicate(null);
    if (specificDay) {
      setSelectedDay(specificDay);
    }
    setIsModalOpen(true);
  }, []);

  const handleOpenCreateForSelectedDay = useCallback(() => {
    setScheduleToEdit(null);
    setScheduleToDuplicate(null);
    setIsModalOpen(true);
  }, []);

  const handleOpenCreateDefault = useCallback(() => {
    handleOpenCreateModal();
  }, [handleOpenCreateModal]);

  const handleOpenEditModal = useCallback((schedule: ScheduleItem) => {
    setScheduleToDuplicate(null);
    setScheduleToEdit(schedule);
    setIsModalOpen(true);
  }, []);

  const handleOpenDuplicateModal = useCallback((schedule: ScheduleItem) => {
    setScheduleToEdit(null);
    setScheduleToDuplicate(schedule);
    setIsModalOpen(true);
  }, []);

  const handleOpenFilterModal = useCallback(() => {
    setIsFilterSheetOpen(true);
  }, []);

  const handleOpenReportIssueModal = useCallback((schedule: ScheduleItem) => {
    setIssueScheduleTarget(schedule);
  }, []);

  const handleDeleteSchedule = useCallback(
    (scheduleId: string) => {
      openConfirm(
        {
          title: 'Hapus Jadwal Pengajian?',
          description: 'Apakah Anda yakin ingin menghapus jadwal pengajian ini?',
          variant: 'danger',
          confirmText: 'Ya, Hapus',
        },
        async () => {
          const res = await deleteSchedule(scheduleId);
          if ('code' in res && res.code === 'HAS_ATTENDANCE' && canManage) {
            setTimeout(() => {
              openConfirm(
                {
                  title: 'Sesi Sudah Ada Presensi',
                  description:
                    'Jadwal ini tidak dapat dihapus permanen karena sudah memiliki data absensi santri. Ubah status sesi menjadi DILIBURKAN saja?',
                  variant: 'warning',
                  confirmText: 'Ya, Liburkan Sesi',
                },
                async () => {
                  const statusRes = await updateScheduleStatus(
                    scheduleId,
                    ScheduleStatus.CANCELLED
                  );
                  if (statusRes.error) {
                    toastRef.current.error(statusRes.error);
                  } else if (statusRes.needsConfirmation && statusRes.notificationData) {
                    setNotificationModalData(statusRes.notificationData);
                    router.refresh();
                  } else {
                    toastRef.current.success('Status jadwal diubah menjadi Diliburkan.');
                    router.refresh();
                  }
                }
              );
            }, 380);
            return;
          }

          if (res.error) {
            toastRef.current.error(res.error);
          } else {
            toastRef.current.success(res.message || 'Jadwal berhasil dihapus.');
            router.refresh();
          }
        }
      );
    },
    [openConfirm, canManage, router]
  );

  const monthNames = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];

  const activeSelectedDate = new Date(year, month, selectedDay);

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* Baris Kontrol Atas: Search Lega + Action Dock Rapi & Modern */}
      <div ref={topActionsRef} className="space-y-2">
        <div
          className={`flex gap-2 ${
            canPropose && !canManage
              ? 'flex-col md:flex-row md:items-center'
              : 'flex-col'
          }`}
        >
          <div className="flex items-center gap-2 flex-1 min-w-0">
            {/* Kapsul Toggle Terpisah: Ikon ringkas di Mobile, berlabel di sm:+ */}
            <div
              role="group"
              aria-label="Mode Tampilan Jadwal"
              className="inline-flex items-center gap-0.5 p-1 rounded-2xl bg-white/85 backdrop-blur-md border border-white/90 shadow-[0_8px_22px_-8px_rgba(15,23,42,0.08)] shrink-0"
            >
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                aria-pressed={viewMode === 'calendar'}
                aria-label="Tampilan Kalender"
                title="Kalender"
                className={`w-9 h-9 sm:w-auto sm:h-9 sm:px-3 flex items-center justify-center sm:gap-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer active:scale-95 ${
                  viewMode === 'calendar'
                    ? `border shadow-2xs ${accent.softPill}`
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100/70'
                }`}
              >
                <CalendarDays className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Kalender</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsSessionSheetExpanded(false);
                  setViewMode('agenda');
                }}
                aria-pressed={viewMode === 'agenda'}
                aria-label={
                  agendaFilteredSchedules.length > 0
                    ? `Tampilan Agenda (${agendaFilteredSchedules.length} sesi)`
                    : 'Tampilan Agenda'
                }
                title="Agenda"
                className={`relative w-9 h-9 sm:w-auto sm:h-9 sm:px-3 flex items-center justify-center sm:gap-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer active:scale-95 ${
                  viewMode === 'agenda'
                    ? `border shadow-2xs ${accent.softPill}`
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100/70'
                }`}
              >
                <List className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Agenda</span>
                {agendaFilteredSchedules.length > 0 && (
                  <>
                    <span
                      aria-hidden="true"
                      className={`sm:hidden absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${
                        viewMode === 'agenda' ? accent.dotScheduled : 'bg-slate-400'
                      }`}
                    />
                    <span
                      className={`hidden sm:inline-flex px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none shrink-0 ${accent.countBadge}`}
                    >
                      {agendaFilteredSchedules.length}
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* Card Pencarian + Tombol Pemicu Filter Bottom Sheet */}
            <div className="flex-1 min-w-0 flex items-center gap-1.5 p-1 rounded-2xl bg-white/85 backdrop-blur-md border border-white/90 shadow-[0_8px_22px_-8px_rgba(15,23,42,0.08)]">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari jadwal, ustadz, kelas..."
                  className={`w-full min-h-[38px] pl-8 sm:pl-9 pr-8 py-1.5 text-xs bg-slate-50/75 border border-transparent rounded-xl focus:bg-white focus:border-slate-200 focus:outline-none focus:ring-2 ${accent.ringFocus} text-slate-800 font-medium placeholder:text-slate-400`}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="min-w-[34px] min-h-[34px] flex items-center justify-center absolute right-0.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsFilterSheetOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={isFilterSheetOpen}
                aria-label={
                  activeFilterCount > 0
                    ? `Buka filter jadwal (${activeFilterCount} filter aktif)`
                    : 'Buka filter jadwal'
                }
                title="Filter Jadwal"
                className={`min-h-[38px] min-w-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer shrink-0 active:scale-95 ${
                  activeFilterCount > 0
                    ? `px-2.5 sm:px-3 ${accent.softPill}`
                    : 'px-2.5 sm:px-3 bg-slate-50/90 hover:bg-slate-100 text-slate-700 border-slate-200/80'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Filter</span>
                {activeFilterCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none ${accent.countBadge}`}
                  >
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* CTA Pengajar / Wali Kelas (1 tombol sejajar Search di Desktop) */}
          {!canManage && canPropose && (
            <button
              type="button"
              onClick={() => handleOpenCreateModal()}
              className={`min-h-[42px] w-full md:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 ${accent.buttonPrimary} text-white rounded-2xl text-xs font-bold transition-all active:scale-95 shadow-sm border cursor-pointer shrink-0`}
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Ajukan Jadwal</span>
            </button>
          )}
        </div>

        {/* Baris Aksi Khusus Admin / PJ: Dock Operasional Simetris + 1 Primary CTA */}
        {canManage && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <nav
              aria-label="Aksi Pengelola Jadwal"
              className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-2xl bg-white/85 backdrop-blur-md border border-white/90 shadow-[0_8px_22px_-8px_rgba(15,23,42,0.08)]"
            >
              <Link
                href="/presensi?role=manage"
                prefetch={true}
                className="min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100/80 transition-colors inline-flex items-center justify-center gap-1.5 active:scale-95"
              >
                <QrCode className={`w-3.5 h-3.5 shrink-0 ${accent.iconText}`} />
                <span className="sm:hidden truncate">Presensi</span>
                <span className="hidden sm:inline whitespace-nowrap">Monitor Presensi</span>
              </Link>

              <Link
                href="/jadwal/kendala"
                prefetch={true}
                className={`min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 active:scale-95 ${
                  pendingIssuesTotalCount > 0
                    ? 'bg-amber-50 hover:bg-amber-100/90 text-amber-900 border border-amber-200/80'
                    : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100/80'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span className="truncate">Kendala</span>
                {pendingIssuesTotalCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none bg-amber-200/90 text-amber-950 shrink-0 tabular-nums">
                    {pendingIssuesTotalCount}
                  </span>
                )}
              </Link>

              <Link
                href="/jadwal/rolling-pengajian"
                prefetch={true}
                className="min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100/80 transition-colors inline-flex items-center justify-center gap-1.5 active:scale-95"
              >
                <Sparkles className={`w-3.5 h-3.5 shrink-0 ${rollingTheme.modalHeaderIconColor}`} />
                <span className="truncate">Rolling</span>
              </Link>
            </nav>

            <button
              type="button"
              onClick={() => handleOpenCreateModal()}
              className={`min-h-[42px] sm:min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2 ${accent.buttonPrimary} text-white rounded-2xl text-xs font-bold transition-all active:scale-95 shadow-sm border cursor-pointer shrink-0`}
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Buat Jadwal</span>
            </button>
          </div>
        )}
      </div>

      {/* VIEW 1: KALENDER BULANAN (BERDIRI SENDIRI) + PANEL SESI TERPISAH DI BAWAHNYA */}
      {viewMode === 'calendar' && (
        <div className="space-y-3.5 sm:space-y-4">
          <div className="rounded-3xl bg-white/90 backdrop-blur-md border border-white/90 p-4 sm:p-5 shadow-[0_12px_30px_-8px_rgba(15,23,42,0.09)] space-y-3.5">
          {/* Calendar Header: Bulan, Tahun, dan Tombol Navigasi */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
                {monthNames[month]} {year}
              </h3>
              {isLoadingMonthWindow && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold shrink-0">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Memuat...</span>
                </span>
              )}
              {!isCurrentMonthThisMonth && (
                <button
                  type="button"
                  onClick={handleJumpToToday}
                  className={`min-h-[34px] text-xs font-bold border px-2.5 py-1 rounded-lg transition-colors cursor-pointer shrink-0 ${accent.softPill}`}
                >
                  Hari Ini
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-700 transition-all active:scale-95 shadow-2xs cursor-pointer"
                title="Bulan sebelumnya"
                aria-label="Bulan sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-700 transition-all active:scale-95 shadow-2xs cursor-pointer"
                title="Bulan berikutnya"
                aria-label="Bulan berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Days of Week Header */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold text-slate-500 py-1 border-b border-slate-200/60">
            <div>Min</div>
            <div>Sen</div>
            <div>Sel</div>
            <div>Rab</div>
            <div>Kam</div>
            <div>Jum</div>
            <div>Sab</div>
          </div>

          {/* Calendar Grid */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: firstDayOfMonth }).map((_, i) => (
              <div key={`blank-${i}`} className="h-11 sm:h-12" />
            ))}

            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const dayKey = `${year}-${month + 1}-${day}`;
              const daySchedules = scheduleMap.get(dayKey) || [];
              const hasSchedules = daySchedules.length > 0;
              const isSelected = day === selectedDay;

              const isToday =
                today.getFullYear() === year &&
                today.getMonth() === month &&
                today.getDate() === day;

              const hasBadal = daySchedules.some((s) =>
                s.teachers.some((t) => t.isSubstitute)
              );
              const hasActive = daySchedules.some((s) => s.status === 'ACTIVE');
              const hasCancelled = daySchedules.some((s) => s.status === 'CANCELLED');

              return (
                <button
                  key={`day-${day}`}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  className={`h-11 sm:h-12 rounded-xl relative flex items-center justify-center p-1 transition-all text-xs font-semibold cursor-pointer active:scale-95 select-none ${
                    isSelected
                      ? accent.selectedDay
                      : isToday
                        ? accent.todayDay
                        : hasSchedules
                          ? accent.scheduledDay
                          : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  <div className="relative inline-flex items-center justify-center">
                    <span className="text-sm font-semibold leading-none px-1 tabular-nums">{day}</span>

                    {hasSchedules && (
                      <div className="absolute -top-[4px] -right-[1px] translate-x-[2px] flex items-center pointer-events-none">
                        {hasActive ? (
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 ring-2 ring-white" />
                          </span>
                        ) : hasBadal ? (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isSelected ? 'bg-amber-300 ring-2 ring-slate-900/20' : 'bg-amber-500 ring-2 ring-white'
                            }`}
                            title="Ada pengajar badal"
                          />
                        ) : hasCancelled ? (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isSelected ? 'bg-rose-300 ring-2 ring-slate-900/20' : 'bg-rose-500 ring-2 ring-white'
                            }`}
                            title="Sesi diliburkan"
                          />
                        ) : (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isSelected ? accent.dotRingSelected : `${accent.dotScheduled} ring-2 ring-white`
                            }`}
                            title="Ada sesi pengajian"
                          />
                        )}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 1-Line Mini Legend Status Titik Kalender */}
          <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 pt-0.5 text-[11px] font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${accent.dotScheduled}`} />
              <span>Terjadwal</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>Berlangsung</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span>Badal</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              <span>Libur</span>
            </span>
          </div>
        </div>

        {/* Panel Sesi Terpisah (Bisa Ditarik ke Atas Menutup Layar) */}
        <SessionListSheet
          selectedDate={activeSelectedDate}
          schedules={selectedDaySchedules}
          activeFilterCount={activeFilterCount}
          searchQuery={searchQuery}
          canManage={canManage}
          canPropose={canPropose}
          currentUserId={currentUserId}
          availableTeachers={availableTeachers}
          activeRole={activeRole}
          roleKey={resolvedTheme.roleKey}
          accent={accent}
          isExpanded={isSessionSheetExpanded}
          onExpandedChange={setIsSessionSheetExpanded}
          onShiftDay={handleShiftSelectedDay}
          onOpenCreateModal={handleOpenCreateForSelectedDay}
          onOpenFilterSheet={handleOpenFilterModal}
          onEditSchedule={handleOpenEditModal}
          onDuplicateSchedule={handleOpenDuplicateModal}
          onDeleteSchedule={handleDeleteSchedule}
          onReportIssue={handleOpenReportIssueModal}
          hasOverlayAbove={isFilterSheetOpen || isModalOpen || Boolean(issueScheduleTarget)}
        />
      </div>
      )}

      {/* VIEW 2: AGENDA SESI */}
      {viewMode === 'agenda' && (
        <div className="space-y-3.5">
          {/* Segmented Filter Waktu Agenda (Default: Akan Datang) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/85 backdrop-blur-md border border-white/90 p-1.5 shadow-[0_8px_22px_-8px_rgba(15,23,42,0.08)]">
            <div
              role="group"
              aria-label="Filter rentang waktu agenda"
              className="grid grid-cols-3 sm:inline-flex items-center gap-1 w-full sm:w-auto"
            >
              {AGENDA_TIME_FILTER_OPTIONS.map((opt) => {
                const isSelected = agendaTimeFilter === opt.value;
                const count = agendaCounts[opt.value];
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setAgendaTimeFilter(opt.value)}
                    aria-pressed={isSelected}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                      isSelected
                        ? `border shadow-2xs ${accent.softPill}`
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none ${
                        isSelected
                          ? accent.countBadge
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="hidden sm:block text-xs font-medium text-slate-500 px-2">
              {agendaTimeFilter === 'UPCOMING'
                ? 'Menampilkan sesi mulai hari ini ke depan'
                : agendaTimeFilter === 'PAST'
                  ? 'Diurutkan dari sesi terbaru yang berlalu'
                  : 'Menampilkan seluruh sesi tersaring'}
            </p>
          </div>

          {agendaGrouped.map((group) => {
            const isToday = group.dateKey === formatWibDateInput(today);

            return (
              <div
                key={group.dateKey}
                className="rounded-3xl bg-white/95 border border-white/90 p-4 sm:p-5 shadow-[0_10px_28px_-8px_rgba(15,23,42,0.08)] space-y-3"
              >
                {/* Header Tanggal Agenda */}
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold border ${
                        isToday
                          ? accent.selectedDay.replace('scale-[1.02]', '')
                          : 'bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      {Number(group.dateKey.split('-')[2] || group.dateObj.getDate())}
                    </div>
                    <h4 className="font-bold text-xs sm:text-sm text-slate-900">
                      {AGENDA_DATE_FORMATTER.format(group.dateObj)}
                    </h4>
                  </div>

                  {isToday && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${accent.softPill}`}
                    >
                      Hari Ini
                    </span>
                  )}
                </div>

                {/* Sesi-sesi pada tanggal ini */}
                <div className="space-y-3">
                  {group.items.map((sch) => (
                    <ScheduleCard
                      key={sch.id}
                      schedule={sch}
                      canManage={canManage}
                      canPropose={canPropose}
                      currentUserId={currentUserId}
                      availableTeachers={availableTeachers}
                      activeRole={activeRole}
                      roleKey={resolvedTheme.roleKey}
                      onEdit={handleOpenEditModal}
                      onDuplicate={handleOpenDuplicateModal}
                      onDelete={handleDeleteSchedule}
                      onReportIssue={handleOpenReportIssueModal}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          {agendaGrouped.length === 0 && !isLoadingMoreAgenda && (
            <div className="text-center py-12 px-4 text-xs text-slate-500 bg-white/85 backdrop-blur-md rounded-3xl border border-dashed border-slate-200/80 flex flex-col items-center justify-center gap-2">
              <CalendarCheck className="w-8 h-8 text-slate-400" />
              <span className="font-bold text-sm text-slate-700">
                {agendaTimeFilter === 'UPCOMING'
                  ? 'Tidak ada jadwal sesi pengajian akan datang'
                  : agendaTimeFilter === 'PAST'
                    ? 'Tidak ada jadwal sesi lampau pada rentang yang dimuat'
                    : 'Tidak ada jadwal sesi pengajian ditemukan'}
              </span>
              <span className="text-xs text-slate-500 max-w-sm">
                Coba sesuaikan filter pencarian{agendaTimeFilter === 'UPCOMING' ? ', lihat sesi lampau,' : ''} atau{' '}
                {canManage ? 'buat jadwal sesi pengajian baru' : 'ajukan jadwal sesi pengajian baru'}.
              </span>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                {agendaTimeFilter === 'UPCOMING' && (
                  <button
                    type="button"
                    onClick={() => setAgendaTimeFilter('PAST')}
                    className={`min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer active:scale-95 ${accent.softPill}`}
                  >
                    <span>Lihat Sesi Lampau</span>
                  </button>
                )}
                {(canManage || canPropose) && (
                  <button
                    type="button"
                    onClick={() => handleOpenCreateModal()}
                    className={`min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 ${accent.buttonPrimary} text-white rounded-xl text-xs font-bold border transition-all cursor-pointer active:scale-95 shadow-xs`}
                  >
                    <Plus className="w-4 h-4" />
                    <span>{canManage ? 'Buat Jadwal Baru' : 'Ajukan Jadwal'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Sentinel Auto-Load Infinite Scroll Cursor Agenda */}
          <div ref={agendaSentinelRef} className="pt-1 flex justify-center">
            {isLoadingMoreAgenda ? (
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/90 border border-slate-200/80 text-xs font-semibold text-slate-600 shadow-2xs">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" />
                <span>Memuat sesi pengajian lainnya...</span>
              </div>
            ) : ((agendaTimeFilter === 'PAST' && hasMorePastAgenda) ||
                (agendaTimeFilter === 'UPCOMING' && hasMoreUpcomingAgenda) ||
                (agendaTimeFilter === 'ALL' &&
                  (hasMorePastAgenda || hasMoreUpcomingAgenda))) ? (
              <button
                type="button"
                onClick={() => {
                  if (agendaTimeFilter === 'PAST') {
                    void loadMoreAgendaBatch('PAST');
                  } else if (agendaTimeFilter === 'UPCOMING') {
                    void loadMoreAgendaBatch('UPCOMING');
                  } else if (hasMoreUpcomingAgenda) {
                    void loadMoreAgendaBatch('UPCOMING');
                  } else {
                    void loadMoreAgendaBatch('PAST');
                  }
                }}
                className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer active:scale-95 ${accent.softPill}`}
              >
                <span>
                  {agendaTimeFilter === 'PAST'
                    ? 'Muat Sesi Lampau Lebih Banyak'
                    : 'Muat Sesi Berikutnya'}
                </span>
              </button>
            ) : agendaGrouped.length > 0 ? (
              <span className="text-xs font-medium text-slate-400 py-1">
                Seluruh sesi pada kategori ini telah ditampilkan
              </span>
            ) : null}
          </div>
        </div>
      )}

      {/* Floating Action Button (FAB) Terisolasi untuk Mobile */}
      {(canManage || canPropose) && (
        <FloatingCreateScheduleFab
          anchorRef={topActionsRef}
          hidden={isSessionSheetExpanded || isFilterSheetOpen || isModalOpen || Boolean(issueScheduleTarget)}
          canManage={canManage}
          buttonClassName={accent.buttonPrimary}
          onClick={handleOpenCreateDefault}
        />
      )}

      {/* Modal Bottom Sheet Filter Multi-Select Gaya Shopee */}
      <JadwalFilterSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        schedules={scheduleItems}
        searchQuery={searchQuery}
        appliedFilters={appliedFilters}
        onApplyFilters={setAppliedFilters}
        hasHomeroomSchedules={showRoleScopeFilter}
        currentUserId={currentUserId}
        accent={accent}
      />

      {/* Modal Form Tambah / Edit / Duplikat Jadwal */}
      {isModalOpen && (
        <ScheduleFormModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setScheduleToEdit(null);
            setScheduleToDuplicate(null);
          }}
          scheduleToEdit={scheduleToEdit}
          duplicateFrom={scheduleToDuplicate}
          isProposalMode={!canManage && canPropose}
          currentUserId={currentUserId}
          availableTeachers={availableTeachers}
          availableClasses={availableClasses}
          availableMaterials={availableMaterials}
          availableGenerations={availableGenerations}
          scopedOrganizations={scopedOrganizations}
          currentUserOrgId={currentUserOrgId}
          userTierLevel={userTierLevel}
          roleCodes={roleCodes}
          defaultDate={activeSelectedDate}
          onSuccess={() => {
            router.refresh();
          }}
        />
      )}

      {notificationModalData && (
        <ScheduleChangeNotificationModal
          isOpen={Boolean(notificationModalData)}
          data={notificationModalData}
          onClose={() => {
            setNotificationModalData(null);
            router.refresh();
          }}
          onSuccess={() => {
            setNotificationModalData(null);
            router.refresh();
          }}
        />
      )}

      {issueScheduleTarget && (
        <ReportScheduleIssueModal
          isOpen={Boolean(issueScheduleTarget)}
          schedule={{
            id: issueScheduleTarget.id,
            title: issueScheduleTarget.title,
            startTime: issueScheduleTarget.startTime,
            endTime: issueScheduleTarget.endTime,
            venuePlaceName: issueScheduleTarget.venuePlaceName,
          }}
          activeRoleHint={activeRole}
          onClose={() => setIssueScheduleTarget(null)}
          onSubmitted={() => {
            setIssueScheduleTarget(null);
            router.refresh();
          }}
        />
      )}

      {ConfirmModalComponent()}
    </div>
  );
}
