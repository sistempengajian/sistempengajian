'use client';

import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  QrCode,
  UserCheck,
  Camera,
  Award,
  Clock,
  MapPin,
  Users,
  School,
  ArrowLeftRight,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Check,
  Calendar,
  Lock,
  Loader2,
  BookOpen,
  ExternalLink,
} from 'lucide-react';
import { AttendanceStatus } from '@prisma/client';
import {
  getSessionAttendanceRecords,
  getOrOpenSession,
} from '@/app/(protected)/presensi/actions';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { acquireBodyClass, releaseBodyClass } from '@/lib/body-class-registry';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';
import { isOneOf } from '@/lib/filter-storage';
import { buildModulHrefFromPresensi } from '@/lib/modul-navigation-helpers';
import DynamicQrDisplay, { InitialQrPayload } from './DynamicQrDisplay';
import ManualAttendanceSheet, { StudentAttendanceItem } from './ManualAttendanceSheet';
import type {
  EvaluationExitGuardHandle,
  MaterialWithChecklists,
  SessionStudentEvaluationData,
  StudentProgressData,
} from './RealtimeEvaluationSheet';

const BatchCardScanner = dynamic(() => import('./BatchCardScanner'), {
  ssr: false,
  loading: () => (
    <div className="bg-white/90 rounded-2xl border border-slate-200/75 p-8 text-center text-xs text-slate-600 animate-pulse">
      Memuat pemindai kartu QR santri...
    </div>
  ),
});

const RealtimeEvaluationSheet = dynamic(() => import('./RealtimeEvaluationSheet'), {
  ssr: false,
  loading: () => (
    <div className="bg-white/90 rounded-2xl border border-slate-200/75 p-8 text-center text-xs text-slate-600 animate-pulse">
      Memuat lembar penilaian &amp; jurnal sesi...
    </div>
  ),
});

export interface ScheduleTeacherInfo {
  id: string;
  name: string;
  isPrimary: boolean;
  isSubstitute: boolean;
}

export interface AvailableScheduleItem {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  className?: string;
  venueName?: string;
  tierLevel?: string;
}

interface ClassroomCockpitProps {
  sessionId: string | null;
  scheduleId: string;
  scheduleTitle: string;
  scheduleTierLevel?: 'KELOMPOK' | 'DESA' | 'DAERAH';
  organizationName?: string;
  venueName?: string;
  scheduleDate?: string;
  startTime: string;
  endTime: string;
  students: StudentAttendanceItem[];
  classes?: Array<{ id: string; name: string }>;
  teacherInfo?: { name: string; isSubstitute: boolean };
  teachersList?: ScheduleTeacherInfo[];
  materials?: MaterialWithChecklists[];
  initialProgress?: StudentProgressData[];
  initialEvaluatedStudentIds?: string[];
  initialSessionEvaluations?: SessionStudentEvaluationData[];
  canCompleteDaerah?: boolean;
  canCompleteDesa?: boolean;
  availableSchedules?: AvailableScheduleItem[];
  isSessionActive?: boolean;
  isStandby?: boolean;
  isScheduleCompleted?: boolean;
  cutoffMinutes?: number;
  lateDeadlineTime?: string;
  closedAt?: string | null;
  initialQrPayload?: InitialQrPayload | null;
  initialTotalMaterials?: number;
  initialHasMore?: boolean;
  generations?: Array<{ id: string; name: string; code: string }>;
  initialTab?: CockpitTab;
  currentTeachingSummaryNotes?: string | null;
  plannedChecklistItemIds?: string[];
  previousSessionNotes?: {
    scheduleTitle: string;
    date: string;
    notes: string;
  } | null;
  sessionMonth?: number;
  sessionYear?: number;
  initialScopeCounts?: Record<string, number>;
  viewerRoleTheme?: 'teal' | 'sky' | 'purple';
  showBackToTerritory?: boolean;
}

type CockpitTab = 'DYNAMIC_QR' | 'MANUAL_SHEET' | 'BATCH_SCAN' | 'EVALUATION';

const COCKPIT_ROLE_ACCENTS = {
  purple: {
    badge: 'bg-purple-50 text-purple-800 border-purple-200',
    icon: 'text-purple-600',
    activeTab: 'bg-white text-purple-800 font-bold shadow-xs border border-purple-200',
    switchBtn: 'bg-purple-50 hover:bg-purple-100 text-purple-800 border-purple-200/80',
  },
  sky: {
    badge: 'bg-blue-50 text-blue-800 border-blue-200',
    icon: 'text-blue-600',
    activeTab: 'bg-white text-blue-800 font-bold shadow-xs border border-blue-200',
    switchBtn: 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-200/80',
  },
  teal: {
    badge: 'bg-teal-50 text-teal-800 border-teal-200',
    icon: 'text-teal-600',
    activeTab: 'bg-white text-teal-800 font-bold shadow-xs border border-teal-100',
    switchBtn: 'bg-teal-50 hover:bg-teal-100 text-teal-800 border-teal-200/80',
  },
} as const;

export default function ClassroomCockpit({
  sessionId: initialSessionId,
  scheduleId,
  scheduleTitle,
  scheduleTierLevel,
  organizationName,
  venueName,
  scheduleDate,
  startTime,
  endTime,
  students: initialStudents,
  classes = [],
  teacherInfo,
  teachersList = [],
  materials = [],
  initialProgress = [],
  initialEvaluatedStudentIds = [],
  initialSessionEvaluations = [],
  canCompleteDaerah = false,
  canCompleteDesa = false,
  availableSchedules = [],
  isSessionActive = false,
  isStandby: initialStandby = false,
  isScheduleCompleted = false,
  cutoffMinutes = 15,
  lateDeadlineTime,
  closedAt,
  initialQrPayload,
  initialTotalMaterials,
  initialHasMore,
  generations = [],
  initialTab,
  currentTeachingSummaryNotes,
  plannedChecklistItemIds = [],
  previousSessionNotes,
  sessionMonth,
  sessionYear,
  initialScopeCounts,
  viewerRoleTheme = 'teal',
  showBackToTerritory = false,
}: ClassroomCockpitProps) {
  const router = useRouter();
  const [mounted, setMounted] = useState<boolean>(false);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(initialSessionId);
  const [standbyMode, setStandbyMode] = useState<boolean>(initialStandby);
  const [sessionCutoff, setSessionCutoff] = useState<number>(cutoffMinutes);
  const [switchingScheduleId, setSwitchingScheduleId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<CockpitTab>(initialTab || 'DYNAMIC_QR');
  const [lastPresensiTab, setLastPresensiTab] = useState<
    'DYNAMIC_QR' | 'MANUAL_SHEET' | 'BATCH_SCAN'
  >(initialTab && initialTab !== 'EVALUATION' ? initialTab : 'DYNAMIC_QR');

  usePersistedSessionFilters<{ activeTab: CockpitTab }>({
    scopeKey: `presensi_cockpit:${scheduleId}`,
    currentState: { activeTab },
    onRestore: (saved) => {
      if (initialTab) return;
      if (
        isOneOf(saved.activeTab, [
          'DYNAMIC_QR',
          'MANUAL_SHEET',
          'BATCH_SCAN',
          'EVALUATION',
        ] as const)
      ) {
        setActiveTab(saved.activeTab);
        if (saved.activeTab !== 'EVALUATION') {
          setLastPresensiTab(saved.activeTab);
        }
      }
    },
  });
  const [attendanceList, setAttendanceList] = useState<StudentAttendanceItem[]>(initialStudents);
  const [sessionActive, setSessionActive] = useState<boolean>(isSessionActive);
  const [isQrStarted, setIsQrStarted] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isScheduleDropdownOpen, setIsScheduleDropdownOpen] = useState<boolean>(false);
  const [isSessionDetailOpen, setIsSessionDetailOpen] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const evalExitGuardRef = useRef<EvaluationExitGuardHandle | null>(null);

  const tierLabel =
    scheduleTierLevel === 'DAERAH'
      ? 'Daerah'
      : scheduleTierLevel === 'DESA'
      ? 'Desa'
      : 'Kelompok';
  const primaryTeacherDisplay = useMemo(() => {
    const subst = teachersList.find((t) => t.isSubstitute);
    if (subst) return `${subst.name} (Badal)`;
    const primary = teachersList.find((t) => t.isPrimary) || teachersList[0];
    if (primary) return primary.name;
    return teacherInfo?.name
      ? `${teacherInfo.name}${teacherInfo.isSubstitute ? ' (Badal)' : ''}`
      : null;
  }, [teachersList, teacherInfo]);
  const isEvaluationPhase = activeTab === 'EVALUATION';

  const accent = COCKPIT_ROLE_ACCENTS[viewerRoleTheme];

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
      if (initialTab !== 'EVALUATION') {
        setLastPresensiTab(initialTab);
      }
    }
  }, [initialTab]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(mounted && isScheduleDropdownOpen);
  useFocusTrap(mounted && isScheduleDropdownOpen, dropdownRef, () => {
    setIsScheduleDropdownOpen(false);
  });

  // Sembunyikan BottomNav & banner PWA saat guru aktif di tab Jurnal Nilai (tanpa mengunci scroll body)
  useEffect(() => {
    if (!mounted || !isEvaluationPhase) return;
    acquireBodyClass('jurnal-mode');
    return () => {
      releaseBodyClass('jurnal-mode');
    };
  }, [mounted, isEvaluationPhase]);

  // Sinkronkan daftar santri & session saat props berubah
  useEffect(() => {
    setAttendanceList(initialStudents);
  }, [initialStudents]);

  useEffect(() => {
    setCurrentSessionId(initialSessionId);
  }, [initialSessionId]);

  useEffect(() => {
    setStandbyMode(initialStandby);
  }, [initialStandby]);

  useEffect(() => {
    setSessionCutoff(cutoffMinutes);
  }, [cutoffMinutes]);

  useEffect(() => {
    setSessionActive(isSessionActive);
  }, [isSessionActive]);

  useEffect(() => {
    setIsQrStarted(false);
  }, [currentSessionId]);

  const ensureSessionOpen = useCallback(
    async (requestedCutoff?: number): Promise<string | null> => {
      if (currentSessionId) return currentSessionId;
      const res = await getOrOpenSession(scheduleId, requestedCutoff ?? sessionCutoff);
      if (res.success && res.sessionId) {
        setCurrentSessionId(res.sessionId);
        setSessionActive(res.isActive);
        setStandbyMode(false);
        if (typeof res.cutoffMinutes === 'number') {
          setSessionCutoff(res.cutoffMinutes);
        }
        return res.sessionId;
      }
      return null;
    },
    [currentSessionId, scheduleId, sessionCutoff]
  );

  const performSelectSchedule = (targetScheduleId: string) => {
    setSwitchingScheduleId(targetScheduleId);
    setIsScheduleDropdownOpen(false);
    router.push(`/presensi?scheduleId=${targetScheduleId}`);
    router.refresh();
  };

  const handleSelectSchedule = (targetScheduleId: string) => {
    if (targetScheduleId === scheduleId) {
      setIsScheduleDropdownOpen(false);
      return;
    }
    if (isEvaluationPhase && evalExitGuardRef.current) {
      setIsScheduleDropdownOpen(false);
      if (evalExitGuardRef.current.requestExit(() => performSelectSchedule(targetScheduleId))) {
        return;
      }
    }
    performSelectSchedule(targetScheduleId);
  };

  // Fungsi sinkronisasi absensi terkini dari database
  const refreshAttendance = useCallback(async () => {
    if (!currentSessionId) return;
    try {
      setIsRefreshing(true);
      const res = await getSessionAttendanceRecords(currentSessionId);
      if (res.success && res.records) {
        setAttendanceList((prev) =>
          prev.map((student) => {
            const matched = res.records.find((r) => r.studentId === student.id);
            if (matched) {
              return {
                ...student,
                currentStatus: matched.status,
                method: matched.method,
                checkInTime: matched.checkInTime,
                absenceConfirmation: matched.absenceConfirmation as any,
              };
            }
            return student;
          })
        );
      }
    } catch (err) {
      console.error('Gagal menyinkronkan data presensi:', err);
    } finally {
      setIsRefreshing(false);
    }
  }, [currentSessionId]);

  const performTabChange = (tab: CockpitTab) => {
    setActiveTab(tab);
    if (tab !== 'EVALUATION') {
      setLastPresensiTab(tab);
    }
    if (tab === 'MANUAL_SHEET' && currentSessionId) {
      refreshAttendance();
    }
  };

  // Request realtime aktif saat tab Absensi Manual diklik & sesi sudah ada
  const handleTabChange = (tab: CockpitTab) => {
    if (isEvaluationPhase && tab !== 'EVALUATION' && evalExitGuardRef.current) {
      if (evalExitGuardRef.current.requestExit(() => performTabChange(tab))) {
        return;
      }
    }
    performTabChange(tab);
  };

  // Handler optimistik saat status santri diubah manual
  const handleStudentStatusChange = (studentId: string, newStatus: AttendanceStatus) => {
    setAttendanceList((prev) =>
      prev.map((s) => {
        if (s.id === studentId) {
          return {
            ...s,
            currentStatus: newStatus,
            checkInTime:
              newStatus === 'HADIR' || newStatus === 'TERLAMBAT'
                ? new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
                : null,
          };
        }
        return s;
      })
    );
  };

  // Daftar santri yang HANYA berstatus HADIR atau TERLAMBAT untuk Jurnal Penilaian
  const presentStudents = useMemo(() => {
    return attendanceList.filter(
      (s) => s.currentStatus === 'HADIR' || s.currentStatus === 'TERLAMBAT'
    );
  }, [attendanceList]);

  // Hitung jumlah santri yang memiliki permohonan surat izin pending
  const pendingLeaveCount = useMemo(() => {
    return attendanceList.filter((s) => s.absenceConfirmation?.status === 'PENDING').length;
  }, [attendanceList]);

  const hadirCount = presentStudents.length;
  const totalCount = attendanceList.length;

  const modulHref = useMemo(
    () =>
      buildModulHrefFromPresensi({
        scheduleId,
        activeTab,
        viewerRoleTheme,
      }),
    [scheduleId, activeTab, viewerRoleTheme]
  );

  return (
    <div className="space-y-4 sm:space-y-5 animate-fade-in">
      {/* Bar Navigasi Breadcrumb ke Monitor Wilayah untuk Admin Master / PJ */}
      {showBackToTerritory && (
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-2 text-xs pr-14 sm:pr-16 xl:pr-0 min-w-0"
        >
          <Link
            href="/presensi?role=manage"
            prefetch={true}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold text-slate-700 hover:text-slate-900 bg-white/90 backdrop-blur-md hover:bg-white border border-white/90 transition-all active:scale-95 shadow-[0_6px_16px_-6px_rgba(15,23,42,0.10)] shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Kendali Wilayah</span>
          </Link>
          <ChevronRight
            className="w-3.5 h-3.5 shrink-0 text-slate-400"
            aria-hidden="true"
          />
          <span className="text-slate-800 font-semibold truncate">
            {scheduleTitle}
          </span>
        </nav>
      )}

      {/* 1. Header Action-First Ruang Kelas Pengajian */}
      <div className="bg-white/90 backdrop-blur-md p-4 sm:p-5 rounded-3xl border border-slate-200/75 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)] space-y-3.5">
        {/* Baris 1: Status Sesi + Tingkat/Organisasi + Tombol Ganti Sesi */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            {standbyMode && !isScheduleCompleted ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                <Clock className="w-3 h-3 text-amber-600" />
                <span>Sesi Belum Dibuka</span>
              </span>
            ) : sessionActive ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Presensi Aktif</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
                <Lock className="w-3 h-3 text-slate-400" />
                <span>Sesi Selesai</span>
              </span>
            )}

            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100/90 text-slate-600 border border-slate-200/60">
              {tierLabel}
              {organizationName ? ` ${organizationName}` : ''}
            </span>
          </div>

          {availableSchedules && availableSchedules.length > 1 && (
            <button
              type="button"
              onClick={() => setIsScheduleDropdownOpen(true)}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer shrink-0 ${accent.switchBtn}`}
            >
              <ArrowLeftRight className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`} />
              <span>Ganti Sesi ({availableSchedules.length})</span>
            </button>
          )}
        </div>

        {/* Baris 2: Judul Sesi Penuh & Info Waktu/Lokasi Ringkas */}
        <div className="space-y-1.5">
          <h2 className="text-base sm:text-xl font-extrabold text-slate-900 tracking-tight leading-snug">
            {scheduleTitle}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-600 font-medium">
            <span className="inline-flex items-center gap-1.5">
              <Clock className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`} />
              <span>
                {startTime} – {endTime} WIB
              </span>
              {!isScheduleCompleted && lateDeadlineTime && (
                <span className="text-slate-500">· Telat &gt; {lateDeadlineTime}</span>
              )}
            </span>
            {venueName && (
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <MapPin className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`} />
                <span className="truncate max-w-[240px] sm:max-w-xs">{venueName}</span>
              </span>
            )}
          </div>
        </div>

        {/* Baris 3: Ringkasan Kehadiran, Akses Modul Ajar & Toggle Detail Sesi */}
        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-50 border border-slate-200/80 text-xs font-bold text-slate-700">
              <Users className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`} aria-hidden="true" />
              <span>
                {hadirCount}/{totalCount}{' '}
                <span className="hidden sm:inline">Santri </span>Hadir
              </span>
            </span>

            {pendingLeaveCount > 0 && (
              <button
                type="button"
                onClick={() => handleTabChange('MANUAL_SHEET')}
                className="min-h-[38px] px-2.5 py-1 rounded-xl text-xs font-extrabold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-colors cursor-pointer"
              >
                {pendingLeaveCount} Izin Tertunda
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <Link
              href={modulHref}
              title={
                plannedChecklistItemIds.length > 0
                  ? `Buka Modul Ajar (${plannedChecklistItemIds.length} capaian prioritas)`
                  : 'Buka Modul Ajar capaian prioritas sesi ini'
              }
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-bold transition-all active:scale-95 shrink-0 ${accent.switchBtn}`}
            >
              <BookOpen className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`} aria-hidden="true" />
              <span>Modul Ajar</span>
            </Link>

            <button
              type="button"
              aria-expanded={isSessionDetailOpen}
              onClick={() => setIsSessionDetailOpen((prev) => !prev)}
              className="min-h-[38px] inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200/90 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              <span>
                Detail<span className="hidden sm:inline"> Sesi</span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-150 ${
                  isSessionDetailOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>
        </div>

        {/* Laci Detail Sesi Sekunder (Collapsible) */}
        {isSessionDetailOpen && (
          <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50/90 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs animate-fade-in">
            {scheduleDate && (
              <div className="space-y-0.5">
                <span className="text-slate-500 font-semibold block">Tanggal Pelaksanaan</span>
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
                  <Calendar className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`} />
                  <span>{scheduleDate}</span>
                </span>
              </div>
            )}

            {classes.length > 0 && (
              <div className="space-y-0.5">
                <span className="text-slate-500 font-semibold block">Kelas / Sasaran</span>
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
                  <School className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`} />
                  <span>{classes.map((c) => c.name).join(', ')}</span>
                </span>
              </div>
            )}

            <div className="space-y-1 sm:col-span-2">
              <span className="text-slate-500 font-semibold block">Tim Pengajar</span>
              <div className="flex flex-wrap gap-1.5">
                {teachersList && teachersList.length > 0 ? (
                  teachersList.map((t) => (
                    <span
                      key={t.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border font-semibold ${
                        t.isSubstitute
                          ? 'bg-amber-50 text-amber-900 border-amber-200'
                          : 'bg-white text-slate-700 border-slate-200/80'
                      }`}
                    >
                      <UserCheck
                        className={`w-3.5 h-3.5 shrink-0 ${
                          t.isSubstitute ? 'text-amber-600' : accent.icon
                        }`}
                      />
                      <span>
                        {t.name}{' '}
                        <span className="text-slate-500 font-medium">
                          ({t.isSubstitute ? 'Badal' : t.isPrimary ? 'Utama' : 'Pendamping'})
                        </span>
                      </span>
                    </span>
                  ))
                ) : primaryTeacherDisplay ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border bg-white text-slate-700 border-slate-200/80 font-semibold">
                    <UserCheck className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`} />
                    <span>{primaryTeacherDisplay}</span>
                  </span>
                ) : (
                  <span className="text-slate-500 italic">Belum ada pengajar ditugaskan</span>
                )}
              </div>
            </div>

            {materials && materials.length > 0 && (
              <div className="space-y-1 sm:col-span-2">
                <span className="text-slate-500 font-semibold block">
                  Materi Kajian ({materials.length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {materials.slice(0, 4).map((m) => (
                    <span
                      key={m.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white border border-slate-200/80 text-slate-700 font-semibold"
                    >
                      <BookOpen className={`w-3 h-3 shrink-0 ${accent.icon}`} />
                      <span>{m.title}</span>
                    </span>
                  ))}
                  {materials.length > 4 && (
                    <span className="px-2.5 py-1 rounded-xl bg-slate-200/70 text-slate-700 font-bold">
                      +{materials.length - 4} lainnya
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="sm:col-span-2 pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-slate-500 font-medium">
                Batas toleransi terlambat: <strong className="text-slate-700">{cutoffMinutes} menit</strong>
              </span>
              <Link
                href={`/jadwal/${scheduleId}`}
                className="inline-flex items-center gap-1 font-bold text-teal-700 hover:text-teal-900 transition-colors"
              >
                <span>Buka Rincian di Jadwal</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        )}

        {/* Baris 4: Switcher 2 Fase Utama (Presensi Kelas vs Jurnal Nilai) */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100/90 rounded-2xl border border-slate-200/70">
          <button
            type="button"
            onClick={() => handleTabChange(lastPresensiTab)}
            className={`min-h-[42px] px-3 py-2 rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-2 ${
              !isEvaluationPhase ? accent.activeTab : 'font-semibold text-slate-600 hover:text-slate-900'
            }`}
          >
            <QrCode className={`w-4 h-4 shrink-0 ${!isEvaluationPhase ? accent.icon : 'text-slate-400'}`} />
            <span>Presensi Kelas</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('EVALUATION')}
            className={`min-h-[42px] px-3 py-2 rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-2 ${
              isEvaluationPhase ? accent.activeTab : 'font-semibold text-slate-600 hover:text-slate-900'
            }`}
          >
            <Award className={`w-4 h-4 shrink-0 ${isEvaluationPhase ? accent.icon : 'text-slate-400'}`} />
            <span>Jurnal Nilai</span>
            {hadirCount > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                  isEvaluationPhase ? accent.badge : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                {hadirCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* 2. Fase Kerja Aktif */}
      {!isEvaluationPhase ? (
        <div className="space-y-4">
          {/* Pilihan Metode Presensi (QR Dinamis / Manual / Scan Kartu) */}
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-white/90 rounded-2xl border border-slate-200/80 shadow-2xs">
            <button
              type="button"
              onClick={() => handleTabChange('DYNAMIC_QR')}
              className={`min-h-[40px] px-2 py-2 rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'DYNAMIC_QR'
                  ? accent.activeTab
                  : 'font-semibold text-slate-600 hover:text-slate-900'
              }`}
            >
              <QrCode className={`w-3.5 h-3.5 shrink-0 ${activeTab === 'DYNAMIC_QR' ? accent.icon : 'text-slate-400'}`} />
              <span className="truncate">QR Dinamis</span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('MANUAL_SHEET')}
              className={`min-h-[40px] px-2 py-2 rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'MANUAL_SHEET'
                  ? accent.activeTab
                  : 'font-semibold text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className={`w-3.5 h-3.5 shrink-0 ${activeTab === 'MANUAL_SHEET' ? accent.icon : 'text-slate-400'}`} />
              <span className="truncate">Manual</span>
              {pendingLeaveCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-xs font-extrabold bg-amber-500 text-white shrink-0">
                  {pendingLeaveCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('BATCH_SCAN')}
              className={`min-h-[40px] px-2 py-2 rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'BATCH_SCAN'
                  ? accent.activeTab
                  : 'font-semibold text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className={`w-3.5 h-3.5 shrink-0 ${activeTab === 'BATCH_SCAN' ? accent.icon : 'text-slate-400'}`} />
              <span className="truncate">Scan Kartu</span>
            </button>
          </div>

          {activeTab === 'DYNAMIC_QR' && (
            <DynamicQrDisplay
              sessionId={currentSessionId}
              scheduleId={scheduleId}
              scheduleTitle={scheduleTitle}
              venueName={venueName}
              isActive={sessionActive}
              isStandby={standbyMode}
              isScheduleCompleted={isScheduleCompleted}
              cutoffMinutes={sessionCutoff}
              closedAt={closedAt}
              initialQrPayload={initialQrPayload}
              isStarted={isQrStarted}
              onEnsureSessionOpen={ensureSessionOpen}
              onGoToManual={() => handleTabChange('MANUAL_SHEET')}
              onStart={() => setIsQrStarted(true)}
              onPause={() => setIsQrStarted(false)}
              onSessionClosed={() => setSessionActive(false)}
              onSessionReopened={() => setSessionActive(true)}
            />
          )}

          {activeTab === 'MANUAL_SHEET' && (
            <ManualAttendanceSheet
              sessionId={currentSessionId}
              onEnsureSessionOpen={() => ensureSessionOpen()}
              students={attendanceList}
              classes={classes}
              onRefresh={refreshAttendance}
              isRefreshing={isRefreshing}
              onStudentStatusChange={handleStudentStatusChange}
            />
          )}

          {activeTab === 'BATCH_SCAN' && (
            <BatchCardScanner
              sessionId={currentSessionId}
              onEnsureSessionOpen={() => ensureSessionOpen()}
              onScanSuccess={refreshAttendance}
            />
          )}

          {/* CTA Transisi ke Fase 2 (Jurnal Nilai) */}
          <div className="bg-white/90 rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900">
                Selesai mencatat presensi kelas?
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {hadirCount > 0
                  ? `${hadirCount} santri siap dinilai capaian dan keaktifannya di Jurnal Nilai.`
                  : 'Catat minimal 1 santri hadir terlebih dahulu untuk mengisi Jurnal Nilai.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleTabChange('EVALUATION')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all active:scale-95 cursor-pointer inline-flex items-center justify-center gap-2 shrink-0"
            >
              <Award className="w-4 h-4 text-teal-400" />
              <span>Buka Jurnal Nilai ({hadirCount})</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className={`px-3.5 py-2 rounded-2xl border flex items-center justify-between gap-2 flex-wrap ${accent.badge}`}>
            <span className="text-xs font-bold">
              Jurnal Nilai ({hadirCount} Santri Hadir)
            </span>
            <button
              type="button"
              onClick={() => handleTabChange(lastPresensiTab)}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-bold cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Presensi</span>
            </button>
          </div>

          <RealtimeEvaluationSheet
            scheduleId={scheduleId}
            scheduleTierLevel={scheduleTierLevel}
            organizationName={organizationName}
            students={presentStudents.map((s) => ({
              id: s.id,
              fullName: s.fullName,
              nickname: s.nickname,
              displayName: s.displayName,
              generationId: s.generationId,
              generationName: s.generationName,
              classId: s.classId,
              className: s.className,
              checkInTime: s.checkInTime,
              method: s.method,
            }))}
            materials={materials}
            initialProgress={initialProgress}
            initialEvaluatedStudentIds={initialEvaluatedStudentIds}
            initialSessionEvaluations={initialSessionEvaluations}
            canCompleteDaerah={canCompleteDaerah}
            canCompleteDesa={canCompleteDesa}
            initialTotalMaterials={initialTotalMaterials}
            initialHasMore={initialHasMore}
            generations={generations}
            currentTeachingSummaryNotes={currentTeachingSummaryNotes}
            plannedChecklistItemIds={plannedChecklistItemIds}
            previousSessionNotes={previousSessionNotes}
            sessionMonth={sessionMonth}
            sessionYear={sessionYear}
            initialScopeCounts={initialScopeCounts as any}
            onGoToAttendance={() => handleTabChange('MANUAL_SHEET')}
            onExitToPresensi={() => performTabChange(lastPresensiTab)}
            exitGuardRef={evalExitGuardRef}
          />
        </div>
      )}

      {/* Modal Ganti Sesi */}
      {mounted && isScheduleDropdownOpen && availableSchedules && availableSchedules.length > 1 && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pilih Sesi Pengajian Hari Ini"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          onClick={() => setIsScheduleDropdownOpen(false)}
        >
          <div
            ref={dropdownRef}
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 sm:zoom-in-95 max-h-[85vh] flex flex-col"
          >
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center border shadow-2xs shrink-0 ${accent.badge}`}>
                  <ArrowLeftRight className={`w-5 h-5 ${accent.icon}`} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-slate-900 text-sm sm:text-base leading-tight">
                    Pilih Sesi Pengajian Hari Ini
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tersedia {availableSchedules.length} sesi pengajian untuk Anda
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsScheduleDropdownOpen(false)}
                aria-label="Tutup daftar sesi"
                className="w-9 h-9 rounded-full bg-slate-200/70 hover:bg-slate-300 text-slate-600 flex items-center justify-center text-sm font-bold transition-colors cursor-pointer shrink-0 ml-2"
              >
                ✕
              </button>
            </div>

            <div className="p-3 sm:p-4 space-y-2.5 overflow-y-auto max-h-[60vh]">
              {availableSchedules.map((s) => {
                const isCurrent = s.id === scheduleId;
                const isSwitching = switchingScheduleId === s.id;

                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={isSwitching}
                    onClick={() => handleSelectSchedule(s.id)}
                    className={`w-full text-left p-3.5 rounded-2xl text-xs transition-all flex items-start gap-3 cursor-pointer border ${
                      isCurrent
                        ? 'bg-teal-50/80 border-teal-300 shadow-2xs ring-2 ring-teal-500/20'
                        : 'bg-white hover:bg-slate-50 border-slate-200/80 hover:border-slate-300 shadow-2xs active:scale-98'
                    }`}
                  >
                    <div className="mt-0.5 shrink-0">
                      {isSwitching ? (
                        <Loader2 className="w-4 h-4 text-teal-600 animate-spin" />
                      ) : isCurrent ? (
                        <div className="w-5 h-5 rounded-full bg-teal-600 text-white flex items-center justify-center shadow-2xs">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                      ) : (
                        <div className="w-5 h-5 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
                          <Clock className="w-3 h-3" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className={`font-bold text-xs sm:text-sm truncate ${isCurrent ? 'text-teal-950' : 'text-slate-900'}`}>
                          {s.title}
                        </span>
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded-full text-xs font-extrabold bg-teal-600 text-white shadow-2xs shrink-0">
                            Sesi Aktif
                          </span>
                        )}
                        {isSwitching && (
                          <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 animate-pulse shrink-0">
                            Beralih...
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-700 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>{s.startTime} - {s.endTime} WIB</span>
                        </span>
                        {s.className && (
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold border border-slate-200 text-xs">
                            {s.className}
                          </span>
                        )}
                        {s.venueName && (
                          <span className="flex items-center gap-1 text-slate-500">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            <span className="truncate">{s.venueName}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="p-3 sm:p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs text-slate-500">
              <span>Ketuk sesi untuk beralih ruang kelas</span>
              <button
                type="button"
                onClick={() => setIsScheduleDropdownOpen(false)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-200/70 hover:bg-slate-300 text-slate-700 font-semibold transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

