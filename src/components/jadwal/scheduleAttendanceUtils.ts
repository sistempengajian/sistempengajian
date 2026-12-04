import { AttendanceStatus, ScheduleStatus, StudentAbsenceType } from '@prisma/client';

export interface StudentCardAttendanceResolution {
  showScanQr: boolean;
  badgeStatus: AttendanceStatus | null;
  showPendingAbsenceIndicator: boolean;
  pendingAbsenceType: StudentAbsenceType | null;
  pendingAbsenceLabel: string | null;
  isLiveSession: boolean;
  isFinishedSession: boolean;
}

export interface ParentChildAttendanceInput {
  studentId: string;
  status?: AttendanceStatus | null;
  pendingAbsenceType?: StudentAbsenceType | null;
}

export type ChildResolvedStatus =
  | AttendanceStatus
  | 'BELUM_ABSEN'
  | 'PENDING_IZIN'
  | 'NONE';

export type ParentCardAttendanceResolution =
  | {
      kind: 'NONE';
      perChildStatus: Record<string, ChildResolvedStatus>;
    }
  | {
      kind: 'SINGLE_STATUS';
      status: AttendanceStatus;
      pendingAbsenceType: StudentAbsenceType | null;
      perChildStatus: Record<string, ChildResolvedStatus>;
    }
  | {
      kind: 'WAITING_SCAN';
      pendingAbsenceType: StudentAbsenceType | null;
      pendingAbsenceLabel: string | null;
      perChildStatus: Record<string, ChildResolvedStatus>;
    }
  | {
      kind: 'PENDING_IZIN';
      pendingAbsenceType: StudentAbsenceType;
      pendingAbsenceLabel: string;
      perChildStatus: Record<string, ChildResolvedStatus>;
    }
  | {
      kind: 'MULTI_SUMMARY';
      presentCount: number;
      excusedCount: number;
      alpaCount: number;
      pendingCount: number;
      totalCount: number;
      summaryLabel: string;
      perChildStatus: Record<string, ChildResolvedStatus>;
    };

export const CARD_ATTENDANCE_BADGE_META: Record<
  AttendanceStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  HADIR: {
    label: 'Hadir',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    dotClass: 'bg-emerald-500',
  },
  TERLAMBAT: {
    label: 'Telat',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
    dotClass: 'bg-amber-500',
  },
  IZIN: {
    label: 'Izin',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
    dotClass: 'bg-sky-500',
  },
  SAKIT: {
    label: 'Sakit',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/80',
    dotClass: 'bg-violet-500',
  },
  ALPA: {
    label: 'Alpa',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80',
    dotClass: 'bg-rose-500',
  },
};

function isSessionEligible(
  scheduleStatus: ScheduleStatus,
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | null
): boolean {
  const isApproved = !approvalStatus || approvalStatus === 'APPROVED';
  return isApproved && scheduleStatus !== ScheduleStatus.CANCELLED;
}

function getPendingLabel(pendingType?: StudentAbsenceType | null): string | null {
  if (pendingType === StudentAbsenceType.SAKIT) return 'Sakit (Menunggu)';
  if (pendingType === StudentAbsenceType.IZIN) return 'Izin (Menunggu)';
  return null;
}

function resolveSessionPhase(params: {
  scheduleStatus: ScheduleStatus;
  endTime: string | Date;
  hasActiveSession: boolean;
  nowMs: number;
}) {
  const isLiveSession =
    params.hasActiveSession || params.scheduleStatus === ScheduleStatus.ACTIVE;
  const endTimeMs = new Date(params.endTime).getTime();
  const hasEndedByClock = Number.isFinite(endTimeMs) && params.nowMs > endTimeMs;
  const isFinishedSession =
    !isLiveSession &&
    (params.scheduleStatus === ScheduleStatus.COMPLETED || hasEndedByClock);

  return { isLiveSession, isFinishedSession };
}

/**
 * Menentukan tampilan slot kanan bawah Kartu Sesi untuk peran Santri:
 * - Saat sesi berlangsung & status belum ada atau masih ALPA awal -> tombol `Scan QR`
 * - Jika sudah tercatat (HADIR, TERLAMBAT, IZIN, SAKIT) -> pill status
 * - Badge `ALPA` hanya muncul setelah sesi selesai (termasuk jika QR tidak pernah dibuka)
 */
export function resolveStudentCardAttendance(params: {
  scheduleStatus: ScheduleStatus;
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  endTime: string | Date;
  hasActiveSession: boolean;
  studentStatus?: AttendanceStatus | null;
  pendingAbsenceType?: StudentAbsenceType | null;
  nowMs?: number;
}): StudentCardAttendanceResolution {
  const nowMs = params.nowMs ?? Date.now();
  const { isLiveSession, isFinishedSession } = resolveSessionPhase({
    scheduleStatus: params.scheduleStatus,
    endTime: params.endTime,
    hasActiveSession: params.hasActiveSession,
    nowMs,
  });

  if (!isSessionEligible(params.scheduleStatus, params.approvalStatus)) {
    return {
      showScanQr: false,
      badgeStatus: null,
      showPendingAbsenceIndicator: false,
      pendingAbsenceType: null,
      pendingAbsenceLabel: null,
      isLiveSession: false,
      isFinishedSession: false,
    };
  }

  const recordedNonAlpa =
    params.studentStatus && params.studentStatus !== AttendanceStatus.ALPA
      ? params.studentStatus
      : null;

  if (recordedNonAlpa) {
    return {
      showScanQr: false,
      badgeStatus: recordedNonAlpa,
      showPendingAbsenceIndicator: false,
      pendingAbsenceType: null,
      pendingAbsenceLabel: null,
      isLiveSession,
      isFinishedSession,
    };
  }

  const pendingType = params.pendingAbsenceType ?? null;
  const pendingLabel = getPendingLabel(pendingType);

  if (isLiveSession) {
    return {
      showScanQr: true,
      badgeStatus: null,
      showPendingAbsenceIndicator: Boolean(pendingType),
      pendingAbsenceType: pendingType,
      pendingAbsenceLabel: pendingLabel,
      isLiveSession: true,
      isFinishedSession: false,
    };
  }

  if (isFinishedSession) {
    return {
      showScanQr: false,
      badgeStatus: AttendanceStatus.ALPA,
      showPendingAbsenceIndicator: Boolean(pendingType),
      pendingAbsenceType: pendingType,
      pendingAbsenceLabel: pendingLabel,
      isLiveSession: false,
      isFinishedSession: true,
    };
  }

  return {
    showScanQr: false,
    badgeStatus: null,
    showPendingAbsenceIndicator: Boolean(pendingType),
    pendingAbsenceType: pendingType,
    pendingAbsenceLabel: pendingLabel,
    isLiveSession: false,
    isFinishedSession: false,
  };
}

/**
 * Menentukan tampilan slot kanan bawah Kartu Sesi untuk peran Orang Tua:
 * mendukung pantauan 1 anak maupun gabungan beberapa anak dalam satu sesi.
 */
export function resolveParentCardAttendance(params: {
  scheduleStatus: ScheduleStatus;
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  endTime: string | Date;
  hasActiveSession: boolean;
  childrenEntries: ParentChildAttendanceInput[];
  nowMs?: number;
}): ParentCardAttendanceResolution {
  const perChildStatus: Record<string, ChildResolvedStatus> = {};

  if (
    !isSessionEligible(params.scheduleStatus, params.approvalStatus) ||
    params.childrenEntries.length === 0
  ) {
    return { kind: 'NONE', perChildStatus };
  }

  const nowMs = params.nowMs ?? Date.now();
  const { isLiveSession, isFinishedSession } = resolveSessionPhase({
    scheduleStatus: params.scheduleStatus,
    endTime: params.endTime,
    hasActiveSession: params.hasActiveSession,
    nowMs,
  });

  const resolvedList: Array<{
    studentId: string;
    resolved: ChildResolvedStatus;
    pendingAbsenceType: StudentAbsenceType | null;
  }> = [];

  for (const child of params.childrenEntries) {
    const res = resolveStudentCardAttendance({
      scheduleStatus: params.scheduleStatus,
      approvalStatus: params.approvalStatus,
      endTime: params.endTime,
      hasActiveSession: params.hasActiveSession,
      studentStatus: child.status,
      pendingAbsenceType: child.pendingAbsenceType,
      nowMs,
    });

    let childStatus: ChildResolvedStatus = 'NONE';
    if (res.badgeStatus) {
      childStatus = res.badgeStatus;
    } else if (isLiveSession) {
      childStatus = 'BELUM_ABSEN';
    } else if (res.showPendingAbsenceIndicator) {
      childStatus = 'PENDING_IZIN';
    } else if (isFinishedSession) {
      childStatus = AttendanceStatus.ALPA;
    }

    perChildStatus[child.studentId] = childStatus;
    resolvedList.push({
      studentId: child.studentId,
      resolved: childStatus,
      pendingAbsenceType: res.pendingAbsenceType,
    });
  }

  const actionable = resolvedList.filter((item) => item.resolved !== 'NONE');
  if (actionable.length === 0) {
    return { kind: 'NONE', perChildStatus };
  }

  if (resolvedList.length === 1 || actionable.every((a) => a.resolved === actionable[0].resolved)) {
    const first = actionable[0];
    if (first.resolved === 'BELUM_ABSEN') {
      const anyPending = actionable.find((a) => a.pendingAbsenceType)?.pendingAbsenceType ?? null;
      return {
        kind: 'WAITING_SCAN',
        pendingAbsenceType: anyPending,
        pendingAbsenceLabel: getPendingLabel(anyPending),
        perChildStatus,
      };
    }
    if (first.resolved === 'PENDING_IZIN') {
      const pendingType = first.pendingAbsenceType || StudentAbsenceType.IZIN;
      return {
        kind: 'PENDING_IZIN',
        pendingAbsenceType: pendingType,
        pendingAbsenceLabel: getPendingLabel(pendingType) || 'Izin (Menunggu)',
        perChildStatus,
      };
    }
    return {
      kind: 'SINGLE_STATUS',
      status: first.resolved as AttendanceStatus,
      pendingAbsenceType: first.pendingAbsenceType,
      perChildStatus,
    };
  }

  const presentCount = resolvedList.filter(
    (item) =>
      item.resolved === AttendanceStatus.HADIR ||
      item.resolved === AttendanceStatus.TERLAMBAT
  ).length;
  const excusedCount = resolvedList.filter(
    (item) =>
      item.resolved === AttendanceStatus.IZIN ||
      item.resolved === AttendanceStatus.SAKIT
  ).length;
  const alpaCount = resolvedList.filter(
    (item) => item.resolved === AttendanceStatus.ALPA
  ).length;
  const pendingCount = resolvedList.filter(
    (item) => item.resolved === 'BELUM_ABSEN' || item.resolved === 'PENDING_IZIN'
  ).length;
  const totalCount = resolvedList.length;

  let summaryLabel = `${presentCount}/${totalCount} Hadir`;
  if (presentCount === 0 && excusedCount > 0) {
    summaryLabel = `${excusedCount}/${totalCount} Izin/Sakit`;
  } else if (presentCount === 0 && alpaCount > 0 && pendingCount === 0) {
    summaryLabel = `${alpaCount}/${totalCount} Alpa`;
  }

  return {
    kind: 'MULTI_SUMMARY',
    presentCount,
    excusedCount,
    alpaCount,
    pendingCount,
    totalCount,
    summaryLabel,
    perChildStatus,
  };
}

export const STUDENT_SESSION_NOT_STARTED_ALERT =
  'Sesi pengajian berstatus Terjadwal dan belum dimulai. Scan Presensi QR baru tersedia setelah sesi dimulai oleh pengajar.';

/**
 * Mengembalikan true bila tombol Scan Presensi QR untuk Santri harus diblokir
 * karena sesi masih berstatus Terjadwal dan belum dimulai.
 */
export function shouldWarnStudentSessionNotStarted(params: {
  scheduleStatus: ScheduleStatus | string;
  hasActiveSession: boolean;
  isScheduleCompleted?: boolean;
}): boolean {
  if (params.isScheduleCompleted) return false;
  if (params.hasActiveSession) return false;
  return params.scheduleStatus === ScheduleStatus.SCHEDULED;
}
