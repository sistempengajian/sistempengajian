'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import {
  cancelReportCardQueueAction,
  getReportCardQueueStatusAction,
  retryFailedReportCardQueueAction,
} from '@/app/(protected)/analisis/report-queue-actions';
import type {
  ReportCardQueueItemSummary,
  ReportCardQueueSummary,
} from '@/lib/whatsapp/monthlyEvaluationNotificationService';
import { displayPhoneNumber } from '@/lib/whatsapp/utils';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useToast } from '@/components/ui/Toast';

interface ReportQueueHeaderWidgetProps {
  userId?: string;
  isScrolled?: boolean;
  canShow?: boolean;
}

type StatusTab = 'ALL' | 'PENDING' | 'SENT' | 'FAILED';

function formatJakartaTimeShort(isoString?: string | null): string {
  if (!isoString) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(isoString));
  } catch {
    return '';
  }
}

function getAckStorageKey(userId?: string): string {
  return `sipanji_report_queue_ack_${userId || 'default'}`;
}

export default function ReportQueueHeaderWidget({
  userId,
  isScrolled = false,
  canShow = false,
}: ReportQueueHeaderWidgetProps) {
  const toast = useToast();
  const [summary, setSummary] = useState<ReportCardQueueSummary | null>(null);
  const [ackBatchId, setAckBatchId] = useState<string | null>(null);
  const [storageLoaded, setStorageLoaded] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<StatusTab>('ALL');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [mounted, setMounted] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);
  useBodyModalLock(isDetailOpen);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Load acknowledged batch ID per user on client
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(getAckStorageKey(userId));
      setAckBatchId(saved || null);
    } catch {
      setAckBatchId(null);
    } finally {
      setStorageLoaded(true);
    }
  }, [userId]);

  const clearAck = useCallback(() => {
    setAckBatchId(null);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(getAckStorageKey(userId));
      } catch {
        // Ignore storage errors
      }
    }
  }, [userId]);

  const saveAck = useCallback(
    (batchId: string) => {
      setAckBatchId(batchId);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(getAckStorageKey(userId), batchId);
        } catch {
          // Ignore storage errors
        }
      }
    },
    [userId]
  );

  const fetchStatus = useCallback(
    async (manual = false) => {
      if (!canShow) return;
      if (manual) setIsRefreshing(true);
      try {
        const res = await getReportCardQueueStatusAction();
        if (res.success && res.summary) {
          setSummary(res.summary);
          if (res.summary.isRunning) {
            clearAck();
          }
        }
      } catch {
        // Silent background poll retry
      } finally {
        if (manual) setIsRefreshing(false);
      }
    },
    [canShow, clearAck]
  );

  // Initial load + listen to BulkShareEvaluationModal queue creation event
  useEffect(() => {
    if (!canShow) {
      setSummary(null);
      return;
    }

    fetchStatus();

    const handleQueueUpdated = () => {
      clearAck();
      fetchStatus();
    };

    window.addEventListener('report-queue:updated', handleQueueUpdated);
    return () => {
      window.removeEventListener('report-queue:updated', handleQueueUpdated);
    };
  }, [canShow, fetchStatus, clearAck]);

  // Poll every 4s only while batch is active or detail modal is open
  useEffect(() => {
    if (!canShow) return;
    const shouldPoll = Boolean(summary?.isRunning) || isDetailOpen;
    if (!shouldPoll) return;

    const timer = window.setInterval(() => {
      fetchStatus();
    }, 4000);

    return () => window.clearInterval(timer);
  }, [canShow, summary?.isRunning, isDetailOpen, fetchStatus]);

  const handleCloseDetail = useCallback(() => {
    setIsDetailOpen(false);
    // Once finished, widget disappears only AFTER the user opens and closes the detail view
    if (summary && summary.hasBatch && !summary.isRunning) {
      saveAck(summary.batchId);
    }
  }, [summary, saveAck]);

  useFocusTrap(isDetailOpen, modalRef, handleCloseDetail);

  const handleRetryFailed = async () => {
    if (!summary?.batchId || isRetrying) return;
    setIsRetrying(true);
    try {
      clearAck();
      const res = await retryFailedReportCardQueueAction(summary.batchId);
      if (!res.success) {
        toast.error(res.error || 'Gagal menjadwalkan ulang pesan yang gagal.');
        return;
      }

      toast.success(
        `${res.requeuedCount || 0} pesan gagal dimasukkan kembali ke antrean pengiriman.`
      );

      // Kick immediate server worker wave in background
      fetch('/api/whatsapp/report-queue/kick', {
        method: 'POST',
        keepalive: true,
      }).catch(() => {});

      await fetchStatus();
    } catch (err: any) {
      toast.error(err?.message || 'Terjadi kesalahan saat menjadwalkan ulang.');
    } finally {
      setIsRetrying(false);
    }
  };

  const handleCancelRemaining = async () => {
    if (!summary?.batchId || isCancelling) return;
    setIsCancelling(true);
    try {
      const res = await cancelReportCardQueueAction(summary.batchId);
      if (!res.success) {
        toast.error(res.error || 'Gagal membatalkan sisa antrean.');
        return;
      }
      toast.info(`${res.cancelledCount || 0} sisa antrean dibatalkan.`);
      await fetchStatus();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal membatalkan antrean.');
    } finally {
      setIsCancelling(false);
    }
  };

  const filteredItems = useMemo<ReportCardQueueItemSummary[]>(() => {
    if (!summary?.items) return [];
    switch (activeTab) {
      case 'PENDING':
        return summary.items.filter((i) => i.status === 'QUEUED' || i.status === 'SENDING');
      case 'SENT':
        return summary.items.filter(
          (i) => i.status === 'SENT' || i.status === 'DELIVERED' || i.status === 'READ'
        );
      case 'FAILED':
        return summary.items.filter((i) => i.status === 'FAILED');
      default:
        return summary.items;
    }
  }, [summary?.items, activeTab]);

  // Hide widget cleanly when unauthorized, no active batch, empty batch, or already reviewed & closed
  const isDismissed =
    !isDetailOpen &&
    Boolean(summary && !summary.isRunning && ackBatchId && ackBatchId === summary.batchId);

  if (!canShow || !storageLoaded || !summary?.hasBatch || summary.total <= 0) {
    return null;
  }

  if (isDismissed) {
    return null;
  }

  const processedCount = summary.sentCount + summary.failedCount;
  const rawPct = summary.total > 0 ? Math.round((processedCount / summary.total) * 100) : 0;
  const progressPct = summary.isRunning
    ? Math.min(99, Math.max(processedCount === 0 ? 8 : rawPct, 8))
    : summary.failedCount > 0 || summary.queuedCount > 0
    ? Math.max(rawPct, 12)
    : 100;

  const isRunning = summary.isRunning;
  const hasFailuresOrPending = !isRunning && (summary.failedCount > 0 || summary.queuedCount > 0);
  const isSuccessComplete = !isRunning && !hasFailuresOrPending;

  // SVG circular ring math (viewBox 28x28, radius 11)
  const radius = 11;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progressPct / 100) * circumference;

  const ringActiveClass = isRunning
    ? 'text-sky-500'
    : isSuccessComplete
    ? 'text-emerald-500'
    : 'text-amber-500';

  const ringTrackClass = isRunning
    ? 'text-sky-100'
    : isSuccessComplete
    ? 'text-emerald-100'
    : 'text-amber-100';

  const desktopLabel = isRunning
    ? `Kirim ${processedCount}/${summary.total}`
    : isSuccessComplete
    ? `${summary.sentCount} Terkirim`
    : `${summary.failedCount + summary.queuedCount} Pending`;

  const desktopLabelTone = isRunning
    ? 'text-sky-700'
    : isSuccessComplete
    ? 'text-emerald-700'
    : 'text-amber-700';

  const ariaLabel = isRunning
    ? `Sedang mengirim WA rapor: ${processedCount} dari ${summary.total}. Klik untuk detail.`
    : isSuccessComplete
    ? `Pengiriman WA rapor selesai: ${summary.sentCount} terkirim. Klik untuk detail.`
    : `Pengiriman WA rapor memiliki ${summary.failedCount} gagal. Klik untuk detail.`;

  const modalContent =
    isDetailOpen && mounted
      ? createPortal(
          <div
            className="fixed inset-0 z-[9980] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-[2px] animate-in fade-in duration-150"
            onClick={handleCloseDetail}
          >
            <div
              ref={modalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="report-queue-modal-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col max-h-[88vh] overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${
                      isRunning
                        ? 'bg-sky-50 text-sky-600 border-sky-200'
                        : isSuccessComplete
                        ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                        : 'bg-amber-50 text-amber-600 border-amber-200'
                    }`}
                  >
                    {isRunning ? (
                      <Send className="w-5 h-5" />
                    ) : isSuccessComplete ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : (
                      <Clock className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="report-queue-modal-title"
                      className="text-base font-bold text-slate-900 truncate"
                    >
                      Progres Antrean WA Rapor
                    </h2>
                    <p className="text-xs text-slate-500 truncate">
                      Periode {summary.monthLabel} &bull; {summary.total} penerima
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => fetchStatus(true)}
                    disabled={isRefreshing}
                    title="Muat ulang status"
                    aria-label="Muat ulang status antrean"
                    className="p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseDetail}
                    aria-label="Tutup rincian antrean"
                    className="p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* KPI Strip + Pacing Info */}
              <div className="px-5 py-3.5 border-b border-slate-100 space-y-3 bg-white">
                <div className="grid grid-cols-4 gap-2">
                  <div className="rounded-2xl bg-slate-50 border border-slate-200/80 px-3 py-2">
                    <p className="text-[11px] font-medium text-slate-500">Total</p>
                    <p className="text-base font-bold text-slate-900">{summary.total}</p>
                  </div>
                  <div className="rounded-2xl bg-sky-50 border border-sky-200/70 px-3 py-2">
                    <p className="text-[11px] font-medium text-sky-700">Antrean</p>
                    <p className="text-base font-bold text-sky-800">
                      {summary.queuedCount + summary.sendingCount}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-200/70 px-3 py-2">
                    <p className="text-[11px] font-medium text-emerald-700">Terkirim</p>
                    <p className="text-base font-bold text-emerald-800">{summary.sentCount}</p>
                  </div>
                  <div className="rounded-2xl bg-rose-50 border border-rose-200/70 px-3 py-2">
                    <p className="text-[11px] font-medium text-rose-700">Gagal</p>
                    <p className="text-base font-bold text-rose-800">{summary.failedCount}</p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 rounded-full ${
                        isRunning
                          ? 'bg-sky-500'
                          : isSuccessComplete
                          ? 'bg-emerald-500'
                          : 'bg-amber-500'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-500">
                    {isRunning
                      ? 'Mengirim otomatis di server dengan jeda aman 6–12 detik/pesan. Anda aman berpindah halaman.'
                      : isSuccessComplete
                      ? 'Seluruh pesan dalam batch ini telah berhasil diproses.'
                      : 'Proses batch selesai. Gunakan tombol Kirim Ulang Gagal untuk mencoba ulang penerima yang gagal.'}
                  </p>
                </div>

                {/* Filter Tabs + Batch Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    {(
                      [
                        { key: 'ALL', label: `Semua (${summary.total})` },
                        {
                          key: 'PENDING',
                          label: `Antrean (${summary.queuedCount + summary.sendingCount})`,
                        },
                        { key: 'SENT', label: `Terkirim (${summary.sentCount})` },
                        { key: 'FAILED', label: `Gagal (${summary.failedCount})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setActiveTab(tab.key)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          activeTab === tab.key
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    {summary.failedCount > 0 && !isRunning && (
                      <button
                        type="button"
                        onClick={handleRetryFailed}
                        disabled={isRetrying}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isRetrying ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        Kirim Ulang Gagal ({summary.failedCount})
                      </button>
                    )}

                    {summary.queuedCount > 0 && (
                      <button
                        type="button"
                        onClick={handleCancelRemaining}
                        disabled={isCancelling}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isCancelling ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Ban className="w-3.5 h-3.5" />
                        )}
                        Batalkan Sisa
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Recipient List */}
              <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2.5 bg-slate-50/50">
                {filteredItems.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    Tidak ada penerima pada filter status ini.
                  </div>
                ) : (
                  filteredItems.map((item) => {
                    const isSent =
                      item.status === 'SENT' ||
                      item.status === 'DELIVERED' ||
                      item.status === 'READ';
                    const isSending = item.status === 'SENDING';
                    const isFailed = item.status === 'FAILED';

                    return (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex flex-col gap-1.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {item.recipientName}
                            </p>
                            <p className="text-xs text-slate-500 font-mono">
                              {displayPhoneNumber(item.recipientPhone)}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isSent && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <Check className="w-3 h-3" />
                                Terkirim
                                {item.sentAt ? ` • ${formatJakartaTimeShort(item.sentAt)} WIB` : ''}
                              </span>
                            )}
                            {isSending && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                Mengirim...
                              </span>
                            )}
                            {item.status === 'QUEUED' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                <Clock className="w-3 h-3" />
                                Dalam Antrean
                              </span>
                            )}
                            {isFailed && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                <AlertCircle className="w-3 h-3" />
                                Gagal
                              </span>
                            )}
                          </div>
                        </div>

                        {item.childrenNames.length > 0 && (
                          <p className="text-xs text-slate-600">
                            Santri: <span className="font-medium">{item.childrenNames.join(', ')}</span>
                          </p>
                        )}

                        {isFailed && item.errorMessage && (
                          <div className="mt-1 px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200/80 text-xs text-rose-700">
                            {item.errorMessage}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3.5 border-t border-slate-100 bg-white flex items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  {!isRunning
                    ? 'Menutup rincian ini akan menyembunyikan indikator progres di header.'
                    : 'Pengiriman tetap berjalan otomatis meski rincian ini ditutup.'}
                </p>
                <button
                  type="button"
                  onClick={handleCloseDetail}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors shrink-0 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsDetailOpen(true)}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`relative w-11 h-11 sm:w-auto sm:h-10 sm:pl-1.5 sm:pr-3 flex items-center justify-center gap-2 rounded-2xl active:scale-95 transition-all duration-200 border cursor-pointer ${
          isDetailOpen
            ? 'bg-slate-100 text-slate-900 border-slate-300'
            : isScrolled
            ? 'bg-white hover:bg-slate-50 border-slate-200/80 shadow-sm'
            : 'bg-white/95 hover:bg-white border-white/90 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.08)]'
        }`}
      >
        {/* Circular Progress Ring + Center Icon */}
        <span className="relative w-7 h-7 flex items-center justify-center shrink-0">
          <svg
            className="w-7 h-7 -rotate-90"
            viewBox="0 0 28 28"
            aria-hidden="true"
          >
            <circle
              cx="14"
              cy="14"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              className={ringTrackClass}
            />
            <circle
              cx="14"
              cy="14"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              className={`${ringActiveClass} transition-all duration-500`}
            />
          </svg>

          <span className="absolute inset-0 flex items-center justify-center">
            {isRunning ? (
              <Send className="w-3.5 h-3.5 text-sky-600 animate-pulse" />
            ) : isSuccessComplete ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[2.5]" />
            ) : (
              <Clock className="w-3.5 h-3.5 text-amber-600" />
            )}
          </span>
        </span>

        {/* Desktop Compact Status Label */}
        <span className={`hidden sm:inline text-xs font-semibold whitespace-nowrap ${desktopLabelTone}`}>
          {desktopLabel}
        </span>
      </button>

      {modalContent}
    </>
  );
}
