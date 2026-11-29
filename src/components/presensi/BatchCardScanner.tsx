'use client';

import React, { useState, useRef, useCallback } from 'react';
import {
  Camera,
  CheckCircle2,
  AlertCircle,
  QrCode,
  RefreshCw,
  Users,
  Play,
} from 'lucide-react';
import { recordBatchCardScan } from '@/app/(protected)/presensi/actions';
import { useQrCameraScanner } from '@/hooks/useQrCameraScanner';

interface BatchCardScannerProps {
  sessionId: string | null;
  onEnsureSessionOpen?: () => Promise<string | null>;
  onScanSuccess?: () => void;
}

interface ScannedHistoryItem {
  id: string;
  name: string;
  time: string;
  status?: string;
}

export default function BatchCardScanner({
  sessionId,
  onEnsureSessionOpen,
  onScanSuccess,
}: BatchCardScannerProps) {
  const [lastScanned, setLastScanned] = useState<string | null>(null);
  const [scannedList, setScannedList] = useState<ScannedHistoryItem[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isOpeningSession, setIsOpeningSession] = useState<boolean>(false);

  const isCooldownRef = useRef<boolean>(false);

  // Audio tone helper sederhana saat scan berhasil (Web Audio API)
  const playBeep = () => {
    try {
      if (typeof window !== 'undefined' && 'AudioContext' in window) {
        const audioCtx = new (window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, audioCtx.currentTime);
        gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.15);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.15);
      }
    } catch {
      // Ignore audio failure
    }
  };

  // Audio tone peringatan saat kartu ditolak / tidak cocok jadwal
  const playErrorBeep = () => {
    try {
      if (typeof window !== 'undefined') {
        if ('navigator' in window && navigator.vibrate) {
          navigator.vibrate([200, 100, 200]);
        }
        if ('AudioContext' in window) {
          const audioCtx = new (window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(220, audioCtx.currentTime);
          gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start();
          osc.stop(audioCtx.currentTime + 0.3);
        }
      }
    } catch {
      // Ignore audio failure
    }
  };

  const handleScanSuccess = useCallback(
    async (decodedText: string) => {
      if (!sessionId || isCooldownRef.current || isProcessing) return;

      isCooldownRef.current = true;
      setTimeout(() => {
        isCooldownRef.current = false;
      }, 1500);

      setIsProcessing(true);
      setErrorMessage(null);

      try {
        const res = await recordBatchCardScan(sessionId, decodedText);
        if (res.success) {
          playBeep();
          setLastScanned(res.message);
          setErrorMessage(null);
          setScannedList((prev) => [
            {
              id: decodedText,
              name: res.studentName || 'Santri',
              time: new Date().toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              }),
              status: 'status' in res ? String(res.status) : undefined,
            },
            ...prev.slice(0, 9),
          ]);
          onScanSuccess?.();
        } else {
          playErrorBeep();
          setLastScanned(null);
          setErrorMessage(res.message || 'Kartu santri tidak valid.');
        }
      } catch (err) {
        console.error('Scan error:', err);
        playErrorBeep();
        setLastScanned(null);
        setErrorMessage('Terjadi kesalahan saat memverifikasi kartu.');
      } finally {
        setIsProcessing(false);
      }
    },
    [sessionId, isProcessing, onScanSuccess]
  );

  const { isScanning, startScanner, stopScanner } = useQrCameraScanner({
    elementId: 'batch-reader',
    onScan: handleScanSuccess,
    onCameraError: (msg) => setErrorMessage(msg),
    qrboxRatio: 0.7,
    qrboxMax: 240,
  });

  const handleStartClick = async () => {
    setErrorMessage(null);
    if (!sessionId && onEnsureSessionOpen) {
      try {
        setIsOpeningSession(true);
        const openedId = await onEnsureSessionOpen();
        if (!openedId) return;
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Gagal membuka sesi.');
        return;
      } finally {
        setIsOpeningSession(false);
      }
    }
    await startScanner();
  };

  if (!sessionId) {
    return (
      <div className="bg-white/80 backdrop-blur-md rounded-3xl border border-slate-200/70 shadow-xs p-6 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-teal-50 text-teal-700 border border-teal-200/80 flex items-center justify-center mx-auto">
          <QrCode className="w-7 h-7 text-teal-600" />
        </div>
        <div className="space-y-1 max-w-sm mx-auto">
          <h3 className="text-base font-bold text-slate-900">Sesi Belum Dibuka</h3>
          <p className="text-xs text-slate-600">
            Buka sesi presensi terlebih dahulu sebelum memindai kartu QR fisik santri.
          </p>
        </div>
        {errorMessage && (
          <p className="text-xs font-semibold text-rose-700">{errorMessage}</p>
        )}
        <button
          type="button"
          onClick={handleStartClick}
          disabled={isOpeningSession}
          className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
        >
          <Play className="w-4 h-4 fill-white" />
          <span>{isOpeningSession ? 'Membuka Sesi...' : 'Buka Sesi & Mulai Scan'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white/75 backdrop-blur-md rounded-3xl border border-slate-200/60 shadow-xs p-4 sm:p-6 space-y-4 sm:space-y-5">
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center border border-teal-200/60 shadow-2xs">
              <Camera className="w-5 h-5 text-teal-600" />
            </div>
            <span>Mode Batch Scan QR Code</span>
          </h3>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5">
        {/* Frame Kamera Scanner */}
        <div className="flex flex-col items-center justify-center">
          <div className="relative w-full max-w-[310px] sm:max-w-[350px] aspect-square rounded-3xl overflow-hidden bg-slate-950 border-2 border-slate-800 shadow-md flex items-center justify-center">
            <div
              id="batch-reader"
              className="w-full h-full overflow-hidden flex items-center justify-center [&_video]:w-full [&_video]:h-full [&_video]:object-cover [&_video]:rounded-3xl [&_#qr-shaded-region]:!border-slate-950/60"
            />

            {!isScanning && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-300 gap-3 bg-slate-900/95 backdrop-blur-xs z-10">
                <div className="w-14 h-14 rounded-2xl bg-slate-800 flex items-center justify-center text-teal-400 border border-slate-700 shadow-sm">
                  <QrCode className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-200">Kamera Belum Aktif</p>
                  <p className="text-xs text-slate-400 leading-relaxed max-w-[220px]">
                    Klik tombol &quot;Mulai Scan QR Code&quot; untuk menyalakan kamera pemindai.
                  </p>
                </div>
              </div>
            )}

            {isProcessing && (
              <div className="absolute inset-0 bg-teal-950/75 backdrop-blur-xs flex flex-col items-center justify-center text-white text-xs font-bold gap-2 animate-fade-in z-20">
                <RefreshCw className="w-6 h-6 animate-spin text-teal-400" />
                <span>Memproses kartu santri...</span>
              </div>
            )}
          </div>

          {lastScanned && (
            <div className="mt-3 w-full max-w-[310px] sm:max-w-[350px] p-3 rounded-2xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold flex items-center gap-2 animate-fade-in">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
              <span>{lastScanned}</span>
            </div>
          )}

          {errorMessage && (
            <div className="mt-3 w-full max-w-[310px] sm:max-w-[350px] p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={isScanning ? stopScanner : handleStartClick}
            className={`min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all shadow-xs cursor-pointer active:scale-95 ${
              isScanning
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-teal-600 hover:bg-teal-700 text-white'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>{isScanning ? 'Hentikan Kamera' : 'Mulai Scan QR Code'}</span>
          </button>
        </div>

        {/* Live Feed Riwayat Scan Terbaru */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-teal-600" />
              <span>Baru Saja Diabsen ({scannedList.length})</span>
            </h4>
            {scannedList.length > 0 && (
              <button
                type="button"
                onClick={() => setScannedList([])}
                className="text-xs text-slate-500 hover:text-slate-600 cursor-pointer font-medium"
              >
                Bersihkan Riwayat
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/70 max-h-[290px] overflow-y-auto bg-white">
            {scannedList.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                Belum ada kartu santri yang dipindai pada sesi ini.
              </div>
            ) : (
              scannedList.map((item, idx) => (
                <div
                  key={`${item.id}-${idx}`}
                  className="p-3 flex items-center justify-between text-xs hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg font-bold text-xs flex items-center justify-center border shrink-0 ${
                        item.status === 'TERLAMBAT'
                          ? 'bg-amber-50 text-amber-700 border-amber-200/80'
                          : 'bg-teal-50 text-teal-700 border-teal-200/80'
                      }`}
                    >
                      ✓
                    </div>
                    <span className="font-bold text-slate-900 truncate">{item.name}</span>
                  </div>
                  <span className="font-mono text-slate-500 text-xs shrink-0">{item.time}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
