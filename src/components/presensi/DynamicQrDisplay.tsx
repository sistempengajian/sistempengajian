'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import QRCode from 'qrcode';
import {
  Maximize2,
  Minimize2,
  RefreshCw,
  Clock,
  ShieldCheck,
  StopCircle,
  AlertCircle,
  Lock,
  Play,
  Pause,
  QrCode,
  UserCheck,
} from 'lucide-react';
import {
  closeAttendanceSession,
  reopenAttendanceSession,
} from '@/app/(protected)/presensi/actions';
import { TOTP_STEP_SECONDS } from '@/lib/totp';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmModal';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';

export interface InitialQrPayload {
  qrContent: string;
  token: string;
  remainingSeconds: number;
}

interface DynamicQrDisplayProps {
  sessionId: string | null;
  scheduleId: string;
  scheduleTitle: string;
  venueName?: string;
  isActive?: boolean;
  isStandby?: boolean;
  isScheduleCompleted?: boolean;
  cutoffMinutes?: number;
  closedAt?: string | null;
  initialQrPayload?: InitialQrPayload | null;
  isStarted?: boolean;
  onEnsureSessionOpen?: (cutoffMinutes?: number) => Promise<string | null>;
  onGoToManual?: () => void;
  onStart?: () => void;
  onPause?: () => void;
  onSessionClosed?: () => void;
  onSessionReopened?: () => void;
}

export default function DynamicQrDisplay({
  sessionId,
  scheduleTitle,
  isActive = true,
  isStandby = false,
  isScheduleCompleted = false,
  cutoffMinutes = 15,
  closedAt,
  initialQrPayload,
  isStarted: externalIsStarted,
  onEnsureSessionOpen,
  onGoToManual,
  onStart,
  onPause,
  onSessionClosed,
  onSessionReopened,
}: DynamicQrDisplayProps) {
  const [internalIsStarted, setInternalIsStarted] = useState<boolean>(false);
  const [selectedCutoff, setSelectedCutoff] = useState<number>(cutoffMinutes);
  const [isOpeningSession, setIsOpeningSession] = useState<boolean>(false);
  const isStarted = externalIsStarted !== undefined ? externalIsStarted : internalIsStarted;

  const toast = useToast();
  const { open: openConfirm, ConfirmModalComponent } = useConfirm();

  const handleOpenAndStart = async () => {
    if (!sessionId && onEnsureSessionOpen) {
      try {
        setIsOpeningSession(true);
        const openedId = await onEnsureSessionOpen(selectedCutoff);
        if (!openedId) return;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal membuka sesi presensi.');
        return;
      } finally {
        setIsOpeningSession(false);
      }
    }
    if (onStart) {
      onStart();
    } else {
      setInternalIsStarted(true);
    }
  };

  const handlePause = () => {
    if (onPause) {
      onPause();
    } else {
      setInternalIsStarted(false);
    }
  };

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [remainingSeconds, setRemainingSeconds] = useState<number>(
    initialQrPayload?.remainingSeconds ?? TOTP_STEP_SECONDS
  );
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isClosing, setIsClosing] = useState<boolean>(false);
  const [isReopening, setIsReopening] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const isFetchingRef = useRef<boolean>(false);

  useBodyModalLock(isFullscreen);

  useEffect(() => {
    setSelectedCutoff(cutoffMinutes);
  }, [cutoffMinutes]);

  // Render QR code instan dari initial payload tanpa tunggu network saat isStarted aktif
  useEffect(() => {
    if (!initialQrPayload?.qrContent || !isStarted) return;
    if (qrDataUrl) return;

    let isMounted = true;
    QRCode.toDataURL(initialQrPayload.qrContent, {
      width: 420,
      margin: 1.5,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (isMounted) {
          setQrDataUrl(url);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        console.error('Error generating initial QR code:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [initialQrPayload?.qrContent, isStarted, qrDataUrl]);

  // Fetch token baru dari Route Handler (/api/presensi/qr-token)
  const fetchToken = useCallback(async () => {
    if (!sessionId || !isActive || isFetchingRef.current) return;

    try {
      isFetchingRef.current = true;
      setIsLoading(true);

      const res = await fetch(
        `/api/presensi/qr-token?sessionId=${encodeURIComponent(sessionId)}`,
        { cache: 'no-store' }
      );

      if (!res.ok) {
        throw new Error(`HTTP error ${res.status}`);
      }

      const data = await res.json();
      if (!data.success) {
        setErrorMsg(data.message || 'Gagal memuat token sesi.');
        return;
      }

      const url = await QRCode.toDataURL(data.qrContent, {
        width: 420,
        margin: 1.5,
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });

      setQrDataUrl(url);
      setRemainingSeconds(data.remainingSeconds || TOTP_STEP_SECONDS);
      setErrorMsg(null);
    } catch (err) {
      console.error('Error fetching live QR token:', err);
      setErrorMsg('Gagal terhubung ke server untuk memperbarui QR.');
    } finally {
      setIsLoading(false);
      isFetchingRef.current = false;
    }
  }, [sessionId, isActive]);

  // Interval hitung mundur per detik murni
  useEffect(() => {
    if (!sessionId || !isActive || !isStarted) {
      setIsLoading(false);
      return;
    }

    if (!initialQrPayload?.qrContent && !qrDataUrl) {
      fetchToken();
    }

    const interval = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      clearInterval(interval);
    };
  }, [sessionId, isActive, isStarted, initialQrPayload?.qrContent, qrDataUrl, fetchToken]);

  useEffect(() => {
    if (!sessionId || !isActive || !isStarted) return;
    if (remainingSeconds === 0) {
      fetchToken();
    }
  }, [remainingSeconds, sessionId, isActive, isStarted, fetchToken]);

  // Toggle layar penuh dengan React overlay fallback aman untuk iOS Safari
  const toggleFullscreen = async () => {
    if (isFullscreen) {
      if (typeof document !== 'undefined' && document.fullscreenElement && document.exitFullscreen) {
        try {
          await document.exitFullscreen();
        } catch {
          // Abaikan
        }
      }
      setIsFullscreen(false);
      return;
    }

    if (containerRef.current && typeof containerRef.current.requestFullscreen === 'function') {
      try {
        await containerRef.current.requestFullscreen();
        setIsFullscreen(true);
        return;
      } catch {
        // Fallback ke React overlay layar penuh (misal iOS Safari)
      }
    }
    setIsFullscreen(true);
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  const handleCloseSession = () => {
    if (!sessionId) return;
    openConfirm(
      {
        title: 'Tutup Sesi Presensi?',
        description: 'Santri tidak akan dapat memindai QR lagi setelah sesi ditutup.',
        variant: 'warning',
        confirmText: 'Ya, Tutup Sesi',
      },
      async () => {
        try {
          setIsClosing(true);
          await closeAttendanceSession(sessionId);
          setIsFullscreen(false);
          if (onSessionClosed) onSessionClosed();
        } catch (err) {
          console.error('Failed to close session:', err);
          toast.error('Gagal menutup sesi presensi.');
        } finally {
          setIsClosing(false);
        }
      }
    );
  };

  const handleReopenSession = () => {
    if (!sessionId) {
      void handleOpenAndStart();
      return;
    }
    openConfirm(
      {
        title: 'Buka Kembali Sesi Presensi?',
        description: 'Kode QR aktif akan kembali dihasilkan untuk jadwal ini.',
        variant: 'info',
        confirmText: 'Ya, Buka Kembali',
      },
      async () => {
        try {
          setIsReopening(true);
          await reopenAttendanceSession(sessionId);
          if (onSessionReopened) onSessionReopened();
        } catch (err) {
          console.error('Failed to reopen session:', err);
          toast.error('Gagal membuka kembali sesi presensi.');
        } finally {
          setIsReopening(false);
        }
      }
    );
  };

  const progressPercent = ((TOTP_STEP_SECONDS - remainingSeconds) / TOTP_STEP_SECONDS) * 100;

  // 0. Tampilan Standby sebelum sesi dibuka eksplisit (anti-SSR auto-ALPA)
  if (!sessionId || (isStandby && !isScheduleCompleted)) {
    return (
      <div className="bg-white/85 backdrop-blur-md rounded-3xl border border-teal-200/80 shadow-xs p-5 sm:p-8 flex flex-col items-center justify-center text-center space-y-5 max-w-lg mx-auto animate-fade-in">
        <div className="relative">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-gradient-to-tr from-teal-500/15 to-emerald-500/10 border border-teal-200/80 flex items-center justify-center text-teal-700 shadow-xs">
            <QrCode className="w-9 h-9 text-teal-600" />
          </div>
          <span className="absolute -top-1.5 -right-2 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold shadow-xs">
            Standby
          </span>
        </div>

        <div className="space-y-1.5 max-w-sm">
          <h3 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
            Sesi Presensi Siap Dibuka
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Halaman ini dibuka dalam mode pratinjau aman — belum ada status <strong>ALPA</strong> yang tercatat ke database sebelum sesi dimulai.
          </p>
        </div>

        <div className="w-full max-w-sm p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-left space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-700">Batas Toleransi Terlambat</span>
            <select
              value={selectedCutoff}
              onChange={(e) => setSelectedCutoff(Number(e.target.value))}
              className="min-h-[36px] px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-xs font-bold text-teal-800 cursor-pointer"
            >
              <option value={0}>0 menit (Tanpa toleransi)</option>
              <option value={10}>10 menit</option>
              <option value={15}>15 menit (Standar)</option>
              <option value={20}>20 menit</option>
              <option value={30}>30 menit</option>
            </select>
          </div>
          <p className="text-xs text-slate-500">
            Scan QR yang melewati batas toleransi akan tercatat otomatis sebagai <strong>Terlambat (+5 poin)</strong>.
          </p>
        </div>

        <div className="w-full max-w-sm flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={handleOpenAndStart}
            disabled={isOpeningSession}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white font-bold text-xs sm:text-sm shadow-sm active:scale-95 transition-all cursor-pointer disabled:opacity-60"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>{isOpeningSession ? 'Membuka Sesi...' : 'Buka Sesi & Tampilkan QR'}</span>
          </button>
          {onGoToManual && (
            <button
              type="button"
              onClick={onGoToManual}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer"
            >
              <UserCheck className="w-4 h-4 text-teal-600" />
              <span>Absen Manual</span>
            </button>
          )}
        </div>
        {ConfirmModalComponent()}
      </div>
    );
  }

  // 1. Tampilan jika sesi presensi telah ditutup / selesai
  if (!isActive || isScheduleCompleted) {
    return (
      <div
        ref={containerRef}
        className="bg-white/80 backdrop-blur-md rounded-3xl border border-slate-200/80 shadow-xs p-6 sm:p-10 flex flex-col items-center justify-center text-center space-y-4 max-w-lg mx-auto animate-fade-in"
      >
        <div className="w-16 h-16 rounded-3xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 shadow-inner">
          <Lock className="w-8 h-8 text-slate-400" />
        </div>

        <div className="space-y-1">
          <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
            Sesi Presensi Telah Ditutup
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed max-w-sm mx-auto">
            Sesi pengajian ini telah selesai atau ditutup. Kode QR presensi otomatis dinonaktifkan untuk mencegah absensi di luar waktu.
          </p>
        </div>

        {closedAt && (
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200/70">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>Ditutup: {new Date(closedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB</span>
          </div>
        )}

        <div className="pt-2 w-full max-w-xs">
          <button
            type="button"
            onClick={handleReopenSession}
            disabled={isReopening}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isReopening ? 'animate-spin' : ''}`} />
            <span>{isReopening ? 'Membuka Sesi...' : 'Buka Kembali Sesi Presensi'}</span>
          </button>
        </div>
        {ConfirmModalComponent()}
      </div>
    );
  }

  // 2. Tampilan standby QR (sesi sudah aktif, QR dijeda/belum ditampilkan)
  if (!isStarted) {
    return (
      <div className="bg-white/80 backdrop-blur-md rounded-3xl border border-slate-200/80 shadow-xs p-6 sm:p-10 flex flex-col items-center justify-center text-center space-y-6 max-w-lg mx-auto animate-fade-in">
        <div className="relative">
          <div className="w-20 h-20 rounded-3xl bg-gradient-to-tr from-teal-500/10 via-teal-500/20 to-emerald-500/10 border border-teal-200/80 flex items-center justify-center text-teal-700 shadow-sm">
            <QrCode className="w-10 h-10 text-teal-600" />
          </div>
          <span className="absolute -top-1.5 -right-2 px-2 py-0.5 rounded-full bg-emerald-500 text-white text-xs font-bold shadow-xs">
            Aktif
          </span>
        </div>

        <div className="space-y-2 max-w-sm">
          <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
            Dynamic QR Code Presensi
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Sesi sudah terbuka dengan toleransi keterlambatan <strong>{cutoffMinutes} menit</strong>. Tekan tombol di bawah untuk memproyeksikan kode QR ke santri.
          </p>
        </div>

        <div className="w-full max-w-xs space-y-3">
          <button
            type="button"
            onClick={handleOpenAndStart}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white font-bold text-xs sm:text-sm shadow-md hover:shadow-lg shadow-teal-600/20 active:scale-95 transition-all cursor-pointer"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>Tampilkan QR Code</span>
          </button>

          <div className="flex items-center justify-center gap-4 text-xs text-slate-500 font-medium pt-1">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
              <span>Anti-Titip Presensi</span>
            </span>
            <span>•</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-teal-600" />
              <span>Toleransi {cutoffMinutes}m</span>
            </span>
          </div>
        </div>
        {ConfirmModalComponent()}
      </div>
    );
  }

  // 3. Tampilan sesi aktif (Live TOTP QR Code)
  return (
    <div
      ref={containerRef}
      className={`bg-white/85 backdrop-blur-md rounded-3xl border border-slate-200/60 shadow-xs p-5 sm:p-7 flex flex-col items-center justify-center text-center transition-all ${
        isFullscreen
          ? 'fixed inset-0 z-[80] rounded-none p-6 sm:p-10 flex items-center justify-center bg-slate-950 text-white overflow-y-auto'
          : ''
      }`}
    >
      {/* Header Info Sesi */}
      <div className="max-w-md w-full mb-3 space-y-1.5">
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
              isFullscreen
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            Toleransi Telat: {cutoffMinutes} menit
          </span>
        </div>
        <h3
          className={`text-base sm:text-lg font-bold tracking-tight leading-snug ${
            isFullscreen ? 'text-white' : 'text-slate-900'
          }`}
        >
          {scheduleTitle}
        </h3>
      </div>

      {/* Frame QR Code Display */}
      <div className="relative p-3.5 sm:p-4 rounded-3xl bg-white border border-teal-200/70 shadow-sm group">
        {isLoading && !qrDataUrl && (
          <div className="w-60 h-60 sm:w-68 sm:h-68 flex flex-col items-center justify-center gap-2.5 text-slate-500">
            <RefreshCw className="w-7 h-7 animate-spin text-teal-600" />
            <span className="text-xs font-semibold">Menyiapkan kode QR aman...</span>
          </div>
        )}

        {errorMsg ? (
          <div className="w-60 h-60 sm:w-68 sm:h-68 flex flex-col items-center justify-center gap-2 text-rose-600 p-4">
            <AlertCircle className="w-7 h-7" />
            <span className="text-xs font-bold">{errorMsg}</span>
            <button
              type="button"
              onClick={fetchToken}
              className="mt-2 min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : (
          qrDataUrl && (
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt="Dynamic QR Code Sesi Presensi"
                className={`w-60 h-60 sm:w-68 sm:h-68 object-contain rounded-2xl transition-opacity duration-300 ${
                  isLoading ? 'opacity-85' : 'opacity-100'
                }`}
              />
            </div>
          )
        )}
      </div>

      {/* Countdown Timer Progress Indicator */}
      <div className="mt-5 max-w-xs w-full space-y-2">
        <div className="flex items-center justify-between text-xs font-medium">
          <span
            className={`flex items-center gap-1.5 ${
              isFullscreen ? 'text-slate-300' : 'text-slate-500'
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-teal-500" />
            <span>Refresh Kode Otomatis:</span>
          </span>
          <span className="font-mono font-bold text-teal-800 bg-teal-50/90 px-2 py-0.5 rounded-lg border border-teal-200/80 text-xs">
            {remainingSeconds}s
          </span>
        </div>

        {/* Bar Countdown */}
        <div className="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden border border-slate-200/60">
          <div
            className="h-full bg-gradient-to-r from-teal-500 to-teal-400 transition-all duration-1000 ease-linear rounded-full"
            style={{ width: `${100 - progressPercent}%` }}
          />
        </div>

        <p
          className={`text-xs font-medium leading-tight ${
            isFullscreen ? 'text-slate-300' : 'text-slate-500'
          }`}
        >
          Arahkan santri memindai QR code ini melalui kamera aplikasi.
        </p>
      </div>

      {/* Unified Action Toolbar (>= 44px touch targets) */}
      <div className="mt-5 pt-4 border-t border-slate-200/50 w-full max-w-md flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={toggleFullscreen}
          className={`min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-semibold text-xs transition-all cursor-pointer border shadow-2xs active:scale-95 ${
            isFullscreen
              ? 'bg-white text-slate-900 border-white'
              : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200/80'
          }`}
          title={isFullscreen ? 'Keluar Layar Penuh' : 'Fullscreen'}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          <span>{isFullscreen ? 'Keluar Layar Penuh' : 'Fullscreen'}</span>
        </button>

        <button
          type="button"
          onClick={fetchToken}
          disabled={isLoading}
          className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-teal-50/70 text-teal-700 font-semibold text-xs transition-all cursor-pointer border border-teal-200/80 shadow-2xs active:scale-95 disabled:opacity-50"
          title="Segarkan QR Sekarang"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Segarkan</span>
        </button>

        {!isFullscreen && (
          <>
            <button
              type="button"
              onClick={handlePause}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-all cursor-pointer border border-slate-200/80 shadow-2xs active:scale-95"
              title="Jeda / Sembunyikan QR Code"
            >
              <Pause className="w-4 h-4 text-slate-500" />
              <span>Jeda QR</span>
            </button>

            <button
              type="button"
              onClick={handleCloseSession}
              disabled={isClosing}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-50/80 hover:bg-rose-100 text-rose-700 font-semibold text-xs transition-all cursor-pointer border border-rose-200/80 shadow-2xs active:scale-95 disabled:opacity-50"
              title="Tutup Sesi Presensi Kelas"
            >
              <StopCircle className="w-4 h-4 text-rose-600" />
              <span>{isClosing ? 'Menutup...' : 'Tutup Sesi'}</span>
            </button>
          </>
        )}
      </div>

      {ConfirmModalComponent()}
    </div>
  );
}

