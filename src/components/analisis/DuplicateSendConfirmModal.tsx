'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Send, SkipForward, X } from 'lucide-react';
import { displayPhoneNumber } from '@/lib/whatsapp/utils';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';

export interface DuplicateConfirmRecipientItem {
  recipientKey: string;
  parentSalutation: string;
  parentPhone: string | null;
  lastSentAt?: string;
  childrenCount: number;
}

interface DuplicateSendConfirmModalProps {
  isOpen: boolean;
  periodLabel: string;
  duplicates: DuplicateConfirmRecipientItem[];
  unsentCount: number;
  totalSelectedCount: number;
  onCancel: () => void;
  onSkipDuplicatesAndSend?: () => void;
  onConfirmResendAll: () => void;
}

function formatSentTimeShort(iso?: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export default function DuplicateSendConfirmModal({
  isOpen,
  periodLabel,
  duplicates,
  unsentCount,
  totalSelectedCount,
  onCancel,
  onSkipDuplicatesAndSend,
  onConfirmResendAll,
}: DuplicateSendConfirmModalProps) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const active = Boolean(isOpen && mounted && duplicates.length > 0);
  useBodyModalLock(active);
  useFocusTrap(active, panelRef, onCancel);

  if (!active) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9990] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/65 backdrop-blur-xs animate-in fade-in duration-200 font-sans"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dup-send-confirm-title"
        aria-describedby="dup-send-confirm-desc"
        className="relative w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-200"
      >
        {/* Mobile Drag Handle */}
        <div className="sm:hidden flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        {/* Close Button */}
        <button
          type="button"
          onClick={onCancel}
          aria-label="Tutup dialog peringatan kirim ganda"
          className="absolute right-3.5 top-3.5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header Centered Warning */}
        <div className="px-5 pt-5 pb-4 text-center space-y-2.5 border-b border-slate-100 bg-gradient-to-b from-amber-50/70 via-amber-50/30 to-white">
          <div className="w-12 h-12 rounded-2xl mx-auto bg-amber-100 text-amber-700 border border-amber-200/80 flex items-center justify-center shadow-2xs">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3
              id="dup-send-confirm-title"
              className="text-base font-black text-slate-900 leading-snug"
            >
              Peringatan Kirim Ganda
            </h3>
            <p
              id="dup-send-confirm-desc"
              className="text-xs text-slate-600 leading-relaxed max-w-sm mx-auto"
            >
              {duplicates.length === 1 ? (
                <>
                  Kontak ini sudah pernah menerima link rapor periode{' '}
                  <strong className="text-slate-800">{periodLabel}</strong>. Kirim ulang akan
                  mengirim pesan kedua ke nomor yang sama.
                </>
              ) : (
                <>
                  Sebanyak <strong className="text-amber-800">{duplicates.length} kontak</strong>{' '}
                  sudah pernah menerima link rapor periode{' '}
                  <strong className="text-slate-800">{periodLabel}</strong>. Periksa daftar di bawah
                  sebelum melanjutkan:
                </>
              )}
            </p>
          </div>
        </div>

        {/* Duplicate Recipients Breakdown */}
        <div className="px-5 py-3.5 overflow-y-auto flex-1 space-y-2">
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 divide-y divide-slate-200/70 max-h-52 overflow-y-auto">
            {duplicates.map((item) => {
              const sentTime = formatSentTimeShort(item.lastSentAt);
              return (
                <div
                  key={item.recipientKey}
                  className="px-3.5 py-2.5 flex items-start justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs font-extrabold text-slate-900 break-words leading-snug">
                      {item.parentSalutation}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {item.parentPhone ? displayPhoneNumber(item.parentPhone) : '-'}
                      {item.childrenCount > 0 ? ` • ${item.childrenCount} Ananda` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>{sentTime || 'Terkirim'}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Clean Action Buttons */}
        <div className="p-4 sm:px-5 sm:pb-5 border-t border-slate-100 bg-slate-50/80 space-y-2">
          {unsentCount > 0 && onSkipDuplicatesAndSend && (
            <button
              type="button"
              onClick={onSkipDuplicatesAndSend}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition active:scale-[0.99] cursor-pointer"
            >
              <SkipForward className="w-4 h-4 shrink-0" />
              <span>Lewati yang Terkirim &amp; Kirim Baru ({unsentCount})</span>
            </button>
          )}

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 min-h-[42px] inline-flex items-center justify-center rounded-xl bg-white hover:bg-slate-100 border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onConfirmResendAll}
              className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition active:scale-[0.99] cursor-pointer"
            >
              <Send className="w-3.5 h-3.5 shrink-0" />
              <span>
                {unsentCount > 0
                  ? `Tetap Kirim Semua (${totalSelectedCount})`
                  : totalSelectedCount > 1
                    ? `Tetap Kirim Ulang (${totalSelectedCount})`
                    : 'Tetap Kirim Ulang'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
