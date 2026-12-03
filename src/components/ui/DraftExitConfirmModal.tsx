'use client';

import React, { useEffect, useId, useRef } from 'react';
import { BookmarkCheck, PenLine, Trash2, X } from 'lucide-react';

interface DraftExitConfirmModalProps {
  isOpen: boolean;
  title?: string;
  description?: string;
  saveDraftLabel?: string;
  saveDraftHint?: string;
  discardLabel?: string;
  discardHint?: string;
  continueLabel?: string;
  onSaveDraft: () => void;
  onDiscard: () => void;
  onContinueEditing: () => void;
}

/**
 * Modal konfirmasi 3-opsi ala Instagram saat pengguna hendak keluar
 * dari form / proses pengisian yang belum disimpan final ke server:
 * 1. Simpan Draft (simpan lokal & keluar)
 * 2. Hapus (buang isian/draft & keluar)
 * 3. Teruskan Mengedit (tetap berada di halaman edit)
 */
export default function DraftExitConfirmModal({
  isOpen,
  title = 'Simpan perubahan sebagai draft?',
  description = 'Anda sedang berada di tengah pengisian. Jika keluar sekarang tanpa menyimpan, pilih apakah ingin menyimpan draft sementara atau menghapus perubahan.',
  saveDraftLabel = 'Simpan Draft',
  saveDraftHint = 'Simpan isian sementara agar bisa dilanjutkan nanti',
  discardLabel = 'Hapus',
  discardHint = 'Buang perubahan yang belum dikirim ke server',
  continueLabel = 'Lanjutkan Mengedit',
  onSaveDraft,
  onDiscard,
  onContinueEditing,
}: DraftExitConfirmModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(e) => {
        e.preventDefault();
        onContinueEditing();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onContinueEditing();
        }
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-3xl bg-white p-0 text-slate-900 shadow-2xl border border-slate-200/90 backdrop:bg-slate-900/60 backdrop:backdrop-blur-xs open:animate-in open:fade-in open:zoom-in-95"
    >
      <div className="relative p-5 sm:p-6 pb-4 text-center border-b border-slate-100">
        <button
          type="button"
          onClick={onContinueEditing}
          aria-label="Tutup dialog dan teruskan mengedit"
          className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="w-11 h-11 rounded-2xl bg-teal-50 border border-teal-200/80 text-teal-700 flex items-center justify-center mx-auto mb-3 shadow-2xs">
          <BookmarkCheck className="w-5 h-5" />
        </div>

        <h1 id={titleId} className="text-base font-extrabold text-slate-900 tracking-tight px-6">
          {title}
        </h1>
        <p id={descId} className="text-xs text-slate-500 mt-1.5 leading-relaxed">
          {description}
        </p>
      </div>

      {/* Daftar 3 Opsi Vertikal (Ergonomis mobile & desktop) */}
      <div className="divide-y divide-slate-100 flex flex-col">
        <button
          type="button"
          onClick={onSaveDraft}
          className="w-full min-h-[54px] px-5 py-3.5 hover:bg-teal-50/70 active:bg-teal-50 transition-colors flex items-center gap-3 text-left cursor-pointer"
        >
          <span className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 border border-teal-200/70 flex items-center justify-center shrink-0">
            <BookmarkCheck className="w-4 h-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-teal-700">{saveDraftLabel}</span>
            <span className="block text-xs text-slate-500">{saveDraftHint}</span>
          </span>
        </button>

        <button
          type="button"
          onClick={onDiscard}
          className="w-full min-h-[54px] px-5 py-3.5 hover:bg-rose-50/70 active:bg-rose-50 transition-colors flex items-center gap-3 text-left cursor-pointer"
        >
          <span className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 border border-rose-200/70 flex items-center justify-center shrink-0">
            <Trash2 className="w-4 h-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-rose-600">{discardLabel}</span>
            <span className="block text-xs text-slate-500">{discardHint}</span>
          </span>
        </button>

        <button
          type="button"
          autoFocus
          onClick={onContinueEditing}
          className="w-full min-h-[52px] px-5 py-3.5 hover:bg-slate-50 active:bg-slate-100 transition-colors flex items-center justify-center gap-2 text-center text-sm font-bold text-slate-800 cursor-pointer"
        >
          <PenLine className="w-4 h-4 text-slate-600" />
          <span>{continueLabel}</span>
        </button>
      </div>
    </dialog>
  );
}
