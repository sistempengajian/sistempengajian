'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Camera,
  QrCode,
  CheckCircle2,
  AlertCircle,
  Download,
  Sparkles,
  Clock,
  MapPin,
  RefreshCw,
  Calendar,
  UserCheck,
  BookOpen,
  School,
  FileText,
  ChevronRight,
  ChevronDown,
  Lock,
  Info,
  HeartPulse,
  XCircle,
} from 'lucide-react';
import { submitStudentQrScan } from '@/app/(protected)/presensi/actions';
import type { StudentSessionDetailItem } from '@/app/(protected)/presensi/lib/presensi-queries';
import { useToast } from '@/components/ui/Toast';
import { useQrCameraScanner } from '@/hooks/useQrCameraScanner';
import { downloadStudentCardPng } from '@/lib/student-card-canvas';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import {
  trackQrScanClientOutcome,
  triggerMicroCsatPrompt,
} from '@/lib/telemetry-client';
import { FormalNameWithNickname } from '@/components/ui/FormalNameWithNickname';

interface StudentQrScannerProps {
  studentId: string;
  studentName: string;
  studentNickname?: string | null;
  generationName?: string;
  organizationName?: string;
  activeSchedule?: StudentSessionDetailItem | null;
  todaySchedules?: StudentSessionDetailItem[];
  isAlreadyPresent?: boolean;
  checkInTime?: string | null;
  initialTab?: SantriTab;
}

type SantriTab = 'SCAN_SESSION' | 'MY_QR_CARD';

const TIER_LABEL_MAP: Record<string, string> = {
  DAERAH: 'Daerah',
  DESA: 'Desa',
  KELOMPOK: 'Kelompok',
};

const SCHEDULE_TYPE_LABEL_MAP: Record<string, string> = {
  REGULAR_ROUTINE: 'Rutin',
  PRIVATE_REMEDIAL: 'Private / Remedial',
  EVENT_AKBAR: 'Event Akbar',
};

export default function StudentQrScanner({
  studentId,
  studentName,
  studentNickname,
  generationName = 'Santri',
  organizationName = 'Kelompok Binaan',
  activeSchedule,
  todaySchedules = [],
  isAlreadyPresent: initialPresent = false,
  checkInTime: initialCheckIn = null,
  initialTab = 'SCAN_SESSION',
}: StudentQrScannerProps) {
  const router = useRouter();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<SantriTab>(initialTab);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successData, setSuccessData] = useState<{
    message: string;
    checkInTime: string;
    pointsEarned: number;
    status?: string;
  } | null>(null);

  const [studentStatus, setStudentStatus] = useState<
    StudentSessionDetailItem['attendanceStatus']
  >(
    activeSchedule?.attendanceStatus ||
      (initialPresent ? 'HADIR' : 'NOT_STARTED')
  );
  const [hasCheckedIn, setHasCheckedIn] = useState<boolean>(initialPresent);
  const [checkInTimeStr, setCheckInTimeStr] = useState<string | null>(initialCheckIn);
  const [allowScanOverride, setAllowScanOverride] = useState<boolean>(false);
  const [isDetailOpen, setIsDetailOpen] = useState<boolean>(false);
  const [studentQrDataUrl, setStudentQrDataUrl] = useState<string>('');
  const [isGeneratingCard, setIsGeneratingCard] = useState<boolean>(false);

  const isCooldownRef = useRef<boolean>(false);
  const successModalRef = useRef<HTMLDivElement>(null);

  useBodyModalLock(Boolean(successData));
  useFocusTrap(Boolean(successData), successModalRef, () => setSuccessData(null));

  useEffect(() => {
    const nextStatus =
      activeSchedule?.attendanceStatus ||
      (initialPresent ? 'HADIR' : 'NOT_STARTED');
    setStudentStatus(nextStatus);
    setHasCheckedIn(
      nextStatus === 'HADIR' || nextStatus === 'TERLAMBAT' || initialPresent
    );
    setCheckInTimeStr(activeSchedule?.checkInTime ?? initialCheckIn ?? null);
    setAllowScanOverride(false);
    setIsDetailOpen(false);
    setErrorMessage(null);
    isCooldownRef.current = false;
  }, [
    activeSchedule?.id,
    activeSchedule?.attendanceStatus,
    activeSchedule?.checkInTime,
    initialPresent,
    initialCheckIn,
  ]);

  // Generate QR Code santri (format: santri:<studentId>)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const QRCode = (await import('qrcode')).default;
        const url = await QRCode.toDataURL(`santri:${studentId}`, {
          width: 360,
          margin: 1.5,
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        });
        if (active) setStudentQrDataUrl(url);
      } catch (err) {
        console.error('Gagal membuat QR santri:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, [studentId]);

  const triggerHaptic = () => {
    if (typeof window !== 'undefined' && 'navigator' in window && navigator.vibrate) {
      navigator.vibrate([100, 50, 100]);
    }
  };

  const stopScannerRef = useRef<() => Promise<void>>(async () => {});

  const handleScanSuccess = useCallback(
    async (decodedText: string) => {
      if (isCooldownRef.current || isProcessing || hasCheckedIn) return;
      if (!activeSchedule) {
        setErrorMessage('Tidak ada jadwal pengajian aktif yang dapat diabsen saat ini.');
        return;
      }

      isCooldownRef.current = true;
      setIsProcessing(true);
      setErrorMessage(null);

      try {
        const res = await submitStudentQrScan(decodedText, activeSchedule.id);
        if (res.success) {
          triggerHaptic();
          const recordedStatus =
            'status' in res && res.status === 'TERLAMBAT' ? 'TERLAMBAT' : 'HADIR';
          setHasCheckedIn(true);
          setStudentStatus(recordedStatus);
          setCheckInTimeStr(res.checkInTime || null);
          await stopScannerRef.current();

          if ('alreadyCheckedIn' in res && res.alreadyCheckedIn) {
            toast.info(res.message);
          } else {
            setSuccessData({
              message: res.message || 'Presensi berhasil dicatat!',
              checkInTime: res.checkInTime || '',
              pointsEarned: res.pointsEarned ?? 10,
              status: recordedStatus,
            });
            triggerMicroCsatPrompt('student_qr_scan');
          }
        } else {
          setErrorMessage(res.message || 'Kode QR tidak cocok atau telah diperbarui.');
          setTimeout(() => {
            isCooldownRef.current = false;
          }, 2000);
        }
      } catch (err) {
        console.error('Gagal memproses QR:', err);
        setErrorMessage('Gagal menghubungi server untuk verifikasi.');
        setTimeout(() => {
          isCooldownRef.current = false;
        }, 2000);
      } finally {
        setIsProcessing(false);
      }
    },
    [activeSchedule, isProcessing, hasCheckedIn, toast]
  );

  const { isScanning, startScanner, stopScanner } = useQrCameraScanner({
    elementId: 'student-camera-reader',
    onScan: handleScanSuccess,
    onCameraError: (msg) => {
      trackQrScanClientOutcome('FAILED', 'STUDENT', 'CAMERA_ERROR');
      setErrorMessage(msg);
    },
    qrboxRatio: 0.7,
    qrboxMax: 240,
  });

  useEffect(() => {
    stopScannerRef.current = stopScanner;
  }, [stopScanner]);

  const handleDownloadQrCard = async () => {
    if (!studentQrDataUrl) return;
    setIsGeneratingCard(true);
    try {
      await downloadStudentCardPng({
        studentId,
        studentName,
        generationName,
        organizationName,
        qrDataUrl: studentQrDataUrl,
      });
    } catch (err) {
      console.error('Download card error:', err);
      toast.error('Gagal mengunduh kartu QR santri.');
    } finally {
      setIsGeneratingCard(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 animate-fade-in">
      {/* Segmented Control 2 Tab: Scan QR Sesi vs Kartu QR Saya */}
      <div className="bg-white p-1.5 rounded-2xl border border-slate-200/80 shadow-2xs grid grid-cols-2 items-stretch gap-1.5 max-w-md mx-auto">
        <button
          type="button"
          onClick={() => {
            setActiveTab('SCAN_SESSION');
            void stopScanner();
          }}
          className={`min-h-[44px] py-2.5 px-3 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-2 ${
            activeTab === 'SCAN_SESSION'
              ? 'bg-emerald-800 text-white shadow-xs'
              : 'text-emerald-700 hover:text-slate-900 bg-transparent'
          }`}
        >
          <Camera className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Scan QR</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('MY_QR_CARD');
            void stopScanner();
          }}
          className={`min-h-[44px] py-2.5 px-3 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-2 ${
            activeTab === 'MY_QR_CARD'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-transparent'
          }`}
        >
          <QrCode className="w-4 h-4 text-teal-400 shrink-0" />
          <span>Kartu QR</span>
        </button>
      </div>

      {/* TAB 1: SCAN QR SESI KELAS */}
      {activeTab === 'SCAN_SESSION' && (
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-6 max-w-md mx-auto space-y-4 text-center">
          {/* Switcher Multi-Sesi Ringkas (1 baris jika > 1 sesi hari ini) */}
          {todaySchedules.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {todaySchedules.map((sess) => {
                const isCurrent = activeSchedule?.id === sess.id;
                const isDone =
                  sess.attendanceStatus === 'HADIR' ||
                  sess.attendanceStatus === 'TERLAMBAT';
                return (
                  <Link
                    key={sess.id}
                    href={`/presensi?role=student&scheduleId=${encodeURIComponent(sess.id)}`}
                    onClick={() => void stopScanner()}
                    className={`min-h-[36px] shrink-0 px-3 py-1.5 rounded-full border text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                      isCurrent
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900 shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isDone
                          ? 'bg-emerald-500'
                          : sess.isSessionActive
                          ? 'bg-teal-500 animate-pulse'
                          : 'bg-amber-400'
                      }`}
                    />
                    <span>{sess.startTime}</span>
                    <span className="text-slate-400">·</span>
                    <span className="truncate max-w-[130px]">{sess.title}</span>
                  </Link>
                );
              })}
            </div>
          )}

          {/* Header Sesi Ringkas & Bersih */}
          {activeSchedule ? (
            <div className="text-left space-y-2.5 pb-3.5 border-b border-slate-100">
              {/* Baris 1: Status Sesi & Status Kehadiran */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  {activeSchedule.isSessionActive ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                      <span>QR Dibuka</span>
                    </span>
                  ) : activeSchedule.status === 'COMPLETED' ||
                    activeSchedule.isSessionClosed ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
                      <Lock className="w-3 h-3 text-slate-500" />
                      <span>Selesai</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                      <Clock className="w-3 h-3 text-amber-600" />
                      <span>Standby</span>
                    </span>
                  )}

                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">
                    {TIER_LABEL_MAP[activeSchedule.tierLevel] || activeSchedule.tierLevel}
                  </span>
                </div>

                {studentStatus === 'HADIR' && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-emerald-600 text-white">
                    HADIR{checkInTimeStr ? ` • ${checkInTimeStr}` : ''}
                  </span>
                )}
                {studentStatus === 'TERLAMBAT' && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-amber-600 text-white">
                    TERLAMBAT{checkInTimeStr ? ` • ${checkInTimeStr}` : ''}
                  </span>
                )}
                {studentStatus === 'IZIN' && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-sky-100 text-sky-800 border border-sky-200">
                    IZIN
                  </span>
                )}
                {studentStatus === 'SAKIT' && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-orange-100 text-orange-800 border border-orange-200">
                    SAKIT
                  </span>
                )}
                {studentStatus === 'ALPA' && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200">
                    ALPA
                  </span>
                )}
                {studentStatus === 'NOT_STARTED' && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                    {activeSchedule.absenceConfirmationStatus === 'PENDING' ||
                    activeSchedule.absenceRequestStatus === 'PENDING'
                      ? 'IZIN DIPROSES'
                      : 'BELUM ABSEN'}
                  </span>
                )}
              </div>

              {/* Baris 2: Judul Sesi Bersih & Lega */}
              <div className="space-y-1">
                <h4 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight leading-snug">
                  {activeSchedule.title}
                </h4>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600 font-medium">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>
                      {activeSchedule.startTime} – {activeSchedule.endTime} WIB
                    </span>
                  </span>
                  {activeSchedule.venuePlaceName && (
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate max-w-[190px] sm:max-w-xs">
                        {activeSchedule.venuePlaceName}
                      </span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 font-medium">
                  Tepat waktu ≤ {activeSchedule.lateDeadlineTime} WIB
                  {activeSchedule.teachers[0]
                    ? ` · ${activeSchedule.teachers[0].name}${
                        activeSchedule.teachers[0].isSubstitute ? ' (Badal)' : ''
                      }`
                    : ''}
                </p>
              </div>

              {/* Baris 3: Toggle Rincian Sesi (Collapsed by default) + Link Materi */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  aria-expanded={isDetailOpen}
                  onClick={() => setIsDetailOpen((prev) => !prev)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                >
                  <span>Rincian Sesi</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-150 ${
                      isDetailOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <Link
                  href={`/jadwal/${activeSchedule.id}?role=student`}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 transition-colors"
                >
                  <span>Materi &amp; Progres</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {/* Laci Rincian Sesi Lengkap (Hanya terbuka bila diminta) */}
              {isDetailOpen && (
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5 text-xs text-slate-700 animate-fade-in">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <span className="text-slate-500 font-semibold block">Tanggal</span>
                      <span className="font-bold text-slate-800 inline-flex items-center gap-1 mt-0.5">
                        <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>{activeSchedule.dateLabel}</span>
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-semibold block">Penyelenggara</span>
                      <span className="font-bold text-slate-800 block mt-0.5">
                        {SCHEDULE_TYPE_LABEL_MAP[activeSchedule.scheduleType] || 'Pengajian'} ·{' '}
                        {activeSchedule.organizationName || 'Kelompok'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200/70 space-y-1.5">
                    <span className="text-slate-500 font-semibold block">
                      Durasi &amp; Toleransi
                    </span>
                    <p className="font-medium text-slate-800">
                      Durasi {activeSchedule.durationMinutes} menit · Batas tepat waktu ≤{' '}
                      <strong>{activeSchedule.lateDeadlineTime} WIB</strong> (toleransi{' '}
                      {activeSchedule.cutoffMinutes} menit)
                    </p>
                  </div>

                  {activeSchedule.teachers.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/70 space-y-1.5">
                      <span className="text-slate-500 font-semibold block">
                        Ustadz Pengampu
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {activeSchedule.teachers.map((t) => (
                          <span
                            key={t.id}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-semibold ${
                              t.isSubstitute
                                ? 'bg-amber-50 text-amber-900 border-amber-200'
                                : 'bg-white text-slate-700 border-slate-200/80'
                            }`}
                          >
                            <UserCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span>
                              {t.name} (
                              {t.isSubstitute
                                ? 'Badal'
                                : t.isPrimary
                                ? 'Utama'
                                : 'Pendamping'}
                              )
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {(activeSchedule.targetClasses.length > 0 ||
                    activeSchedule.targetGenerations.length > 0) && (
                    <div className="pt-2 border-t border-slate-200/70">
                      <span className="text-slate-500 font-semibold block">Sasaran</span>
                      <span className="font-semibold text-slate-800 inline-flex items-center gap-1 mt-0.5">
                        <School className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          {activeSchedule.targetClasses.length > 0
                            ? activeSchedule.targetClasses.join(', ')
                            : activeSchedule.targetGenerations.join(', ')}
                        </span>
                      </span>
                    </div>
                  )}

                  {activeSchedule.materials.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/70 space-y-1.5">
                      <span className="text-slate-500 font-semibold inline-flex items-center gap-1">
                        <BookOpen className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Materi Kajian ({activeSchedule.materials.length})</span>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {activeSchedule.materials.map((mat) => (
                          <span
                            key={mat.id}
                            className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-800 font-semibold"
                          >
                            {mat.title}
                            {mat.checklistCount > 0 ? ` (${mat.checklistCount})` : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeSchedule.notes && (
                    <div className="pt-2 border-t border-slate-200/70">
                      <span className="text-slate-500 font-semibold block mb-0.5">
                        Catatan Sesi
                      </span>
                      <p className="text-slate-700 leading-relaxed whitespace-pre-line">
                        {activeSchedule.notes}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-600 text-xs font-medium space-y-2">
              <p>
                Tidak ada sesi pengajian aktif hari ini untuk kelas atau jenjang Anda. Presensi dibuka saat pengajar memulai sesi di kelas.
              </p>
              <Link
                href="/jadwal"
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-100 transition-colors"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Lihat Kalender Jadwal</span>
              </Link>
            </div>
          )}

          {/* Panel Status Kehadiran / Pemindai Kamera (Langsung Visible Above the Fold!) */}
          {hasCheckedIn ? (
            <div
              className={`p-5 rounded-3xl border space-y-3 text-center ${
                studentStatus === 'TERLAMBAT'
                  ? 'border-amber-200 bg-gradient-to-b from-amber-50/80 to-white'
                  : 'border-emerald-200 bg-gradient-to-b from-emerald-50/80 to-white'
              }`}
            >
              <div
                className={`mx-auto w-14 h-14 rounded-2xl text-white flex items-center justify-center shadow-xs ${
                  studentStatus === 'TERLAMBAT' ? 'bg-amber-600' : 'bg-emerald-600'
                }`}
              >
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-extrabold text-slate-900">
                  {studentStatus === 'TERLAMBAT'
                    ? 'Presensi Tercatat (Terlambat)'
                    : 'Presensi Sesi Ini Sudah Tercatat'}
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Kehadiran Anda telah direkam
                  {checkInTimeStr ? ` pukul ${checkInTimeStr} WIB` : ''}. Pemindai dikunci otomatis untuk sesi ini agar tidak terjadi scan berulang.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('MY_QR_CARD')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-800 text-xs font-bold hover:bg-emerald-50 cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Kartu QR Saya</span>
                </button>
                {activeSchedule && (
                  <Link
                    href={`/jadwal/${activeSchedule.id}?role=student`}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>Lihat Materi Sesi</span>
                  </Link>
                )}
              </div>
            </div>
          ) : (studentStatus === 'IZIN' ||
              studentStatus === 'SAKIT' ||
              activeSchedule?.absenceConfirmationStatus === 'PENDING' ||
              activeSchedule?.absenceRequestStatus === 'PENDING') &&
            !allowScanOverride ? (
            <div className="p-5 rounded-3xl border border-sky-200 bg-gradient-to-b from-sky-50/80 to-white space-y-3 text-center">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-sky-600 text-white flex items-center justify-center shadow-xs">
                {studentStatus === 'SAKIT' ||
                activeSchedule?.absenceReasonType === 'SAKIT' ||
                activeSchedule?.absenceRequestType === 'SAKIT' ? (
                  <HeartPulse className="w-8 h-8" />
                ) : (
                  <Info className="w-8 h-8" />
                )}
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-extrabold text-slate-900">
                  {studentStatus === 'SAKIT'
                    ? 'Tercatat Sakit pada Sesi Ini'
                    : studentStatus === 'IZIN'
                    ? 'Tercatat Izin pada Sesi Ini'
                    : 'Permohonan Izin Sedang Diproses'}
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {activeSchedule?.attendanceNotes
                    ? activeSchedule.attendanceNotes
                    : 'Pengajuan atau catatan ketidakhadiran Anda untuk sesi ini sudah masuk ke sistem pengajar.'}
                </p>
              </div>
              {activeSchedule &&
                activeSchedule.status !== 'COMPLETED' &&
                !activeSchedule.isSessionClosed && (
                  <button
                    type="button"
                    onClick={() => setAllowScanOverride(true)}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-white border border-sky-200 text-sky-800 text-xs font-bold hover:bg-sky-50 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Tetap Hadir di Kelas? Buka Scan QR</span>
                  </button>
                )}
            </div>
          ) : activeSchedule &&
            (activeSchedule.status === 'COMPLETED' || activeSchedule.isSessionClosed) ? (
            <div className="p-5 rounded-3xl border border-slate-200 bg-slate-50/80 space-y-3 text-center">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-slate-200 text-slate-700 flex items-center justify-center">
                {studentStatus === 'ALPA' ? (
                  <XCircle className="w-8 h-8 text-rose-600" />
                ) : (
                  <Lock className="w-8 h-8 text-slate-600" />
                )}
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-extrabold text-slate-900">
                  Sesi Pengajian Telah Ditutup
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {studentStatus === 'ALPA'
                    ? 'Sesi ini sudah selesai dan kehadiran Anda tercatat Alpa. Hubungi ustadz jika ada kekeliruan.'
                    : 'Sesi pengajian ini telah selesai sehingga pemindai QR mandiri sudah ditutup.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link
                  href={`/jadwal/${activeSchedule.id}?role=student`}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Lihat Materi Sesi</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {activeSchedule && !activeSchedule.isSessionActive && (
                <div className="px-3 py-2 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-center justify-between gap-2 text-left">
                  <span className="truncate">
                    QR belum dibuka ustadz (Standby).
                  </span>
                  <button
                    type="button"
                    onClick={() => router.refresh()}
                    className="min-h-[32px] shrink-0 px-2.5 py-1 rounded-xl bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Cek</span>
                  </button>
                </div>
              )}

              <div className="relative w-full aspect-square max-w-[260px] sm:max-w-[280px] mx-auto rounded-3xl overflow-hidden bg-slate-950 border-2 border-slate-800 shadow-inner flex flex-col items-center justify-center">
                <div
                  id="student-camera-reader"
                  className="w-full h-full overflow-hidden flex items-center justify-center [&_video]:w-full [&_video]:h-full [&_video]:object-cover [&_video]:rounded-3xl"
                />

                {!isScanning && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center text-slate-300 gap-2.5 bg-slate-900/90 backdrop-blur-xs">
                    <div className="w-12 h-12 rounded-2xl bg-slate-800 flex items-center justify-center text-emerald-400 border border-slate-700">
                      <Camera className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-200">Kamera Pemindai Siap</p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Arahkan ke layar QR dinamis ustadz di depan kelas.
                      </p>
                    </div>
                  </div>
                )}

                {isProcessing && (
                  <div className="absolute inset-0 bg-emerald-950/70 backdrop-blur-xs flex items-center justify-center text-white text-xs font-bold animate-pulse">
                    Memverifikasi kode QR kelas...
                  </div>
                )}
              </div>

              {errorMessage && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2 text-left">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={isScanning ? stopScanner : startScanner}
                  disabled={!activeSchedule || isProcessing}
                  className={`w-full min-h-[44px] py-3 rounded-2xl text-xs font-bold shadow-sm transition-all active:scale-98 cursor-pointer flex items-center justify-center gap-2 ${
                    isScanning
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  } disabled:opacity-50`}
                >
                  <Camera className="w-4 h-4" />
                  <span>{isScanning ? 'Hentikan Pemindai' : 'Nyalakan Kamera Scan QR'}</span>
                </button>

                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 px-1">
                  <span>Pastikan izin kamera aktif</span>
                  {activeSchedule?.absenceRequestUrl && (
                    <Link
                      href={activeSchedule.absenceRequestUrl}
                      className="inline-flex items-center gap-1 font-bold text-sky-700 hover:text-sky-900"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Ajukan Izin</span>
                    </Link>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: KARTU QR SAYA & DOWNLOAD KARTU */}
      {activeTab === 'MY_QR_CARD' && (
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-5 sm:p-7 max-w-md mx-auto space-y-5 text-center">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Kartu Identitas Digital Santri
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              Tunjukkan kode QR ini ke pengajar jika menggunakan absensi scan kartu fisik.
            </p>
          </div>

          <div className="p-5 rounded-3xl bg-white border-2 border-slate-200 shadow-md shadow-slate-900/5 space-y-4">
            <div className="p-3 rounded-2xl bg-emerald-600 text-white">
              <span className="text-xs uppercase tracking-wider font-bold block">
                Sistem Pengajian
              </span>
              <span className="text-xs font-bold text-emerald-100">
                Generasi Qur&apos;ani
              </span>
            </div>

            <div>
              <h4 className="text-lg font-black text-slate-900 tracking-tight">
                <FormalNameWithNickname fullName={studentName} nickname={studentNickname} />
              </h4>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 inline-block shadow-inner">
              {studentQrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={studentQrDataUrl}
                  alt={`QR Code ${studentName}`}
                  className="w-48 h-48 sm:w-56 sm:h-56 object-contain rounded-lg mx-auto"
                />
              ) : (
                <div className="w-48 h-48 flex items-center justify-center text-slate-500">
                  <RefreshCw className="w-6 h-6 animate-spin" />
                </div>
              )}
            </div>
            <div className="flex items-center justify-center gap-2 mt-1">
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                {generationName} • {organizationName}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={handleDownloadQrCard}
              disabled={isGeneratingCard || !studentQrDataUrl}
              className="w-full min-h-[44px] py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-all active:scale-98 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>{isGeneratingCard ? 'Menyiapkan Gambar Kartu...' : 'Download Kartu QR Santri (PNG)'}</span>
            </button>
            <p className="text-xs text-slate-500 font-medium">
              Kartu dapat dicetak atau disimpan di galeri ponsel orang tua.
            </p>
          </div>
        </div>
      )}

      {/* Modal Dialog Berhasil Hadir */}
      {successData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Presensi Berhasil"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            ref={successModalRef}
            className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-7 max-w-sm w-full text-center space-y-4 shadow-2xl animate-fade-in"
          >
            <div
              className={`w-16 h-16 rounded-3xl flex items-center justify-center mx-auto shadow-inner ${
                successData.status === 'TERLAMBAT'
                  ? 'bg-amber-100 text-amber-600'
                  : 'bg-emerald-100 text-emerald-600'
              }`}
            >
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <div>
              <span
                className={`text-xs font-bold uppercase tracking-wider block mb-1 ${
                  successData.status === 'TERLAMBAT' ? 'text-amber-600' : 'text-emerald-600'
                }`}
              >
                Presensi Berhasil
              </span>
              <h3 className="text-lg font-black text-slate-900">
                {successData.status === 'TERLAMBAT'
                  ? 'Tercatat Hadir (Terlambat)'
                  : 'Alhamdulillah, Hadir Tepat Waktu!'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">{successData.message}</p>
            </div>

            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 font-bold text-xs flex items-center justify-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500 fill-amber-500" />
              <span>+{successData.pointsEarned} Poin Istiqomah Diperoleh</span>
            </div>

            <button
              type="button"
              onClick={() => setSuccessData(null)}
              className="w-full min-h-[44px] py-2.5 rounded-2xl bg-slate-900 text-white font-bold text-xs shadow-sm hover:bg-slate-800 transition-all cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
