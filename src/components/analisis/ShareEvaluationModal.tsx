'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  MessageCircle,
  Copy,
  Check,
  Send,
  ExternalLink,
  FileText,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { PerformerStudentItem } from '@/app/(protected)/analisis/types';
import {
  getStudentEvaluationLinkAction,
  sendEvaluationViaWahaAction,
} from '@/app/(protected)/analisis/actions';
import type { BulkEvaluationRecipientPreview } from '@/lib/whatsapp/monthlyEvaluationNotificationService';
import { displayPhoneNumber } from '@/lib/whatsapp/utils';
import { maskStudentName } from './privacyUtils';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import DuplicateSendConfirmModal from './DuplicateSendConfirmModal';

interface ShareEvaluationModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: PerformerStudentItem | null;
  isPrivacyMode: boolean;
  targetMonth?: number;
  targetYear?: number;
}

export default function ShareEvaluationModal({
  isOpen,
  onClose,
  student,
  isPrivacyMode,
  targetMonth,
  targetYear,
}: ShareEvaluationModalProps) {
  const [loading, setLoading] = useState(false);
  const [evaluationUrl, setEvaluationUrl] = useState('');
  const [messageText, setMessageText] = useState('');
  const [parentPhone, setParentPhone] = useState<string | null>(null);
  const [monthLabel, setMonthLabel] = useState<string>('');
  const [alreadySent, setAlreadySent] = useState<boolean>(false);
  const [lastSentAt, setLastSentAt] = useState<string | undefined>(undefined);
  const [recipients, setRecipients] = useState<BulkEvaluationRecipientPreview[]>([]);
  const [activeRecipientKey, setActiveRecipientKey] = useState<string | undefined>(undefined);
  const [confirmResendOpen, setConfirmResendOpen] = useState<boolean>(false);
  const [isCopied, setIsCopied] = useState(false);
  const [wahaSending, setWahaSending] = useState(false);
  const [mounted, setMounted] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const [wahaStatus, setWahaStatus] = useState<{
    sent: boolean;
    success?: boolean;
    error?: string;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isDialogActive = Boolean(isOpen && student);
  useBodyModalLock(isDialogActive);
  useFocusTrap(isDialogActive && !confirmResendOpen, modalRef, onClose);

  useEffect(() => {
    if (isOpen && student) {
      setLoading(true);
      setWahaStatus(null);
      setIsCopied(false);
      setConfirmResendOpen(false);
      setAlreadySent(false);
      setLastSentAt(undefined);
      setRecipients([]);
      setActiveRecipientKey(undefined);

      getStudentEvaluationLinkAction(student.studentId, targetMonth, targetYear)
        .then((res) => {
          if (res.success && 'url' in res && res.url) {
            const list = 'recipients' in res && Array.isArray(res.recipients) ? res.recipients : [];
            const primary = list.find((r) => r.hasPhone) || list[0];
            setRecipients(list);
            setActiveRecipientKey(primary?.recipientKey);
            setEvaluationUrl(primary?.evaluationUrl || res.url);
            setMessageText(primary?.messageText || res.messageText || '');
            setParentPhone(primary?.parentPhone ?? res.parentPhone ?? student.parentPhone ?? null);
            setMonthLabel('monthLabel' in res && res.monthLabel ? res.monthLabel : '');
            setAlreadySent(Boolean(primary ? primary.alreadySent : 'alreadySent' in res && res.alreadySent));
            setLastSentAt(primary ? primary.lastSentAt : 'lastSentAt' in res ? res.lastSentAt : undefined);
          } else if (!res.success && 'error' in res && res.error) {
            setWahaStatus({ sent: true, success: false, error: res.error });
          }
        })
        .catch((err) => {
          console.error('Error fetching evaluation link:', err);
          setWahaStatus({ sent: true, success: false, error: err?.message || 'Gagal membuat tautan.' });
        })
        .finally(() => {
          setLoading(false);
        });
    } else {
      setEvaluationUrl('');
      setMessageText('');
      setWahaStatus(null);
      setConfirmResendOpen(false);
      setRecipients([]);
      setActiveRecipientKey(undefined);
    }
  }, [isOpen, student, targetMonth, targetYear]);

  if (!isOpen || !student || !mounted) return null;

  const displayName = maskStudentName(student.fullName, isPrivacyMode);

  const handleSelectRecipient = (rec: BulkEvaluationRecipientPreview) => {
    setActiveRecipientKey(rec.recipientKey);
    setEvaluationUrl(rec.evaluationUrl);
    setMessageText(rec.messageText);
    setParentPhone(rec.parentPhone);
    setAlreadySent(rec.alreadySent);
    setLastSentAt(rec.lastSentAt);
    setConfirmResendOpen(false);
    setWahaStatus(null);
  };

  const handleCopy = async () => {
    if (!messageText) return;
    try {
      await navigator.clipboard.writeText(messageText);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2500);
    } catch (err) {
      console.error('Failed to copy message:', err);
    }
  };

  const handleOpenWhatsApp = () => {
    if (!parentPhone) return;
    const formattedPhone = parentPhone.startsWith('0') ? '62' + parentPhone.slice(1) : parentPhone;
    const waUrl = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(messageText)}`;
    window.open(waUrl, '_blank');
  };

  const executeWahaSend = async (allowResend: boolean) => {
    setConfirmResendOpen(false);
    setWahaSending(true);
    setWahaStatus(null);

    try {
      const res = await sendEvaluationViaWahaAction(student.studentId, targetMonth, targetYear, {
        allowResend,
        recipientKey: activeRecipientKey,
      });
      if (res.success) {
        const nowIso = new Date().toISOString();
        setAlreadySent(true);
        setLastSentAt(nowIso);
        setRecipients((prev) =>
          prev.map((r) =>
            r.recipientKey === activeRecipientKey
              ? { ...r, alreadySent: true, lastSentAt: nowIso }
              : r
          )
        );
        setWahaStatus({ sent: true, success: true });
      } else {
        setWahaStatus({
          sent: true,
          success: false,
          error: ('error' in res && res.error) || 'Gagal mengirim pesan WAHA.',
        });
      }
    } catch (err: any) {
      setWahaStatus({
        sent: true,
        success: false,
        error: err.message || 'Terjadi kesalahan saat memicu gateway WAHA.',
      });
    } finally {
      setWahaSending(false);
    }
  };

  const handleSendViaWaha = () => {
    if (alreadySent) {
      setConfirmResendOpen(true);
      return;
    }
    executeWahaSend(false);
  };

  const formattedLastSentAt = lastSentAt
    ? new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      }).format(new Date(lastSentAt))
    : '';

  const activeRecipient =
    recipients.find((r) => r.recipientKey === activeRecipientKey) || recipients[0];

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in font-sans"
          onClick={(e) => {
            if (e.target === e.currentTarget && !confirmResendOpen) onClose();
          }}
        >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-eval-modal-title"
        className="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95"
      >
        {/* Header Modal */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-xs border border-emerald-200/60">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div>
              <h3 id="share-eval-modal-title" className="text-sm sm:text-base font-bold text-slate-900">
                Kirim Lembar Evaluasi via WhatsApp
              </h3>
              <p className="text-xs text-slate-500 break-words">
                Santri: <strong className="text-slate-700">{displayName}</strong>
                {student.generationName || student.className
                  ? ` (${student.generationName || student.className})`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal bagikan evaluasi"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center text-sm cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Isi Modal: Preview Teks Pesan & Link */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
              <span className="text-xs font-medium">Membuat tautan evaluasi zero-login...</span>
            </div>
          ) : (
            <>
              {/* Switcher jika Santri memiliki >= 2 Kontak Orang Tua terpisah */}
              {recipients.length > 1 && (
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                    Pilih Kontak Orang Tua Tujuan:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {recipients.map((rec) => {
                      const isActive = rec.recipientKey === activeRecipientKey;
                      return (
                        <button
                          key={rec.recipientKey}
                          type="button"
                          onClick={() => handleSelectRecipient(rec)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                            isActive
                              ? 'bg-teal-50 border-teal-300 text-teal-900'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span>{rec.parentSalutation}</span>
                          {rec.parentPhone && (
                            <span className="text-[11px] font-mono text-slate-500">
                              ({displayPhoneNumber(rec.parentPhone)})
                            </span>
                          )}
                          {rec.alreadySent && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Indikator Ringkas Status Terkirim (Konfirmasi pindah ke Modal Terpisah) */}
              {alreadySent && (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    Sudah Terkirim{monthLabel ? ` (${monthLabel})` : ''}
                    {formattedLastSentAt ? ` • ${formattedLastSentAt}` : ''}
                  </span>
                </div>
              )}

              {/* Preview Box Pesan */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
                  Format Pesan Siap Kirim (Dilengkapi Tautan Zero-Login):
                </span>
                <div className="p-3.5 rounded-2xl bg-emerald-50/40 border border-emerald-200/70 font-mono text-xs text-slate-800 whitespace-pre-wrap break-words [overflow-wrap:anywhere] overflow-hidden leading-relaxed select-all">
                  {messageText || 'Memuat pesan...'}
                </div>
              </div>

              {/* Status WAHA Feedback */}
              {wahaStatus && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                    wahaStatus.success
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border-rose-200'
                  }`}
                >
                  {wahaStatus.success ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Berhasil dikirim ke nomor WhatsApp orang tua melalui WAHA!</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{wahaStatus.error}</span>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Modal Actions */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/80 flex flex-col sm:flex-row items-center justify-between gap-2 rounded-b-3xl">
          <div className="w-full sm:w-auto flex items-center gap-2">
            {/* Tombol Salin Pesan */}
            <button
              type="button"
              disabled={loading || !messageText}
              onClick={handleCopy}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200 shadow-2xs transition-all cursor-pointer disabled:opacity-50"
            >
              {isCopied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Tersalin!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Salin Pesan</span>
                </>
              )}
            </button>

            {/* Tombol Buka Lembar Evaluasi Langsung */}
            {evaluationUrl && (
              <a
                href={evaluationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200 shadow-2xs transition-all"
                title="Buka pratinjau lembar evaluasi di tab baru"
              >
                <FileText className="w-3.5 h-3.5 text-teal-600" />
                <span className="hidden sm:inline">Pratinjau Lembar</span>
              </a>
            )}
          </div>

          <div className="w-full sm:w-auto flex items-center gap-2">
            {/* Tombol Kirim via WAHA Gateway */}
            <button
              type="button"
              disabled={loading || wahaSending || !parentPhone}
              onClick={handleSendViaWaha}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-2xs transition-all active:scale-95 cursor-pointer disabled:opacity-50"
            >
              {wahaSending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>Kirim via WAHA</span>
            </button>

            {/* Tombol Buka WhatsApp Web / App */}
            {parentPhone && (
              <button
                type="button"
                disabled={loading || !messageText}
                onClick={handleOpenWhatsApp}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs transition-all active:scale-95 cursor-pointer disabled:opacity-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka WhatsApp</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
        document.body
      )}

      <DuplicateSendConfirmModal
        isOpen={Boolean(confirmResendOpen && activeRecipient)}
        periodLabel={monthLabel || 'periode ini'}
        duplicates={
          activeRecipient
            ? [
                {
                  recipientKey: activeRecipient.recipientKey,
                  parentSalutation: activeRecipient.parentSalutation,
                  parentPhone: activeRecipient.parentPhone,
                  lastSentAt: activeRecipient.lastSentAt,
                  childrenCount: activeRecipient.children.length,
                },
              ]
            : []
        }
        unsentCount={0}
        totalSelectedCount={1}
        onCancel={() => setConfirmResendOpen(false)}
        onConfirmResendAll={() => executeWahaSend(true)}
      />
    </>
  );
}
