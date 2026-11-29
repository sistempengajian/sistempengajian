'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, ChevronDown, ChevronUp, Send } from 'lucide-react';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { QUICK_TAGS } from './types';

interface CharacterNotesFooterProps {
  formId?: string;
  onDockHeightChange?: (heightPx: number) => void;
  adabScore: number;
  onAdabScoreChange: (val: number) => void;
  keaktifanScore: number;
  onKeaktifanScoreChange: (val: number) => void;
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
  teacherNote: string;
  onTeacherNoteChange: (val: string) => void;
  showTeacherNote: boolean;
  onToggleShowTeacherNote: () => void;
  teachingSummaryNotes: string;
  onTeachingSummaryNotesChange: (val: string) => void;
  showHandoverNote: boolean;
  onToggleShowHandoverNote: () => void;
  onSaveHandoverNotes: () => void;
  isSavingHandover: boolean;
  handoverSuccessMessage: string | null;
  successMessage: string | null;
  isSubmitting: boolean;
  isBulkMode: boolean;
  bulkSelectedCount: number;
  modifiedItemsCount: number;
}

/**
 * Sticky Bottom Footer menggantikan BottomNav saat di Tab Jurnal:
 * menyediakan drawer modal Adab/Keaktifan/Tag/Catatan (dengan kunci scroll halaman saat terbuka)
 * dan tombol utama Simpan yang selalu mudah dijangkau.
 */
export function CharacterNotesFooter({
  formId,
  onDockHeightChange,
  adabScore,
  onAdabScoreChange,
  keaktifanScore,
  onKeaktifanScoreChange,
  selectedTags,
  onToggleTag,
  teacherNote,
  onTeacherNoteChange,
  showTeacherNote,
  onToggleShowTeacherNote,
  teachingSummaryNotes,
  onTeachingSummaryNotesChange,
  showHandoverNote,
  onToggleShowHandoverNote,
  onSaveHandoverNotes,
  isSavingHandover,
  handoverSuccessMessage,
  successMessage,
  isSubmitting,
  isBulkMode,
  bulkSelectedCount,
  modifiedItemsCount,
}: CharacterNotesFooterProps) {
  const [mounted, setMounted] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const dockWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      onDockHeightChange?.(0);
    };
  }, [onDockHeightChange]);

  // Hentikan scroll halaman saat modal Karakter Sesi, Tag & Catatan terbuka
  useBodyModalLock(mounted && isDrawerOpen);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDrawerOpen]);

  // Pantau tinggi dock aktual (tertutup, tampil notifikasi, atau saat modal karakter dibuka)
  // agar Mini Sticky Bottom Close Pill selalu mengikuti tepat di atas modal.
  useLayoutEffect(() => {
    if (!mounted || !onDockHeightChange) return;
    const el = dockWrapperRef.current;
    if (!el) return;

    const measure = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      onDockHeightChange(h);
    };

    measure();
    const rafId = requestAnimationFrame(measure);

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null;
    observer?.observe(el);
    window.addEventListener('resize', measure, { passive: true });

    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [
    mounted,
    isDrawerOpen,
    successMessage,
    showTeacherNote,
    showHandoverNote,
    handoverSuccessMessage,
    onDockHeightChange,
  ]);

  const hasNoteOrTag =
    selectedTags.length > 0 ||
    teacherNote.trim().length > 0 ||
    teachingSummaryNotes.trim().length > 0;

  if (!mounted) return null;

  return createPortal(
    <>
      {isDrawerOpen && (
        <div
          aria-hidden="true"
          onClick={() => setIsDrawerOpen(false)}
          className="fixed inset-0 z-[57] bg-slate-900/35 backdrop-blur-[1px] touch-none animate-fade-in"
        />
      )}

      <div
        className={`fixed bottom-0 inset-x-0 pointer-events-none ${
          isDrawerOpen ? 'z-[59]' : 'z-[44]'
        }`}
      >
        <div
          ref={dockWrapperRef}
          className="max-w-4xl mx-auto px-2 sm:px-6 pb-[max(0.5rem,env(safe-area-inset-bottom))] pointer-events-auto"
        >
          <div
            role={isDrawerOpen ? 'dialog' : undefined}
            aria-modal={isDrawerOpen ? true : undefined}
            aria-label={isDrawerOpen ? 'Karakter Sesi, Tag dan Catatan' : undefined}
            className="rounded-2xl bg-white/95 backdrop-blur-xl border border-slate-200/90 shadow-[0_-10px_28px_-6px_rgba(15,23,42,0.16)] overflow-hidden"
          >
            {/* Notifikasi Sukses di Atas Dock */}
            {successMessage && (
              <div className="px-3.5 py-2 bg-emerald-50 border-b border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center gap-2 animate-fade-in">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="truncate">{successMessage}</span>
              </div>
            )}

            {/* Drawer Modal Karakter, Quick Tags & Catatan */}
            {isDrawerOpen && (
              <div className="p-3 sm:p-4 border-b border-slate-200/80 max-h-[54vh] sm:max-h-[58vh] overflow-y-auto overscroll-contain space-y-3.5 bg-slate-50/60 animate-fade-in">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Karakter Sesi, Tag &amp; Catatan
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsDrawerOpen(false)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Tutup</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl bg-white border border-slate-200/90 space-y-1.5">
                    <div className="flex justify-between items-center text-xs">
                      <label htmlFor="adab-score-slider" className="font-semibold text-slate-700">
                        Nilai Adab &amp; Akhlaq
                      </label>
                      <span className="font-mono font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200/80">
                        {adabScore}/100
                      </span>
                    </div>
                    <input
                      id="adab-score-slider"
                      type="range"
                      min="50"
                      max="100"
                      value={adabScore}
                      onChange={(e) => onAdabScoreChange(Number(e.target.value))}
                      aria-label="Nilai Adab dan Akhlaq"
                      className="w-full accent-amber-500 cursor-pointer"
                    />
                  </div>

                  <div className="p-3 rounded-xl bg-white border border-slate-200/90 space-y-1.5">
                    <div className="flex justify-between items-center text-xs">
                      <label htmlFor="keaktifan-score-slider" className="font-semibold text-slate-700">
                        Nilai Keaktifan &amp; Tartil
                      </label>
                      <span className="font-mono font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded-lg border border-teal-200/80">
                        {keaktifanScore}/100
                      </span>
                    </div>
                    <input
                      id="keaktifan-score-slider"
                      type="range"
                      min="50"
                      max="100"
                      value={keaktifanScore}
                      onChange={(e) => onKeaktifanScoreChange(Number(e.target.value))}
                      aria-label="Nilai Keaktifan dan Tartil"
                      className="w-full accent-teal-500 cursor-pointer"
                    />
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Quick Feedback Tags
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_TAGS.map((tag) => {
                      const isSelected = selectedTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => onToggleTag(tag)}
                          className={`px-2.5 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer border ${
                            isSelected
                              ? 'bg-teal-600 text-white border-teal-700 shadow-2xs font-semibold'
                              : 'bg-white hover:bg-teal-50/60 text-slate-700 border-slate-200'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Catatan Untuk Orang Tua */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="teacher-note-textarea"
                      className="block text-xs font-bold text-slate-700 uppercase tracking-wider"
                    >
                      Catatan Untuk Orang Tua
                    </label>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={showTeacherNote || !!teacherNote}
                      aria-label="Toggle catatan untuk orang tua"
                      onClick={onToggleShowTeacherNote}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                        showTeacherNote || !!teacherNote ? 'bg-teal-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition duration-200 ${
                          showTeacherNote || !!teacherNote ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {(showTeacherNote || !!teacherNote) && (
                    <textarea
                      id="teacher-note-textarea"
                      rows={2}
                      value={teacherNote}
                      onChange={(e) => onTeacherNoteChange(e.target.value)}
                      placeholder="Tuliskan catatan untuk buku penghubung orang tua..."
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                    />
                  )}
                </div>

                {/* Catatan Serah-Terima Pengajar Berikutnya */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="handover-note-textarea"
                      className="text-xs font-bold text-slate-800 uppercase tracking-wider"
                    >
                      Catatan Pengajar Berikutnya
                    </label>
                    <div className="flex items-center gap-2">
                      {(showHandoverNote || !!teachingSummaryNotes) && (
                        <button
                          type="button"
                          onClick={onSaveHandoverNotes}
                          disabled={isSavingHandover}
                          className="text-xs font-bold text-teal-700 hover:text-teal-800 bg-white hover:bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-200 cursor-pointer"
                        >
                          {isSavingHandover ? 'Menyimpan...' : 'Simpan Handover'}
                        </button>
                      )}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={showHandoverNote || !!teachingSummaryNotes}
                        aria-label="Toggle catatan untuk pengajar berikutnya"
                        onClick={onToggleShowHandoverNote}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                          showHandoverNote || !!teachingSummaryNotes ? 'bg-teal-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition duration-200 ${
                            showHandoverNote || !!teachingSummaryNotes ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {(showHandoverNote || !!teachingSummaryNotes) && (
                    <div className="space-y-1.5">
                      <textarea
                        id="handover-note-textarea"
                        rows={2}
                        value={teachingSummaryNotes}
                        onChange={(e) => onTeachingSummaryNotesChange(e.target.value)}
                        placeholder="Tuliskan materi/halaman terakhir atau arahan untuk pengajar berikutnya..."
                        className="w-full px-3 py-2 rounded-xl bg-white border border-teal-200/80 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                      />
                      {handoverSuccessMessage && (
                        <p className="text-xs font-semibold text-emerald-700">✓ {handoverSuccessMessage}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Baris Aksi Utama yang Selalu Tampak */}
            <div className="px-3 py-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsDrawerOpen((prev) => !prev)}
                aria-expanded={isDrawerOpen}
                className="min-h-[42px] px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer transition-colors min-w-0"
              >
                <span className="truncate">
                  Adab {adabScore} • Aktif {keaktifanScore}
                </span>
                {hasNoteOrTag && (
                  <span className="w-2 h-2 rounded-full bg-teal-600 shrink-0" title="Ada catatan/tag" />
                )}
                {isDrawerOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                )}
              </button>

              <button
                type="submit"
                form={formId}
                disabled={isSubmitting || (isBulkMode && bulkSelectedCount === 0)}
                className={`min-h-[42px] px-4 sm:px-5 py-2 rounded-xl text-white text-xs font-bold shadow-xs transition-all active:scale-98 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5 shrink-0 ${
                  isBulkMode ? 'bg-teal-700 hover:bg-teal-800' : 'bg-teal-600 hover:bg-teal-700'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {isSubmitting
                    ? 'Menyimpan...'
                    : isBulkMode
                    ? `Simpan (${bulkSelectedCount})`
                    : 'Simpan Penilaian'}
                </span>
                {!isSubmitting && modifiedItemsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-white text-xs font-bold">
                    {modifiedItemsCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>,
    document.body
  );
}
