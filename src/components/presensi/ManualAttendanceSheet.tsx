'use client';

import React, { useState, useEffect, useTransition, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCheck,
  UserCheck,
  RefreshCw,
  Loader2,
  FileText,
  ExternalLink,
  X,
  Check,
  HeartPulse,
  Info,
  Eye,
  CloudUpload,
  ChevronDown,
} from 'lucide-react';
import { recordManualAttendance, markAllPresent, verifyAbsenceConfirmation } from '@/app/(protected)/presensi/actions';
import { AttendanceStatus, AttendanceMethod, AbsenceConfirmationStatus } from '@prisma/client';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmModal';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { enqueueOfflineAttendance } from '@/lib/offline/attendanceQueue';
import { useOfflineAttendanceSync } from '@/lib/offline/useOfflineAttendanceSync';
import { getBaseDisplayName, matchesNameQuery } from '@/lib/student-name';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';
import { isOneOf, isValidIdInList } from '@/lib/filter-storage';

const VALID_MANUAL_FILTER_STATUSES = [
  'ALL',
  'HADIR',
  'TERLAMBAT',
  'IZIN',
  'SAKIT',
  'ALPA',
  'NOT_RECORDED',
] as const;

export interface AbsenceConfirmationItem {
  id: string;
  status: AbsenceConfirmationStatus;
  reasonType: string | null;
  parentNotes?: string | null;
  attachmentUrl?: string | null;
  parentName?: string | null;
  confirmedAt?: string | null;
}

export interface StudentAbsenceRequestItem {
  id: string;
  absenceType: 'IZIN' | 'SAKIT';
  notes: string;
  attachmentUrl?: string | null;
  approvedCount: number;
  status: string;
  approverNames?: string;
}

export interface StudentAttendanceItem {
  id: string;
  fullName: string;
  nickname?: string | null;
  displayName?: string;
  generationId?: string;
  generationName?: string;
  classId?: string;
  className?: string;
  currentStatus: AttendanceStatus;
  method?: AttendanceMethod;
  notes?: string | null;
  checkInTime?: string | null;
  absenceConfirmation?: AbsenceConfirmationItem | null;
  studentAbsenceRequest?: StudentAbsenceRequestItem | null;
}

interface ManualAttendanceSheetProps {
  sessionId: string | null;
  onEnsureSessionOpen?: () => Promise<string | null>;
  students: StudentAttendanceItem[];
  classes?: Array<{ id: string; name: string }>;
  onRefresh?: () => Promise<void>;
  isRefreshing?: boolean;
  onStudentStatusChange?: (studentId: string, newStatus: AttendanceStatus) => void;
}

const DESKTOP_STATUS_PILLS: Array<{
  key: AttendanceStatus;
  label: string;
  activeCls: string;
}> = [
  { key: AttendanceStatus.HADIR, label: 'Hadir', activeCls: 'bg-teal-600 text-white border-teal-600 shadow-2xs' },
  { key: AttendanceStatus.TERLAMBAT, label: 'Telat', activeCls: 'bg-amber-500 text-white border-amber-500 shadow-2xs' },
  { key: AttendanceStatus.IZIN, label: 'Izin', activeCls: 'bg-sky-600 text-white border-sky-600 shadow-2xs' },
  { key: AttendanceStatus.SAKIT, label: 'Sakit', activeCls: 'bg-indigo-600 text-white border-indigo-600 shadow-2xs' },
  { key: AttendanceStatus.ALPA, label: 'Alpa', activeCls: 'bg-rose-600 text-white border-rose-600 shadow-2xs' },
];

const PICKER_STATUS_OPTIONS: Array<{
  key: AttendanceStatus;
  title: string;
  desc: string;
  dot: string;
  activeCls: string;
}> = [
  {
    key: AttendanceStatus.HADIR,
    title: 'Hadir (Tepat Waktu)',
    desc: 'Tercatat hadir sesuai jadwal pengajian',
    dot: 'bg-teal-600',
    activeCls: 'bg-teal-50 text-teal-900 border-teal-300',
  },
  {
    key: AttendanceStatus.TERLAMBAT,
    title: 'Terlambat',
    desc: 'Hadir melewati batas waktu toleransi sesi',
    dot: 'bg-amber-500',
    activeCls: 'bg-amber-50 text-amber-900 border-amber-300',
  },
  {
    key: AttendanceStatus.IZIN,
    title: 'Izin',
    desc: 'Tidak hadir dengan izin / keperluan keluarga',
    dot: 'bg-sky-600',
    activeCls: 'bg-sky-50 text-sky-900 border-sky-300',
  },
  {
    key: AttendanceStatus.SAKIT,
    title: 'Sakit',
    desc: 'Tidak hadir karena kondisi kesehatan',
    dot: 'bg-indigo-600',
    activeCls: 'bg-indigo-50 text-indigo-900 border-indigo-300',
  },
  {
    key: AttendanceStatus.ALPA,
    title: 'Alpa / Belum Hadir',
    desc: 'Reset status menjadi belum tercatat hadir',
    dot: 'bg-rose-600',
    activeCls: 'bg-rose-50 text-rose-900 border-rose-300',
  },
];

function getMobileBadgeMeta(status: AttendanceStatus) {
  switch (status) {
    case AttendanceStatus.HADIR:
      return { text: 'Hadir ✓', cls: 'bg-teal-50 text-teal-800 border-teal-300' };
    case AttendanceStatus.TERLAMBAT:
      return { text: 'Telat', cls: 'bg-amber-50 text-amber-800 border-amber-300' };
    case AttendanceStatus.IZIN:
      return { text: 'Izin', cls: 'bg-sky-50 text-sky-800 border-sky-300' };
    case AttendanceStatus.SAKIT:
      return { text: 'Sakit', cls: 'bg-indigo-50 text-indigo-800 border-indigo-300' };
    default:
      return { text: 'Alpa', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
}

export default function ManualAttendanceSheet({
  sessionId,
  onEnsureSessionOpen,
  students: initialStudents,
  classes = [],
  onRefresh,
  isRefreshing = false,
  onStudentStatusChange,
}: ManualAttendanceSheetProps) {
  const [mounted, setMounted] = useState<boolean>(false);
  const [students, setStudents] = useState<StudentAttendanceItem[]>(initialStudents);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterClassId, setFilterClassId] = useState<string>('ALL');

  usePersistedSessionFilters<{
    searchQuery: string;
    filterStatus: string;
    filterClassId: string;
  }>({
    scopeKey: `presensi_manual:${sessionId || 'sheet'}`,
    currentState: { searchQuery, filterStatus, filterClassId },
    onRestore: (saved) => {
      if (typeof saved.searchQuery === 'string') setSearchQuery(saved.searchQuery);
      if (typeof saved.filterStatus === 'string') {
        if (isOneOf(saved.filterStatus, VALID_MANUAL_FILTER_STATUSES)) {
          setFilterStatus(saved.filterStatus);
        }
      }
      if (
        saved.filterClassId === 'ALL' ||
        isValidIdInList(saved.filterClassId, classes.map((c) => c.id))
      ) {
        setFilterClassId(saved.filterClassId);
      }
    },
  });
  const [isPending] = useTransition();
  const [savingStudentIds, setSavingStudentIds] = useState<Set<string>>(new Set());
  const [isMarkingAll, setIsMarkingAll] = useState<boolean>(false);
  const [pickerStudent, setPickerStudent] = useState<StudentAttendanceItem | null>(null);
  const [selectedReviewStudent, setSelectedReviewStudent] = useState<StudentAttendanceItem | null>(null);
  const [selectedAbsenceModal, setSelectedAbsenceModal] = useState<{
    studentName: string;
    request: StudentAbsenceRequestItem;
  } | null>(null);
  const [reviewDecisionPending, setReviewDecisionPending] = useState<boolean>(false);
  const [reviewNoteInput, setReviewNoteInput] = useState<string>('');
  const debounceTimersRef = useRef<Map<string, NodeJS.Timeout>>(new Map());
  const requestVersionRef = useRef<Map<string, number>>(new Map());
  const pickerPanelRef = useRef<HTMLDivElement>(null);
  const reviewModalRef = useRef<HTMLDivElement>(null);
  const absenceModalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(
    mounted && Boolean(pickerStudent || selectedReviewStudent || selectedAbsenceModal)
  );
  useFocusTrap(mounted && Boolean(pickerStudent), pickerPanelRef, () => {
    setPickerStudent(null);
  });
  useFocusTrap(mounted && Boolean(selectedReviewStudent), reviewModalRef, () => {
    if (!reviewDecisionPending) {
      setSelectedReviewStudent(null);
      setReviewNoteInput('');
    }
  });
  useFocusTrap(mounted && Boolean(selectedAbsenceModal), absenceModalRef, () => {
    setSelectedAbsenceModal(null);
  });

  const toast = useToast();
  const { open: openConfirm, ConfirmModalComponent } = useConfirm();

  const { isOnline, pendingCount, isSyncing, syncNow, refreshPendingCount } =
    useOfflineAttendanceSync({
      onSyncComplete: () => {
        onRefresh?.();
      },
    });

  // Sinkronkan state internal saat props santri dari parent diperbarui secara realtime
  useEffect(() => {
    setStudents(initialStudents);
  }, [initialStudents]);

  // Handler untuk memverifikasi surat izin digital dari orang tua
  const handleReviewAbsence = async (decision: 'APPROVE' | 'REJECT') => {
    if (!selectedReviewStudent?.absenceConfirmation) return;
    const confirmationId = selectedReviewStudent.absenceConfirmation.id;
    const studentId = selectedReviewStudent.id;
    const reasonType = selectedReviewStudent.absenceConfirmation.reasonType;

    setReviewDecisionPending(true);
    try {
      const res = await verifyAbsenceConfirmation({
        confirmationId,
        decision,
        reviewNotes: reviewNoteInput.trim() || undefined,
      });

      if (res.success) {
        const newStatus: AttendanceStatus =
          decision === 'APPROVE'
            ? reasonType === 'SAKIT'
              ? AttendanceStatus.SAKIT
              : AttendanceStatus.IZIN
            : AttendanceStatus.ALPA;

        setStudents((prev) =>
          prev.map((s) => {
            if (s.id === studentId) {
              return {
                ...s,
                currentStatus: newStatus,
                absenceConfirmation: s.absenceConfirmation
                  ? {
                      ...s.absenceConfirmation,
                      status: decision === 'APPROVE' ? 'CONFIRMED' : 'REJECTED',
                    }
                  : null,
              };
            }
            return s;
          })
        );

        onStudentStatusChange?.(studentId, newStatus);
        setSelectedReviewStudent(null);
        setReviewNoteInput('');
        onRefresh?.();
      }
    } catch (err) {
      console.error('Gagal memverifikasi izin:', err);
      toast.error('Gagal memproses verifikasi izin: ' + (err instanceof Error ? err.message : 'Terjadi kesalahan'));
    } finally {
      setReviewDecisionPending(false);
    }
  };

  // Cleanup timer debounce saat komponen unmount
  useEffect(() => {
    const timers = debounceTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // Update status santri dengan teknik debounce, in-flight lock, & request versioning (anti-spam klik berulang)
  const handleStatusChange = (studentId: string, newStatus: AttendanceStatus) => {
    // 0. Kunci jika santri sedang dalam proses simpan ke database (in-flight lock)
    if (savingStudentIds.has(studentId)) {
      return;
    }

    // 1. Abaikan jika santri saat ini sudah memiliki status yang sama (mencegah request berulang)
    const currentStudent = students.find((s) => s.id === studentId);
    if (currentStudent && currentStudent.currentStatus === newStatus) {
      return;
    }

    const previousStatus = currentStudent?.currentStatus || AttendanceStatus.ALPA;
    const previousMethod = currentStudent?.method;
    const previousCheckInTime = currentStudent?.checkInTime;

    // 2. Naikkan nomor versi request untuk santri ini agar respons usang diabaikan
    const nextVersion = (requestVersionRef.current.get(studentId) || 0) + 1;
    requestVersionRef.current.set(studentId, nextVersion);

    // 3. Update UI segera secara optimistik (0ms latency feedback untuk ustadz)
    const checkInTimeStr =
      newStatus === 'HADIR' || newStatus === 'TERLAMBAT'
        ? new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        : null;

    setStudents((prev) =>
      prev.map((s) => {
        if (s.id === studentId) {
          return {
            ...s,
            currentStatus: newStatus,
            method: AttendanceMethod.MANUAL_TEACHER,
            checkInTime: checkInTimeStr,
          };
        }
        return s;
      })
    );

    onStudentStatusChange?.(studentId, newStatus);

    // 4. Batalkan timer debounce sebelumnya untuk santri ini jika user mengklik lagi
    if (debounceTimersRef.current.has(studentId)) {
      clearTimeout(debounceTimersRef.current.get(studentId)!);
    }

    // 5. Pasang timer debounce 350ms: setelah jeda tenang, kunci tombol dan kirim ke server
    const timer = setTimeout(async () => {
      debounceTimersRef.current.delete(studentId);

      // Jika koneksi sedang offline
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!sessionId) {
          setStudents((prev) =>
            prev.map((s) =>
              s.id === studentId
                ? {
                    ...s,
                    currentStatus: previousStatus,
                    method: previousMethod,
                    checkInTime: previousCheckInTime,
                  }
                : s
            )
          );
          onStudentStatusChange?.(studentId, previousStatus);
          toast.error('Sesi belum dibuka. Harap buka sesi minimal sekali saat online.');
          return;
        }
        await enqueueOfflineAttendance({
          sessionId,
          studentId,
          status: newStatus,
        });
        await refreshPendingCount();
        toast.info('Mode Offline: Data absensi tersimpan aman di perangkat.');
        return;
      }

      // Kunci tombol santri ini selama proses simpan ke server berlangsung (in-flight lock)
      setSavingStudentIds((prev) => new Set(prev).add(studentId));

      try {
        const activeSessionId = sessionId || (await onEnsureSessionOpen?.()) || null;
        if (!activeSessionId) {
          throw new Error('Gagal membuka sesi presensi.');
        }

        await recordManualAttendance(activeSessionId, studentId, newStatus);

        // Hanya jalankan refresh jika versi transaksi masih yang terbaru
        if (requestVersionRef.current.get(studentId) === nextVersion) {
          onRefresh?.();
        }
      } catch (err) {
        console.error('Gagal mencatat absensi manual:', err);
        if (typeof navigator !== 'undefined' && !navigator.onLine && sessionId) {
          await enqueueOfflineAttendance({
            sessionId,
            studentId,
            status: newStatus,
          });
          await refreshPendingCount();
          toast.info('Koneksi terputus: Absensi disimpan ke antrean lokal perangkat.');
        } else {
          setStudents((prev) =>
            prev.map((s) =>
              s.id === studentId
                ? {
                    ...s,
                    currentStatus: previousStatus,
                    method: previousMethod,
                    checkInTime: previousCheckInTime,
                  }
                : s
            )
          );
          onStudentStatusChange?.(studentId, previousStatus);
          toast.error(
            'Gagal mencatat absensi: ' + (err instanceof Error ? err.message : 'Terjadi kesalahan')
          );
        }
      } finally {
        setSavingStudentIds((prev) => {
          const next = new Set(prev);
          next.delete(studentId);
          return next;
        });
      }
    }, 350);

    debounceTimersRef.current.set(studentId, timer);
  };

  // Tandai semua yang belum hadir menjadi HADIR dengan rollback otomatis bila gagal
  const handleMarkAllPresent = async () => {
    if (isMarkingAll || isPending) return;

    const unpresentIds = students
      .filter((s) => s.currentStatus === 'ALPA')
      .map((s) => s.id);

    if (unpresentIds.length === 0) {
      toast.warning('Semua santri sudah memiliki status presensi.');
      return;
    }

    openConfirm(
      {
        title: 'Tandai Semua Hadir?',
        description: `Tandai ${unpresentIds.length} santri yang tersisa sebagai HADIR?`,
        variant: 'info',
        confirmText: 'Ya, Tandai Hadir',
      },
      async () => {
        setIsMarkingAll(true);
        const previousSnapshot = students;

        const nowStr = new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        });
        setStudents((prev) =>
          prev.map((s) =>
            unpresentIds.includes(s.id)
              ? {
                  ...s,
                  currentStatus: AttendanceStatus.HADIR,
                  method: AttendanceMethod.MANUAL_TEACHER,
                  checkInTime: nowStr,
                }
              : s
          )
        );
        unpresentIds.forEach((id) => onStudentStatusChange?.(id, AttendanceStatus.HADIR));

        try {
          const activeSessionId = sessionId || (await onEnsureSessionOpen?.()) || null;
          if (!activeSessionId) {
            throw new Error('Sesi belum dapat dibuka.');
          }
          await markAllPresent(activeSessionId, unpresentIds);
          onRefresh?.();
        } catch (err) {
          console.error('Gagal menandai hadir massal:', err);
          setStudents(previousSnapshot);
          previousSnapshot
            .filter((s) => unpresentIds.includes(s.id))
            .forEach((s) => onStudentStatusChange?.(s.id, s.currentStatus));
          toast.error(
            'Gagal menandai hadir massal: ' +
              (err instanceof Error ? err.message : 'Terjadi kesalahan')
          );
        } finally {
          setIsMarkingAll(false);
        }
      }
    );
  };

  // Statistik Ringkas Kehadiran
  const pendingLeaveCount = students.filter((s) => s.absenceConfirmation?.status === 'PENDING').length;

  const stats = {
    total: students.length,
    hadirTepat: students.filter((s) => s.currentStatus === 'HADIR').length,
    terlambat: students.filter((s) => s.currentStatus === 'TERLAMBAT').length,
    hadirTotal: students.filter(
      (s) => s.currentStatus === 'HADIR' || s.currentStatus === 'TERLAMBAT'
    ).length,
    izin: students.filter((s) => s.currentStatus === 'IZIN').length,
    sakit: students.filter((s) => s.currentStatus === 'SAKIT').length,
    alpa: students.filter((s) => s.currentStatus === 'ALPA').length,
    pendingLeave: pendingLeaveCount,
  };

  const hadirPercentage =
    stats.total > 0 ? Math.round((stats.hadirTotal / stats.total) * 100) : 0;

  // Filter santri berdasarkan search, filter status, & filter kelas
  const filteredStudents = students.filter((s) => {
    const matchesSearch = matchesNameQuery(s, searchQuery);
    const matchesStatus =
      filterStatus === 'ALL' ||
      (filterStatus === 'PENDING_LEAVE' && s.absenceConfirmation?.status === 'PENDING') ||
      s.currentStatus === filterStatus;
    const matchesClass = filterClassId === 'ALL' || s.classId === filterClassId;
    return matchesSearch && matchesStatus && matchesClass;
  });

  return (
    <div className="bg-white/80 backdrop-blur-md rounded-3xl border border-slate-200/70 shadow-xs p-3.5 sm:p-6 space-y-3.5 sm:space-y-5">
      {/* Header & Ringkasan 1 Baris (Ringkas di Mobile) */}
      <div className="space-y-2.5 pb-2.5 border-b border-slate-100">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-lg font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center border border-teal-200/60 shrink-0">
                <UserCheck className="w-4 h-4 sm:w-5 sm:h-5 text-teal-600" />
              </div>
              <span className="truncate">Absen Manual</span>
              <span className="text-xs font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-full border border-teal-200 shrink-0">
                {hadirPercentage}%
              </span>
            </h3>
            <p className="text-xs text-slate-600 font-medium mt-1 truncate">
              {stats.hadirTepat} Hadir · {stats.terlambat} Telat · {stats.izin} Izin · {stats.sakit} Sakit · {stats.alpa} Belum
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(!isOnline || pendingCount > 0) && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-amber-50 border border-amber-200/90 text-amber-900">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    !isOnline ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
                  }`}
                />
                <span>
                  {!isOnline ? 'Offline' : 'Online'}
                  {pendingCount > 0 ? ` (${pendingCount})` : ''}
                </span>
                {isOnline && pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => syncNow()}
                    disabled={isSyncing}
                    className="ml-0.5 underline font-extrabold hover:text-amber-950 cursor-pointer flex items-center gap-1"
                  >
                    <CloudUpload className="w-3.5 h-3.5" />
                    <span>{isSyncing ? '...' : 'Sinkron'}</span>
                  </button>
                )}
              </div>
            )}

            {onRefresh && sessionId && (
              <button
                type="button"
                onClick={() => onRefresh()}
                disabled={isRefreshing}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                title="Segarkan data presensi"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-teal-600' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar Proporsional 5 Status */}
        {stats.total > 0 && (
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden flex border border-slate-200/60">
            <div className="bg-teal-500 h-full transition-all duration-300" style={{ width: `${(stats.hadirTepat / stats.total) * 100}%` }} />
            <div className="bg-amber-400 h-full transition-all duration-300" style={{ width: `${(stats.terlambat / stats.total) * 100}%` }} />
            <div className="bg-sky-400 h-full transition-all duration-300" style={{ width: `${(stats.izin / stats.total) * 100}%` }} />
            <div className="bg-indigo-400 h-full transition-all duration-300" style={{ width: `${(stats.sakit / stats.total) * 100}%` }} />
            <div className="bg-rose-400 h-full transition-all duration-300" style={{ width: `${(stats.alpa / stats.total) * 100}%` }} />
          </div>
        )}
      </div>

      {/* Banner Peringatan Surat Izin Baru dari Orang Tua */}
      {pendingLeaveCount > 0 && (
        <div className="p-3 rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/90 flex items-center justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 border border-amber-300">
              <FileText className="w-4 h-4 text-amber-700" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-950 truncate">
                {pendingLeaveCount} Surat Izin Menunggu Verifikasi
              </p>
              <p className="text-xs text-amber-800 truncate">
                Ketuk Tinjau untuk memeriksa keterangan orang tua
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFilterStatus('PENDING_LEAVE')}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs shrink-0 cursor-pointer active:scale-95 flex items-center gap-1"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Tinjau</span>
          </button>
        </div>
      )}

      {/* Toolbar Pencarian & Filter Ringkas (Semua langsung tertuju ke daftar peserta) */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama peserta..."
            className="flex-1 min-w-0 min-h-[42px] px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
          />
          <select
            aria-label="Filter status kehadiran"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="shrink-0 min-h-[42px] px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <option value="ALL">Semua ({stats.total})</option>
            <option value="ALPA">Belum ({stats.alpa})</option>
            <option value="HADIR">Hadir ({stats.hadirTepat})</option>
            <option value="TERLAMBAT">Telat ({stats.terlambat})</option>
            <option value="IZIN">Izin ({stats.izin})</option>
            <option value="SAKIT">Sakit ({stats.sakit})</option>
            {pendingLeaveCount > 0 && (
              <option value="PENDING_LEAVE">Surat Izin ({pendingLeaveCount})</option>
            )}
          </select>
        </div>

        {(classes.length > 1 || stats.alpa > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {classes.length > 1 ? (
              <select
                aria-label="Filter kelas"
                value={filterClassId}
                onChange={(e) => setFilterClassId(e.target.value)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                <option value="ALL">Semua Kelas ({students.length})</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} ({students.filter((s) => s.classId === cls.id).length})
                  </option>
                ))}
              </select>
            ) : (
              <span />
            )}

            {stats.alpa > 0 && (
              <button
                type="button"
                onClick={handleMarkAllPresent}
                disabled={isMarkingAll || isPending}
                className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <CheckCheck className="w-4 h-4" />
                <span>Tandai Semua Hadir ({stats.alpa})</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Daftar Santri: Name-First 1-Row di Mobile 375px + 5 Tombol Rapi di Desktop */}
      <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 overflow-hidden bg-white">
        {filteredStudents.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            Tidak ada santri yang cocok dengan kriteria pencarian atau filter.
          </div>
        ) : (
          filteredStudents.map((student) => {
            const isPendingSave = savingStudentIds.has(student.id);
            const isAlpa = student.currentStatus === AttendanceStatus.ALPA;
            const mobileMeta = getMobileBadgeMeta(student.currentStatus);
            const studentDisplayName = student.displayName || getBaseDisplayName(student);

            return (
              <div
                key={student.id}
                className="px-3.5 py-3 flex items-center justify-between gap-2.5 hover:bg-slate-50/70 transition-colors"
              >
                {/* Info Santri (Selalu Utama & Jelas Terbaca) */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 leading-tight truncate">
                      {studentDisplayName}
                    </span>
                    {isPendingSave && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded-md border border-teal-200">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Simpan...</span>
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span>{student.generationName || 'Santri'}</span>
                    {classes.length > 1 && student.className && (
                      <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold border border-slate-200/80 text-xs">
                        {student.className}
                      </span>
                    )}
                    {student.checkInTime && (
                      <span className="text-teal-700 font-medium">
                        • {student.checkInTime} WIB
                      </span>
                    )}
                    {student.absenceConfirmation && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedReviewStudent(student);
                          setReviewNoteInput('');
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg font-bold border text-xs cursor-pointer ${
                          student.absenceConfirmation.status === 'PENDING'
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : student.absenceConfirmation.status === 'CONFIRMED'
                            ? 'bg-teal-50 text-teal-700 border-teal-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        <FileText className="w-3 h-3" />
                        <span>
                          {student.absenceConfirmation.status === 'PENDING'
                            ? 'Surat Izin'
                            : student.absenceConfirmation.status === 'CONFIRMED'
                            ? 'Izin Disetujui'
                            : 'Izin Ditolak'}
                        </span>
                      </button>
                    )}
                    {student.studentAbsenceRequest && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedAbsenceModal({
                            studentName: studentDisplayName,
                            request: student.studentAbsenceRequest!,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold border border-indigo-200 text-xs hover:bg-indigo-100 cursor-pointer"
                      >
                        <FileText className="w-3 h-3 text-indigo-600" />
                        <span>
                          {student.studentAbsenceRequest.absenceType} Mandiri ({student.studentAbsenceRequest.approvedCount}/2)
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Kontrol Mobile (< sm): Maksimal 1-2 pill ringkas tanpa menutup layar */}
                <div className="flex sm:hidden items-center gap-1.5 shrink-0">
                  {isAlpa ? (
                    <>
                      <button
                        type="button"
                        disabled={isPendingSave}
                        onClick={() => handleStatusChange(student.id, AttendanceStatus.HADIR)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                      >
                        ✓ Hadir
                      </button>
                      <button
                        type="button"
                        disabled={isPendingSave}
                        aria-label={`Pilih status lain untuk ${studentDisplayName}`}
                        onClick={() => setPickerStudent(student)}
                        className="min-h-[40px] min-w-[40px] px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold flex items-center justify-center cursor-pointer"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isPendingSave}
                      onClick={() => setPickerStudent(student)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 disabled:opacity-50 ${mobileMeta.cls}`}
                    >
                      <span>{mobileMeta.text}</span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                    </button>
                  )}
                </div>

                {/* Kontrol Desktop (sm+): 5 Tombol Ringkas — Hanya Status Aktif Berwarna Penuh */}
                <div className="hidden sm:grid sm:grid-cols-5 sm:gap-1.5 sm:w-[340px] shrink-0">
                  {DESKTOP_STATUS_PILLS.map((pill) => {
                    const isAct = student.currentStatus === pill.key;
                    return (
                      <button
                        key={pill.key}
                        type="button"
                        onClick={() => handleStatusChange(student.id, pill.key)}
                        disabled={isAct || isPendingSave}
                        className={`min-h-[38px] px-2 py-1.5 rounded-xl text-xs transition-all border text-center flex items-center justify-center gap-1 ${
                          isAct
                            ? `${pill.activeCls} font-bold cursor-default`
                            : isPendingSave
                            ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed opacity-60 font-semibold'
                            : 'bg-slate-50/80 hover:bg-slate-100 text-slate-600 border-slate-200 font-semibold cursor-pointer active:scale-95'
                        }`}
                      >
                        {isAct && isPendingSave && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>{pill.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Sheet Status Picker untuk Mobile */}
      {mounted && pickerStudent && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Pilih Status Kehadiran ${pickerStudent.displayName || getBaseDisplayName(pickerStudent)}`}
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4 animate-fade-in"
          onClick={() => setPickerStudent(null)}
        >
          <div
            ref={pickerPanelRef}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-4 space-y-3 shadow-2xl animate-in slide-in-from-bottom-6 duration-200"
          >
            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">Pilih Status Kehadiran</p>
                <h4 className="text-base font-extrabold text-slate-900 truncate">
                  {pickerStudent.displayName || getBaseDisplayName(pickerStudent)}
                </h4>
                <p className="text-xs text-slate-500">
                  {pickerStudent.generationName || 'Santri'}
                  {pickerStudent.className ? ` · ${pickerStudent.className}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerStudent(null)}
                aria-label="Tutup pilihan status"
                className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-1.5">
              {PICKER_STATUS_OPTIONS.map((opt) => {
                const isCurrent = pickerStudent.currentStatus === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      const targetId = pickerStudent.id;
                      setPickerStudent(null);
                      handleStatusChange(targetId, opt.key);
                    }}
                    className={`w-full min-h-[48px] p-3 rounded-2xl border text-left flex items-center justify-between gap-3 cursor-pointer transition-all active:scale-[0.99] ${
                      isCurrent
                        ? `${opt.activeCls} font-bold`
                        : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${opt.dot}`} />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900">{opt.title}</p>
                        <p className="text-xs text-slate-500 truncate">{opt.desc}</p>
                      </div>
                    </div>
                    {isCurrent && <span className="text-xs font-extrabold shrink-0">Aktif</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Peninjauan Surat Izin Digital dari Orang Tua (Portal ke Body, Lapisan Paling Depan User) */}
      {mounted && selectedReviewStudent && selectedReviewStudent.absenceConfirmation && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Surat Izin Digital Santri"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            if (!reviewDecisionPending) {
              setSelectedReviewStudent(null);
              setReviewNoteInput('');
            }
          }}
        >
          <div
            ref={reviewModalRef}
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95"
          >
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center border border-amber-200">
                  <FileText className="w-4 h-4 text-amber-700" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-sm sm:text-base leading-tight">
                    Surat Izin Digital Santri
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Verifikasi permohonan ketidakhadiran dari wali santri
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedReviewStudent(null);
                  setReviewNoteInput('');
                }}
                disabled={reviewDecisionPending}
                className="w-8 h-8 rounded-full bg-slate-200/70 hover:bg-slate-300 text-slate-600 flex items-center justify-center text-sm font-bold transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Santri & Pemohon */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      Nama Santri Binaan
                    </span>
                    <div className="text-sm font-bold text-slate-900">
                      {selectedReviewStudent.displayName || getBaseDisplayName(selectedReviewStudent)}
                    </div>
                    <div className="text-xs text-slate-500">
                      {selectedReviewStudent.generationName || 'Santri'}
                      {selectedReviewStudent.className ? ` • ${selectedReviewStudent.className}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {selectedReviewStudent.absenceConfirmation.reasonType === 'SAKIT' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                        <HeartPulse className="w-3.5 h-3.5" />
                        <span>Keterangan Sakit</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                        <Info className="w-3.5 h-3.5" />
                        <span>Permohonan Izin</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-xs text-slate-600">
                  <span>Diajukan oleh: <strong className="text-slate-800">{selectedReviewStudent.absenceConfirmation.parentName || 'Orang Tua / Wali'}</strong></span>
                  <span className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                    selectedReviewStudent.absenceConfirmation.status === 'PENDING'
                      ? 'bg-amber-100 text-amber-800 border border-amber-300'
                      : selectedReviewStudent.absenceConfirmation.status === 'CONFIRMED'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : 'bg-rose-100 text-rose-800 border border-rose-300'
                  }`}>
                    {selectedReviewStudent.absenceConfirmation.status === 'PENDING' ? 'MENUNGGU VERIFIKASI' : selectedReviewStudent.absenceConfirmation.status === 'CONFIRMED' ? 'DISETUJUI' : 'DITOLAK'}
                  </span>
                </div>
              </div>

              {/* Alasan / Catatan Orang Tua */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Keterangan / Alasan dari Orang Tua:</label>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 leading-relaxed italic">
                  {selectedReviewStudent.absenceConfirmation.parentNotes || 'Tidak ada catatan tertulis.'}
                </div>
              </div>

              {/* Bukti Foto / Surat Dokter */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">Lampiran Dokumen / Bukti Foto:</label>
                {selectedReviewStudent.absenceConfirmation.attachmentUrl ? (
                  <div className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-900/5 p-2 space-y-2">
                    <div className="relative max-h-56 overflow-hidden rounded-xl bg-slate-100 flex items-center justify-center">
                      <img
                        src={selectedReviewStudent.absenceConfirmation.attachmentUrl}
                        alt="Bukti Surat Izin / Sakit"
                        className="max-h-56 w-full object-contain"
                      />
                    </div>
                    <div className="flex justify-end">
                      <a
                        href={selectedReviewStudent.absenceConfirmation.attachmentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 hover:underline"
                      >
                        <span>Buka Gambar Ukuran Penuh</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-600">
                    Tidak ada lampiran foto surat dokter atau surat izin.
                  </div>
                )}
              </div>

              {/* Catatan Verifikasi Pengajar jika masih PENDING */}
              {selectedReviewStudent.absenceConfirmation.status === 'PENDING' && (
                <div className="space-y-1.5 pt-1">
                  <label className="text-xs font-bold text-slate-700">Catatan Ustadz (Opsional):</label>
                  <input
                    type="text"
                    value={reviewNoteInput}
                    onChange={(e) => setReviewNoteInput(e.target.value)}
                    placeholder="Contoh: Disetujui, semoga lekas sembuh..."
                    className="w-full text-xs p-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                  />
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedReviewStudent(null);
                  setReviewNoteInput('');
                }}
                disabled={reviewDecisionPending}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/60 transition-colors cursor-pointer"
              >
                Tutup
              </button>

              {selectedReviewStudent.absenceConfirmation.status === 'PENDING' ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleReviewAbsence('REJECT')}
                    disabled={reviewDecisionPending}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-all cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {reviewDecisionPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                    <span>Tolak (Tandai Alpa)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleReviewAbsence('APPROVE')}
                    disabled={reviewDecisionPending}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white transition-all shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {reviewDecisionPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>Setujui Izin</span>
                  </button>
                </div>
              ) : (
                <div className="text-xs font-semibold text-slate-500">
                  Surat izin ini telah diproses.
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Detail Info Izin/Sakit Mandiri Santri & Dokumen Pendukung */}
      {mounted && selectedAbsenceModal && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Izin Mandiri Santri"
          onClick={() => setSelectedAbsenceModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div
            ref={absenceModalRef}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200/80 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-xs">
                  📝
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Izin Mandiri Santri
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {selectedAbsenceModal.studentName}
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-bold px-2 py-0.5 rounded-md border ${
                  selectedAbsenceModal.request.absenceType === 'SAKIT'
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
              >
                {selectedAbsenceModal.request.absenceType}
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 space-y-1">
                <p className="text-xs text-slate-500 font-bold uppercase tracking-wider">
                  Keterangan Alasan:
                </p>
                <p className="font-medium text-slate-800 italic">
                  &quot;{selectedAbsenceModal.request.notes}&quot;
                </p>
              </div>

              {selectedAbsenceModal.request.approverNames && (
                <div className="bg-emerald-50/70 p-3 rounded-2xl border border-emerald-100 space-y-1">
                  <p className="text-xs text-emerald-800 font-bold uppercase tracking-wider">
                    Dikonfirmasi Oleh:
                  </p>
                  <p className="font-semibold text-emerald-950">
                    {selectedAbsenceModal.request.approverNames}
                  </p>
                </div>
              )}

              {selectedAbsenceModal.request.attachmentUrl && (
                <div className="space-y-1.5">
                  <p className="text-xs text-slate-500 font-bold uppercase tracking-wider">
                    Foto Dokumen Pendukung:
                  </p>
                  <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-50">
                    <img
                      src={selectedAbsenceModal.request.attachmentUrl}
                      alt="Dokumen Bukti"
                      className="max-h-56 w-full object-contain"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setSelectedAbsenceModal(null)}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
              >
                Tutup Info
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {ConfirmModalComponent()}
    </div>
  );
}

