'use client';

import React, { useState, useTransition, useRef, useEffect } from 'react';
import Link from 'next/link';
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
  MoreVertical,
  Users,
  BookOpen,
  CircleUser,
  Sparkles,
  Copy,
  ChevronRight,
  X,
  FileText,
  HeartPulse,
  HelpCircle,
  AlertTriangle,
} from 'lucide-react';
import {
  AttendanceStatus,
  ScheduleStatus,
  ScheduleType,
  StudentAbsenceType,
  TierLevel,
} from '@prisma/client';
import { updateScheduleStatus } from '@/app/(protected)/jadwal/actions';
import ScheduleChangeNotificationModal, {
  ScheduleNotificationData,
} from './ScheduleChangeNotificationModal';
import { useToast } from '@/components/ui/Toast';
import type { RoleTheme } from '@/lib/theme';
import { getBaseDisplayName, getDisplayName } from '@/lib/student-name';
import { isScheduleWithinIssueReportWindow } from '@/lib/kendala-utils';
import {
  CARD_ATTENDANCE_BADGE_META,
  resolveParentCardAttendance,
  resolveStudentCardAttendance,
} from './scheduleAttendanceUtils';

export interface TeacherRelation {
  teacher: {
    id: string;
    fullName: string;
    nickname?: string | null;
    avatarUrl?: string | null;
  };
  isPrimary: boolean;
  isSubstitute: boolean;
}

export interface ScheduleItem {
  id: string;
  title: string;
  scheduleType: ScheduleType;
  tierLevel: TierLevel;
  targetScope?: 'KELAS' | 'GENERASI' | 'WILAYAH_UMUM';
  organizationId?: string;
  venuePlaceName: string;
  venueType?: string | null;
  startTime: string | Date;
  endTime: string | Date;
  recurringRule?: string | null;
  status: ScheduleStatus;
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  requestedByUserId?: string | null;
  requesterType?: string | null;
  approvalNotes?: string | null;
  notes?: string | null;
  teachers: TeacherRelation[];
  class?: {
    id: string;
    name: string;
    tierLevel: string;
    homeroomTeacherId?: string | null;
    generation?: {
      name: string;
      code: string;
    } | null;
  } | null;
  targetClasses?: {
    class: {
      id: string;
      name: string;
      tierLevel: string;
      homeroomTeacherId?: string | null;
    };
  }[];
  targetGenerations?: {
    generation: {
      id: string;
      name: string;
      code: string;
      color?: string | null;
    };
  }[];
  scheduleMaterials?: {
    slotIndex: number;
    material: {
      id: string;
      title: string;
    };
  }[];
  organization?: {
    id: string;
    name: string;
    type: string;
  } | null;
  attendanceSessions?: {
    id: string;
    isActive: boolean;
    openedAt?: Date | string | null;
  }[];
  connectedStudents?: {
    id: string;
    fullName: string;
    nickname?: string | null;
    displayName?: string | null;
  }[];
  connectedClasses?: string[];
  personalAttendanceStatus?: AttendanceStatus | null;
  pendingAbsenceType?: StudentAbsenceType | null;
  childrenAttendance?: {
    studentId: string;
    status: AttendanceStatus | null;
    pendingAbsenceType?: StudentAbsenceType | null;
  }[];
  pendingIssueCount?: number;
  hasOwnPendingIssue?: boolean;
}

interface ScheduleCardProps {
  schedule: ScheduleItem;
  canManage: boolean;
  canPropose?: boolean;
  currentUserId?: string | null;
  availableTeachers?: { id: string; fullName: string; nickname?: string | null }[];
  activeRole?: 'manage' | 'teacher' | 'parent' | 'student';
  roleKey?: RoleTheme['roleKey'];
  onEdit: (schedule: ScheduleItem) => void;
  onDuplicate?: (schedule: ScheduleItem) => void;
  onDelete: (scheduleId: string) => void;
  onReportIssue?: (schedule: ScheduleItem) => void;
}

const ROLE_ICON_COLOR_MAP: Record<RoleTheme['roleKey'], string> = {
  SANTRI: 'text-emerald-600',
  PENGAJAR: 'text-teal-600',
  ORANG_TUA: 'text-indigo-600',
  PJ: 'text-blue-600',
  ADMIN_MASTER: 'text-purple-600',
};

const ROLE_USER_CIRCLE_MAP: Record<RoleTheme['roleKey'], string> = {
  SANTRI: 'bg-emerald-50 border-emerald-200/80 text-emerald-600',
  PENGAJAR: 'bg-teal-50 border-teal-200/80 text-teal-600',
  ORANG_TUA: 'bg-indigo-50 border-indigo-200/80 text-indigo-600',
  PJ: 'bg-blue-50 border-blue-200/80 text-blue-600',
  ADMIN_MASTER: 'bg-purple-50 border-purple-200/80 text-purple-600',
};

const TIME_FORMATTER_WIB = new Intl.DateTimeFormat('id-ID', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Jakarta',
});

const TIER_BADGE_MAP: Record<TierLevel, { label: string; className: string }> = {
  DAERAH: {
    label: 'Daerah',
    className: 'bg-purple-50 text-purple-700 border-purple-200/80',
  },
  DESA: {
    label: 'Desa',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  },
  KELOMPOK: {
    label: 'Kelompok',
    className: 'bg-sky-50 text-sky-700 border-sky-200/80',
  },
};

function ScheduleCard({
  schedule,
  canManage,
  canPropose = false,
  currentUserId = null,
  activeRole,
  roleKey = 'SANTRI',
  onEdit,
  onDuplicate,
  onDelete,
  onReportIssue,
}: ScheduleCardProps) {
  const [, startTransition] = useTransition();
  const [showStatusMenu, setShowStatusMenu] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement>(null);
  const [isTooltipOpen, setIsTooltipOpen] = useState(false);
  const [notificationModalData, setNotificationModalData] = useState<ScheduleNotificationData | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [isTeacherTooltipOpen, setIsTeacherTooltipOpen] = useState(false);
  const teacherTooltipRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  const iconAccent = ROLE_ICON_COLOR_MAP[roleKey] || 'text-emerald-600';
  const userCircleAccent =
    ROLE_USER_CIRCLE_MAP[roleKey] || 'bg-emerald-50 border-emerald-200/80 text-emerald-600';

  // Tutup tooltip & status menu saat klik di luar atau tekan Escape
  useEffect(() => {
    if (!isTooltipOpen && !isTeacherTooltipOpen && !showStatusMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (tooltipRef.current && !tooltipRef.current.contains(e.target as Node)) {
        setIsTooltipOpen(false);
      }
      if (teacherTooltipRef.current && !teacherTooltipRef.current.contains(e.target as Node)) {
        setIsTeacherTooltipOpen(false);
      }
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setShowStatusMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsTooltipOpen(false);
        setIsTeacherTooltipOpen(false);
        setShowStatusMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isTooltipOpen, isTeacherTooltipOpen, showStatusMenu]);

  const start = new Date(schedule.startTime);
  const end = new Date(schedule.endTime);

  const primaryTeacher = schedule.teachers.find((t) => t.isPrimary)?.teacher;
  const coTeachers = schedule.teachers.filter((t) => !t.isPrimary && !t.isSubstitute);
  const substituteTeachers = schedule.teachers.filter((t) => t.isSubstitute);
  const hasBadal = substituteTeachers.length > 0;
  const displayedTeacherName = hasBadal
    ? getBaseDisplayName(substituteTeachers[0].teacher)
    : primaryTeacher
      ? getBaseDisplayName(primaryTeacher)
      : 'Belum Ditentukan';
  const additionalTeachersCount =
    substituteTeachers.length > 1
      ? coTeachers.length + (substituteTeachers.length - 1)
      : coTeachers.length;
  const hasMultipleTeachersOrBadal = coTeachers.length > 0 || substituteTeachers.length > 0;
  const hasActiveSession = Boolean(schedule.attendanceSessions?.some((s) => s.isActive));

  const connectedStudents = schedule.connectedStudents || [];
  const showStudentIndicator =
    (activeRole === 'parent' || connectedStudents.length > 0) && connectedStudents.length > 0;

  const isOwnPendingProposal =
    schedule.requestedByUserId === currentUserId && schedule.approvalStatus === 'PENDING';
  const canEdit = canManage || isOwnPendingProposal;
  const canDelete = canManage || isOwnPendingProposal;
  const canDuplicate = Boolean(onDuplicate && (canManage || canPropose));
  const isApproved = schedule.approvalStatus === 'APPROVED' || !schedule.approvalStatus;
  const canChangeStatus = canManage && isApproved;
  const canReportIssue =
    Boolean(onReportIssue) &&
    activeRole !== 'manage' &&
    isScheduleWithinIssueReportWindow(schedule.endTime, schedule.approvalStatus);
  const showMoreMenu = canChangeStatus || canDuplicate || canReportIssue;

  // Kontekstual QR action:
  // - Orang Tua: disembunyikan (fokus Detail / menu Presensi Anak)
  // - Santri: hanya tampil saat sesi sedang berlangsung (ACTIVE atau sesi QR terbuka)
  // - Pengajar / PJ: tampil pada semua sesi disetujui yang tidak diliburkan
  const isLiveSession = hasActiveSession || schedule.status === 'ACTIVE';
  const showTeacherQrAction =
    isApproved &&
    schedule.status !== 'CANCELLED' &&
    activeRole !== 'parent' &&
    activeRole !== 'student';

  const studentAttendanceRes =
    activeRole === 'student'
      ? resolveStudentCardAttendance({
          scheduleStatus: schedule.status,
          approvalStatus: schedule.approvalStatus,
          endTime: schedule.endTime,
          hasActiveSession,
          studentStatus: schedule.personalAttendanceStatus ?? null,
          pendingAbsenceType: schedule.pendingAbsenceType ?? null,
        })
      : null;

  const parentAttendanceRes =
    activeRole === 'parent'
      ? resolveParentCardAttendance({
          scheduleStatus: schedule.status,
          approvalStatus: schedule.approvalStatus,
          endTime: schedule.endTime,
          hasActiveSession,
          childrenEntries:
            schedule.childrenAttendance && schedule.childrenAttendance.length > 0
              ? schedule.childrenAttendance
              : connectedStudents.map((s) => ({
                  studentId: s.id,
                  status: null,
                  pendingAbsenceType: null,
                })),
        })
      : null;

  const renderAttendanceStatusIcon = (status: AttendanceStatus) => {
    switch (status) {
      case AttendanceStatus.HADIR:
        return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
      case AttendanceStatus.TERLAMBAT:
        return <Clock className="w-3.5 h-3.5 shrink-0" />;
      case AttendanceStatus.IZIN:
        return <FileText className="w-3.5 h-3.5 shrink-0" />;
      case AttendanceStatus.SAKIT:
        return <HeartPulse className="w-3.5 h-3.5 shrink-0" />;
      case AttendanceStatus.ALPA:
      default:
        return <XCircle className="w-3.5 h-3.5 shrink-0" />;
    }
  };

  const tierBadge = TIER_BADGE_MAP[schedule.tierLevel] || TIER_BADGE_MAP.KELOMPOK;

  const renderStatusBadge = (status: ScheduleStatus) => {
    switch (status) {
      case 'ACTIVE':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
            Berlangsung
          </span>
        );
      case 'COMPLETED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80">
            <CheckCircle2 className="w-3 h-3 text-indigo-600" />
            Selesai
          </span>
        );
      case 'CANCELLED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80">
            <XCircle className="w-3 h-3 text-rose-600" />
            Diliburkan
          </span>
        );
      case 'SCHEDULED':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
            <Clock className="w-3 h-3 text-amber-600" />
            Terjadwal
          </span>
        );
    }
  };

  const handleStatusChange = (newStatus: ScheduleStatus) => {
    setShowStatusMenu(false);
    startTransition(async () => {
      const res = await updateScheduleStatus(schedule.id, newStatus);
      if (res.error) {
        toast.error(res.error);
      } else if (res.needsConfirmation && res.notificationData) {
        setNotificationModalData(res.notificationData);
      }
    });
  };

  const resolveTargetLabel = () => {
    const classesCount = schedule.targetClasses?.length ?? (schedule.class ? 1 : 0);
    if (classesCount > 1) return `${classesCount} Kelas`;
    if (classesCount === 1) {
      return schedule.targetClasses?.[0]?.class.name || schedule.class?.name || '1 Kelas';
    }
    if (schedule.targetScope === 'GENERASI' || (schedule.targetGenerations?.length ?? 0) > 0) {
      return schedule.targetGenerations?.[0]?.generation.name || 'Jenjang Usia';
    }
    return schedule.organization?.name ? `Umum (${schedule.organization.name})` : 'Umum Se-wilayah';
  };

  const materialsCount = schedule.scheduleMaterials?.length ?? 0;
  const isCombined = (schedule.targetClasses?.length ?? 0) > 1;
  const startTimeText = TIME_FORMATTER_WIB.format(start);
  const endTimeText = TIME_FORMATTER_WIB.format(end);

  return (
    <div className="group relative p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 bg-white/95 hover:border-slate-300/90 transition-all duration-200 shadow-[0_6px_18px_-6px_rgba(15,23,42,0.07)] hover:shadow-[0_10px_24px_-6px_rgba(15,23,42,0.11)] space-y-2.5">
      {/* 0. Indicator Santri Terhubung (khusus Orang Tua / santri terhubung) */}
      {showStudentIndicator && (
        <div className="flex items-center justify-between gap-2">
          <div
            ref={tooltipRef}
            className="relative inline-block"
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') setIsTooltipOpen(true);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setIsTooltipOpen(false);
            }}
          >
            <button
              type="button"
              onClick={() => setIsTooltipOpen((prev) => !prev)}
              aria-expanded={isTooltipOpen}
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-50/90 hover:bg-indigo-100 text-indigo-800 border border-indigo-200/80 text-xs font-bold transition-all cursor-pointer active:scale-95"
              title="Klik untuk melihat daftar santri terhubung"
            >
              <CircleUser className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span className="truncate max-w-[170px] sm:max-w-[220px]">
                {connectedStudents[0] ? getDisplayName(connectedStudents[0]) : ''}
              </span>
              {connectedStudents.length > 1 && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-indigo-200/80 text-indigo-900 text-[11px] font-extrabold leading-none">
                  +{connectedStudents.length - 1}
                </span>
              )}
            </button>

            {isTooltipOpen && (
              <div className="absolute left-0 top-full mt-1.5 z-30 w-56 sm:w-64 p-3 bg-white rounded-2xl shadow-xl border border-slate-200/90 text-xs animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                  <div className="flex items-center gap-1.5 text-slate-700 font-bold text-xs">
                    <CircleUser className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Santri Terhubung</span>
                  </div>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/60">
                    {connectedStudents.length} Anak
                  </span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {connectedStudents.map((student) => {
                    const studentLabel = getDisplayName(student);
                    const resolvedChildStatus =
                      parentAttendanceRes?.perChildStatus[student.id];
                    const childBadgeMeta =
                      resolvedChildStatus &&
                      resolvedChildStatus !== 'BELUM_ABSEN' &&
                      resolvedChildStatus !== 'PENDING_IZIN' &&
                      resolvedChildStatus !== 'NONE'
                        ? CARD_ATTENDANCE_BADGE_META[resolvedChildStatus]
                        : null;
                    return (
                      <div
                        key={student.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 text-slate-800 font-medium"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 font-extrabold text-[11px] flex items-center justify-center shrink-0 border border-indigo-200">
                            {studentLabel.charAt(0).toUpperCase()}
                          </div>
                          <span className="truncate text-xs font-semibold">{studentLabel}</span>
                        </div>
                        {childBadgeMeta ? (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${childBadgeMeta.badgeClass}`}
                          >
                            {childBadgeMeta.label}
                          </span>
                        ) : resolvedChildStatus === 'BELUM_ABSEN' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200/80 shrink-0">
                            Belum Absen
                          </span>
                        ) : resolvedChildStatus === 'PENDING_IZIN' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200/80 shrink-0">
                            Izin Menunggu
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1. Header Bar Ringkas: Tier + Status + Persetujuan & Tombol Manajemen */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${tierBadge.className}`}
          >
            {tierBadge.label}
          </span>
          {renderStatusBadge(schedule.status)}
          {schedule.scheduleType === 'PRIVATE_REMEDIAL' && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80">
              Private / Remedial
            </span>
          )}
          {schedule.approvalStatus === 'PENDING' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
              <Clock className="w-3 h-3 text-amber-600" />
              Menunggu
            </span>
          )}
          {schedule.approvalStatus === 'REJECTED' && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-300"
              title={schedule.approvalNotes ? `Alasan: ${schedule.approvalNotes}` : undefined}
            >
              <XCircle className="w-3 h-3 text-rose-600" />
              Ditolak
            </span>
          )}
          {(schedule.pendingIssueCount ?? 0) > 0 && canManage && (
            <Link
              href="/jadwal/kendala"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100/90 hover:bg-amber-200/80 text-amber-900 border border-amber-300 transition-colors"
              title="Buka Inbox Laporan Kendala PJ"
            >
              <AlertTriangle className="w-3 h-3 text-amber-700" />
              <span>{schedule.pendingIssueCount} Kendala</span>
            </Link>
          )}
          {schedule.hasOwnPendingIssue && !canManage && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
              <AlertTriangle className="w-3 h-3 text-amber-600" />
              <span>Kendala Terkirim</span>
            </span>
          )}
        </div>

        {(canEdit || canDelete || showMoreMenu) && (
          <div className="flex items-center gap-0.5 shrink-0 relative">
            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(schedule)}
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                title={isOwnPendingProposal ? 'Edit Pengajuan Jadwal' : 'Edit Rincian Jadwal'}
                aria-label={isOwnPendingProposal ? 'Edit Pengajuan Jadwal' : 'Edit Rincian Jadwal'}
              >
                <Edit3 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => onDelete(schedule.id)}
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                title={isOwnPendingProposal ? 'Batalkan Pengajuan' : 'Hapus Jadwal'}
                aria-label={isOwnPendingProposal ? 'Batalkan Pengajuan' : 'Hapus Jadwal'}
              >
                <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            )}
            {showMoreMenu && (
              <div ref={statusMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setShowStatusMenu(!showStatusMenu)}
                  className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Opsi & Status Sesi"
                  aria-label="Opsi & Status Sesi"
                >
                  <MoreVertical className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>

                {showStatusMenu && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1 z-20 w-52 p-1 bg-white rounded-xl shadow-lg border border-slate-200 text-xs space-y-0.5 animate-in fade-in"
                  >
                    {canReportIssue && onReportIssue && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowStatusMenu(false);
                          onReportIssue(schedule);
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-lg font-semibold text-amber-800 hover:bg-amber-50 flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Laporkan Kendala</span>
                      </button>
                    )}

                    {canReportIssue && (canDuplicate || canChangeStatus) && (
                      <div className="my-1 border-t border-slate-100" />
                    )}

                    {canDuplicate && onDuplicate && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowStatusMenu(false);
                          onDuplicate(schedule);
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-lg font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span>Duplikat Jadwal</span>
                      </button>
                    )}

                    {canDuplicate && canChangeStatus && (
                      <div className="my-1 border-t border-slate-100" />
                    )}

                    {canChangeStatus && (
                      <>
                        <div className="px-2.5 py-1 text-xs font-bold text-slate-500 uppercase tracking-wider">
                          Ubah Status Sesi
                        </div>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(ScheduleStatus.SCHEDULED)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                            schedule.status === 'SCHEDULED'
                              ? 'bg-amber-50 text-amber-800 font-bold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          Terjadwal
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(ScheduleStatus.ACTIVE)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                            schedule.status === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-800 font-bold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          Sedang Berlangsung
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(ScheduleStatus.COMPLETED)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                            schedule.status === 'COMPLETED'
                              ? 'bg-indigo-50 text-indigo-800 font-bold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          Selesai
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(ScheduleStatus.CANCELLED)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg font-medium text-rose-600 transition-colors cursor-pointer ${
                            schedule.status === 'CANCELLED'
                              ? 'bg-rose-50 font-bold'
                              : 'hover:bg-rose-50/50'
                          }`}
                        >
                          Diliburkan
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Clickable Main Body: Judul + Metadata Grid 2x2 Kompak + Label Detail Kanan */}
      <Link
        href={`/jadwal/${schedule.id}`}
        prefetch={true}
        className="flex items-center justify-between gap-3 group/body rounded-xl focus:outline-none"
      >
        <div className="min-w-0 flex-1 space-y-2">
          <h3 className="font-bold text-sm sm:text-base text-slate-900 group-hover/body:text-emerald-800 transition-colors leading-snug tracking-tight truncate">
            {isCombined ? `Gabungan ${schedule.title}` : schedule.title}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-1.5 gap-x-3 text-xs text-slate-700">
            <div className="flex items-center gap-2 font-semibold text-slate-800 min-w-0">
              <Clock className={`w-3.5 h-3.5 shrink-0 ${iconAccent}`} />
              <span className="truncate tabular-nums">
                {startTimeText} – {endTimeText} WIB
              </span>
            </div>

            <div className="flex items-center gap-2 font-medium text-slate-700 min-w-0">
              <MapPin className={`w-3.5 h-3.5 shrink-0 ${iconAccent}`} />
              <span className="truncate">{schedule.venuePlaceName}</span>
            </div>

            <div className="flex items-center gap-2 font-medium text-slate-700 min-w-0">
              <Users className={`w-3.5 h-3.5 shrink-0 ${iconAccent}`} />
              <span className="truncate">{resolveTargetLabel()}</span>
            </div>

            <div className="flex items-center gap-2 font-medium text-slate-600 min-w-0">
              {materialsCount > 0 ? (
                <>
                  <BookOpen className={`w-3.5 h-3.5 shrink-0 ${iconAccent}`} />
                  <span className="truncate">+{materialsCount} Materi Tambahan</span>
                </>
              ) : (
                <>
                  <Sparkles className={`w-3.5 h-3.5 shrink-0 ${iconAccent}`} />
                  <span className="truncate">Target Bulanan</span>
                </>
              )}
            </div>
          </div>
        </div>

        <span
          className={`shrink-0 inline-flex items-center gap-0.5 text-xs font-semibold ${iconAccent} opacity-85 group-hover/body:opacity-100 transition-all`}
        >
          <span>Lihat detail</span>
          <ChevronRight className="w-3.5 h-3.5 transition-transform group-hover/body:translate-x-0.5" />
        </span>
      </Link>

      {/* 3. Footer Row: Tim Pengajar 1-Baris Ringkas & Aksi QR Kontekstual */}
      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
        <div
          ref={teacherTooltipRef}
          className="relative flex-1 min-w-0"
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse' && hasMultipleTeachersOrBadal) {
              setIsTeacherTooltipOpen(true);
            }
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') {
              setIsTeacherTooltipOpen(false);
            }
          }}
        >
          {(() => {
            const teacherContent = (
              <div className="flex items-center gap-2 min-w-0">
                {hasBadal ? (
                  <span
                    aria-label="Pengajar Badal"
                    className="w-6 h-6 rounded-full bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center shrink-0"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                  </span>
                ) : (
                  <span
                    className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${userCircleAccent}`}
                  >
                    <User className="w-3.5 h-3.5" />
                  </span>
                )}

                <div className="min-w-0 flex items-center gap-1.5 flex-1">
                  <span
                    className={`text-xs font-semibold truncate ${
                      hasBadal ? 'text-amber-900' : 'text-slate-900'
                    }`}
                  >
                    {displayedTeacherName}
                  </span>

                  {additionalTeachersCount > 0 && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px] font-bold leading-none shrink-0">
                      +{additionalTeachersCount}
                    </span>
                  )}
                </div>
              </div>
            );

            if (!hasMultipleTeachersOrBadal) {
              return teacherContent;
            }

            return (
              <button
                type="button"
                onClick={() => setIsTeacherTooltipOpen((prev) => !prev)}
                aria-expanded={isTeacherTooltipOpen}
                aria-label="Lihat rincian tim pengajar dan badal"
                title="Klik untuk melihat rincian tim pengajar dan badal"
                className="w-full text-left rounded-lg py-0.5 -my-0.5 pr-1 hover:bg-slate-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/30"
              >
                {teacherContent}
              </button>
            );
          })()}

          {isTeacherTooltipOpen && hasMultipleTeachersOrBadal && (
            <div className="absolute left-0 bottom-full mb-2 z-40 w-72 sm:w-80 max-w-[calc(100vw-2.5rem)] p-3 bg-white rounded-2xl shadow-[0_14px_34px_-6px_rgba(15,23,42,0.18)] border border-slate-200/90 text-xs animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Users className={`w-3.5 h-3.5 shrink-0 ${iconAccent}`} />
                  <span className="font-bold text-slate-900 text-xs truncate">
                    Tim Pengajar
                  </span>
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 leading-none">
                    {schedule.teachers.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsTeacherTooltipOpen(false);
                  }}
                  aria-label="Tutup rincian tim pengajar"
                  className="w-6 h-6 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                {[
                  ...(primaryTeacher
                    ? [
                        {
                          id: primaryTeacher.id,
                          name: getBaseDisplayName(primaryTeacher),
                          roleLabel: 'Utama',
                          roleClass: 'bg-teal-50 text-teal-700 border-teal-200/70',
                          isSubstitute: false,
                        },
                      ]
                    : []),
                  ...coTeachers.map((ct) => ({
                    id: ct.teacher.id,
                    name: getBaseDisplayName(ct.teacher),
                    roleLabel: 'Pendamping',
                    roleClass: 'bg-slate-100 text-slate-600 border-slate-200/80',
                    isSubstitute: false,
                  })),
                  ...substituteTeachers.map((st) => ({
                    id: st.teacher.id,
                    name: getBaseDisplayName(st.teacher),
                    roleLabel: 'Badal',
                    roleClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
                    isSubstitute: true,
                  })),
                ].map((member, idx) => (
                  <div
                    key={`${member.id}-${member.roleLabel}-${idx}`}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-slate-50/85 border border-slate-100"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {member.isSubstitute ? (
                        <span className="w-6 h-6 rounded-full bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center shrink-0">
                          <UserCheck className="w-3.5 h-3.5" />
                        </span>
                      ) : (
                        <span
                          className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${
                            member.roleLabel === 'Utama'
                              ? 'bg-teal-50 border-teal-200/70 text-teal-600'
                              : 'bg-slate-100 border-slate-200/80 text-slate-600'
                          }`}
                        >
                          <User className="w-3.5 h-3.5" />
                        </span>
                      )}
                      <span className="text-xs font-semibold text-slate-900 leading-snug break-words min-w-0">
                        {member.name}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border leading-none shrink-0 ${member.roleClass}`}
                    >
                      {member.roleLabel}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Slot Kanan Bawah: Tombol QR Kontekstual (Pengajar/PJ) atau Status Presensi/Scan QR (Santri/Orang Tua) */}
        {activeRole === 'student' && studentAttendanceRes ? (
          <div className="flex items-center gap-1.5 shrink-0">
            {studentAttendanceRes.showPendingAbsenceIndicator && (
              <Link
                href={`/jadwal/${schedule.id}`}
                title={studentAttendanceRes.pendingAbsenceLabel || 'Izin Menunggu Persetujuan'}
                aria-label={studentAttendanceRes.pendingAbsenceLabel || 'Izin Menunggu Persetujuan'}
                className="min-h-[36px] min-w-[36px] sm:min-w-0 inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-50 hover:bg-amber-100/80 text-amber-800 border border-amber-200/80 transition-colors"
              >
                <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span className="hidden sm:inline">
                  {studentAttendanceRes.pendingAbsenceLabel || 'Izin (Menunggu)'}
                </span>
              </Link>
            )}

            {studentAttendanceRes.showScanQr ? (
              <Link
                href={`/presensi?scheduleId=${schedule.id}`}
                className="min-h-[38px] shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 bg-emerald-600 hover:bg-emerald-500 text-white shadow-2xs animate-pulse"
                title="Scan QR Presensi Sesi Ini"
                aria-label="Scan QR Presensi Sesi Ini"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Scan QR</span>
              </Link>
            ) : studentAttendanceRes.badgeStatus ? (
              <Link
                href={`/jadwal/${schedule.id}`}
                className={`min-h-[36px] shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all hover:brightness-95 ${
                  CARD_ATTENDANCE_BADGE_META[studentAttendanceRes.badgeStatus].badgeClass
                }`}
                title={`Status Kehadiran: ${
                  CARD_ATTENDANCE_BADGE_META[studentAttendanceRes.badgeStatus].label
                }`}
                aria-label={`Status Kehadiran: ${
                  CARD_ATTENDANCE_BADGE_META[studentAttendanceRes.badgeStatus].label
                }`}
              >
                {renderAttendanceStatusIcon(studentAttendanceRes.badgeStatus)}
                <span>{CARD_ATTENDANCE_BADGE_META[studentAttendanceRes.badgeStatus].label}</span>
              </Link>
            ) : null}
          </div>
        ) : activeRole === 'parent' && parentAttendanceRes && parentAttendanceRes.kind !== 'NONE' ? (
          <div className="flex items-center gap-1.5 shrink-0">
            {parentAttendanceRes.kind === 'SINGLE_STATUS' && (
              <Link
                href={`/jadwal/${schedule.id}`}
                className={`min-h-[36px] shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all hover:brightness-95 ${
                  CARD_ATTENDANCE_BADGE_META[parentAttendanceRes.status].badgeClass
                }`}
                title={`Status Kehadiran Ananda: ${
                  CARD_ATTENDANCE_BADGE_META[parentAttendanceRes.status].label
                }`}
              >
                {renderAttendanceStatusIcon(parentAttendanceRes.status)}
                <span>{CARD_ATTENDANCE_BADGE_META[parentAttendanceRes.status].label}</span>
              </Link>
            )}
            {parentAttendanceRes.kind === 'WAITING_SCAN' && (
              <Link
                href={`/jadwal/${schedule.id}`}
                className="min-h-[36px] shrink-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200/70 text-slate-700 border border-slate-200/80 transition-colors"
                title="Sesi sedang berlangsung, ananda belum tercatat hadir"
              >
                <HelpCircle className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                <span>Belum Absen</span>
              </Link>
            )}
            {parentAttendanceRes.kind === 'PENDING_IZIN' && (
              <Link
                href={`/jadwal/${schedule.id}`}
                title={parentAttendanceRes.pendingAbsenceLabel}
                aria-label={parentAttendanceRes.pendingAbsenceLabel}
                className="min-h-[36px] min-w-[36px] sm:min-w-0 inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-50 hover:bg-amber-100/80 text-amber-800 border border-amber-200/80 transition-colors"
              >
                <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span className="hidden sm:inline">{parentAttendanceRes.pendingAbsenceLabel}</span>
              </Link>
            )}
            {parentAttendanceRes.kind === 'MULTI_SUMMARY' && (
              <button
                type="button"
                onClick={() => setIsTooltipOpen(true)}
                className="min-h-[36px] shrink-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200/80 transition-colors cursor-pointer"
                title="Klik untuk melihat status kehadiran tiap ananda"
              >
                <Users className="w-3.5 h-3.5 shrink-0 text-indigo-600" />
                <span>{parentAttendanceRes.summaryLabel}</span>
              </button>
            )}
          </div>
        ) : showTeacherQrAction ? (
          <Link
            href={`/presensi?scheduleId=${schedule.id}`}
            className={`min-h-[38px] shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 ${
              hasActiveSession
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-2xs animate-pulse'
                : 'bg-emerald-50 hover:bg-emerald-100/80 text-emerald-800 border border-emerald-200/70'
            }`}
            title="Buka Presensi QR Sesi Ini"
            aria-label="Buka Presensi QR Sesi Ini"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>{hasActiveSession ? 'QR Aktif' : 'Absensi'}</span>
          </Link>
        ) : null}
      </div>

      {notificationModalData && (
        <ScheduleChangeNotificationModal
          isOpen={!!notificationModalData}
          data={notificationModalData}
          onClose={() => setNotificationModalData(null)}
          onSuccess={() => setNotificationModalData(null)}
        />
      )}
    </div>
  );
}

export default React.memo(ScheduleCard);
