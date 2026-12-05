'use client';

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import PageContainer from '@/components/ui/PageContainer';
import {
  Clock,
  MapPin,
  User,
  UserCheck,
  QrCode,
  Edit3,
  Trash2,
  CheckCircle2,
  XCircle,
  Users,
  ArrowLeft,
  Building2,
  GraduationCap,
  FileText,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Send,
  MoreHorizontal,
  BookOpen,
  Info,
  Copy,
  AlertTriangle,
} from 'lucide-react';
import { ScheduleStatus, TierLevel } from '@prisma/client';
import {
  assignSubstituteTeacher,
  removeSubstituteTeacher,
  updateScheduleStatus,
  deleteSchedule,
  approveScheduleProposal,
  rejectScheduleProposal,
  broadcastScheduleReminderAction,
} from '@/app/(protected)/jadwal/actions';
import { getBaseDisplayName } from '@/lib/student-name';
import { isScheduleWithinIssueReportWindow } from '@/lib/kendala-utils';
import {
  STUDENT_SESSION_NOT_STARTED_ALERT,
  shouldWarnStudentSessionNotStarted,
} from '@/components/jadwal/scheduleAttendanceUtils';
import type { ScheduleNotificationData } from '../ScheduleChangeNotificationModal';
import type {
  AvailableTeacher,
  AvailableClass,
  AvailableMaterial,
  AvailableGeneration,
  ScopedOrganization,
} from '../InteractiveCalendar';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmModal';
import { useActiveRole } from '@/components/navigation/ActiveRoleContext';
import { getScopedRoleCodesForTab, type RoleTabId } from '@/lib/role-context';
import { getRoleTheme } from '@/lib/theme';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';
import { isOneOf, isValidIdInList } from '@/lib/filter-storage';
import {
  DETAIL_ACCENT_MAP,
  DETAIL_DATE_FORMATTER,
  DETAIL_SHORT_DATE_FORMATTER,
  DETAIL_TIME_FORMATTER,
  type ScheduleChecklistItemProgress,
  type ScheduleMaterialProgress,
  type ClassProgressBreakdown,
  type FilteredTargetClassItem,
  type ScheduleRolePermissions,
  type StudentPersonalChecklistItemProgress,
  type StudentPersonalMaterialProgress,
  type StudentPersonalData,
  type ScheduleProgressData,
} from './scheduleDetailTypes';
import {
  resolveSchedulePrimaryCtaLabel,
  resolveSessionNotesSummary,
} from './scheduleDetailHelpers';
import {
  BadalDelegationModal,
  RejectProposalModal,
  BroadcastReminderModal,
} from './ScheduleDetailModals';
import ScheduleMaterialsSection from './ScheduleMaterialsSection';
import ScheduleClassAccordionList from './ScheduleClassAccordionList';

export type {
  ScheduleChecklistItemProgress,
  ScheduleMaterialProgress,
  ClassProgressBreakdown,
  FilteredTargetClassItem,
  ScheduleRolePermissions,
  StudentPersonalChecklistItemProgress,
  StudentPersonalMaterialProgress,
  StudentPersonalData,
  ScheduleProgressData,
};

const ScheduleFormModal = dynamic(() => import('../ScheduleFormModal'), {
  ssr: false,
});
const ScheduleChangeNotificationModal = dynamic(
  () => import('../ScheduleChangeNotificationModal'),
  { ssr: false }
);
const ReportScheduleIssueModal = dynamic(
  () => import('../ReportScheduleIssueModal'),
  { ssr: false }
);

interface ScheduleDetailViewProps {
  schedule: any;
  displayMaterials?: any[];
  filteredTargetClasses?: FilteredTargetClassItem[];
  studentAbsenceUrl?: string;
  badalRequestUrl?: string;
  teacherLessonPlanUrl?: string;
  studentGenerationId?: string | null;
  studentGenerationName?: string | null;
  rolePermissions?: ScheduleRolePermissions;
  canManage: boolean;
  canDelegateBadal?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canApprove?: boolean;
  requestedByUser?: {
    id: string;
    fullName: string;
    nickname?: string | null;
    avatarUrl?: string | null;
  } | null;
  currentUserId?: string;
  availableTeachers?: AvailableTeacher[];
  availableClasses?: AvailableClass[];
  availableMaterials?: AvailableMaterial[];
  availableGenerations?: AvailableGeneration[];
  scopedOrganizations?: ScopedOrganization[];
  currentUserOrgId?: string | null;
  userTierLevel?: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  roleCodes?: string[];
  allRoleCodes?: string[];
  initialActiveRole?: RoleTabId;
  progressData?: ScheduleProgressData;
}

const QUICK_STATUS_OPTIONS: Array<{
  status: ScheduleStatus;
  label: string;
  dotClass: string;
}> = [
  {
    status: ScheduleStatus.SCHEDULED,
    label: 'Terjadwal',
    dotClass: 'bg-amber-500',
  },
  {
    status: ScheduleStatus.ACTIVE,
    label: 'Sedang Berlangsung',
    dotClass: 'bg-emerald-500',
  },
  {
    status: ScheduleStatus.COMPLETED,
    label: 'Selesai',
    dotClass: 'bg-indigo-500',
  },
  {
    status: ScheduleStatus.CANCELLED,
    label: 'Diliburkan',
    dotClass: 'bg-rose-500',
  },
];

const PERSONAL_ATTENDANCE_BADGE: Record<
  string,
  { label: string; pillClass: string; dotClass: string }
> = {
  HADIR: {
    label: 'Hadir',
    pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  TERLAMBAT: {
    label: 'Terlambat',
    pillClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  IZIN: {
    label: 'Izin',
    pillClass: 'bg-sky-50 text-sky-700 border-sky-200',
    dotClass: 'bg-sky-500',
  },
  SAKIT: {
    label: 'Sakit',
    pillClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  ALPA: {
    label: 'Alpa',
    pillClass: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClass: 'bg-rose-500',
  },
};

export default function ScheduleDetailView({
  schedule,
  displayMaterials,
  filteredTargetClasses,
  studentAbsenceUrl,
  badalRequestUrl,
  teacherLessonPlanUrl,
  studentGenerationId = null,
  studentGenerationName = null,
  rolePermissions,
  canManage,
  canDelegateBadal = false,
  canEdit = false,
  canDelete = false,
  canApprove = false,
  requestedByUser = null,
  currentUserId = undefined,
  availableTeachers = [],
  availableClasses = [],
  availableMaterials = [],
  availableGenerations = [],
  scopedOrganizations = [],
  currentUserOrgId = null,
  userTierLevel,
  roleCodes = [],
  allRoleCodes = [],
  initialActiveRole,
  progressData,
}: ScheduleDetailViewProps) {
  const router = useRouter();
  const activeRoleCtx = useActiveRole();
  const currentActiveRole = activeRoleCtx?.activeRole || initialActiveRole;

  const baseRoles = allRoleCodes.length > 0 ? allRoleCodes : roleCodes;
  const effectiveRoleCodes = useMemo(
    () =>
      currentActiveRole && (activeRoleCtx?.availableRoles.length ?? 0) > 0
        ? getScopedRoleCodesForTab(currentActiveRole, baseRoles)
        : roleCodes.length > 0
          ? roleCodes
          : baseRoles,
    [currentActiveRole, activeRoleCtx?.availableRoles.length, baseRoles, roleCodes]
  );

  const theme = getRoleTheme(effectiveRoleCodes);
  const accent = DETAIL_ACCENT_MAP[theme.roleKey] || DETAIL_ACCENT_MAP.PENGAJAR;

  // Guard client UI agar langsung selaras per bucket peran saat berpindah tab di FloatingRoleSwitcher (0ms tanpa privilege leak)
  const isManageRoleTab = !currentActiveRole || currentActiveRole === 'manage';
  const isTeacherRoleTab = currentActiveRole === 'teacher';
  const isParentRoleTab = currentActiveRole === 'parent';
  const isStudentRoleTab = currentActiveRole === 'student';

  const effectiveCanManage = rolePermissions
    ? isManageRoleTab && rolePermissions.manage.canManage
    : canManage && isManageRoleTab;
  const effectiveCanApprove = rolePermissions
    ? isManageRoleTab && rolePermissions.manage.canApprove
    : canApprove && isManageRoleTab;
  const effectiveCanEdit = rolePermissions
    ? isManageRoleTab
      ? rolePermissions.manage.canEdit
      : isTeacherRoleTab
        ? rolePermissions.teacher.canEdit
        : false
    : canEdit && isManageRoleTab;
  const effectiveCanDelete = rolePermissions
    ? isManageRoleTab
      ? rolePermissions.manage.canDelete
      : isTeacherRoleTab
        ? rolePermissions.teacher.canDelete
        : false
    : canDelete && isManageRoleTab;
  const effectiveCanDelegateBadal = rolePermissions
    ? isManageRoleTab
      ? rolePermissions.manage.canDelegateBadal
      : isTeacherRoleTab
        ? rolePermissions.teacher.canDelegateBadal
        : false
    : canDelegateBadal && (isManageRoleTab || isTeacherRoleTab);
  const effectiveCanRequestBadal = rolePermissions
    ? isManageRoleTab
      ? rolePermissions.manage.canRequestBadal
      : isTeacherRoleTab
        ? rolePermissions.teacher.canRequestBadal
        : false
    : effectiveCanDelegateBadal;
  const effectiveCanBroadcast = rolePermissions
    ? isManageRoleTab
      ? rolePermissions.manage.canBroadcast
      : isTeacherRoleTab
        ? rolePermissions.teacher.canBroadcast
        : false
    : effectiveCanManage || effectiveCanEdit;

  const isPersonal = Boolean(
    isParentRoleTab ||
      isStudentRoleTab ||
      (!isManageRoleTab && !isTeacherRoleTab && progressData?.mode === 'PERSONAL')
  );
  const isParentMode =
    isParentRoleTab ||
    (!isStudentRoleTab &&
      !isManageRoleTab &&
      !isTeacherRoleTab &&
      progressData?.userRoleCategory === 'ORANG_TUA');
  const isStudentMode =
    isStudentRoleTab ||
    (!isParentRoleTab &&
      !isManageRoleTab &&
      !isTeacherRoleTab &&
      progressData?.userRoleCategory === 'SANTRI');

  const effectiveCanOpenPresensi = rolePermissions
    ? isManageRoleTab
      ? rolePermissions.manage.canOpenPresensi
      : isTeacherRoleTab
        ? rolePermissions.teacher.canOpenPresensi
        : isParentMode
          ? rolePermissions.parent.canOpenPresensi
          : isStudentMode
            ? rolePermissions.student.canOpenPresensi
            : true
    : true;
  const isTeacherPreviewNonAssignee = Boolean(
    rolePermissions &&
      isTeacherRoleTab &&
      !rolePermissions.teacher.isAssignedOrHomeroom
  );
  const isStudentPreviewNonParticipant = Boolean(
    rolePermissions &&
      isStudentMode &&
      !rolePermissions.student.isParticipant
  );
  const isParentPreviewNonParticipant = Boolean(
    rolePermissions &&
      isParentMode &&
      !rolePermissions.parent.isParticipant
  );
  const previewModeLabel = isTeacherPreviewNonAssignee
    ? 'Tampilan Tinjau Pengajar Non-Pengampu'
    : isStudentPreviewNonParticipant
      ? 'Tampilan Tinjau Santri Non-Peserta'
      : isParentPreviewNonParticipant
        ? 'Tampilan Tinjau Wali Santri Non-Peserta'
        : null;

  const isRoleSwitching = Boolean(activeRoleCtx?.isRoleSwitching);
  const isDataRoleStale =
    Boolean(progressData) &&
    ((isPersonal && progressData?.mode !== 'PERSONAL') ||
      (!isPersonal && progressData?.mode === 'PERSONAL'));
  const isSyncingRoleView = isRoleSwitching || isDataRoleStale;

  const [activeTab, setActiveTab] = useState<'materi' | 'tim' | 'info'>('materi');
  const [isStatusMenuOpen, setIsStatusMenuOpen] = useState(false);
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement>(null);
  const actionMenuRef = useRef<HTMLDivElement>(null);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);
  const [isBadalModalOpen, setIsBadalModalOpen] = useState(false);
  const [selectedSubstituteId, setSelectedSubstituteId] = useState('');
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);
  const [isReportIssueModalOpen, setIsReportIssueModalOpen] = useState(false);
  const [broadcastStatus, setBroadcastStatus] = useState<{
    success?: boolean;
    message?: string;
  } | null>(null);
  const [notificationModalData, setNotificationModalData] =
    useState<ScheduleNotificationData | null>(null);
  const [isPending, startTransition] = useTransition();
  const toast = useToast();
  const { open: openConfirm, ConfirmModalComponent } = useConfirm();

  const prevRoleForResetRef = useRef(currentActiveRole);

  // Reset state lokal & popover saat pengguna benar-benar melakukan switch role
  useEffect(() => {
    if (prevRoleForResetRef.current === currentActiveRole) return;
    prevRoleForResetRef.current = currentActiveRole;
    setActiveTab('materi');
    setSelectedClassFilter('ALL');
    setIsStatusMenuOpen(false);
    setIsActionMenuOpen(false);
    setIsEditModalOpen(false);
    setIsDuplicateModalOpen(false);
    setIsBadalModalOpen(false);
    setIsBroadcastModalOpen(false);
    setIsReportIssueModalOpen(false);
    setRejectModalOpen(false);
  }, [currentActiveRole]);

  useEffect(() => {
    if (!isStatusMenuOpen && !isActionMenuOpen) return;

    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (isStatusMenuOpen && !statusMenuRef.current?.contains(target)) {
        setIsStatusMenuOpen(false);
      }
      if (isActionMenuOpen && !actionMenuRef.current?.contains(target)) {
        setIsActionMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsStatusMenuOpen(false);
        setIsActionMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isStatusMenuOpen, isActionMenuOpen]);

  const [selectedChildId, setSelectedChildId] = useState<string>(() => {
    return (
      progressData?.activeStudentId ||
      progressData?.studentsPersonal?.[0]?.studentId ||
      ''
    );
  });

  const activePersonalStudent = useMemo(() => {
    if (!progressData?.studentsPersonal) return null;
    return (
      progressData.studentsPersonal.find((s) => s.studentId === selectedChildId) ||
      progressData.studentsPersonal[0] ||
      null
    );
  }, [progressData?.studentsPersonal, selectedChildId]);

  const [selectedClassFilter, setSelectedClassFilter] = useState<'ALL' | string>('ALL');

  usePersistedSessionFilters<{
    activeTab: 'materi' | 'tim' | 'info';
    selectedClassFilter: string;
    selectedChildId: string;
  }>({
    scopeKey: `jadwal_detail:${schedule.id}:${currentActiveRole || 'default'}`,
    userId: currentUserId || undefined,
    currentState: {
      activeTab,
      selectedClassFilter,
      selectedChildId,
    },
    onRestore: (saved) => {
      if (isOneOf(saved.activeTab, ['materi', 'tim', 'info'] as const)) {
        setActiveTab(saved.activeTab);
      }
      if (typeof saved.selectedClassFilter === 'string') {
        const allowedClasses = (progressData?.classesBreakdown || []).map((c) => c.classId);
        if (
          saved.selectedClassFilter === 'ALL' ||
          isValidIdInList(saved.selectedClassFilter, allowedClasses)
        ) {
          setSelectedClassFilter(saved.selectedClassFilter);
        }
      }
      if (typeof saved.selectedChildId === 'string') {
        const allowedChildren = (progressData?.studentsPersonal || []).map((s) => s.studentId);
        if (isValidIdInList(saved.selectedChildId, allowedChildren)) {
          setSelectedChildId(saved.selectedChildId);
        }
      }
    },
  });

  const safeSelectedClassFilter = useMemo(() => {
    if (selectedClassFilter === 'ALL') return 'ALL';
    const exists = progressData?.classesBreakdown?.some(
      (c) => c.classId === selectedClassFilter
    );
    return exists ? selectedClassFilter : 'ALL';
  }, [progressData?.classesBreakdown, selectedClassFilter]);

  const activeMaterialsProgress = useMemo(() => {
    if (!progressData || progressData.mode === 'PERSONAL') return {};
    if (safeSelectedClassFilter === 'ALL') {
      return progressData.combined?.materialsProgress || {};
    }
    const foundClass = progressData.classesBreakdown?.find(
      (c) => c.classId === safeSelectedClassFilter
    );
    return foundClass
      ? foundClass.materialsProgress
      : progressData.combined?.materialsProgress || {};
  }, [progressData, safeSelectedClassFilter]);

  // Materi & kelas peserta yang sudah disaring dari kelas tanpa santri
  const resolvedMaterials = useMemo(
    () => displayMaterials ?? schedule.scheduleMaterials ?? [],
    [displayMaterials, schedule.scheduleMaterials]
  );

  const resolvedTargetClasses: FilteredTargetClassItem[] = useMemo(() => {
    if (filteredTargetClasses) return filteredTargetClasses;
    if (schedule.targetClasses && schedule.targetClasses.length > 0) {
      return schedule.targetClasses
        .filter((tc: any) => Boolean(tc.class))
        .map((tc: any) => ({
          classId: tc.class.id,
          className: tc.class.name,
          tierLevel: tc.class.tierLevel,
          generationId: tc.class.generationId,
          generationName: tc.class.generation?.name || null,
          totalStudents: 0,
        }));
    }
    if (schedule.class) {
      return [
        {
          classId: schedule.class.id,
          className: schedule.class.name,
          tierLevel: schedule.class.tierLevel,
          generationId: schedule.class.generationId,
          generationName: schedule.class.generation?.name || null,
          totalStudents: 0,
        },
      ];
    }
    return [];
  }, [filteredTargetClasses, schedule.targetClasses, schedule.class]);

  const displayedClassCount = resolvedTargetClasses.length;
  const hasClassTarget =
    schedule.targetScope === 'KELAS' ||
    (schedule.targetClasses?.length ?? 0) > 0 ||
    Boolean(schedule.class);

  const start = new Date(schedule.startTime);
  const end = new Date(schedule.endTime);
  const durationMinutes = Math.round((end.getTime() - start.getTime()) / (1000 * 60));

  const primaryTeacherRel = schedule.teachers?.find((t: any) => t.isPrimary);
  const coTeacherRels =
    schedule.teachers?.filter((t: any) => !t.isPrimary && !t.isSubstitute) || [];
  const substituteTeacherRels =
    schedule.teachers?.filter((t: any) => t.isSubstitute) || [];

  const isScheduleCompleted =
    schedule.status === 'COMPLETED' || schedule.status === 'CANCELLED';
  const hasActiveSession =
    !isScheduleCompleted &&
    schedule.attendanceSessions?.some((s: any) => s.isActive);
  const latestSession = schedule.attendanceSessions?.[0];
  const isCombined = hasClassTarget ? displayedClassCount > 1 : false;

  const totalTargetStudents =
    progressData?.totalTargetStudents ??
    progressData?.combined?.totalStudents ??
    (isPersonal ? progressData?.studentsPersonal?.length || 1 : 0);

  const rawRecords = latestSession?.records || [];
  const targetStudentSet =
    progressData?.targetStudentIds && progressData.targetStudentIds.length > 0
      ? new Set(progressData.targetStudentIds)
      : null;
  const attendanceRecords = targetStudentSet
    ? rawRecords.filter((r: any) => targetStudentSet.has(r.studentId))
    : rawRecords;

  const hadirCount = attendanceRecords.filter(
    (r: any) => r.status === 'HADIR' || r.status === 'TERLAMBAT'
  ).length;
  const izinCount = attendanceRecords.filter((r: any) => r.status === 'IZIN').length;
  const sakitCount = attendanceRecords.filter((r: any) => r.status === 'SAKIT').length;
  const explicitAlpaCount = attendanceRecords.filter(
    (r: any) => r.status === 'ALPA'
  ).length;

  const totalAccountedPresentOrExcused = hadirCount + izinCount + sakitCount;
  const alpaCount =
    totalTargetStudents > 0
      ? Math.max(0, totalTargetStudents - totalAccountedPresentOrExcused)
      : explicitAlpaCount;

  const attendanceDenom = Math.max(1, totalTargetStudents);
  const hadirPct = Math.min(100, Math.round((hadirCount / attendanceDenom) * 100));
  const izinPct = Math.min(100 - hadirPct, Math.round((izinCount / attendanceDenom) * 100));
  const sakitPct = Math.min(
    100 - hadirPct - izinPct,
    Math.round((sakitCount / attendanceDenom) * 100)
  );

  const activePersonalRecord = activePersonalStudent
    ? rawRecords.find((r: any) => r.studentId === activePersonalStudent.studentId)
    : null;
  const personalBadge = activePersonalRecord?.status
    ? PERSONAL_ATTENDANCE_BADGE[activePersonalRecord.status] || {
        label: activePersonalRecord.status,
        pillClass: 'bg-slate-100 text-slate-600 border-slate-200',
        dotClass: 'bg-slate-400',
      }
    : {
        label: 'Belum Absen',
        pillClass: 'bg-slate-100 text-slate-600 border-slate-200',
        dotClass: 'bg-slate-400',
      };

  const handleStatusChange = (newStatus: ScheduleStatus) => {
    setIsStatusMenuOpen(false);
    if (newStatus === schedule.status) return;
    startTransition(async () => {
      const res = await updateScheduleStatus(schedule.id, newStatus);
      if (res.error) {
        toast.error(res.error);
      } else if (res.needsConfirmation && res.notificationData) {
        setNotificationModalData(res.notificationData);
      } else {
        router.refresh();
      }
    });
  };

  const handleAssignBadal = () => {
    if (!selectedSubstituteId) return;
    startTransition(async () => {
      const res = await assignSubstituteTeacher(schedule.id, selectedSubstituteId);
      if (res.error) {
        toast.error(res.error);
      } else {
        setIsBadalModalOpen(false);
        setSelectedSubstituteId('');
        router.refresh();
      }
    });
  };

  const handleRemoveBadal = () => {
    setIsActionMenuOpen(false);
    openConfirm(
      {
        title: 'Cabut Delegasi Badal?',
        description: 'Cabut delegasi ustadz badal dan kembalikan ke Ustadz utama?',
        variant: 'warning',
        confirmText: 'Ya, Cabut',
      },
      async () => {
        startTransition(async () => {
          const res = await removeSubstituteTeacher(schedule.id);
          if (res.error) {
            toast.error(res.error);
          } else {
            router.refresh();
          }
        });
      }
    );
  };

  const handleDelete = () => {
    setIsActionMenuOpen(false);
    openConfirm(
      {
        title: 'Hapus Jadwal Pengajian?',
        description:
          'Apakah Anda yakin ingin menghapus jadwal pengajian ini? Tindakan ini tidak dapat dibatalkan.',
        variant: 'danger',
        confirmText: 'Ya, Hapus',
      },
      async () => {
        const res = await deleteSchedule(schedule.id);
        if ('code' in res && res.code === 'HAS_ATTENDANCE' && effectiveCanManage) {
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
                  schedule.id,
                  ScheduleStatus.CANCELLED
                );
                if (statusRes.error) {
                  toast.error(statusRes.error);
                } else if (statusRes.needsConfirmation && statusRes.notificationData) {
                  setNotificationModalData(statusRes.notificationData);
                  router.refresh();
                } else {
                  toast.success('Status jadwal diubah menjadi Diliburkan.');
                  router.refresh();
                }
              }
            );
          }, 380);
          return;
        }
        if (res.error) {
          toast.error(res.error);
        } else {
          router.push('/jadwal');
        }
      }
    );
  };

  const handleBroadcastReminder = () => {
    startTransition(async () => {
      setBroadcastStatus(null);
      const res = await broadcastScheduleReminderAction(schedule.id);
      if ('error' in res && res.error) {
        setBroadcastStatus({ success: false, message: res.error });
      } else if ('success' in res && !res.success) {
        setBroadcastStatus({
          success: false,
          message: res.message || 'Gagal mengirimkan siaran pengingat.',
        });
      } else if ('success' in res && res.success) {
        setBroadcastStatus({
          success: true,
          message:
            res.message || 'Berhasil mengirimkan siaran pengingat WhatsApp.',
        });
      }
    });
  };

  const handleApprove = () => {
    openConfirm(
      {
        title: 'Setujui Pengajuan Jadwal?',
        description:
          'Setujui pengajuan jadwal pengajian ini agar resmi aktif bagi seluruh santri & pengajar?',
        variant: 'info',
        confirmText: 'Ya, Setujui',
      },
      async () => {
        startTransition(async () => {
          const res = await approveScheduleProposal(schedule.id);
          if (res.error) {
            toast.error(res.error);
          } else {
            router.refresh();
          }
        });
      }
    );
  };

  const handleReject = () => {
    if (!rejectionReason.trim()) {
      toast.warning('Alasan penolakan pengajuan wajib diisi.');
      return;
    }
    startTransition(async () => {
      const res = await rejectScheduleProposal(schedule.id, rejectionReason);
      if (res.error) {
        toast.error(res.error);
      } else {
        setRejectModalOpen(false);
        setRejectionReason('');
        router.refresh();
      }
    });
  };

  const getStatusBadgeConfig = (status: ScheduleStatus) => {
    if (schedule.approvalStatus === 'PENDING') {
      return {
        label: 'Menunggu Persetujuan PJ',
        pillClass: 'bg-amber-50 text-amber-900 border-amber-300',
        dotClass: 'bg-amber-500',
        pulse: false,
      };
    }
    if (schedule.approvalStatus === 'REJECTED') {
      return {
        label: 'Pengajuan Ditolak',
        pillClass: 'bg-rose-50 text-rose-900 border-rose-300',
        dotClass: 'bg-rose-500',
        pulse: false,
      };
    }
    switch (status) {
      case 'ACTIVE':
        return {
          label: 'Sedang Berlangsung',
          pillClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
          dotClass: 'bg-emerald-500',
          pulse: true,
        };
      case 'COMPLETED':
        return {
          label: 'Selesai',
          pillClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
          dotClass: 'bg-indigo-500',
          pulse: false,
        };
      case 'CANCELLED':
        return {
          label: 'Diliburkan',
          pillClass: 'bg-rose-50 text-rose-700 border-rose-200',
          dotClass: 'bg-rose-500',
          pulse: false,
        };
      case 'SCHEDULED':
      default:
        return {
          label: 'Terjadwal',
          pillClass: 'bg-amber-50 text-amber-800 border-amber-200',
          dotClass: 'bg-amber-500',
          pulse: false,
        };
    }
  };

  const getTierLabel = (tier: TierLevel) => {
    switch (tier) {
      case 'DAERAH':
        return 'Daerah';
      case 'DESA':
        return 'Desa';
      case 'KELOMPOK':
      default:
        return 'Kelompok';
    }
  };

  const scheduleTypeLabel =
    schedule.scheduleType === 'REGULAR_ROUTINE'
      ? 'Rutin Mingguan'
      : schedule.scheduleType === 'PRIVATE_REMEDIAL'
        ? 'Private / Remedial'
        : schedule.scheduleType === 'EVENT_AKBAR'
          ? 'Event Akbar'
          : 'Sesi Pengajian';

  const primaryCtaLabel = resolveSchedulePrimaryCtaLabel({
    isStudentMode,
    isParentMode,
    hasActiveSession: Boolean(hasActiveSession),
    isScheduleCompleted,
  });

  const sessionNotesSummary = resolveSessionNotesSummary({
    notes: schedule.notes,
    teacherBroadcastNote: schedule.teacherBroadcastNote,
    teachingSummaryNotes: schedule.teachingSummaryNotes,
    isPersonal,
    isPreviewMode: Boolean(previewModeLabel),
  });

  const isStudentScheduledNotStarted =
    isStudentMode &&
    shouldWarnStudentSessionNotStarted({
      scheduleStatus: schedule.status,
      hasActiveSession,
      isScheduleCompleted,
    });

  const handleScheduledStudentScanAttempt = () => {
    toast.warning(STUDENT_SESSION_NOT_STARTED_ALERT, 5000);
  };

  const isApprovedOrDefault =
    schedule.approvalStatus === 'APPROVED' || !schedule.approvalStatus;
  const canInteractiveStatus = effectiveCanManage && isApprovedOrDefault;

  const resolvedStudentAbsenceUrl =
    activePersonalStudent?.absenceRequestUrl || studentAbsenceUrl;
  const canShowStudentAbsenceMagicLink =
    isStudentMode &&
    !isScheduleCompleted &&
    Boolean(resolvedStudentAbsenceUrl) &&
    (rolePermissions ? rolePermissions.student.canSubmitAbsence : true);
  const canShowParentAbsenceButton =
    isParentMode &&
    !isScheduleCompleted &&
    (rolePermissions ? rolePermissions.parent.canSubmitAbsence : true);
  const canShowBadalMagicLink =
    !isPersonal &&
    !isScheduleCompleted &&
    Boolean(badalRequestUrl) &&
    effectiveCanRequestBadal;
  const canShowTeacherLessonPlan =
    !isPersonal &&
    isTeacherRoleTab &&
    !previewModeLabel &&
    Boolean(teacherLessonPlanUrl) &&
    (rolePermissions ? rolePermissions.teacher.canOpenLessonPlan : true);
  const canShowManageLessonPlan =
    !isPersonal &&
    isManageRoleTab &&
    !previewModeLabel &&
    Boolean(teacherLessonPlanUrl) &&
    (rolePermissions ? rolePermissions.manage.canOpenLessonPlan : effectiveCanManage);

  const showBroadcastBtn =
    !isPersonal && !isScheduleCompleted && effectiveCanBroadcast;
  const effectiveCanDuplicate = effectiveCanManage || effectiveCanEdit;
  const canReportIssue =
    !isManageRoleTab &&
    !previewModeLabel &&
    isScheduleWithinIssueReportWindow(schedule.endTime, schedule.approvalStatus);
  const showBadalCta = isTeacherRoleTab && canShowBadalMagicLink;
  const secondaryCtaCount = [
    canShowTeacherLessonPlan,
    canShowStudentAbsenceMagicLink,
    canShowParentAbsenceButton,
    showBadalCta,
  ].filter(Boolean).length;

  const hasOverflowActions =
    canShowManageLessonPlan ||
    showBroadcastBtn ||
    effectiveCanEdit ||
    effectiveCanDuplicate ||
    effectiveCanDelegateBadal ||
    canShowBadalMagicLink ||
    effectiveCanDelete ||
    canReportIssue ||
    effectiveCanManage;

  const fullTitle =
    isCombined && !schedule.title.toLowerCase().includes('gabungan')
      ? `${schedule.title} Gabungan`
      : schedule.title;

  const teacherNamesText =
    schedule.teachers
      ?.map((t: any) => (t.teacher ? getBaseDisplayName(t.teacher) : null))
      .filter(Boolean)
      .join(', ') || '';

  const statusConfig = getStatusBadgeConfig(schedule.status);

  const targetSummaryText = hasClassTarget
    ? `${totalTargetStudents} Santri · ${displayedClassCount} Kelas`
    : schedule.targetScope === 'GENERASI'
      ? `${totalTargetStudents} Santri · ${schedule.targetGenerations?.length || 0} Jenjang`
      : `${totalTargetStudents} Santri · ${schedule.organization?.name || 'Se-wilayah'}`;

  return (
    <PageContainer variant="medium" className="space-y-4 animate-fade-in">
      {/* 1. Minimal Single-Line Breadcrumb Topbar */}
      <div className="flex items-center gap-2 text-xs pr-14 sm:pr-16 xl:pr-0 min-w-0">
        <Link
          href="/jadwal"
          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold text-slate-700 hover:text-slate-900 bg-white/90 backdrop-blur-md hover:bg-white border border-white/90 transition-all active:scale-95 shadow-[0_6px_16px_-6px_rgba(15,23,42,0.10)] shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Jadwal</span>
        </Link>
        <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
        <span className="text-slate-800 font-semibold truncate">{fullTitle}</span>
      </div>

      {/* Approval Status Banner (when PENDING or REJECTED) */}
      {schedule.approvalStatus === 'PENDING' && (
        <div className="p-4 sm:p-5 rounded-3xl bg-amber-50/95 border border-amber-200/80 shadow-xs space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap sm:flex-nowrap">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 border border-amber-200">
                <Clock className="w-5 h-5 text-amber-700" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-bold text-amber-950">
                    Pengajuan Jadwal / Sesi Pengajian
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-200/80 text-amber-900 border border-amber-300">
                    Menunggu Persetujuan PJ
                  </span>
                </div>
                <p className="text-xs text-amber-800 leading-relaxed">
                  {requestedByUser
                    ? `Diajukan oleh ${getBaseDisplayName(requestedByUser)} (${
                        schedule.requesterType === 'WALI_KELAS' ? 'Wali Kelas' : 'Pengajar'
                      }). `
                    : 'Jadwal ini diajukan oleh Pengajar / Wali Kelas dan sedang menunggu peninjauan. '}
                  Sesi ini belum muncul pada kalender santri &amp; orang tua hingga disahkan oleh Pengurus Wilayah.
                </p>
              </div>
            </div>

            {effectiveCanApprove && (
              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end pt-1 sm:pt-0">
                <button
                  type="button"
                  onClick={handleApprove}
                  disabled={isPending}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-all shadow-xs active:scale-95 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Setujui Jadwal</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRejectModalOpen(true)}
                  disabled={isPending}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-all shadow-xs active:scale-95 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Tolak Pengajuan</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {schedule.approvalStatus === 'REJECTED' && (
        <div className="p-4 sm:p-5 rounded-3xl bg-rose-50/95 border border-rose-200/80 shadow-xs flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-800 flex items-center justify-center shrink-0 border border-rose-200">
            <XCircle className="w-5 h-5 text-rose-700" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-rose-950">Pengajuan Jadwal Ditolak</h2>
            <p className="text-xs text-rose-800 leading-relaxed">
              Pengajuan sesi ini ditolak oleh Pengurus Wilayah. Silakan tinjau catatan berikut:
            </p>
            {sessionNotesSummary.scheduleNotes && (
              <p className="text-xs font-medium text-rose-800 whitespace-pre-wrap break-words bg-white/85 p-3 rounded-xl border border-rose-200/80 mt-1.5">
                {sessionNotesSummary.scheduleNotes}
              </p>
            )}
          </div>
        </div>
      )}

      {/* 2. Decluttered Hero Header Card (z-20 agar dropdown selalu di atas section di bawahnya) */}
      <section className="relative z-20 rounded-3xl bg-white/90 backdrop-blur-md border border-white/90 p-4 sm:p-6 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)] space-y-4">
        {/* Top Row: Interactive Status Pill + Scope Chip + Overflow Menu (⋯) */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {canInteractiveStatus ? (
              <div ref={statusMenuRef} className="relative">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    setIsStatusMenuOpen((prev) => !prev);
                    setIsActionMenuOpen(false);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={isStatusMenuOpen}
                  className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border transition-all cursor-pointer hover:brightness-95 active:scale-95 disabled:opacity-60 ${statusConfig.pillClass}`}
                  title="Ubah status sesi pengajian"
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${statusConfig.dotClass} ${
                      statusConfig.pulse ? 'animate-pulse' : ''
                    }`}
                  />
                  <span>{statusConfig.label}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-75 transition-transform ${
                      isStatusMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isStatusMenuOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-full mt-1.5 w-52 bg-white rounded-2xl border border-slate-200/90 shadow-xl py-1.5 z-40 animate-in fade-in zoom-in-95 duration-150"
                  >
                    {QUICK_STATUS_OPTIONS.map((opt) => {
                      const isActive = schedule.status === opt.status;
                      return (
                        <button
                          key={opt.status}
                          type="button"
                          role="menuitem"
                          disabled={isPending}
                          onClick={() => handleStatusChange(opt.status)}
                          className={`w-full px-3.5 py-2 text-left text-xs font-semibold flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer ${
                            isActive ? 'text-slate-900 bg-slate-50/90' : 'text-slate-600'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${opt.dotClass}`} />
                            <span>{opt.label}</span>
                          </span>
                          {isActive && (
                            <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${accent.iconText}`} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <span
                className={`min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${statusConfig.pillClass}`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${statusConfig.dotClass} ${
                    statusConfig.pulse ? 'animate-pulse' : ''
                  }`}
                />
                <span>{statusConfig.label}</span>
              </span>
            )}

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100/90 text-slate-600">
              <span>{scheduleTypeLabel}</span>
              <span>
                
                ({getTierLabel(schedule.tierLevel)} {schedule.organization?.name ? `${schedule.organization.name}` : ''})
              </span>
            </span>

            {isPending && (
              <span className={`text-xs font-semibold animate-pulse ${accent.iconText}`}>
                Memperbarui...
              </span>
            )}
          </div>

          {/* Overflow Menu (⋯) untuk Pengingat WA, Edit, Badal, Hapus */}
          {hasOverflowActions && (
            <div ref={actionMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-label="Aksi lainnya"
                aria-haspopup="menu"
                aria-expanded={isActionMenuOpen}
                onClick={() => {
                  setIsActionMenuOpen((prev) => !prev);
                  setIsStatusMenuOpen(false);
                }}
                className="w-9 h-9 rounded-full border border-slate-200/90 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-600 transition-colors cursor-pointer active:scale-95"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {isActionMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 w-56 bg-white rounded-2xl border border-slate-200/90 shadow-xl py-1.5 z-40 animate-in fade-in zoom-in-95 duration-150"
                >
                  {canShowManageLessonPlan && (
                    <Link
                      href={teacherLessonPlanUrl!}
                      role="menuitem"
                      onClick={() => setIsActionMenuOpen(false)}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-indigo-700 hover:bg-indigo-50/80 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <BookOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <span>Portal Persiapan Mengajar</span>
                      </span>
                      <ExternalLink className="w-3 h-3 text-indigo-500 shrink-0" />
                    </Link>
                  )}

                  {showBroadcastBtn && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsActionMenuOpen(false);
                        setBroadcastStatus(null);
                        setIsBroadcastModalOpen(true);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Kirim Pengingat WA</span>
                    </button>
                  )}

                  {effectiveCanEdit && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsActionMenuOpen(false);
                        setIsDuplicateModalOpen(false);
                        setIsEditModalOpen(true);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Edit3 className={`w-3.5 h-3.5 shrink-0 ${accent.iconText}`} />
                      <span>Edit Jadwal</span>
                    </button>
                  )}

                  {effectiveCanDuplicate && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsActionMenuOpen(false);
                        setIsEditModalOpen(false);
                        setIsDuplicateModalOpen(true);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Copy className={`w-3.5 h-3.5 shrink-0 ${accent.iconText}`} />
                      <span>Duplikat Jadwal</span>
                    </button>
                  )}

                  {effectiveCanDelegateBadal && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsActionMenuOpen(false);
                        setIsBadalModalOpen(true);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Delegasikan Badal</span>
                    </button>
                  )}

                  {canShowBadalMagicLink && (
                    <Link
                      href={badalRequestUrl!}
                      role="menuitem"
                      onClick={() => setIsActionMenuOpen(false)}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-amber-800 hover:bg-amber-50/70 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <UserCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Ajukan Badal</span>
                      </span>
                      <ExternalLink className="w-3 h-3 text-amber-600 shrink-0" />
                    </Link>
                  )}

                  {effectiveCanDelegateBadal && substituteTeacherRels.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleRemoveBadal}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-amber-700 hover:bg-amber-50/70 flex items-center gap-2.5 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Cabut Delegasi Badal</span>
                    </button>
                  )}

                  {canReportIssue && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsActionMenuOpen(false);
                        setIsReportIssueModalOpen(true);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-amber-800 hover:bg-amber-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Laporkan Kendala</span>
                    </button>
                  )}

                  {effectiveCanManage && (
                    <Link
                      href="/jadwal/kendala"
                      role="menuitem"
                      onClick={() => setIsActionMenuOpen(false)}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Inbox Kendala PJ</span>
                      </span>
                      <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                    </Link>
                  )}

                  {effectiveCanDelete && (
                    <>
                      <div className="my-1 border-t border-slate-100" />
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isPending}
                        onClick={handleDelete}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Hapus Jadwal</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Title + Unified Meta + Primary CTA */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2 min-w-0 flex-1">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">
              {fullTitle}
            </h1>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="tabular-nums">
                  {DETAIL_SHORT_DATE_FORMATTER.format(start)} ·{' '}
                  {DETAIL_TIME_FORMATTER.format(start)}–{DETAIL_TIME_FORMATTER.format(end)} WIB (
                  {durationMinutes} mnt)
                </span>
              </span>

              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{schedule.venuePlaceName}</span>
              </span>

              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{targetSummaryText}</span>
              </span>
            </div>
          </div>

          {/* Primary & Secondary Action Buttons */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap lg:justify-end items-stretch sm:items-center gap-2 w-full lg:w-auto shrink-0">
            {previewModeLabel ? (
              <span className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-semibold bg-slate-100/90 text-slate-600 border border-slate-200/80 w-full sm:w-auto text-center">
                <Info className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                <span>{previewModeLabel}</span>
              </span>
            ) : effectiveCanOpenPresensi ? (
              isStudentScheduledNotStarted ? (
                <button
                  type="button"
                  onClick={handleScheduledStudentScanAttempt}
                  className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all shadow-xs active:scale-95 w-full sm:w-auto text-center cursor-pointer ${accent.primaryButton}`}
                >
                  <QrCode className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{primaryCtaLabel}</span>
                </button>
              ) : (
                <Link
                  href={`/presensi?scheduleId=${schedule.id}`}
                  className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all shadow-xs active:scale-95 w-full sm:w-auto text-center ${
                    hasActiveSession
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white ring-2 ring-emerald-400/40'
                      : isScheduleCompleted
                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80'
                        : accent.primaryButton
                  }`}
                >
                  {hasActiveSession ? (
                    <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
                    </span>
                  ) : (
                    <QrCode className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{primaryCtaLabel}</span>
                </Link>
              )
            ) : null}

            {secondaryCtaCount > 0 && (
              <div
                className={
                  secondaryCtaCount >= 2
                    ? 'grid grid-cols-2 gap-2 w-full sm:flex sm:flex-row sm:flex-wrap sm:w-auto sm:items-center'
                    : 'flex flex-col sm:flex-row sm:flex-wrap gap-2 w-full sm:w-auto sm:items-center'
                }
              >
                {canShowTeacherLessonPlan && (
                  <Link
                    href={teacherLessonPlanUrl!}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-2xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200/90 transition-all shadow-2xs active:scale-95 w-full sm:w-auto text-center"
                    title="Buka Portal Persiapan Ajar Sesi untuk memilih prioritas capaian & catatan santri"
                    aria-label="Persiapan Ajar — Portal Persiapan Ajar Sesi"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" aria-hidden="true" />
                    <span>Persiapan Ajar</span>
                  </Link>
                )}

                {canShowStudentAbsenceMagicLink && (
                  <Link
                    href={resolvedStudentAbsenceUrl!}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-2xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200/90 transition-all shadow-2xs active:scale-95 w-full sm:w-auto text-center"
                  >
                    <FileText className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                    <span>Ajukan Izin</span>
                  </Link>
                )}

                {canShowParentAbsenceButton && (
                  <Link
                    href={`/presensi?tab=leave&scheduleId=${schedule.id}`}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-2xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200/90 transition-all shadow-2xs active:scale-95 w-full sm:w-auto text-center"
                  >
                    <FileText className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                    <span>Ajukan Izin</span>
                  </Link>
                )}

                {showBadalCta && (
                  <Link
                    href={badalRequestUrl!}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-2xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200/90 transition-all shadow-2xs active:scale-95 w-full sm:w-auto text-center"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                    <span>Ajukan Badal</span>
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Compact 1-Row Attendance Strip */}
      <section className="rounded-2xl bg-white/90 backdrop-blur-md border border-white/90 px-4 py-3 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)] space-y-2">
        {isSyncingRoleView ? (
          <div className="space-y-2 animate-pulse">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-500">
                Menyelaraskan tampilan peran...
              </span>
              <span className="h-4 w-20 rounded-full bg-slate-100" />
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-100" />
          </div>
        ) : isPersonal ? (
          isStudentPreviewNonParticipant || isParentPreviewNonParticipant ? (
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                {isParentPreviewNonParticipant
                  ? 'Tidak ada ananda terdaftar pada sesi jadwal ini (Mode Tinjau).'
                  : 'Anda bukan peserta terdaftar pada sesi jadwal ini (Mode Tinjau).'}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-bold text-slate-800">
                  {activePersonalStudent
                    ? `Presensi ${activePersonalStudent.studentName}:`
                    : 'Status Presensi:'}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${personalBadge.pillClass}`}
                >
                  <span className={`w-2 h-2 rounded-full ${personalBadge.dotClass}`} />
                  <span>{personalBadge.label}</span>
                </span>
              </div>

              {isStudentScheduledNotStarted ? (
                <button
                  type="button"
                  onClick={handleScheduledStudentScanAttempt}
                  className={`font-bold hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer ${accent.iconText}`}
                >
                  <span>Detail</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              ) : (
                <Link
                  href={`/presensi?scheduleId=${schedule.id}`}
                  className={`font-bold hover:underline inline-flex items-center gap-1 shrink-0 ${accent.iconText}`}
                >
                  <span>Detail</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>
          )
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800">Presensi</span>
                {effectiveCanOpenPresensi && (
                  <Link
                    href={`/presensi?scheduleId=${schedule.id}`}
                    className={`sm:hidden font-bold hover:underline inline-flex items-center gap-1 shrink-0 ${accent.iconText}`}
                  >
                    <span>Kelola</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 tabular-nums font-medium sm:flex-1 sm:px-3">
                <span className="inline-flex items-center gap-1.5 text-emerald-700">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  {hadirCount} Hadir
                </span>
                <span className="inline-flex items-center gap-1.5 text-sky-700">
                  <span className="w-2 h-2 rounded-full bg-sky-500" />
                  {izinCount} Izin
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-700">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  {sakitCount} Sakit
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <span className="w-2 h-2 rounded-full bg-slate-300" />
                  {alpaCount} Belum
                </span>
              </div>

              {effectiveCanOpenPresensi && (
                <Link
                  href={`/presensi?scheduleId=${schedule.id}`}
                  className={`hidden sm:inline-flex font-bold hover:underline items-center gap-1 shrink-0 ${accent.iconText}`}
                >
                  <span>Kelola</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden flex">
              {hadirPct > 0 && (
                <div
                  className="bg-emerald-500 h-full transition-all duration-300"
                  style={{ width: `${hadirPct}%` }}
                />
              )}
              {izinPct > 0 && (
                <div
                  className="bg-sky-500 h-full transition-all duration-300"
                  style={{ width: `${izinPct}%` }}
                />
              )}
              {sakitPct > 0 && (
                <div
                  className="bg-amber-500 h-full transition-all duration-300"
                  style={{ width: `${sakitPct}%` }}
                />
              )}
            </div>
          </>
        )}
      </section>

      {/* 4. Segmented Tab Bar (Opsi 2) */}
      <div
        role="tablist"
        aria-label="Navigasi rincian jadwal"
        className="flex items-center gap-1 p-1.5 rounded-2xl bg-white/90 backdrop-blur-md border border-white/90 shadow-[0_4px_14px_-6px_rgba(15,23,42,0.08)] overflow-x-auto tab-scrollbar"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'materi'}
          onClick={() => setActiveTab('materi')}
          className={`flex-1 min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
            activeTab === 'materi'
              ? accent.activeTab
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5 shrink-0" />
          <span>Materi ({resolvedMaterials.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tim'}
          onClick={() => setActiveTab('tim')}
          className={`flex-1 min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
            activeTab === 'tim'
              ? accent.activeTab
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
          }`}
        >
          <Users className="w-3.5 h-3.5 shrink-0" />
          <span>
            Tim &amp; Kelas{hasClassTarget ? ` (${displayedClassCount})` : ''}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'info'}
          onClick={() => setActiveTab('info')}
          className={`flex-1 min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
            activeTab === 'info'
              ? accent.activeTab
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
          }`}
        >
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>
            Catatan<span className="hidden sm:inline"> &amp; Info</span>
          </span>
        </button>
      </div>

      {/* 5. Active Tab Content */}
      <div role="tabpanel">
        {activeTab === 'materi' && (
          <ScheduleMaterialsSection
            scheduleId={schedule.id}
            scheduleMaterials={resolvedMaterials}
            plannedChecklistItemIds={schedule.plannedChecklistItemIds || []}
            canOpenModuleView={!isPersonal && !previewModeLabel}
            isPersonal={isPersonal}
            isStudentMode={isStudentMode}
            isCombinedSession={isCombined}
            studentGenerationId={studentGenerationId}
            studentGenerationName={studentGenerationName}
            canManage={effectiveCanManage}
            progressData={progressData}
            selectedChildId={selectedChildId}
            onSelectChild={setSelectedChildId}
            selectedClassFilter={safeSelectedClassFilter}
            onSelectClassFilter={setSelectedClassFilter}
            activePersonalStudent={activePersonalStudent}
            activeMaterialsProgress={activeMaterialsProgress}
            accent={accent}
            onOpenEditModal={() => setIsEditModalOpen(true)}
          />
        )}

        {activeTab === 'tim' && (
          <section className="rounded-3xl bg-white/90 backdrop-blur-md border border-white/90 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)] divide-y divide-slate-100">
            {/* Tim Pengajar & Badal */}
            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <User className={`w-4 h-4 shrink-0 ${accent.iconText}`} />
                  <span>Pengajar &amp; Badal</span>
                </div>
              </div>

              <div className="flex flex-wrap items-stretch gap-2.5">
                {/* Ustadz Utama */}
                <div className="inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-slate-50/90 border border-slate-200/75 text-xs">
                  <div
                    className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 ${accent.softBadge}`}
                  >
                    <User className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 leading-snug">
                      {primaryTeacherRel?.teacher ? getBaseDisplayName(primaryTeacherRel.teacher) : 'Belum Ditentukan'}
                    </div>
                    <div className="text-slate-500 font-medium">Pengampu Utama</div>
                  </div>
                </div>

                {/* Pengampu Pendamping */}
                {coTeacherRels.map((ct: any) => (
                  <div
                    key={ct.teacher.id}
                    className="inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-slate-50/90 border border-slate-200/75 text-xs"
                  >
                    <div className="w-8 h-8 rounded-full bg-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
                      <User className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 leading-snug">
                        {getBaseDisplayName(ct.teacher)}
                      </div>
                      <div className="text-slate-500 font-medium">Pendamping</div>
                    </div>
                  </div>
                ))}

                {/* Ustadz Badal */}
                {substituteTeacherRels.map((st: any) => (
                  <div
                    key={st.teacher.id}
                    className="inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-amber-50/85 border border-amber-200 text-xs"
                  >
                    <div className="w-8 h-8 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
                      <UserCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 leading-snug">
                        {st.teacher ? getBaseDisplayName(st.teacher) : ''}
                      </div>
                      <div className="text-amber-800 font-semibold flex items-center gap-2">
                        <span>Ustadz Badal</span>
                        {effectiveCanDelegateBadal && (
                          <button
                            type="button"
                            onClick={handleRemoveBadal}
                            className="text-rose-600 hover:underline font-bold cursor-pointer"
                          >
                            Cabut
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Kelas & Peserta Sasaran (Tersaring: Kelas Kosong Disembunyikan) */}
            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <GraduationCap className={`w-4 h-4 shrink-0 ${accent.iconText}`} />
                  <span>Peserta Pengajian</span>
                </div>
                {hasClassTarget && (
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border tabular-nums ${accent.softBadge}`}
                  >
                    {displayedClassCount} Kelas · {totalTargetStudents} Santri
                  </span>
                )}
              </div>

              <ScheduleClassAccordionList
                scheduleId={schedule.id}
                hasClassTarget={hasClassTarget}
                resolvedTargetClasses={resolvedTargetClasses}
                targetScope={schedule.targetScope}
                targetGenerations={(schedule.targetGenerations || [])
                  .map((tg: any) => tg.generation)
                  .filter(Boolean)}
                organizationName={schedule.organization?.name || null}
                totalTargetStudents={totalTargetStudents}
                isStudentMode={isStudentMode}
                isParentMode={isParentMode}
                viewRole={currentActiveRole}
                accent={accent}
              />
            </div>
          </section>
        )}

        {activeTab === 'info' && (
          <section className="rounded-3xl bg-white/90 backdrop-blur-md border border-white/90 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)] divide-y divide-slate-100 text-xs">
            <div className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
              <span className="text-slate-500 font-medium inline-flex items-center gap-1.5 shrink-0">
                <Building2 className={`w-3.5 h-3.5 ${accent.iconText}`} aria-hidden="true" />
                <span>Penyelenggara</span>
              </span>
              <span className="font-semibold text-slate-900 min-w-0 sm:text-right break-words">
                {getTierLabel(schedule.tierLevel)}
                {schedule.organization?.name ? ` · ${schedule.organization.name}` : ''}
              </span>
            </div>

            <div className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
              <span className="text-slate-500 font-medium shrink-0">Jenis Sesi</span>
              <span className="font-semibold text-slate-900 min-w-0 sm:text-right break-words">
                {scheduleTypeLabel}
              </span>
            </div>

            <div className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
              <span className="text-slate-500 font-medium shrink-0">Waktu &amp; Durasi</span>
              <span className="font-semibold text-slate-900 tabular-nums min-w-0 sm:text-right">
                {DETAIL_DATE_FORMATTER.format(start)} · {DETAIL_TIME_FORMATTER.format(start)}–
                {DETAIL_TIME_FORMATTER.format(end)} WIB ({durationMinutes} Menit)
              </span>
            </div>

            <div className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
              <span className="text-slate-500 font-medium shrink-0">Lokasi Kajian</span>
              <span className="font-semibold text-slate-900 min-w-0 sm:text-right break-words">
                {schedule.venuePlaceName} ({schedule.venueType || 'MASJID'})
              </span>
            </div>

            <div className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
              <span className="text-slate-500 font-medium shrink-0">Pengampu Utama</span>
              <span className="font-semibold text-slate-900 min-w-0 sm:text-right break-words">
                {primaryTeacherRel?.teacher ? getBaseDisplayName(primaryTeacherRel.teacher) : 'Belum Ditentukan'}
                {substituteTeacherRels.length > 0
                  ? ` (Badal: ${substituteTeacherRels
                      .map((st: any) => (st.teacher ? getBaseDisplayName(st.teacher) : ''))
                      .filter(Boolean)
                      .join(', ')})`
                  : ''}
              </span>
            </div>

            <div className="p-4 sm:px-5 space-y-2">
              <span className="text-slate-500 font-medium block">
                Catatan Khusus Sesi
              </span>
              {sessionNotesSummary.hasAnyNote ? (
                <div className="space-y-2.5">
                  {sessionNotesSummary.scheduleNotes && (
                    <div className="space-y-1">
                      {(sessionNotesSummary.teacherBroadcastNote ||
                        sessionNotesSummary.teachingSummaryNotes) && (
                        <span className="text-xs font-semibold text-slate-600 block">
                          Catatan Jadwal
                        </span>
                      )}
                      <p className="text-slate-700 leading-relaxed whitespace-pre-line break-words text-pretty">
                        {sessionNotesSummary.scheduleNotes}
                      </p>
                    </div>
                  )}

                  {sessionNotesSummary.teacherBroadcastNote && (
                    <div className="rounded-2xl bg-indigo-50/75 border border-indigo-200/80 px-3.5 py-2.5 space-y-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                        <BookOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" aria-hidden="true" />
                        <span>Pesan Pengajar (Persiapan Ajar)</span>
                      </span>
                      <p className="text-slate-700 leading-relaxed whitespace-pre-line break-words text-pretty">
                        {sessionNotesSummary.teacherBroadcastNote}
                      </p>
                    </div>
                  )}

                  {sessionNotesSummary.teachingSummaryNotes && (
                    <div className="rounded-2xl bg-teal-50/75 border border-teal-200/80 px-3.5 py-2.5 space-y-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-900">
                        <FileText className="w-3.5 h-3.5 text-teal-600 shrink-0" aria-hidden="true" />
                        <span>Catatan Estafet Pengajar</span>
                      </span>
                      <p className="text-slate-700 leading-relaxed whitespace-pre-line break-words text-pretty">
                        {sessionNotesSummary.teachingSummaryNotes}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-slate-400 italic">
                  Tidak ada catatan tambahan untuk sesi pengajian ini.
                </p>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Modal Edit / Duplikat Jadwal Terpadu */}
      {(isEditModalOpen || isDuplicateModalOpen) && (
        <ScheduleFormModal
          isOpen={isEditModalOpen || isDuplicateModalOpen}
          onClose={() => {
            setIsEditModalOpen(false);
            setIsDuplicateModalOpen(false);
          }}
          scheduleToEdit={isEditModalOpen ? schedule : null}
          duplicateFrom={isDuplicateModalOpen ? schedule : null}
          isProposalMode={!effectiveCanManage}
          currentUserId={currentUserId}
          availableTeachers={availableTeachers}
          availableClasses={availableClasses}
          availableMaterials={availableMaterials}
          availableGenerations={availableGenerations}
          scopedOrganizations={scopedOrganizations}
          currentUserOrgId={currentUserOrgId}
          userTierLevel={userTierLevel}
          roleCodes={effectiveRoleCodes}
          onSuccess={() => {
            setIsEditModalOpen(false);
            setIsDuplicateModalOpen(false);
            router.refresh();
          }}
        />
      )}

      {/* Modal Delegasi Badal Cepat (Portal z-[75]) */}
      <BadalDelegationModal
        isOpen={isBadalModalOpen}
        onClose={() => setIsBadalModalOpen(false)}
        availableTeachers={availableTeachers}
        assignedTeacherIds={(schedule.teachers || []).map((st: any) => st.teacherId)}
        selectedSubstituteId={selectedSubstituteId}
        onSelectSubstitute={setSelectedSubstituteId}
        onConfirm={handleAssignBadal}
        isPending={isPending}
      />

      {/* Modal Alasan Penolakan Pengajuan Jadwal (Portal z-[75]) */}
      <RejectProposalModal
        isOpen={rejectModalOpen}
        onClose={() => {
          setRejectModalOpen(false);
          setRejectionReason('');
        }}
        rejectionReason={rejectionReason}
        onChangeReason={setRejectionReason}
        onConfirm={handleReject}
        isPending={isPending}
      />

      {/* Modal Siaran Pengingat WhatsApp (Portal z-[75]) */}
      <BroadcastReminderModal
        isOpen={isBroadcastModalOpen}
        onClose={() => {
          setIsBroadcastModalOpen(false);
          setBroadcastStatus(null);
        }}
        scheduleTitle={fullTitle}
        startTime={start}
        teacherNamesText={teacherNamesText}
        broadcastStatus={broadcastStatus}
        onConfirm={handleBroadcastReminder}
        isPending={isPending}
      />

      {notificationModalData && (
        <ScheduleChangeNotificationModal
          isOpen={!!notificationModalData}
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

      {isReportIssueModalOpen && (
        <ReportScheduleIssueModal
          isOpen={isReportIssueModalOpen}
          schedule={{
            id: schedule.id,
            title: fullTitle,
            startTime: schedule.startTime,
            endTime: schedule.endTime,
            venuePlaceName: schedule.venuePlaceName,
          }}
          activeRoleHint={currentActiveRole}
          onClose={() => setIsReportIssueModalOpen(false)}
          onSubmitted={() => router.refresh()}
        />
      )}

      {ConfirmModalComponent()}
    </PageContainer>
  );
}
