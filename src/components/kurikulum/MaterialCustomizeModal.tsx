'use client';

import React, { useState, useEffect, useTransition, useId } from 'react';
import { X, Sparkles, CheckCircle2, RotateCcw, ExternalLink } from 'lucide-react';
import {
  saveMaterialCustomization,
  resetMaterialCustomization,
} from '@/app/(protected)/kurikulum/actions';
import { useConfirm } from '@/components/ui/ConfirmModal';

interface MaterialCustomizeModalProps {
  isOpen: boolean;
  onClose: () => void;
  materialId: string;
  originalTitle: string;
  originalDescription: string | null;
  originalFileUrl?: string | null;
  currentCustomTitle?: string | null;
  currentCustomDescription?: string | null;
  currentCustomFileUrl?: string | null;
  tierLevel: 'DESA' | 'KELOMPOK';
  organizationName: string;
  onSuccess: () => void;
}

export default function MaterialCustomizeModal({
  isOpen,
  onClose,
  materialId,
  originalTitle,
  originalDescription,
  originalFileUrl = null,
  currentCustomTitle,
  currentCustomDescription,
  currentCustomFileUrl,
  tierLevel,
  organizationName,
  onSuccess,
}: MaterialCustomizeModalProps) {
  const titleId = useId();
  const customTitleId = useId();
  const customDescId = useId();
  const customUrlId = useId();

  const [customTitle, setCustomTitle] = useState('');
  const [customDescription, setCustomDescription] = useState('');
  const [customFileUrl, setCustomFileUrl] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { open: openConfirm, ConfirmModalComponent } = useConfirm();

  const tierLabel = tierLevel === 'DESA' ? 'Desa' : 'Kelompok';
  const hasCustomization = Boolean(
    currentCustomTitle || currentCustomDescription || currentCustomFileUrl
  );

  useEffect(() => {
    if (isOpen) {
      setCustomTitle(currentCustomTitle || '');
      setCustomDescription(currentCustomDescription || '');
      setCustomFileUrl(currentCustomFileUrl || '');
      setErrorMessage(null);
    }
  }, [isOpen, currentCustomTitle, currentCustomDescription, currentCustomFileUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isPending, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const formData = new FormData();
    formData.append('materialId', materialId);
    formData.append('customTitle', customTitle.trim());
    formData.append('customDescription', customDescription.trim());
    formData.append('customFileUrl', customFileUrl.trim());

    startTransition(async () => {
      const res = await saveMaterialCustomization(formData);
      if (res.error) {
        setErrorMessage(res.error);
      } else {
        onSuccess();
        onClose();
      }
    });
  };

  const handleReset = () => {
    openConfirm(
      {
        title: 'Kembalikan ke Versi Asli?',
        description: `Kembalikan materi ini ke versi asli? Seluruh judul, tautan, dan catatan kustom untuk ${organizationName} akan dihapus.`,
        variant: 'danger',
        confirmText: 'Ya, Kembalikan',
        cancelText: 'Batal',
      },
      () => {
        startTransition(async () => {
          const res = await resetMaterialCustomization(materialId);
          if (res.error) {
            setErrorMessage(res.error);
          } else {
            onSuccess();
            onClose();
          }
        });
      }
    );
  };

  const isPurple = tierLevel === 'DESA';
  const effectivePreviewUrl = customFileUrl.trim() || originalFileUrl;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 bg-white flex flex-col w-full h-full overflow-hidden animate-fade-in"
    >
      {/* Header Modal Full Screen */}
      <div
        className={`border-b shrink-0 ${
          isPurple
            ? 'bg-purple-50/80 border-purple-100 text-purple-950'
            : 'bg-emerald-50/80 border-emerald-100 text-emerald-950'
        }`}
      >
        <div className="max-w-3xl mx-auto w-full px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center border shadow-2xs shrink-0 ${
                isPurple
                  ? 'bg-purple-100 text-purple-700 border-purple-200'
                  : 'bg-emerald-100 text-emerald-700 border-emerald-200'
              }`}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 id={titleId} className="text-base sm:text-lg font-bold leading-tight truncate">
                Kustomisasi Silabus
              </h1>
              <p className="text-xs text-slate-600 mt-0.5 truncate">
                {tierLabel} {organizationName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            aria-label="Tutup form kustomisasi materi"
            className="min-w-[42px] min-h-[42px] rounded-xl hover:bg-black/5 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Body Form Full Screen */}
      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto flex flex-col">
        <div className="max-w-3xl mx-auto w-full p-4 sm:p-6 space-y-5 flex-1">
          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold animate-fade-in"
            >
              {errorMessage}
            </div>
          )}

          {/* Rujukan Judul & Deskripsi Asli */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Materi Asli Induk
            </div>
            <p className="font-bold text-slate-900 text-sm">{originalTitle}</p>
            {originalDescription && (
              <p className="text-slate-600 text-xs leading-relaxed">
                {originalDescription}
              </p>
            )}
            {originalFileUrl && (
              <p className="text-xs text-slate-500 truncate pt-0.5">
                Dokumen bawaan: {originalFileUrl}
              </p>
            )}
          </div>

          {/* Input Judul Kustom */}
          <div>
            <label
              htmlFor={customTitleId}
              className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center justify-between"
            >
              <span>Judul Khusus Versi {tierLabel}</span>
              <span className="text-xs text-slate-500 font-normal normal-case">Opsional</span>
            </label>
            <input
              id={customTitleId}
              name="customTitle"
              type="text"
              maxLength={150}
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder={originalTitle}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-colors"
            />
            <p className="text-xs text-slate-500 mt-1">
              Kosongkan jika tetap memakai judul baku master.
            </p>
          </div>

          {/* Input Deskripsi Kustom */}
          <div>
            <label
              htmlFor={customDescId}
              className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center justify-between"
            >
              <span>Deskripsi & Catatan Lokal</span>
              <span className="text-xs text-slate-500 font-normal normal-case">Opsional</span>
            </label>
            <textarea
              id={customDescId}
              name="customDescription"
              rows={4}
              maxLength={2000}
              value={customDescription}
              onChange={(e) => setCustomDescription(e.target.value)}
              placeholder="Tambahkan catatan instruksi guru, target khusus santri, atau teknis pengajaran wilayah Anda..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-colors leading-relaxed"
            />
          </div>

          {/* Input Tautan Dokumen Lokal (customFileUrl) */}
          <div>
            <label
              htmlFor={customUrlId}
              className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center justify-between"
            >
              <span>Tautan E-Kitab / Modul Versi {tierLabel}</span>
              <span className="text-xs text-slate-500 font-normal normal-case">Opsional</span>
            </label>
            <input
              id={customUrlId}
              name="customFileUrl"
              type="url"
              maxLength={500}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={customFileUrl}
              onChange={(e) => setCustomFileUrl(e.target.value)}
              placeholder={originalFileUrl || 'https://drive.google.com/...'}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-colors"
            />
            <p className="text-xs text-slate-500 mt-1">
              Sertakan URL modul PDF atau rekaman lokal khusus {tierLabel} bila berbeda dari pusat.
            </p>
          </div>

          {/* Preview Watermark */}
          <div className="pt-1">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
              Pratinjau Tampilan Kartu Materi
            </div>
            <div className="p-4 rounded-2xl border border-slate-200/80 bg-white space-y-2 shadow-2xs">
              <h4 className="text-sm font-bold text-slate-900 leading-snug">
                {customTitle.trim() || originalTitle}
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                {customDescription.trim() || originalDescription || 'Belum ada deskripsi khusus.'}
              </p>
              {effectivePreviewUrl && (
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-200/70">
                  <ExternalLink className="w-3 h-3" />
                  <span>
                    Buka E-Kitab / Dokumen{customFileUrl.trim() ? ' (Lokal)' : ''}
                  </span>
                </div>
              )}
              {(customTitle.trim() || customDescription.trim() || customFileUrl.trim()) && (
                <p className="text-xs text-slate-500 italic pt-1">
                  * Versi {tierLabel}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Footer Modal */}
        <div className="border-t border-slate-200 bg-slate-50/90 backdrop-blur-md shrink-0 py-3.5 px-4 sm:px-6 pb-[calc(env(safe-area-inset-bottom,0px)+14px)]">
          <div className="max-w-3xl mx-auto w-full flex flex-wrap items-center justify-end gap-2">
            {hasCustomization && (
              <button
                type="button"
                onClick={handleReset}
                disabled={isPending}
                className="min-h-[42px] px-3.5 py-2 rounded-xl text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 mr-auto"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Versi Ini</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              disabled={isPending}
              className="min-h-[42px] px-5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-200/70 text-xs font-bold transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isPending}
              className={`min-h-[42px] px-6 py-2 rounded-xl text-white text-xs font-bold shadow-xs transition-all active:scale-98 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5 ${
                isPurple ? 'bg-purple-600 hover:bg-purple-700' : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{isPending ? 'Menyimpan...' : 'Simpan Penyesuaian'}</span>
            </button>
          </div>
        </div>
      </form>
      {ConfirmModalComponent()}
    </div>
  );
}
