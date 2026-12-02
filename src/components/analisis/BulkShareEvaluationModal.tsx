'use client';

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  MessageCircle,
  Send,
  Search,
  Check,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Calendar,
  Users,
  PhoneOff,
  Clock,
} from 'lucide-react';
import { getBulkEvaluationSharePreviewAction } from '@/app/(protected)/analisis/actions';
import { enqueueBulkEvaluationsViaWahaAction } from '@/app/(protected)/analisis/report-queue-actions';
import type { BulkEvaluationRecipientPreview } from '@/lib/whatsapp/monthlyEvaluationNotificationService';
import { displayPhoneNumber } from '@/lib/whatsapp/utils';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useToast } from '@/components/ui/Toast';
import CustomSelect from '@/components/ui/CustomSelect';
import DuplicateSendConfirmModal from './DuplicateSendConfirmModal';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

interface BulkShareEvaluationModalProps {
  isOpen: boolean;
  onClose: () => void;
  studentIds: string[];
  initialMonth: number;
  initialYear: number;
  scopeName?: string;
}

function formatJakartaTimestampShort(isoString?: string): string {
  if (!isoString) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(isoString));
  } catch {
    return '';
  }
}

export default function BulkShareEvaluationModal({
  isOpen,
  onClose,
  studentIds,
  initialMonth,
  initialYear,
  scopeName,
}: BulkShareEvaluationModalProps) {
  const toast = useToast();
  const [mounted, setMounted] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);

  const [selectedMonth, setSelectedMonth] = useState<number>(initialMonth);
  const [selectedYear, setSelectedYear] = useState<number>(initialYear);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<BulkEvaluationRecipientPreview[]>([]);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedPreviewKey, setExpandedPreviewKey] = useState<string | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const cardRefCallbacksRef = useRef<
    Map<string, (el: HTMLDivElement | null) => void>
  >(new Map());
  const pendingAnchorRef = useRef<{ key: string; beforeTop: number } | null>(null);

  const [isSending, setIsSending] = useState<boolean>(false);
  const [duplicateConfirmTargets, setDuplicateConfirmTargets] = useState<
    BulkEvaluationRecipientPreview[] | null
  >(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    pendingAnchorRef.current = null;
    setExpandedPreviewKey(null);
    if (isOpen) {
      setSelectedMonth(initialMonth);
      setSelectedYear(initialYear);
      setSearchQuery('');
      setDuplicateConfirmTargets(null);
    }
  }, [isOpen, initialMonth, initialYear]);

  useBodyModalLock(isOpen);
  useFocusTrap(
    isOpen && !(duplicateConfirmTargets && duplicateConfirmTargets.length > 0),
    modalRef,
    () => {
      if (!isSending) onClose();
    }
  );

  // Opsi Bulan Rapor (12 bulan terakhir hingga bulan berjalan)
  const monthOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string; month: number; year: number }> = [];
    const seen = new Set<string>();
    const addOpt = (m: number, y: number) => {
      const val = `${y}-${m}`;
      if (seen.has(val)) return;
      seen.add(val);
      opts.push({
        value: val,
        label: `${MONTH_NAMES_ID[m - 1]} ${y}`,
        month: m,
        year: y,
      });
    };

    const baseDate = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
      addOpt(d.getMonth() + 1, d.getFullYear());
    }
    addOpt(initialMonth, initialYear);
    return opts.sort((a, b) => (b.year !== a.year ? b.year - a.year : b.month - a.month));
  }, [initialMonth, initialYear]);

  // Ambil daftar penerima per orang tua ketika modal dibuka atau bulan berubah
  useEffect(() => {
    if (!isOpen || studentIds.length === 0) return;

    let isCancelled = false;
    pendingAnchorRef.current = null;
    setExpandedPreviewKey(null);
    setLoading(true);
    setLoadError(null);
    setDuplicateConfirmTargets(null);

    getBulkEvaluationSharePreviewAction(studentIds, selectedMonth, selectedYear)
      .then((res) => {
        if (isCancelled) return;
        if (!res.success || !('recipients' in res)) {
          setLoadError(
            'error' in res && res.error ? res.error : 'Gagal memuat daftar penerima orang tua.'
          );
          setRecipients([]);
          setCheckedKeys(new Set());
          return;
        }

        const list = res.recipients || [];
        setRecipients(list);

        // Default tercentang: semua orang tua yang punya nomor WA dan BELUM terkirim di periode ini
        const defaultChecked = new Set(
          list.filter((r) => r.hasPhone && !r.alreadySent).map((r) => r.recipientKey)
        );
        setCheckedKeys(defaultChecked);
      })
      .catch((err) => {
        if (isCancelled) return;
        console.error('Error loading bulk share preview:', err);
        setLoadError(err?.message || 'Terjadi kesalahan saat menyiapkan daftar orang tua.');
      })
      .finally(() => {
        if (!isCancelled) setLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [isOpen, studentIds, selectedMonth, selectedYear]);

  const filteredRecipients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recipients;
    return recipients.filter(
      (r) =>
        r.parentName.toLowerCase().includes(q) ||
        r.parentSalutation.toLowerCase().includes(q) ||
        (r.parentPhone && r.parentPhone.includes(q)) ||
        r.children.some(
          (c) =>
            c.fullName.toLowerCase().includes(q) ||
            c.generationName.toLowerCase().includes(q) ||
            c.className.toLowerCase().includes(q)
        )
    );
  }, [recipients, searchQuery]);

  useEffect(() => {
    if (loading || !expandedPreviewKey) return;
    const isExpandedRecipientVisible = filteredRecipients.some(
      (r) => r.recipientKey === expandedPreviewKey
    );
    if (!isExpandedRecipientVisible) {
      pendingAnchorRef.current = null;
      setExpandedPreviewKey(null);
    }
  }, [filteredRecipients, expandedPreviewKey, loading]);

  const getCardRef = useCallback((key: string) => {
    let cb = cardRefCallbacksRef.current.get(key);
    if (!cb) {
      cb = (el: HTMLDivElement | null) => {
        if (el) {
          cardRefs.current.set(key, el);
        } else {
          cardRefs.current.delete(key);
        }
      };
      cardRefCallbacksRef.current.set(key, cb);
    }
    return cb;
  }, []);

  useIsomorphicLayoutEffect(() => {
    const anchor = pendingAnchorRef.current;
    pendingAnchorRef.current = null;
    if (!anchor || anchor.key !== expandedPreviewKey) return;

    const container = listContainerRef.current;
    const el = cardRefs.current.get(anchor.key);
    if (!container || !el) return;

    const afterTop = el.getBoundingClientRect().top;
    const delta = afterTop - anchor.beforeTop;
    if (Math.abs(delta) > 1) {
      container.scrollTop += delta;
    }
  }, [expandedPreviewKey]);

  const stats = useMemo(() => {
    const withPhone = recipients.filter((r) => r.hasPhone);
    const alreadySentCount = withPhone.filter((r) => r.alreadySent).length;
    const readyUnsentCount = withPhone.length - alreadySentCount;
    const noPhoneCount = recipients.length - withPhone.length;
    return {
      totalParents: recipients.length,
      alreadySentCount,
      readyUnsentCount,
      noPhoneCount,
      selectedCount: checkedKeys.size,
    };
  }, [recipients, checkedKeys]);

  if (!isOpen || !mounted) return null;

  const isRowEffectivelySent = (r: BulkEvaluationRecipientPreview) => r.alreadySent;

  const handleToggleRecipient = (key: string, hasPhone: boolean) => {
    if (!hasPhone || isSending) return;
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSelectUnsentOnly = () => {
    if (isSending) return;
    setCheckedKeys(
      new Set(
        recipients
          .filter((r) => r.hasPhone && !isRowEffectivelySent(r))
          .map((r) => r.recipientKey)
      )
    );
  };

  const handleSelectAllWithPhone = () => {
    if (isSending) return;
    setCheckedKeys(new Set(recipients.filter((r) => r.hasPhone).map((r) => r.recipientKey)));
  };

  const handleClearAll = () => {
    if (isSending) return;
    setCheckedKeys(new Set());
  };

  const togglePreviewExpand = (key: string) => {
    const prev = expandedPreviewKey;
    const next = prev === key ? null : key;
    if (next !== null && prev !== null && next !== prev) {
      const targetEl = cardRefs.current.get(next);
      if (targetEl) {
        pendingAnchorRef.current = {
          key: next,
          beforeTop: targetEl.getBoundingClientRect().top,
        };
      } else {
        pendingAnchorRef.current = null;
      }
    } else {
      pendingAnchorRef.current = null;
    }
    setExpandedPreviewKey(next);
  };

  const executeDispatchQueue = async (
    targets: BulkEvaluationRecipientPreview[],
    allowResendDuplicates: boolean
  ) => {
    if (targets.length === 0) return;

    setDuplicateConfirmTargets(null);
    setIsSending(true);

    try {
      const res = await enqueueBulkEvaluationsViaWahaAction({
        studentIds,
        selectedRecipientKeys: targets.map((t) => t.recipientKey),
        allowResend: allowResendDuplicates,
        targetMonth: selectedMonth,
        targetYear: selectedYear,
      });

      if (!res.success) {
        toast.error(
          ('error' in res && res.error) || 'Gagal memasukkan antrean pengiriman rapor.'
        );
        return;
      }

      if (res.enqueuedCount === 0) {
        toast.info(
          'Semua kontak terpilih sudah menerima rapor periode ini. Tidak ada antrean baru yang dibuat.'
        );
        onClose();
        return;
      }

      // Bersihkan penanda ack widget bila sebelumnya user menutup ringkasan batch lama, lalu segarkan Header Widget
      window.dispatchEvent(
        new CustomEvent('report-queue:updated', { detail: { batchId: res.batchId } })
      );

      // Pemicu gelombang pertama berjalan asinkron di server (bebas blocking UI, tetap dijaga Redis Lock & jeda 6-12 dtk/pesan)
      void fetch('/api/whatsapp/report-queue/kick', {
        method: 'POST',
        keepalive: true,
      }).catch(() => {});

      toast.success(
        `${res.enqueuedCount} pesan link rapor masuk antrean bertahap (6–12 dtk/pesan). Progres dapat dipantau di ikon pojok kanan atas.`
      );
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Terjadi kesalahan saat menyiapkan antrean pengiriman.');
    } finally {
      setIsSending(false);
    }
  };

  const handleClickSend = () => {
    if (isSending || checkedKeys.size === 0) return;
    const selectedTargets = recipients.filter(
      (r) => r.hasPhone && checkedKeys.has(r.recipientKey)
    );
    if (selectedTargets.length === 0) {
      toast.warning('Pilih minimal 1 orang tua dengan nomor WhatsApp yang valid.');
      return;
    }

    // Deteksi apakah ada kontak yang sudah berstatus Terkirim pada periode ini
    const duplicates = selectedTargets.filter((r) => isRowEffectivelySent(r));
    if (duplicates.length > 0) {
      setDuplicateConfirmTargets(duplicates);
      return;
    }

    executeDispatchQueue(selectedTargets, false);
  };

  const activePeriodLabel =
    MONTH_NAMES_ID[selectedMonth - 1]
      ? `${MONTH_NAMES_ID[selectedMonth - 1]} ${selectedYear}`
      : `${selectedMonth}/${selectedYear}`;

  const selectedAllWithPhone = recipients.filter(
    (r) => r.hasPhone && checkedKeys.has(r.recipientKey)
  );
  const unsentTargetsOnly = selectedAllWithPhone.filter((r) => !isRowEffectivelySent(r));

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200 font-sans"
          onClick={(e) => {
            if (
              e.target === e.currentTarget &&
              !isSending &&
              !(duplicateConfirmTargets && duplicateConfirmTargets.length > 0)
            ) {
              onClose();
            }
          }}
        >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-wa-share-title"
        className="bg-white w-full max-w-2xl rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] overflow-hidden"
      >
        {/* Header Modal */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-start justify-between gap-3 bg-gradient-to-r from-emerald-50/60 via-white to-teal-50/40">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-2xs shrink-0">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="bulk-wa-share-title"
                className="text-sm sm:text-base font-black text-slate-900 truncate"
              >
                Kirim Link Rapor via WhatsApp (Massal)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {scopeName ? `${scopeName} • ` : ''}
                1 pesan terpadu per orang tua (otomatis konsolidasi seluruh anak)
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSending}
            onClick={onClose}
            aria-label="Tutup modal kirim massal"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer transition-colors disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controls Bar: Period Month Selector + Search + Stats */}
        <div className="p-3.5 sm:px-5 sm:py-3.5 border-b border-slate-100 bg-slate-50/60 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 shrink-0">
                <Calendar className="w-3.5 h-3.5 text-teal-600" />
                Bulan Rapor:
              </span>
              <div className="min-w-[170px]">
                <CustomSelect
                  value={`${selectedYear}-${selectedMonth}`}
                  disabled={isSending || loading}
                  onChange={(val) => {
                    const [yStr, mStr] = String(val).split('-');
                    const y = Number(yStr);
                    const m = Number(mStr);
                    if (y && m) {
                      setSelectedYear(y);
                      setSelectedMonth(m);
                    }
                  }}
                  options={monthOptions.map((o) => ({ value: o.value, label: o.label }))}
                  size="sm"
                />
              </div>
            </div>

            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama orang tua / santri..."
                className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-2.5 py-0.5 font-bold text-slate-700">
                <Users className="w-3 h-3 text-teal-600" />
                {stats.totalParents} Orang Tua
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 font-bold text-teal-800">
                Siap Kirim: {stats.readyUnsentCount}
              </span>
              {stats.alreadySentCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-bold text-emerald-800">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  Terkirim: {stats.alreadySentCount}
                </span>
              )}
              {stats.noPhoneCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-bold text-amber-800">
                  <PhoneOff className="w-3 h-3 text-amber-600" />
                  Tanpa WA: {stats.noPhoneCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 font-bold">
              <button
                type="button"
                disabled={isSending || loading}
                onClick={handleSelectUnsentOnly}
                className="text-teal-700 hover:underline cursor-pointer disabled:opacity-40"
              >
                Pilih Belum Terkirim
              </button>
              {stats.alreadySentCount > 0 && (
                <>
                  <span className="text-slate-300">•</span>
                  <button
                    type="button"
                    disabled={isSending || loading}
                    onClick={handleSelectAllWithPhone}
                    className="text-amber-700 hover:underline cursor-pointer disabled:opacity-40"
                  >
                    Pilih Semua (+Terkirim)
                  </button>
                </>
              )}
              <span className="text-slate-300">•</span>
              <button
                type="button"
                disabled={isSending || loading}
                onClick={handleClearAll}
                className="text-slate-500 hover:underline cursor-pointer disabled:opacity-40"
              >
                Kosongkan
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Recipient Cards List */}
        <div ref={listContainerRef} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
              <p className="text-xs font-semibold">
                Menghitung status rapor {activePeriodLabel} &amp; mengelompokkan orang tua...
              </p>
            </div>
          ) : loadError ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 flex items-center gap-2.5 text-xs text-rose-800">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              <span>{loadError}</span>
            </div>
          ) : filteredRecipients.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-xs font-semibold text-slate-500">
              Tidak ada penerima orang tua yang cocok dengan pencarian.
            </div>
          ) : (
            filteredRecipients.map((recipient) => {
              const isSent = isRowEffectivelySent(recipient);
              const isQueuedInProgress =
                recipient.lastSendStatus === 'QUEUED' || recipient.lastSendStatus === 'SENDING';
              const isChecked = checkedKeys.has(recipient.recipientKey);
              const isExpanded = expandedPreviewKey === recipient.recipientKey;

              return (
                <div
                  key={recipient.recipientKey}
                  ref={getCardRef(recipient.recipientKey)}
                  className={`rounded-2xl border p-3 sm:p-3.5 transition ${
                    !recipient.hasPhone
                      ? 'border-slate-200 bg-slate-50/70 opacity-75'
                      : isChecked
                        ? 'border-teal-300 bg-teal-50/35 shadow-2xs'
                        : isSent
                          ? 'border-emerald-200/80 bg-emerald-50/20'
                          : 'border-slate-200 bg-white'
                  }`}
                >
                  {/* Parent Header Row */}
                  <div className="flex items-start justify-between gap-2.5">
                    <button
                      type="button"
                      disabled={!recipient.hasPhone || isSending}
                      onClick={() => handleToggleRecipient(recipient.recipientKey, recipient.hasPhone)}
                      className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <div
                        className={`mt-0.5 w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 transition ${
                          !recipient.hasPhone
                            ? 'bg-slate-200 border-slate-300 text-slate-400'
                            : isChecked
                              ? 'bg-teal-600 border-teal-600 text-white'
                              : 'bg-white border-slate-300'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <span className="block text-xs sm:text-sm font-extrabold text-slate-900 break-words leading-snug">
                          {recipient.parentSalutation}
                        </span>
                        <span className="block text-[11px] font-mono font-medium text-slate-500">
                          {recipient.parentPhone
                            ? displayPhoneNumber(recipient.parentPhone)
                            : 'Nomor WA kosong'}
                        </span>
                      </div>
                    </button>

                    {/* Status Badge */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!recipient.hasPhone ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                          No. WA Kosong
                        </span>
                      ) : isQueuedInProgress ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                          <Clock className="w-3 h-3 text-teal-600" />
                          <span>Dalam Antrean</span>
                        </span>
                      ) : isSent ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>
                            Terkirim
                            {recipient.lastSentAt
                              ? ` • ${formatJakartaTimestampShort(recipient.lastSentAt)}`
                              : ''}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                          Belum Terkirim
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Daftar Anak Milik Orang Tua Ini (jenjang ringkas agar nama santri selalu terbaca di layar kecil) */}
                  <div className="mt-2 sm:ml-7 space-y-1.5">
                    {recipient.children.map((child) => (
                      <div
                        key={child.studentId}
                        className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-2.5 py-2 text-xs space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-slate-800 leading-snug break-words min-w-0 flex-1">
                            {child.fullName}
                          </span>
                          <span
                            className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold shrink-0 border ${
                              child.status === 'TOP'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : child.status === 'STABLE'
                                  ? 'bg-blue-50 text-blue-800 border-blue-200'
                                  : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}
                          >
                            {child.statusLabel}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-600">{child.generationName}</span>
                          {!child.isInSelectedScope && (
                            <span className="rounded-md bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 text-[11px] font-bold text-indigo-700">
                              Lintas Kelas
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Toggle Pratinjau Pesan & Link */}
                  <div className="mt-2 sm:ml-7 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => togglePreviewExpand(recipient.recipientKey)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 hover:text-teal-800 cursor-pointer"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>Sembunyikan Pratinjau Pesan</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          <span>Lihat Pratinjau Pesan WA</span>
                        </>
                      )}
                    </button>

                    <a
                      href={recipient.evaluationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-teal-700"
                    >
                      <span>Buka Lembar</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  {isExpanded && (
                    <div className="mt-2 sm:ml-7 rounded-xl bg-emerald-50/40 border border-emerald-200/70 p-2.5 font-mono text-[11px] text-slate-800 whitespace-pre-wrap break-words [overflow-wrap:anywhere] overflow-hidden leading-relaxed">
                      {recipient.messageText}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-b-3xl">
          <p className="text-xs font-semibold text-slate-600">
            Terpilih:{' '}
            <strong className="text-teal-700 font-black">{stats.selectedCount} Orang Tua</strong> •
            Periode {activePeriodLabel}
          </p>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSending}
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={isSending || loading || stats.selectedCount === 0}
              onClick={handleClickSend}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition active:scale-95 cursor-pointer disabled:opacity-50"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {isSending ? 'Mengirim...' : `Kirim Sekarang (${stats.selectedCount})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
        document.body
      )}

      <DuplicateSendConfirmModal
        isOpen={Boolean(duplicateConfirmTargets && duplicateConfirmTargets.length > 0)}
        periodLabel={activePeriodLabel}
        duplicates={(duplicateConfirmTargets || []).map((dup) => ({
          recipientKey: dup.recipientKey,
          parentSalutation: dup.parentSalutation,
          parentPhone: dup.parentPhone,
          lastSentAt: dup.lastSentAt,
          childrenCount: dup.children.length,
        }))}
        unsentCount={unsentTargetsOnly.length}
        totalSelectedCount={selectedAllWithPhone.length}
        onCancel={() => setDuplicateConfirmTargets(null)}
        onSkipDuplicatesAndSend={() => {
          setCheckedKeys(new Set(unsentTargetsOnly.map((u) => u.recipientKey)));
          executeDispatchQueue(unsentTargetsOnly, false);
        }}
        onConfirmResendAll={() => executeDispatchQueue(selectedAllWithPhone, true)}
      />
    </>
  );
}
