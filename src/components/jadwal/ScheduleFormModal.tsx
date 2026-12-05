'use client';

import React, { useState, useEffect, useTransition, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import {
  X,
  BookmarkCheck,
  RotateCcw,
  Calendar as CalendarIcon,
  Clock,
  Repeat,
  Building2,
  AlertCircle,
  AlertTriangle,
  Plus,
  Copy,
  FileText,
} from 'lucide-react';
import {
  TierLevel,
  ScheduleStatus,
  ScheduleType,
  RollingTargetScope,
} from '@prisma/client';
import {
  createSchedule,
  updateSchedule,
  checkScheduleConflictsAction,
  type ScheduleConflictItem,
} from '@/app/(protected)/jadwal/actions';
import {
  WIB_TIMEZONE,
  formatWibDateInput,
  formatWibTimeInput,
  parseWibDateTime,
  parseWibDateTimeToUtcIso,
  parseCalendarDateInTz,
  addDaysToWibDateStr,
  addMinutesToWibTime,
  getWibDurationMinutes,
  getDefaultMonthlyOrdinalForDateStr,
  expandManualRecurrenceDatesWib,
  type MonthlyWeekOrdinal,
} from '@/lib/schedule-wib';
import type { ScheduleItem } from './ScheduleCard';
import type { ScheduleNotificationData } from './ScheduleChangeNotificationModal';
import type {
  AvailableTeacher,
  AvailableClass,
  AvailableMaterial,
  AvailableGeneration,
  ScopedOrganization,
} from './InteractiveCalendar';
import ScheduleTargetSection from './form/ScheduleTargetSection';
import ScheduleMaterialsSection from './form/ScheduleMaterialsSection';
import ScheduleTeachersSection from './form/ScheduleTeachersSection';
import DraftExitConfirmModal from '@/components/ui/DraftExitConfirmModal';
import { useActiveRole } from '@/components/navigation/ActiveRoleContext';
import { useToast } from '@/components/ui/Toast';
import { useUnsavedNavigationGuard } from '@/hooks/useUnsavedNavigationGuard';
import {
  DRAFT_TTL_MS,
  formatDraftSavedTime,
  readDraft,
  removeDraft,
  writeDraft,
} from '@/lib/draft-storage';
import { filterValidIds, isOneOf, isValidIdInList } from '@/lib/filter-storage';
import {
  FIELD_INPUT_CLASS,
  FIELD_SELECT_CLASS,
  FIELD_LABEL_CLASS,
  resolveScheduleFormAccent,
} from './form/scheduleFormTheme';

interface ScheduleCreateDraft {
  title: string;
  scheduleType: ScheduleType;
  tierLevel: TierLevel;
  organizationId: string;
  targetScope: RollingTargetScope;
  selectedClassIds: string[];
  selectedGenerationIds: string[];
  selectedMaterialIds: string[];
  dateStr: string;
  startTimeStr: string;
  endTimeStr: string;
  repeatMode: 'NONE' | 'WEEKLY' | 'MONTHLY';
  repeatDays: number[];
  recurringWeeks: number;
  monthlyWeeks: MonthlyWeekOrdinal[];
  recurringMonths: number;
  venuePlaceName: string;
  venueType: string;
  selectedTeacherIds: string[];
  primaryTeacherId: string;
  substituteTeacherId: string;
  notes: string;
  savedAt: number;
}

const VALID_SCHEDULE_TYPES: readonly ScheduleType[] = [
  ScheduleType.REGULAR_ROUTINE,
  ScheduleType.EVENT_AKBAR,
  ScheduleType.PRIVATE_REMEDIAL,
];
const VALID_TIER_LEVELS: readonly TierLevel[] = [
  TierLevel.DAERAH,
  TierLevel.DESA,
  TierLevel.KELOMPOK,
];
const VALID_TARGET_SCOPES: readonly RollingTargetScope[] = [
  RollingTargetScope.WILAYAH_UMUM,
  RollingTargetScope.KELAS,
  RollingTargetScope.GENERASI,
];
const VALID_REPEAT_MODES = ['NONE', 'WEEKLY', 'MONTHLY'] as const;

const ScheduleChangeNotificationModal = dynamic(
  () => import('./ScheduleChangeNotificationModal'),
  { ssr: false }
);

interface ScheduleFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  scheduleToEdit?: ScheduleItem | null;
  duplicateFrom?: ScheduleItem | null;
  isProposalMode?: boolean;
  currentUserId?: string | null;
  availableTeachers: AvailableTeacher[];
  availableClasses: AvailableClass[];
  availableMaterials?: AvailableMaterial[];
  availableGenerations?: AvailableGeneration[];
  scopedOrganizations?: ScopedOrganization[];
  currentUserOrgId?: string | null;
  userTierLevel?: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  roleCodes?: string[];
  defaultDate?: Date;
  onSuccess: () => void;
}

const DURATION_PRESETS = [60, 90, 120] as const;
const RECURRING_WEEK_PRESETS = [2, 4, 8, 12] as const;
const RECURRING_MONTH_PRESETS = [3, 6, 12] as const;
const DAY_SHORT_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', "Jum'", 'Sab'] as const;
const MONTHLY_WEEK_OPTIONS: Array<{ value: MonthlyWeekOrdinal; label: string }> = [
  { value: 1, label: 'Ke-1' },
  { value: 2, label: 'Ke-2' },
  { value: 3, label: 'Ke-3' },
  { value: 4, label: 'Ke-4' },
  { value: 'LAST', label: 'Terakhir' },
];

const MANAGER_SESSION_TYPES: Array<{ value: ScheduleType; label: string }> = [
  { value: ScheduleType.REGULAR_ROUTINE, label: 'Rutin' },
  { value: ScheduleType.EVENT_AKBAR, label: 'Event Akbar' },
  { value: ScheduleType.PRIVATE_REMEDIAL, label: 'Private' },
];

const PROPOSAL_SESSION_TYPES: Array<{ value: ScheduleType; label: string }> = [
  { value: ScheduleType.REGULAR_ROUTINE, label: 'Pengajian Rutin' },
  { value: ScheduleType.PRIVATE_REMEDIAL, label: 'Private' },
];

const STATUS_OPTIONS: Array<{ value: ScheduleStatus; label: string }> = [
  { value: ScheduleStatus.SCHEDULED, label: 'Terjadwal' },
  { value: ScheduleStatus.ACTIVE, label: 'Berlangsung' },
  { value: ScheduleStatus.COMPLETED, label: 'Selesai' },
  { value: ScheduleStatus.CANCELLED, label: 'Diliburkan' },
];

function computeAllowedOrgSet(
  rootOrgId: string,
  orgs: ScopedOrganization[]
): Set<string> | null {
  if (!rootOrgId) return null;
  const set = new Set<string>([rootOrgId]);
  let added = true;
  while (added) {
    added = false;
    for (const org of orgs) {
      if (org.parentId && set.has(org.parentId) && !set.has(org.id)) {
        set.add(org.id);
        added = true;
      }
    }
  }
  return set;
}

function getTierDisplayLabel(tier: TierLevel): string {
  if (tier === 'DAERAH') return 'Daerah';
  if (tier === 'DESA') return 'Desa';
  return 'Kelompok';
}

export default function ScheduleFormModal({
  isOpen,
  onClose,
  scheduleToEdit,
  duplicateFrom,
  isProposalMode = false,
  currentUserId = null,
  availableTeachers = [],
  availableClasses = [],
  availableMaterials = [],
  availableGenerations = [],
  scopedOrganizations = [],
  currentUserOrgId = null,
  userTierLevel,
  roleCodes = [],
  defaultDate,
  onSuccess,
}: ScheduleFormModalProps) {
  const isEditMode = Boolean(scheduleToEdit);
  const isDuplicateMode = !isEditMode && Boolean(duplicateFrom);
  const sourceItem = scheduleToEdit || duplicateFrom || null;

  const accent = useMemo(
    () => resolveScheduleFormAccent(roleCodes, isProposalMode),
    [roleCodes, isProposalMode]
  );

  const sessionTypeOptions = isProposalMode
    ? PROPOSAL_SESSION_TYPES
    : MANAGER_SESSION_TYPES;

  // Form states
  const [title, setTitle] = useState('');
  const [scheduleType, setScheduleType] = useState<ScheduleType>(
    ScheduleType.REGULAR_ROUTINE
  );
  const [tierLevel, setTierLevel] = useState<TierLevel>(TierLevel.KELOMPOK);
  const [organizationId, setOrganizationId] = useState<string>('');

  // Target Peserta State
  const [targetScope, setTargetScope] = useState<RollingTargetScope>(
    RollingTargetScope.WILAYAH_UMUM
  );
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [selectedGenerationIds, setSelectedGenerationIds] = useState<string[]>([]);

  // Materi Kajian (Maks. 3)
  const [selectedMaterialIds, setSelectedMaterialIds] = useState<string[]>([]);

  // Waktu & Tempat
  const [dateStr, setDateStr] = useState('');
  const [startTimeStr, setStartTimeStr] = useState('19:30');
  const [endTimeStr, setEndTimeStr] = useState('21:00');
  const [repeatMode, setRepeatMode] = useState<'NONE' | 'WEEKLY' | 'MONTHLY'>('NONE');
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [recurringWeeks, setRecurringWeeks] = useState(4);
  const [monthlyWeeks, setMonthlyWeeks] = useState<MonthlyWeekOrdinal[]>([1]);
  const [recurringMonths, setRecurringMonths] = useState(6);
  const [venuePlaceName, setVenuePlaceName] = useState('');
  const [venueType, setVenueType] = useState('MASJID');

  // Pengajar & Badal
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);
  const [primaryTeacherId, setPrimaryTeacherId] = useState<string>('');
  const [substituteTeacherId, setSubstituteTeacherId] = useState<string>('');

  // Status & Catatan
  const [status, setStatus] = useState<ScheduleStatus>(ScheduleStatus.SCHEDULED);
  const [notes, setNotes] = useState('');
  const [showNotesField, setShowNotesField] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictReview, setConflictReview] = useState<{
    sig: string;
    items: ScheduleConflictItem[];
  } | null>(null);
  const [notificationModalData, setNotificationModalData] =
    useState<ScheduleNotificationData | null>(null);
  const [isPending, startTransition] = useTransition();

  const sheetRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  const toast = useToast();
  const activeRoleCtx = useActiveRole();
  const storageUserId = activeRoleCtx?.userId || currentUserId || undefined;
  const canUseDraft = !isEditMode && !isDuplicateMode;
  const draftScope = isProposalMode
    ? 'schedule_create:proposal'
    : 'schedule_create:manage';

  const [hasHydratedDraft, setHasHydratedDraft] = useState(false);
  const [restoredDraftAt, setRestoredDraftAt] = useState<number | null>(null);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<number | null>(null);
  const freshBaselineRef = useRef<string>('');

  const buildSnapshotString = useCallback(
    (vals: {
      title: string;
      scheduleType: ScheduleType;
      tierLevel: TierLevel;
      organizationId: string;
      targetScope: RollingTargetScope;
      selectedClassIds: string[];
      selectedGenerationIds: string[];
      selectedMaterialIds: string[];
      dateStr: string;
      startTimeStr: string;
      endTimeStr: string;
      repeatMode: 'NONE' | 'WEEKLY' | 'MONTHLY';
      repeatDays: number[];
      recurringWeeks: number;
      monthlyWeeks: MonthlyWeekOrdinal[];
      recurringMonths: number;
      venuePlaceName: string;
      venueType: string;
      selectedTeacherIds: string[];
      primaryTeacherId: string;
      substituteTeacherId: string;
      notes: string;
    }) => JSON.stringify(vals),
    []
  );

  const isFormDirty = useMemo(() => {
    if (!isOpen || !canUseDraft || !hasHydratedDraft || !freshBaselineRef.current) {
      return false;
    }
    const currentSnapshot = buildSnapshotString({
      title,
      scheduleType,
      tierLevel,
      organizationId,
      targetScope,
      selectedClassIds,
      selectedGenerationIds,
      selectedMaterialIds,
      dateStr,
      startTimeStr,
      endTimeStr,
      repeatMode,
      repeatDays,
      recurringWeeks,
      monthlyWeeks,
      recurringMonths,
      venuePlaceName,
      venueType,
      selectedTeacherIds,
      primaryTeacherId,
      substituteTeacherId,
      notes,
    });
    return currentSnapshot !== freshBaselineRef.current;
  }, [
    isOpen,
    canUseDraft,
    hasHydratedDraft,
    buildSnapshotString,
    title,
    scheduleType,
    tierLevel,
    organizationId,
    targetScope,
    selectedClassIds,
    selectedGenerationIds,
    selectedMaterialIds,
    dateStr,
    startTimeStr,
    endTimeStr,
    repeatMode,
    repeatDays,
    recurringWeeks,
    monthlyWeeks,
    recurringMonths,
    venuePlaceName,
    venueType,
    selectedTeacherIds,
    primaryTeacherId,
    substituteTeacherId,
    notes,
  ]);

  const persistDraftNow = useCallback(
    (silent = true) => {
      if (!canUseDraft) return false;
      const nowTs = Date.now();
      const res = writeDraft<ScheduleCreateDraft>(
        draftScope,
        {
          title,
          scheduleType,
          tierLevel,
          organizationId,
          targetScope,
          selectedClassIds,
          selectedGenerationIds,
          selectedMaterialIds,
          dateStr,
          startTimeStr,
          endTimeStr,
          repeatMode,
          repeatDays,
          recurringWeeks,
          monthlyWeeks,
          recurringMonths,
          venuePlaceName,
          venueType,
          selectedTeacherIds,
          primaryTeacherId,
          substituteTeacherId,
          notes,
          savedAt: nowTs,
        },
        storageUserId
      );
      if (res.ok) {
        setLastDraftSavedAt(nowTs);
        if (!silent) {
          toast.success('Draft jadwal baru disimpan sementara (berlaku 24 jam).');
        }
      }
      return res.ok;
    },
    [
      canUseDraft,
      draftScope,
      title,
      scheduleType,
      tierLevel,
      organizationId,
      targetScope,
      selectedClassIds,
      selectedGenerationIds,
      selectedMaterialIds,
      dateStr,
      startTimeStr,
      endTimeStr,
      repeatMode,
      repeatDays,
      recurringWeeks,
      monthlyWeeks,
      recurringMonths,
      venuePlaceName,
      venueType,
      selectedTeacherIds,
      primaryTeacherId,
      substituteTeacherId,
      notes,
      storageUserId,
      toast,
    ]
  );

  const exitGuard = useUnsavedNavigationGuard({
    when: isOpen && canUseDraft && isFormDirty && !isPending,
    onSaveDraft: () => {
      persistDraftNow(false);
    },
    onDiscard: () => {
      removeDraft(draftScope, storageUserId);
      setRestoredDraftAt(null);
      setLastDraftSavedAt(null);
      toast.info('Draft jadwal baru dihapus.');
    },
  });

  const handleAttemptClose = useCallback(() => {
    if (isPending) return;
    exitGuard.requestExit(() => {
      onClose();
    });
  }, [isPending, exitGuard, onClose]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isOpen && mounted);

  useFocusTrap(
    isOpen && mounted && !notificationModalData && !exitGuard.isExitModalOpen,
    sheetRef,
    isPending ? undefined : handleAttemptClose
  );

  // Tier yang tersedia berdasarkan cakupan organisasi aktual pengguna
  const availableTiers = useMemo(() => {
    const order: TierLevel[] = ['DAERAH', 'DESA', 'KELOMPOK'];
    const present = new Set(scopedOrganizations.map((o) => o.type));
    const allowed = order.filter((t) => present.has(t));
    if (allowed.length > 0) return allowed;
    if (userTierLevel) return [userTierLevel as TierLevel];
    return [TierLevel.KELOMPOK];
  }, [scopedOrganizations, userTierLevel]);

  const filteredOrganizations = useMemo(() => {
    if (scopedOrganizations.length === 0) return [];
    const byTier = scopedOrganizations.filter((o) => o.type === tierLevel);
    return byTier.length > 0 ? byTier : scopedOrganizations;
  }, [scopedOrganizations, tierLevel]);

  const allowedOrgIdsForSelectedOrg = useMemo(
    () => computeAllowedOrgSet(organizationId, scopedOrganizations),
    [organizationId, scopedOrganizations]
  );

  const filteredClasses = useMemo(() => {
    if (!allowedOrgIdsForSelectedOrg) return availableClasses;
    return availableClasses.filter(
      (c) => c.organizationId && allowedOrgIdsForSelectedOrg.has(c.organizationId)
    );
  }, [availableClasses, allowedOrgIdsForSelectedOrg]);

  const scopedTeachers = useMemo(() => {
    if (!allowedOrgIdsForSelectedOrg) return availableTeachers;
    return availableTeachers.filter(
      (t) => t.organizationId && allowedOrgIdsForSelectedOrg.has(t.organizationId)
    );
  }, [availableTeachers, allowedOrgIdsForSelectedOrg]);

  const selectedOrgObj = useMemo(
    () => scopedOrganizations.find((o) => o.id === organizationId) || null,
    [scopedOrganizations, organizationId]
  );

  const preferredGenerationIds = useMemo(() => {
    if (targetScope === RollingTargetScope.GENERASI) {
      return selectedGenerationIds;
    }
    if (targetScope === RollingTargetScope.KELAS && selectedClassIds.length > 0) {
      const genIds = availableClasses
        .filter((c) => selectedClassIds.includes(c.id))
        .map((c) => c.generationId || c.generation?.id)
        .filter((id): id is string => Boolean(id));
      return Array.from(new Set(genIds));
    }
    return [];
  }, [targetScope, selectedGenerationIds, selectedClassIds, availableClasses]);

  const recurringPreviewDates = useMemo(() => {
    if (isEditMode || repeatMode === 'NONE' || !dateStr) return [];
    return expandManualRecurrenceDatesWib(
      {
        repeatMode,
        startDateStr: dateStr,
        repeatDays,
        recurringWeeks,
        monthlyWeeks,
        recurringMonths,
      },
      48
    );
  }, [
    isEditMode,
    repeatMode,
    dateStr,
    repeatDays,
    recurringWeeks,
    monthlyWeeks,
    recurringMonths,
  ]);

  const conflictSignature = useMemo(() => {
    const activeClasses =
      targetScope === RollingTargetScope.KELAS
        ? [...selectedClassIds].sort().join(',')
        : '';
    return [
      scheduleToEdit?.id || '',
      organizationId,
      dateStr,
      startTimeStr,
      endTimeStr,
      primaryTeacherId,
      activeClasses,
      venuePlaceName.trim().toLowerCase(),
      repeatMode,
      [...repeatDays].sort().join(','),
      recurringWeeks,
      [...monthlyWeeks].sort().join(','),
      recurringMonths,
    ].join('|');
  }, [
    scheduleToEdit?.id,
    organizationId,
    dateStr,
    startTimeStr,
    endTimeStr,
    primaryTeacherId,
    targetScope,
    selectedClassIds,
    venuePlaceName,
    repeatMode,
    repeatDays,
    recurringWeeks,
    monthlyWeeks,
    recurringMonths,
  ]);

  const activeConflicts =
    conflictReview && conflictReview.sig === conflictSignature
      ? conflictReview.items
      : [];

  const durationMinutes = useMemo(() => {
    if (!dateStr || !startTimeStr || !endTimeStr) return 0;
    const s = parseWibDateTime(dateStr, startTimeStr);
    const e = parseWibDateTime(dateStr, endTimeStr);
    return getWibDurationMinutes(s, e);
  }, [dateStr, startTimeStr, endTimeStr]);

  const summaryText = useMemo(() => {
    const parts: string[] = [];
    if (targetScope === RollingTargetScope.KELAS) {
      parts.push(
        selectedClassIds.length > 0
          ? `${selectedClassIds.length} Kelas`
          : 'Pilih kelas'
      );
    } else if (targetScope === RollingTargetScope.GENERASI) {
      parts.push(
        selectedGenerationIds.length > 0
          ? `${selectedGenerationIds.length} Jenjang`
          : 'Pilih jenjang'
      );
    } else {
      parts.push('Umum');
    }
    parts.push(`${selectedTeacherIds.length} Pengampu`);
    if (durationMinutes > 0) parts.push(`${durationMinutes} mnt`);
    return parts.join(' · ');
  }, [
    targetScope,
    selectedClassIds.length,
    selectedGenerationIds.length,
    selectedTeacherIds.length,
    durationMinutes,
  ]);

  // Inisialisasi state saat modal dibuka
  useEffect(() => {
    if (!isOpen) return;

    if (sourceItem) {
      setTitle(sourceItem.title || '');

      const srcType = sourceItem.scheduleType || ScheduleType.REGULAR_ROUTINE;
      setScheduleType(
        isProposalMode && srcType === ScheduleType.EVENT_AKBAR
          ? ScheduleType.REGULAR_ROUTINE
          : srcType
      );

      const schTier = sourceItem.tierLevel || TierLevel.KELOMPOK;
      setTierLevel(schTier);

      const schOrgId =
        sourceItem.organization?.id ||
        sourceItem.organizationId ||
        currentUserOrgId ||
        '';
      setOrganizationId(schOrgId);

      // Target Scope & Relations
      if (sourceItem.targetScope) {
        setTargetScope(sourceItem.targetScope as RollingTargetScope);
      } else if (
        sourceItem.targetGenerations &&
        sourceItem.targetGenerations.length > 0
      ) {
        setTargetScope(RollingTargetScope.GENERASI);
      } else if (
        (sourceItem.targetClasses && sourceItem.targetClasses.length > 0) ||
        sourceItem.class?.id
      ) {
        setTargetScope(RollingTargetScope.KELAS);
      } else {
        setTargetScope(RollingTargetScope.WILAYAH_UMUM);
      }

      if (sourceItem.targetClasses && sourceItem.targetClasses.length > 0) {
        setSelectedClassIds(sourceItem.targetClasses.map((tc) => tc.class.id));
      } else if (sourceItem.class?.id) {
        setSelectedClassIds([sourceItem.class.id]);
      } else {
        setSelectedClassIds([]);
      }

      if (
        sourceItem.targetGenerations &&
        sourceItem.targetGenerations.length > 0
      ) {
        setSelectedGenerationIds(
          sourceItem.targetGenerations.map((tg) => tg.generation.id)
        );
      } else {
        setSelectedGenerationIds([]);
      }

      if (
        sourceItem.scheduleMaterials &&
        sourceItem.scheduleMaterials.length > 0
      ) {
        const sortedMat = [...sourceItem.scheduleMaterials].sort(
          (a, b) => a.slotIndex - b.slotIndex
        );
        setSelectedMaterialIds(sortedMat.map((sm) => sm.material.id));
      } else {
        setSelectedMaterialIds([]);
      }

      setVenuePlaceName(sourceItem.venuePlaceName || '');
      setVenueType(sourceItem.venueType || 'MASJID');
      setStatus(
        isDuplicateMode
          ? ScheduleStatus.SCHEDULED
          : sourceItem.status || ScheduleStatus.SCHEDULED
      );
      const srcNotes = sourceItem.notes || '';
      setNotes(srcNotes);
      setShowNotesField(Boolean(srcNotes.trim()));

      // Tanggal & Jam standar WIB
      const startWibDate = formatWibDateInput(sourceItem.startTime);
      let resolvedInitDateStr = startWibDate;
      if (isDuplicateMode) {
        const nextWeek = addDaysToWibDateStr(startWibDate, 7);
        const todayWib = formatWibDateInput(new Date());
        resolvedInitDateStr = nextWeek >= todayWib ? nextWeek : todayWib;
      }
      setDateStr(resolvedInitDateStr);

      setStartTimeStr(formatWibTimeInput(sourceItem.startTime));
      setEndTimeStr(formatWibTimeInput(sourceItem.endTime));

      const nonSubTeachers = sourceItem.teachers
        .filter((t) => !t.isSubstitute)
        .map((t) => t.teacher.id);
      setSelectedTeacherIds(nonSubTeachers);

      const primary = sourceItem.teachers.find((t) => t.isPrimary)?.teacher;
      setPrimaryTeacherId(primary?.id || nonSubTeachers[0] || '');

      const substitute = sourceItem.teachers.find(
        (t) => t.isSubstitute
      )?.teacher;
      setSubstituteTeacherId(
        isDuplicateMode || isProposalMode ? '' : substitute?.id || ''
      );

      const calInit = parseCalendarDateInTz(resolvedInitDateStr, WIB_TIMEZONE);
      setRepeatMode('NONE');
      setRepeatDays([calInit.dayOfWeek]);
      setRecurringWeeks(4);
      setMonthlyWeeks([getDefaultMonthlyOrdinalForDateStr(resolvedInitDateStr)]);
      setRecurringMonths(6);
    } else {
      const initialTier = availableTiers.includes(userTierLevel as TierLevel)
        ? (userTierLevel as TierLevel)
        : availableTiers[availableTiers.length - 1] || TierLevel.KELOMPOK;
      const matchingOrgs = scopedOrganizations.filter(
        (o) => o.type === initialTier
      );
      const initialOrgId =
        currentUserOrgId &&
        scopedOrganizations.some((o) => o.id === currentUserOrgId && o.type === initialTier)
          ? currentUserOrgId
          : matchingOrgs.length > 0
            ? matchingOrgs[0].id
            : currentUserOrgId || scopedOrganizations[0]?.id || '';

      const baseDate = defaultDate || new Date();
      const baseWibStr = formatWibDateInput(baseDate);
      const calBase = parseCalendarDateInTz(baseWibStr, WIB_TIMEZONE);
      const defaultMonthly = [getDefaultMonthlyOrdinalForDateStr(baseWibStr)];

      const allowedSet = computeAllowedOrgSet(initialOrgId, scopedOrganizations);
      const orgTeachers = allowedSet
        ? availableTeachers.filter(
            (t) => t.organizationId && allowedSet.has(t.organizationId)
          )
        : availableTeachers;

      const defaultTeacherIds =
        isProposalMode &&
        currentUserId &&
        availableTeachers.some((t) => t.id === currentUserId)
          ? [currentUserId]
          : !isProposalMode && orgTeachers.length === 1
            ? [orgTeachers[0].id]
            : [];
      const defaultPrimaryTeacherId = defaultTeacherIds[0] || '';

      const freshDefaults = {
        title: '',
        scheduleType: ScheduleType.REGULAR_ROUTINE,
        tierLevel: initialTier,
        organizationId: initialOrgId,
        targetScope: RollingTargetScope.WILAYAH_UMUM,
        selectedClassIds: [] as string[],
        selectedGenerationIds: [] as string[],
        selectedMaterialIds: [] as string[],
        dateStr: baseWibStr,
        startTimeStr: '19:30',
        endTimeStr: '21:00',
        repeatMode: 'NONE' as const,
        repeatDays: [calBase.dayOfWeek],
        recurringWeeks: 4,
        monthlyWeeks: defaultMonthly,
        recurringMonths: 6,
        venuePlaceName: '',
        venueType: 'MASJID',
        selectedTeacherIds: defaultTeacherIds,
        primaryTeacherId: defaultPrimaryTeacherId,
        substituteTeacherId: '',
        notes: '',
      };

      freshBaselineRef.current = buildSnapshotString(freshDefaults);

      const savedDraft = readDraft<ScheduleCreateDraft>(
        draftScope,
        storageUserId,
        undefined,
        DRAFT_TTL_MS.SCHEDULE_CREATE
      );

      if (savedDraft) {
        const restoredTier = isOneOf(savedDraft.tierLevel, VALID_TIER_LEVELS) &&
          availableTiers.includes(savedDraft.tierLevel)
          ? savedDraft.tierLevel
          : initialTier;
        const allowedOrgIds = scopedOrganizations.map((o) => o.id);
        const restoredOrgId = isValidIdInList(savedDraft.organizationId, allowedOrgIds)
          ? savedDraft.organizationId
          : initialOrgId;
        const allowedClassIds = availableClasses.map((c) => c.id);
        const allowedGenIds = availableGenerations.map((g) => g.id);
        const allowedMatIds = availableMaterials.map((m) => m.id);
        const allowedTeacherIds = availableTeachers.map((t) => t.id);

        const restoredTeachers = filterValidIds(
          savedDraft.selectedTeacherIds,
          allowedTeacherIds
        );
        const finalTeachers =
          restoredTeachers.length > 0 ? restoredTeachers : defaultTeacherIds;
        const restoredPrimary = isValidIdInList(
          savedDraft.primaryTeacherId,
          finalTeachers
        )
          ? savedDraft.primaryTeacherId
          : finalTeachers[0] || '';
        const restoredSub =
          !isProposalMode &&
          isValidIdInList(savedDraft.substituteTeacherId, allowedTeacherIds) &&
          !finalTeachers.includes(savedDraft.substituteTeacherId)
            ? savedDraft.substituteTeacherId
            : '';

        const restoredNotes =
          typeof savedDraft.notes === 'string' ? savedDraft.notes : '';
        const restoredScheduleType =
          isOneOf(savedDraft.scheduleType, VALID_SCHEDULE_TYPES) &&
          !(isProposalMode && savedDraft.scheduleType === ScheduleType.EVENT_AKBAR)
            ? savedDraft.scheduleType
            : ScheduleType.REGULAR_ROUTINE;

        setTitle(typeof savedDraft.title === 'string' ? savedDraft.title : '');
        setScheduleType(restoredScheduleType);
        setTierLevel(restoredTier);
        setOrganizationId(restoredOrgId);
        setTargetScope(
          isOneOf(savedDraft.targetScope, VALID_TARGET_SCOPES)
            ? savedDraft.targetScope
            : RollingTargetScope.WILAYAH_UMUM
        );
        setSelectedClassIds(filterValidIds(savedDraft.selectedClassIds, allowedClassIds));
        setSelectedGenerationIds(
          filterValidIds(savedDraft.selectedGenerationIds, allowedGenIds)
        );
        setSelectedMaterialIds(filterValidIds(savedDraft.selectedMaterialIds, allowedMatIds));
        setDateStr(
          typeof savedDraft.dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(savedDraft.dateStr)
            ? savedDraft.dateStr
            : baseWibStr
        );
        setStartTimeStr(
          typeof savedDraft.startTimeStr === 'string' ? savedDraft.startTimeStr : '19:30'
        );
        setEndTimeStr(
          typeof savedDraft.endTimeStr === 'string' ? savedDraft.endTimeStr : '21:00'
        );
        setRepeatMode(
          isOneOf(savedDraft.repeatMode, VALID_REPEAT_MODES)
            ? savedDraft.repeatMode
            : 'NONE'
        );
        setRepeatDays(
          Array.isArray(savedDraft.repeatDays) && savedDraft.repeatDays.length > 0
            ? savedDraft.repeatDays.filter((d) => typeof d === 'number' && d >= 0 && d <= 6)
            : [calBase.dayOfWeek]
        );
        setRecurringWeeks(
          typeof savedDraft.recurringWeeks === 'number' ? savedDraft.recurringWeeks : 4
        );
        setMonthlyWeeks(
          Array.isArray(savedDraft.monthlyWeeks) && savedDraft.monthlyWeeks.length > 0
            ? savedDraft.monthlyWeeks
            : defaultMonthly
        );
        setRecurringMonths(
          typeof savedDraft.recurringMonths === 'number' ? savedDraft.recurringMonths : 6
        );
        setVenuePlaceName(
          typeof savedDraft.venuePlaceName === 'string' ? savedDraft.venuePlaceName : ''
        );
        setVenueType(
          typeof savedDraft.venueType === 'string' ? savedDraft.venueType : 'MASJID'
        );
        setSelectedTeacherIds(finalTeachers);
        setPrimaryTeacherId(restoredPrimary);
        setSubstituteTeacherId(restoredSub);
        setStatus(ScheduleStatus.SCHEDULED);
        setNotes(restoredNotes);
        setShowNotesField(Boolean(restoredNotes.trim()));
        const ts = typeof savedDraft.savedAt === 'number' ? savedDraft.savedAt : Date.now();
        setRestoredDraftAt(ts);
        setLastDraftSavedAt(ts);
      } else {
        setTitle(freshDefaults.title);
        setScheduleType(freshDefaults.scheduleType);
        setTierLevel(freshDefaults.tierLevel);
        setOrganizationId(freshDefaults.organizationId);
        setTargetScope(freshDefaults.targetScope);
        setSelectedClassIds([]);
        setSelectedGenerationIds([]);
        setSelectedMaterialIds([]);
        setDateStr(freshDefaults.dateStr);
        setStartTimeStr(freshDefaults.startTimeStr);
        setEndTimeStr(freshDefaults.endTimeStr);
        setRepeatMode('NONE');
        setRepeatDays(freshDefaults.repeatDays);
        setRecurringWeeks(4);
        setMonthlyWeeks(defaultMonthly);
        setRecurringMonths(6);
        setVenuePlaceName('');
        setVenueType('MASJID');
        setSelectedTeacherIds(defaultTeacherIds);
        setPrimaryTeacherId(defaultPrimaryTeacherId);
        setSubstituteTeacherId('');
        setStatus(ScheduleStatus.SCHEDULED);
        setNotes('');
        setShowNotesField(false);
        setRestoredDraftAt(null);
        setLastDraftSavedAt(null);
      }
      setHasHydratedDraft(true);
    }

    if (sourceItem) {
      freshBaselineRef.current = '';
      setHasHydratedDraft(false);
      setRestoredDraftAt(null);
      setLastDraftSavedAt(null);
    }

    setErrorMessage(null);
    setConflictReview(null);
  }, [
    isOpen,
    sourceItem,
    isDuplicateMode,
    isProposalMode,
    defaultDate,
    userTierLevel,
    currentUserOrgId,
    currentUserId,
    scopedOrganizations,
    availableTeachers,
    availableClasses,
    availableGenerations,
    availableMaterials,
    availableTiers,
    draftScope,
    storageUserId,
    buildSnapshotString,
  ]);

  // Auto-save debounced (~300ms) saat user mengisi form Buat Jadwal Baru
  useEffect(() => {
    if (!isOpen || !canUseDraft || !hasHydratedDraft || isPending) return;
    if (!isFormDirty) {
      removeDraft(draftScope, storageUserId);
      setLastDraftSavedAt(null);
      return;
    }

    const timer = setTimeout(() => {
      persistDraftNow(true);
    }, 300);

    return () => clearTimeout(timer);
  }, [
    isOpen,
    canUseDraft,
    hasHydratedDraft,
    isPending,
    isFormDirty,
    draftScope,
    storageUserId,
    persistDraftNow,
  ]);

  const pruneClassesForOrg = (nextOrgId: string) => {
    const allowedSet = computeAllowedOrgSet(nextOrgId, scopedOrganizations);
    if (!allowedSet) return;
    setSelectedClassIds((prev) =>
      prev.filter((cId) => {
        const cls = availableClasses.find((c) => c.id === cId);
        return Boolean(cls?.organizationId && allowedSet.has(cls.organizationId));
      })
    );
  };

  const handleTierChange = (newTier: TierLevel) => {
    setTierLevel(newTier);
    const orgs = scopedOrganizations.filter((o) => o.type === newTier);
    const nextOrgId = orgs.length > 0 ? orgs[0].id : '';
    setOrganizationId(nextOrgId);
    if (nextOrgId) pruneClassesForOrg(nextOrgId);
  };

  const handleOrganizationChange = (nextOrgId: string) => {
    setOrganizationId(nextOrgId);
    pruneClassesForOrg(nextOrgId);
  };

  const handleApplyDurationPreset = (minutes: number) => {
    const activeDate = dateStr || formatWibDateInput(new Date());
    const result = addMinutesToWibTime(activeDate, startTimeStr || '19:30', minutes);
    if (result.dateStr !== activeDate) {
      setEndTimeStr('23:59');
    } else {
      setEndTimeStr(result.timeStr);
    }
  };

  const handleAddTeacher = (teacherId: string) => {
    if (!teacherId || selectedTeacherIds.includes(teacherId)) return;
    setSelectedTeacherIds((prev) => {
      const next = [...prev, teacherId];
      if (!primaryTeacherId) setPrimaryTeacherId(teacherId);
      return next;
    });
  };

  const handleRemoveTeacher = (teacherId: string) => {
    if (selectedTeacherIds.length <= 1) {
      setErrorMessage('Minimal harus ada 1 Ustadz pengajar utama.');
      return;
    }
    const next = selectedTeacherIds.filter((id) => id !== teacherId);
    setSelectedTeacherIds(next);
    if (primaryTeacherId === teacherId) {
      setPrimaryTeacherId(next[0] || '');
    }
  };

  const handleAddMaterial = (materialId: string) => {
    if (!materialId || selectedMaterialIds.includes(materialId)) return;
    if (selectedMaterialIds.length >= 3) {
      setErrorMessage('Maksimal 3 materi tambahan yang dapat dipilih.');
      return;
    }
    setSelectedMaterialIds((prev) => [...prev, materialId]);
  };

  const handleRemoveMaterial = (materialId: string) => {
    setSelectedMaterialIds((prev) => prev.filter((id) => id !== materialId));
  };

  const handleDateStrChange = (nextDateStr: string) => {
    setDateStr(nextDateStr);
    if (!nextDateStr) return;
    const cal = parseCalendarDateInTz(nextDateStr, WIB_TIMEZONE);
    if (repeatDays.length <= 1) {
      setRepeatDays([cal.dayOfWeek]);
    }
    if (monthlyWeeks.length <= 1) {
      setMonthlyWeeks([getDefaultMonthlyOrdinalForDateStr(nextDateStr)]);
    }
  };

  const handleToggleRecurring = (checked: boolean) => {
    if (!checked) {
      setRepeatMode('NONE');
      return;
    }
    const anchor = dateStr || formatWibDateInput(new Date());
    const cal = parseCalendarDateInTz(anchor, WIB_TIMEZONE);
    if (repeatDays.length === 0) {
      setRepeatDays([cal.dayOfWeek]);
    }
    if (monthlyWeeks.length === 0) {
      setMonthlyWeeks([getDefaultMonthlyOrdinalForDateStr(anchor)]);
    }
    setRepeatMode('WEEKLY');
  };

  if (!isOpen || !mounted) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!title.trim()) {
      setErrorMessage('Judul sesi pengajian wajib diisi.');
      return;
    }
    if (!venuePlaceName.trim()) {
      setErrorMessage('Tempat pelaksanaan wajib diisi.');
      return;
    }
    if (!dateStr || !startTimeStr || !endTimeStr) {
      setErrorMessage('Tanggal dan rentang waktu wajib diisi.');
      return;
    }

    const startDateTime = parseWibDateTime(dateStr, startTimeStr);
    const endDateTime = parseWibDateTime(dateStr, endTimeStr);
    if (
      Number.isNaN(startDateTime.getTime()) ||
      Number.isNaN(endDateTime.getTime()) ||
      endDateTime <= startDateTime
    ) {
      setErrorMessage('Waktu selesai harus lebih lambat dari waktu mulai.');
      return;
    }

    if (!isEditMode && repeatMode !== 'NONE') {
      if (repeatDays.length === 0) {
        setErrorMessage('Pilih minimal 1 hari pelaksanaan untuk jadwal berulang.');
        return;
      }
      if (repeatMode === 'MONTHLY' && monthlyWeeks.length === 0) {
        setErrorMessage('Pilih minimal 1 pekan dalam bulan (mis. Ke-1).');
        return;
      }
      if (recurringPreviewDates.length === 0) {
        setErrorMessage(
          'Tidak ada tanggal yang cocok dalam rentang pola perulangan ini.'
        );
        return;
      }
    }

    if (selectedTeacherIds.length === 0 || !primaryTeacherId) {
      setErrorMessage('Minimal 1 Ustadz pengajar utama wajib dipilih.');
      return;
    }

    const finalClassIds =
      targetScope === RollingTargetScope.KELAS ? selectedClassIds : [];
    const finalGenerationIds =
      targetScope === RollingTargetScope.GENERASI ? selectedGenerationIds : [];

    if (targetScope === RollingTargetScope.KELAS && finalClassIds.length === 0) {
      setErrorMessage('Pilih minimal satu kelas sasaran.');
      return;
    }

    if (
      targetScope === RollingTargetScope.GENERASI &&
      finalGenerationIds.length === 0
    ) {
      setErrorMessage('Pilih minimal satu jenjang santri.');
      return;
    }

    const startUtcIso = parseWibDateTimeToUtcIso(dateStr, startTimeStr);
    const endUtcIso = parseWibDateTimeToUtcIso(dateStr, endTimeStr);

    startTransition(async () => {
      // 1. Cek bentrok jadwal non-blokir jika user belum mengonfirmasi untuk kondisi form saat ini
      if (conflictReview?.sig !== conflictSignature) {
        const conflictCheck = await checkScheduleConflictsAction({
          excludeScheduleId: isEditMode && scheduleToEdit ? scheduleToEdit.id : '',
          organizationId: organizationId || currentUserOrgId || '',
          startTime: startUtcIso,
          endTime: endUtcIso,
          primaryTeacherId,
          selectedClassIds: finalClassIds,
          venuePlaceName: venuePlaceName.trim(),
          isRecurringWeekly: !isEditMode && repeatMode === 'WEEKLY',
          recurringWeeks: !isEditMode && repeatMode === 'WEEKLY' ? recurringWeeks : 1,
          repeatMode: !isEditMode ? repeatMode : 'NONE',
          repeatDays: !isEditMode ? repeatDays : undefined,
          monthlyWeeks: !isEditMode ? monthlyWeeks : undefined,
          recurringMonths: !isEditMode ? recurringMonths : 6,
        });

        if (conflictCheck.conflicts && conflictCheck.conflicts.length > 0) {
          setConflictReview({
            sig: conflictSignature,
            items: conflictCheck.conflicts,
          });
          return;
        }
      }

      // 2. Susun payload & simpan
      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('scheduleType', scheduleType);
      formData.append('tierLevel', tierLevel);
      if (organizationId) formData.append('organizationId', organizationId);
      formData.append('targetScope', targetScope);
      formData.append('selectedClassIds', JSON.stringify(finalClassIds));
      formData.append(
        'selectedGenerationIds',
        JSON.stringify(finalGenerationIds)
      );
      if (finalClassIds.length > 0) {
        formData.append('classId', finalClassIds[0]);
      }
      formData.append(
        'selectedMaterialIds',
        JSON.stringify(selectedMaterialIds)
      );
      formData.append('selectedTeacherIds', JSON.stringify(selectedTeacherIds));
      formData.append('primaryTeacherId', primaryTeacherId);
      if (!isProposalMode && substituteTeacherId) {
        formData.append('substituteTeacherId', substituteTeacherId);
      }

      formData.append('venuePlaceName', venuePlaceName.trim());
      formData.append('venueType', venueType);
      formData.append('startTime', startUtcIso);
      formData.append('endTime', endUtcIso);
      if (notes.trim()) formData.append('notes', notes.trim());

      if (isEditMode && scheduleToEdit) {
        formData.append('scheduleId', scheduleToEdit.id);
        formData.append('status', status);
        const res = await updateSchedule(formData);
        if (res.error) {
          setErrorMessage(res.error);
        } else if (res.needsConfirmation && res.notificationData) {
          setNotificationModalData(res.notificationData);
        } else {
          onSuccess();
          onClose();
        }
      } else {
        formData.append(
          'isRecurringWeekly',
          repeatMode === 'WEEKLY' ? 'true' : 'false'
        );
        formData.append('recurringWeeks', String(recurringWeeks));
        formData.append('repeatMode', repeatMode);
        formData.append('repeatDays', JSON.stringify(repeatDays));
        formData.append('monthlyWeeks', JSON.stringify(monthlyWeeks));
        formData.append('recurringMonths', String(recurringMonths));
        const res = await createSchedule(formData);
        if (res.error) {
          setErrorMessage(res.error);
        } else {
          if (canUseDraft) {
            removeDraft(draftScope, storageUserId);
            exitGuard.allowImmediateNavigation();
          }
          onSuccess();
          onClose();
        }
      }
    });
  };

  const hasSingleOrgSummary =
    availableTiers.length <= 1 && scopedOrganizations.length <= 1;

  const modalTitle = isEditMode
    ? isProposalMode
      ? 'Edit Pengajuan Jadwal'
      : 'Edit Jadwal'
    : isDuplicateMode
      ? 'Duplikat Jadwal'
      : isProposalMode
        ? 'Ajukan Jadwal Pengajian'
        : 'Buat Jadwal Baru';

  const isConfirmingConflict = activeConflicts.length > 0;

  return createPortal(
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-modal-title"
        className="!mt-0 fixed inset-0 z-[75] bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-200"
        onClick={(e) => {
          if (e.target === e.currentTarget && !isPending) handleAttemptClose();
        }}
      >
        <div
          ref={sheetRef}
          tabIndex={-1}
          className="w-full max-w-2xl lg:max-w-3xl bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200/90 flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden outline-none animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        >
          {/* Header Ringkas */}
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="schedule-modal-title"
                  className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate"
                >
                  {modalTitle}
                </h2>
                {isProposalMode && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${accent.badgeClass}`}
                  >
                    Menunggu PJ
                  </span>
                )}
                {isDuplicateMode && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                    <Copy className="w-3 h-3" />
                    Salinan
                  </span>
                )}
                {canUseDraft && isFormDirty && lastDraftSavedAt && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                    <BookmarkCheck className="w-3 h-3 text-teal-600" />
                    Draft • {formatDraftSavedTime(lastDraftSavedAt)}
                  </span>
                )}
              </div>
              {hasSingleOrgSummary && selectedOrgObj && (
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1 truncate">
                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>
                    {getTierDisplayLabel(selectedOrgObj.type)} · {selectedOrgObj.name}
                  </span>
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleAttemptClose}
              disabled={isPending}
              aria-label="Tutup modal jadwal"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {canUseDraft && restoredDraftAt && (
            <div className="px-4 sm:px-6 py-2.5 bg-amber-50/90 border-b border-amber-200/80 flex items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <RotateCcw className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="font-medium truncate">
                  Draft jadwal sebelumnya dipulihkan
                  {formatDraftSavedTime(restoredDraftAt)
                    ? ` (pukul ${formatDraftSavedTime(restoredDraftAt)})`
                    : ''}
                  .
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  removeDraft(draftScope, storageUserId);
                  setRestoredDraftAt(null);
                  setLastDraftSavedAt(null);
                  const parsedFresh = JSON.parse(freshBaselineRef.current || '{}');
                  setTitle(parsedFresh.title ?? '');
                  setScheduleType(parsedFresh.scheduleType ?? ScheduleType.REGULAR_ROUTINE);
                  setTierLevel(parsedFresh.tierLevel ?? TierLevel.KELOMPOK);
                  setOrganizationId(parsedFresh.organizationId ?? '');
                  setTargetScope(parsedFresh.targetScope ?? RollingTargetScope.WILAYAH_UMUM);
                  setSelectedClassIds([]);
                  setSelectedGenerationIds([]);
                  setSelectedMaterialIds([]);
                  setDateStr(parsedFresh.dateStr ?? formatWibDateInput(new Date()));
                  setStartTimeStr(parsedFresh.startTimeStr ?? '19:30');
                  setEndTimeStr(parsedFresh.endTimeStr ?? '21:00');
                  setRepeatMode('NONE');
                  setRepeatDays(parsedFresh.repeatDays ?? [0]);
                  setRecurringWeeks(4);
                  setMonthlyWeeks(parsedFresh.monthlyWeeks ?? [1]);
                  setRecurringMonths(6);
                  setVenuePlaceName('');
                  setVenueType('MASJID');
                  setSelectedTeacherIds(parsedFresh.selectedTeacherIds ?? []);
                  setPrimaryTeacherId(parsedFresh.primaryTeacherId ?? '');
                  setSubstituteTeacherId('');
                  setNotes('');
                  setShowNotesField(false);
                  toast.info('Draft jadwal dihapus, isian dikembalikan ke awal.');
                }}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs cursor-pointer shrink-0"
              >
                Hapus Draft
              </button>
            </div>
          )}

        {/* Body Single-Surface (4 kelompok dengan hairline divide-y) */}
        <form
          id="schedule-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto bg-white divide-y divide-slate-100"
        >
          {/* Kelompok 1: Detail Sesi & Wilayah */}
          <div className="px-4 sm:px-6 py-4 space-y-3.5">
            <div>
              <label htmlFor="schedule-title" className={FIELD_LABEL_CLASS}>
                Judul Sesi <span className="text-rose-500">*</span>
              </label>
              <input
                id="schedule-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Mis. Kajian Rutin Remaja"
                className={`${FIELD_INPUT_CLASS} font-semibold ${accent.inputFocus}`}
              />
            </div>

            {/* Jenis Sesi */}
            <div>
              <span className={FIELD_LABEL_CLASS}>Jenis Sesi</span>
              <div
                className={`grid gap-1.5 p-1 rounded-xl bg-slate-100/90 border border-slate-200/60 ${
                  sessionTypeOptions.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
                }`}
              >
                {sessionTypeOptions.map((opt) => {
                  const active = scheduleType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setScheduleType(opt.value)}
                      className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-white text-slate-900 shadow-2xs border border-slate-200/80'
                          : 'text-slate-600 hover:text-slate-800 border border-transparent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Unit Wilayah (Hanya tampil jika punya >1 unit atau >1 tingkatan) */}
            {!hasSingleOrgSummary && scopedOrganizations.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {availableTiers.length > 1 && (
                  <div>
                    <span className={FIELD_LABEL_CLASS}>Tingkat Wilayah</span>
                    <div
                      className="grid gap-1 p-1 rounded-xl bg-slate-100/90 border border-slate-200/60"
                      style={{
                        gridTemplateColumns: `repeat(${availableTiers.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {availableTiers.map((t) => {
                        const active = tierLevel === t;
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => handleTierChange(t)}
                            className={`min-h-[36px] px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                              active
                                ? 'bg-white text-slate-900 shadow-2xs border border-slate-200/80'
                                : 'text-slate-600 hover:text-slate-800 border border-transparent'
                            }`}
                          >
                            {getTierDisplayLabel(t)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className={availableTiers.length <= 1 ? 'sm:col-span-2' : ''}>
                  <label htmlFor="schedule-org" className={FIELD_LABEL_CLASS}>
                    Unit Pelaksana
                  </label>
                  <select
                    id="schedule-org"
                    value={organizationId}
                    onChange={(e) => handleOrganizationChange(e.target.value)}
                    className={`${FIELD_SELECT_CLASS} ${accent.inputFocus}`}
                  >
                    {filteredOrganizations.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Kelompok 2: Waktu & Lokasi */}
          <div className="px-4 sm:px-6 py-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Clock className={`w-3.5 h-3.5 ${accent.iconColor}`} />
                Waktu & Tempat
              </span>
              {durationMinutes > 0 && (
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  Durasi {durationMinutes} menit
                </span>
              )}
            </div>

            {/* Mobile: Date baris 1, Mulai & Selesai grid-cols-2 baris 2; Desktop: 1 baris */}
            <div className="grid grid-cols-2 sm:grid-cols-[1.2fr_1fr_1fr] gap-2.5">
              <div className="col-span-2 sm:col-span-1">
                <label htmlFor="schedule-date" className={FIELD_LABEL_CLASS}>
                  Tanggal (WIB)
                </label>
                <div className="relative">
                  <input
                    id="schedule-date"
                    type="date"
                    required
                    value={dateStr}
                    onChange={(e) => handleDateStrChange(e.target.value)}
                    className={`${FIELD_INPUT_CLASS} ${accent.inputFocus}`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="schedule-start" className={FIELD_LABEL_CLASS}>
                  Mulai
                </label>
                <input
                  id="schedule-start"
                  type="time"
                  required
                  value={startTimeStr}
                  onChange={(e) => setStartTimeStr(e.target.value)}
                  className={`${FIELD_INPUT_CLASS} tabular-nums ${accent.inputFocus}`}
                />
              </div>

              <div>
                <label htmlFor="schedule-end" className={FIELD_LABEL_CLASS}>
                  Selesai
                </label>
                <input
                  id="schedule-end"
                  type="time"
                  required
                  value={endTimeStr}
                  onChange={(e) => setEndTimeStr(e.target.value)}
                  className={`${FIELD_INPUT_CLASS} tabular-nums ${accent.inputFocus}`}
                />
              </div>
            </div>

            {/* Preset Durasi Cepat & Opsi Jadwal Berulang */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-500 mr-0.5">Durasi:</span>
                {DURATION_PRESETS.map((mins) => {
                  const active = durationMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => handleApplyDurationPreset(mins)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        active
                          ? accent.softTag
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-white'
                      }`}
                    >
                      +{mins}m
                    </button>
                  );
                })}
              </div>

              {!isEditMode && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={repeatMode !== 'NONE'}
                    onChange={(e) => handleToggleRecurring(e.target.checked)}
                    className={`w-4 h-4 rounded border-slate-300 ${accent.checkboxAccent}`}
                  />
                  <Repeat className="w-3.5 h-3.5 text-slate-400" />
                  <span>Jadwal berulang</span>
                </label>
              )}
            </div>

            {!isEditMode && repeatMode !== 'NONE' && (
              <div className="p-3 rounded-xl bg-slate-50/90 border border-slate-200/80 space-y-3">
                {/* Pola: Mingguan vs Bulanan (Pekan ke-N) */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/60 border border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => setRepeatMode('WEEKLY')}
                    className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      repeatMode === 'WEEKLY'
                        ? 'bg-white text-slate-900 shadow-2xs border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Mingguan
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepeatMode('MONTHLY')}
                    className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      repeatMode === 'MONTHLY'
                        ? 'bg-white text-slate-900 shadow-2xs border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Bulanan (Pekan ke-N)
                  </button>
                </div>

                {/* Pilihan Hari (Multi-Hari, mis. Rab & Sab) */}
                <div>
                  <span className="block text-xs font-medium text-slate-600 mb-1.5">
                    Hari Pelaksanaan
                  </span>
                  <div className="grid grid-cols-7 gap-1">
                    {DAY_SHORT_LABELS.map((label, idx) => {
                      const active = repeatDays.includes(idx);
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() =>
                            setRepeatDays((prev) =>
                              active
                                ? prev.filter((d) => d !== idx)
                                : [...prev, idx].sort()
                            )
                          }
                          className={`min-h-[38px] rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                            active
                              ? accent.activePill
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {repeatMode === 'MONTHLY' && (
                  <div>
                    <span className="block text-xs font-medium text-slate-600 mb-1.5">
                      Pekan dalam Bulan Kalender
                    </span>
                    <div className="grid grid-cols-5 gap-1">
                      {MONTHLY_WEEK_OPTIONS.map((opt) => {
                        const active = monthlyWeeks.includes(opt.value);
                        return (
                          <button
                            key={String(opt.value)}
                            type="button"
                            onClick={() =>
                              setMonthlyWeeks((prev) =>
                                active
                                  ? prev.filter((w) => w !== opt.value)
                                  : [...prev, opt.value]
                              )
                            }
                            className={`min-h-[38px] px-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                              active
                                ? accent.activePill
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Durasi Pekan / Bulan */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
                    <CalendarIcon className={`w-3.5 h-3.5 ${accent.iconColor}`} />
                    {repeatMode === 'WEEKLY' ? 'Durasi pekan:' : 'Durasi bulan:'}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {repeatMode === 'WEEKLY'
                      ? RECURRING_WEEK_PRESETS.map((wk) => (
                          <button
                            key={wk}
                            type="button"
                            onClick={() => setRecurringWeeks(wk)}
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                              recurringWeeks === wk
                                ? accent.activePill
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {wk} Pekan
                          </button>
                        ))
                      : RECURRING_MONTH_PRESETS.map((mo) => (
                          <button
                            key={mo}
                            type="button"
                            onClick={() => setRecurringMonths(mo)}
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                              recurringMonths === mo
                                ? accent.activePill
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {mo} Bln
                          </button>
                        ))}
                  </div>
                </div>

                {/* Ringkasan Tanggal Terbentuk */}
                <div className="pt-2 border-t border-slate-200/80 text-xs text-slate-600">
                  {recurringPreviewDates.length > 0 ? (
                    <span>
                      Akan dibuat{' '}
                      <strong className="text-slate-900">
                        {recurringPreviewDates.length} sesi
                      </strong>
                      {': '}
                      {recurringPreviewDates
                        .slice(0, 4)
                        .map((d) =>
                          parseWibDateTime(d.dateString, '12:00').toLocaleDateString(
                            'id-ID',
                            {
                              day: 'numeric',
                              month: 'short',
                              timeZone: WIB_TIMEZONE,
                            }
                          )
                        )
                        .join(', ')}
                      {recurringPreviewDates.length > 4
                        ? `, +${recurringPreviewDates.length - 4} lagi`
                        : ''}
                    </span>
                  ) : (
                    <span className="text-rose-600 font-medium">
                      Pilih minimal 1 hari dan pekan untuk melihat jadwal sesi.
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Tempat & Tipe Lokasi */}
            <div className="grid grid-cols-[2fr_1fr] gap-2.5">
              <div>
                <label htmlFor="schedule-venue" className={FIELD_LABEL_CLASS}>
                  Tempat <span className="text-rose-500">*</span>
                </label>
                <input
                  id="schedule-venue"
                  type="text"
                  required
                  value={venuePlaceName}
                  onChange={(e) => setVenuePlaceName(e.target.value)}
                  placeholder="Mis. Masjid Al-Barokah"
                  className={`${FIELD_INPUT_CLASS} ${accent.inputFocus}`}
                />
              </div>

              <div>
                <label htmlFor="schedule-venue-type" className={FIELD_LABEL_CLASS}>
                  Tipe
                </label>
                <select
                  id="schedule-venue-type"
                  value={venueType}
                  onChange={(e) => setVenueType(e.target.value)}
                  className={`${FIELD_SELECT_CLASS} ${accent.inputFocus}`}
                >
                  <option value="MASJID">Masjid</option>
                  <option value="RUMAH">Rumah</option>
                  <option value="AULA">Aula</option>
                  <option value="ONLINE">Online</option>
                </select>
              </div>
            </div>

            {/* Status Sesi (hanya Edit Mode Manager) */}
            {isEditMode && !isProposalMode && (
              <div>
                <span className={FIELD_LABEL_CLASS}>Status Sesi</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {STATUS_OPTIONS.map((opt) => {
                    const active = status === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setStatus(opt.value)}
                        className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? opt.value === ScheduleStatus.CANCELLED
                              ? 'bg-rose-50 text-rose-700 border-rose-300'
                              : accent.softTag
                            : 'bg-slate-50/90 text-slate-600 border-slate-200/80 hover:bg-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Catatan Opsional Ringkas */}
            {!showNotesField && !notes.trim() ? (
              <button
                type="button"
                onClick={() => setShowNotesField(true)}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah catatan sesi (opsional)
              </button>
            ) : (
              <div>
                <label htmlFor="schedule-notes" className={FIELD_LABEL_CLASS}>
                  <span className="inline-flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    Catatan Sesi (Opsional)
                  </span>
                </label>
                <textarea
                  id="schedule-notes"
                  rows={2}
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Mis. Bawa kitab hadits & alat tulis..."
                  className="w-full px-3.5 py-2.5 bg-slate-50/90 border border-slate-200/80 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition-colors resize-none"
                />
              </div>
            )}
          </div>

          {/* Kelompok 3: Sasaran Peserta */}
          <ScheduleTargetSection
            targetScope={targetScope}
            onChangeTargetScope={setTargetScope}
            selectedClassIds={selectedClassIds}
            onChangeSelectedClassIds={setSelectedClassIds}
            filteredClasses={filteredClasses}
            showOrganizationSubLabel={
              selectedOrgObj?.type === 'DESA' || selectedOrgObj?.type === 'DAERAH'
            }
            selectedOrgName={selectedOrgObj?.name || 'unit wilayah'}
            selectedGenerationIds={selectedGenerationIds}
            onChangeSelectedGenerationIds={setSelectedGenerationIds}
            availableGenerations={availableGenerations}
            accent={accent}
          />

          {/* Kelompok 4: Pengajar & Materi Tambahan */}
          <div className="px-4 sm:px-6 py-4 space-y-4">
            <ScheduleTeachersSection
              scopedTeachers={scopedTeachers}
              allTeachers={availableTeachers}
              selectedTeacherIds={selectedTeacherIds}
              primaryTeacherId={primaryTeacherId}
              onAddTeacher={handleAddTeacher}
              onRemoveTeacher={handleRemoveTeacher}
              onSetPrimaryTeacher={setPrimaryTeacherId}
              substituteTeacherId={substituteTeacherId}
              onChangeSubstituteTeacherId={setSubstituteTeacherId}
              isProposalMode={isProposalMode}
              accent={accent}
            />

            <ScheduleMaterialsSection
              availableMaterials={availableMaterials}
              selectedMaterialIds={selectedMaterialIds}
              onAddMaterial={handleAddMaterial}
              onRemoveMaterial={handleRemoveMaterial}
              preferredGenerationIds={preferredGenerationIds}
              accent={accent}
            />
          </div>
        </form>

        {/* Banner Error & Peringatan Konflik Non-Blokir */}
        {(errorMessage || isConfirmingConflict) && (
          <div className="px-4 sm:px-6 py-3 border-t border-slate-100 bg-white shrink-0 space-y-2">
            {errorMessage && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{errorMessage}</span>
              </div>
            )}

            {isConfirmingConflict && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-amber-50 border border-amber-300/80 text-amber-900 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 text-xs font-bold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Terdeteksi {activeConflicts.length} potensi bentrok jadwal.
                      Pastikan sesi paralel ini disengaja sebelum tetap menyimpan:
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConflictReview(null)}
                    className="text-xs font-semibold text-amber-700 hover:text-amber-900 shrink-0 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
                <ul className="space-y-1 pl-6 text-xs text-amber-800 max-h-24 overflow-y-auto">
                  {activeConflicts.map((c) => (
                    <li key={c.scheduleId} className="leading-snug">
                      <span className="font-semibold">{c.title}</span>{' '}
                      <span className="text-amber-700">({c.timeLabel})</span> —{' '}
                      <span className="font-medium">{c.reasons.join(', ')}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Footer Sticky */}
        <div className="border-t border-slate-200/80 bg-white/95 backdrop-blur-md shrink-0 px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-3">
            <span className="hidden sm:inline-block text-xs font-medium text-slate-500 truncate">
              {summaryText}
            </span>

            <div className="flex items-center justify-end gap-2.5 flex-1 sm:flex-initial">
              <button
                type="button"
                onClick={handleAttemptClose}
                disabled={isPending}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-all cursor-pointer active:scale-95 disabled:opacity-50"
              >
                Batal
              </button>
              {canUseDraft && isFormDirty && (
                <button
                  type="button"
                  onClick={() => {
                    persistDraftNow(false);
                    exitGuard.allowImmediateNavigation();
                    onClose();
                  }}
                  disabled={isPending}
                  className="hidden sm:inline-flex min-h-[44px] px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs sm:text-sm font-bold items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                >
                  <BookmarkCheck className="w-4 h-4" />
                  <span>Simpan Draft</span>
                </button>
              )}
              <button
                type="submit"
                form="schedule-form"
                disabled={isPending}
                className={`min-h-[44px] px-5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer active:scale-95 shadow-2xs disabled:opacity-50 flex items-center justify-center gap-2 ${
                  isConfirmingConflict
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : accent.primaryButton
                }`}
              >
                {isPending ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>
                      {isProposalMode ? 'Mengirim...' : 'Menyimpan...'}
                    </span>
                  </>
                ) : isConfirmingConflict ? (
                  <span>Tetap Simpan ({activeConflicts.length} Peringatan)</span>
                ) : (
                  <span>
                    {isProposalMode
                      ? isEditMode
                        ? 'Perbarui Pengajuan'
                        : repeatMode !== 'NONE' && recurringPreviewDates.length > 1
                          ? `Ajukan ${recurringPreviewDates.length} Sesi`
                          : 'Kirim Pengajuan'
                      : isEditMode
                        ? 'Simpan Perubahan'
                        : repeatMode !== 'NONE' && recurringPreviewDates.length > 1
                          ? `Simpan ${recurringPreviewDates.length} Sesi`
                          : isDuplicateMode
                            ? 'Buat Salinan Jadwal'
                            : 'Simpan Jadwal'}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

        {notificationModalData && (
          <ScheduleChangeNotificationModal
            isOpen={Boolean(notificationModalData)}
            data={notificationModalData}
            onClose={() => {
              setNotificationModalData(null);
              onSuccess();
              onClose();
            }}
            onSuccess={() => {
              setNotificationModalData(null);
              onSuccess();
              onClose();
            }}
          />
        )}
      </div>

      <DraftExitConfirmModal
        isOpen={exitGuard.isExitModalOpen}
        title="Simpan jadwal baru sebagai draft?"
        description="Isian jadwal pengajian belum disimpan ke kalender. Anda bisa menyimpannya sementara selama 24 jam atau menghapusnya."
        saveDraftHint="Simpan sementara isian jadwal di perangkat ini (maks. 24 jam)"
        discardHint="Hapus isian & draft jadwal baru yang belum disimpan"
        continueLabel="Teruskan Mengedit"
        onSaveDraft={exitGuard.confirmSaveDraft}
        onDiscard={exitGuard.confirmDiscard}
        onContinueEditing={exitGuard.cancelExit}
      />
    </>,
    document.body
  );
}
