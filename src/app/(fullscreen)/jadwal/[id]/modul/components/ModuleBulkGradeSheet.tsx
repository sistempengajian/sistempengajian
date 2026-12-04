'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Lock,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  formatTagsAndNote,
  SCORE_PILLS,
} from '@/components/presensi/evaluation/types';
import { AdabSessionFieldsSection } from './AdabSessionFieldsSection';
import { SheetDialog } from './SheetDialog';
import {
  PROCESS_FEEDBACK_CHIPS,
  type ModulePriorityItemCard,
  type ModuleStudentCapsule,
} from './types';

export interface BulkGradeSubmitPayload {
  checklistItemId: string;
  status: 'COMPLETED' | 'IN_PROGRESS';
  score: number | null;
  teacherFeedback: string;
  adabUpdate?: {
    adabScore: number;
    keaktifanScore: number;
    teacherPrivateNote: string | null;
  };
}

interface ModuleBulkGradeSheetProps {
  isOpen: boolean;
  card: ModulePriorityItemCard | null;
  selectedStudents: ModuleStudentCapsule[];
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (payload: BulkGradeSubmitPayload) => void;
}

/**
 * Bottom sheet / modal dialog untuk mode `Nilai Banyak` (Opsi 1):
 * terbuka setelah pengajar memilih santri pada kartu capaian dan menekan `Lanjut Nilai (N)`.
 */
export function ModuleBulkGradeSheet({
  isOpen,
  card,
  selectedStudents,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: ModuleBulkGradeSheetProps) {
  const titleId = useId();
  const feedbackInputId = useId();
  const feedbackErrorId = useId();

  const [status, setStatus] = useState<'COMPLETED' | 'IN_PROGRESS'>('COMPLETED');
  const [score, setScore] = useState<number>(85);
  const [feedback, setFeedback] = useState<string>('');
  const [showFeedbackError, setShowFeedbackError] = useState<boolean>(false);

  const [includeAdabAndNote, setIncludeAdabAndNote] = useState<boolean>(false);
  const [adabScore, setAdabScore] = useState<number>(85);
  const [keaktifanScore, setKeaktifanScore] = useState<number>(90);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [teacherNote, setTeacherNote] = useState<string>('');

  const wasOpenRef = useRef<boolean>(false);

  useEffect(() => {
    const activeOpen = Boolean(isOpen && card);
    if (activeOpen && !wasOpenRef.current && card) {
      setStatus(card.isTierLockedForTeacher ? 'IN_PROGRESS' : 'COMPLETED');
      setScore(85);
      setFeedback('');
      setShowFeedbackError(false);
      setIncludeAdabAndNote(false);
      setAdabScore(85);
      setKeaktifanScore(90);
      setSelectedTags([]);
      setTeacherNote('');
    }
    wasOpenRef.current = activeOpen;
  }, [isOpen, card]);

  const effectiveOpen = Boolean(isOpen && card && selectedStudents.length > 0);
  const isCompletedMode = Boolean(card && status === 'COMPLETED' && !card.isTierLockedForTeacher);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!card || selectedStudents.length === 0) return;

    if (!isCompletedMode && !feedback.trim()) {
      setShowFeedbackError(true);
      return;
    }

    onSubmit({
      checklistItemId: card.checklistItemId,
      status: isCompletedMode ? 'COMPLETED' : 'IN_PROGRESS',
      score: isCompletedMode ? score : null,
      teacherFeedback: isCompletedMode ? '' : feedback.trim(),
      adabUpdate: includeAdabAndNote
        ? {
            adabScore,
            keaktifanScore,
            teacherPrivateNote: formatTagsAndNote(selectedTags, teacherNote) || null,
          }
        : undefined,
    });
  };

  return (
    <SheetDialog
      isOpen={effectiveOpen}
      preventClose={isSubmitting}
      onClose={onClose}
      ariaLabelledBy={titleId}
    >
      {card && selectedStudents.length > 0 && (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col min-h-0 max-h-[85dvh]">
          {/* Header Sheet */}
          <div className="px-4 py-3.5 border-b border-slate-200/80 bg-slate-50/75 flex items-start justify-between gap-2.5 shrink-0">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id={titleId} className="text-sm font-bold text-slate-900">
                  Nilai Banyak · {selectedStudents.length} Santri
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200/80 text-xs font-semibold">
                  {card.materialTitle}
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate">{card.itemTitle}</p>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              aria-label="Kembali ke pilihan santri"
              className="w-8 h-8 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-900 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-4 space-y-4 overflow-y-auto overscroll-contain">
            {/* Ringkasan Santri Terpilih */}
            <div className="rounded-xl bg-teal-50/75 border border-teal-200/80 px-3 py-2 text-xs text-teal-950 flex items-start gap-2">
              <Users className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
              <p className="leading-relaxed min-w-0">
                <strong className="font-semibold">Sasaran:</strong>{' '}
                {selectedStudents.map((st) => st.nicknameDisplay).join(', ')}
              </p>
            </div>

            {/* Pilihan Status Massal */}
            <div className="space-y-1.5">
              <span className="block text-xs font-bold text-slate-700">Status Capaian</span>
              <div
                role="group"
                aria-label="Pilih status massal"
                className={`grid ${card.isTierLockedForTeacher ? 'grid-cols-1' : 'grid-cols-2'} gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200/90`}
              >
                {!card.isTierLockedForTeacher && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatus('COMPLETED');
                      setShowFeedbackError(false);
                    }}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      status === 'COMPLETED'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Tuntas</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStatus('IN_PROGRESS')}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    !isCompletedMode
                      ? 'bg-amber-500 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {card.isTierLockedForTeacher ? (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Dalam Proses</span>
                </button>
              </div>

              {card.isTierLockedForTeacher && card.tierRestrictionLabel && (
                <p className="text-xs text-slate-600 inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>{card.tierRestrictionLabel}. Anda tetap dapat mencatat status Proses serentak.</span>
                </p>
              )}
            </div>

            {/* Skor Cepat atau Catatan Wajib Proses */}
            {isCompletedMode ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">Nilai Capaian</span>
                  <span className="font-bold text-emerald-700 tabular-nums">{score}</span>
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {SCORE_PILLS.map((pill) => (
                    <button
                      key={pill}
                      type="button"
                      onClick={() => setScore(pill)}
                      className={`min-h-[38px] rounded-xl text-xs font-bold tabular-nums border transition cursor-pointer ${
                        score === pill
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {pill}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <label
                  htmlFor={feedbackInputId}
                  className="block text-xs font-bold text-slate-700"
                >
                  Catatan Kemajuan <span className="text-amber-700 font-semibold">(Wajib)</span>
                </label>

                <div className="flex flex-wrap gap-1.5">
                  {PROCESS_FEEDBACK_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        setFeedback(chip);
                        setShowFeedbackError(false);
                      }}
                      className={`px-2.5 py-1 rounded-full text-xs border transition cursor-pointer ${
                        feedback === chip
                          ? 'bg-amber-100 text-amber-950 border-amber-300 font-semibold'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                <input
                  id={feedbackInputId}
                  type="text"
                  value={feedback}
                  onChange={(e) => {
                    setFeedback(e.target.value);
                    if (e.target.value.trim()) {
                      setShowFeedbackError(false);
                    }
                  }}
                  onBlur={() => {
                    if (!isCompletedMode && !feedback.trim()) {
                      setShowFeedbackError(true);
                    }
                  }}
                  aria-invalid={showFeedbackError ? 'true' : 'false'}
                  aria-describedby={showFeedbackError ? feedbackErrorId : undefined}
                  placeholder="Tulis catatan kemajuan untuk status Proses..."
                  className={`w-full min-h-[40px] px-3 rounded-xl border text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                    showFeedbackError
                      ? 'border-rose-400 bg-rose-50/60 focus:ring-rose-500/20'
                      : 'border-slate-200 bg-white focus:border-amber-500 focus:ring-amber-500/20'
                  }`}
                />

                {showFeedbackError && (
                  <p
                    id={feedbackErrorId}
                    className="text-xs text-rose-700 font-medium inline-flex items-center gap-1.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Isi catatan kemajuan singkat sebelum menyimpan status Proses.</span>
                  </p>
                )}
              </div>
            )}

            {/* Akordeon Opsional: Adab & Catatan Sesi untuk Santri Terpilih */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setIncludeAdabAndNote((prev) => !prev)}
                aria-expanded={includeAdabAndNote}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-slate-800 hover:bg-slate-100/70 transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span className="truncate">Adab &amp; Catatan Sesi</span>
                  {includeAdabAndNote && (
                    <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[11px] font-bold shrink-0">
                      Aktif
                    </span>
                  )}
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-semibold shrink-0 tabular-nums">
                  <span>
                    {includeAdabAndNote
                      ? `Adab ${adabScore} · Aktif ${keaktifanScore}`
                      : 'Opsional'}
                  </span>
                  {includeAdabAndNote ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>

              {includeAdabAndNote && (
                <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-200/80 space-y-2.5">
                  <AdabSessionFieldsSection
                    compact
                    adabScore={adabScore}
                    keaktifanScore={keaktifanScore}
                    selectedTags={selectedTags}
                    teacherNote={teacherNote}
                    onAdabScoreChange={setAdabScore}
                    onKeaktifanScoreChange={setKeaktifanScore}
                    onToggleTag={(tag) =>
                      setSelectedTags((prev) =>
                        prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                      )
                    }
                    onTeacherNoteChange={setTeacherNote}
                    helperText={`Akan diterapkan serentak hanya ke ${selectedStudents.length} santri yang dipilih. Tutup bagian ini jika nilai Adab/Catatan masing-masing santri ingin tetap dijaga.`}
                  />
                </div>
              )}
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800 font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>

          {/* Sticky Action Footer */}
          <div className="px-4 py-3 border-t border-slate-200 bg-white flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              Kembali
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`flex-1 sm:flex-none min-h-[40px] px-5 rounded-xl text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition shadow-2xs cursor-pointer disabled:opacity-60 ${
                isCompletedMode
                  ? 'bg-teal-600 hover:bg-teal-700'
                  : 'bg-amber-500 hover:bg-amber-600'
              }`}
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
              <span>
                {isSubmitting
                  ? 'Menyimpan...'
                  : `Simpan ke ${selectedStudents.length} Santri`}
              </span>
            </button>
          </div>
        </form>
      )}
    </SheetDialog>
  );
}
