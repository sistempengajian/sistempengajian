'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import {
  formatTagsAndNote,
  parseTagsAndNote,
  SCORE_PILLS,
} from '@/components/presensi/evaluation/types';
import { AdabSessionFieldsSection } from './AdabSessionFieldsSection';
import { SheetDialog } from './SheetDialog';
import {
  PROCESS_FEEDBACK_CHIPS,
  type ModulePriorityItemCard,
  type ModuleProgressStatus,
  type ModuleStudentCapsule,
  type ModuleStudentSessionEval,
} from './types';

export interface IndividualGradeSubmitPayload {
  checklistItemId?: string;
  studentId: string;
  status?: ModuleProgressStatus;
  score?: number | null;
  teacherFeedback?: string;
  adabUpdate?: {
    adabScore: number;
    keaktifanScore: number;
    teacherPrivateNote: string | null;
  };
}

interface ModuleIndividualGradeSheetProps {
  target: {
    card: ModulePriorityItemCard;
    student: ModuleStudentCapsule;
  } | null;
  existingSessionEval?: ModuleStudentSessionEval;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (payload: IndividualGradeSubmitPayload) => void;
}

function getAttendanceBadgeDisplay(status: ModuleStudentCapsule['attendanceStatus']): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'HADIR':
      return {
        label: 'Hadir',
        badgeClass: 'bg-teal-50 text-teal-700 border border-teal-200/80',
      };
    case 'TERLAMBAT':
      return {
        label: 'Terlambat',
        badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200/80',
      };
    case 'IZIN':
      return {
        label: 'Izin',
        badgeClass: 'bg-sky-50 text-sky-700 border border-sky-200/80',
      };
    case 'SAKIT':
      return {
        label: 'Sakit',
        badgeClass: 'bg-purple-50 text-purple-700 border border-purple-200/80',
      };
    case 'ALPA':
      return {
        label: 'Alpa',
        badgeClass: 'bg-rose-50 text-rose-700 border border-rose-200/80',
      };
    default:
      return {
        label: 'Belum Absen',
        badgeClass: 'bg-slate-100 text-slate-600 border border-slate-200',
      };
  }
}

export function ModuleIndividualGradeSheet({
  target,
  existingSessionEval,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: ModuleIndividualGradeSheetProps) {
  const titleId = useId();
  const feedbackInputId = useId();
  const feedbackErrorId = useId();

  const [status, setStatus] = useState<ModuleProgressStatus>('NOT_STARTED');
  const [score, setScore] = useState<number>(85);
  const [feedback, setFeedback] = useState<string>('');
  const [showFeedbackError, setShowFeedbackError] = useState<boolean>(false);

  const [expandAdab, setExpandAdab] = useState<boolean>(false);
  const [isAdabTouched, setIsAdabTouched] = useState<boolean>(false);
  const [adabScore, setAdabScore] = useState<number>(85);
  const [keaktifanScore, setKeaktifanScore] = useState<number>(90);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [teacherNote, setTeacherNote] = useState<string>('');

  // Inisialisasi draft hanya saat target baru dibuka / berpindah santri atau capaian,
  // sehingga refresh latar belakang tidak menghapus input yang sedang diketik pengajar.
  const initializedKeyRef = useRef<string | null>(null);
  const targetKey = target
    ? `${target.card.checklistItemId}__${target.student.studentId}`
    : null;

  useEffect(() => {
    if (!target || !targetKey) {
      initializedKeyRef.current = null;
      return;
    }
    if (initializedKeyRef.current === targetKey) {
      return;
    }
    initializedKeyRef.current = targetKey;

    const { student } = target;
    let initialStatus: ModuleProgressStatus = 'NOT_STARTED';
    if (student.isCompleted) {
      initialStatus = 'COMPLETED';
    } else if (student.isInProgress) {
      initialStatus = 'IN_PROGRESS';
    }

    setStatus(initialStatus);
    setScore(student.score ?? 85);
    setFeedback(student.teacherFeedback || '');
    setShowFeedbackError(false);

    const parsed = parseTagsAndNote(existingSessionEval?.teacherPrivateNote);
    setAdabScore(existingSessionEval?.adabScore ?? 85);
    setKeaktifanScore(existingSessionEval?.keaktifanScore ?? 90);
    setSelectedTags(parsed.tags);
    setTeacherNote(parsed.note);
    setExpandAdab(false);
    setIsAdabTouched(false);
  }, [target, targetKey, existingSessionEval]);

  const isOpen = Boolean(target);
  const card = target?.card;
  const student = target?.student;

  const isTierLockedCompleted = Boolean(card?.isTierLockedForTeacher && student?.isCompleted);
  const attendanceDisplay = student
    ? getAttendanceBadgeDisplay(student.attendanceStatus)
    : null;

  const handleResetAdabDraft = () => {
    const parsed = parseTagsAndNote(existingSessionEval?.teacherPrivateNote);
    setAdabScore(existingSessionEval?.adabScore ?? 85);
    setKeaktifanScore(existingSessionEval?.keaktifanScore ?? 90);
    setSelectedTags(parsed.tags);
    setTeacherNote(parsed.note);
    setIsAdabTouched(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!card || !student) return;

    if (isTierLockedCompleted) {
      if (!isAdabTouched) {
        onClose();
        return;
      }
      onSubmit({
        studentId: student.studentId,
        adabUpdate: {
          adabScore,
          keaktifanScore,
          teacherPrivateNote: formatTagsAndNote(selectedTags, teacherNote) || null,
        },
      });
      return;
    }

    if (status === 'IN_PROGRESS' && !feedback.trim()) {
      setShowFeedbackError(true);
      return;
    }

    onSubmit({
      checklistItemId: card.checklistItemId,
      studentId: student.studentId,
      status,
      score: status === 'COMPLETED' ? score : null,
      teacherFeedback: status === 'NOT_STARTED' ? '' : feedback.trim(),
      adabUpdate: isAdabTouched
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
      isOpen={isOpen}
      preventClose={isSubmitting}
      onClose={onClose}
      ariaLabelledBy={titleId}
    >
      {card && student && (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col min-h-0 max-h-[85dvh]">
          {/* Sheet Header */}
          <div className="px-4 py-3.5 border-b border-slate-200/80 bg-slate-50/75 flex items-start justify-between gap-2.5 shrink-0">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id={titleId} className="text-sm font-bold text-slate-900 truncate">
                  {student.fullName}
                </h2>
                {attendanceDisplay && (
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${attendanceDisplay.badgeClass}`}
                  >
                    {attendanceDisplay.label}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 truncate">
                {student.className ? `${student.className} · ` : ''}
                {card.itemTitle}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              aria-label="Tutup panel nilai"
              className="w-8 h-8 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-900 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Sheet Scrollable Body */}
          <div className="p-4 space-y-4 overflow-y-auto overscroll-contain">
            {/* Status Capaian 3-Tahap */}
            <div className="space-y-1.5">
              <span className="block text-xs font-bold text-slate-700">Status Capaian</span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200/90">
                <button
                  type="button"
                  disabled={isTierLockedCompleted}
                  onClick={() => {
                    setStatus('NOT_STARTED');
                    setShowFeedbackError(false);
                  }}
                  className={`min-h-[38px] px-2 rounded-xl text-xs font-bold transition ${
                    isTierLockedCompleted
                      ? 'text-slate-400 cursor-not-allowed opacity-65'
                      : status === 'NOT_STARTED'
                        ? 'bg-slate-800 text-white shadow-2xs cursor-pointer'
                        : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                  }`}
                >
                  Belum
                </button>
                <button
                  type="button"
                  disabled={isTierLockedCompleted}
                  onClick={() => setStatus('IN_PROGRESS')}
                  className={`min-h-[38px] px-2 rounded-xl text-xs font-bold transition ${
                    isTierLockedCompleted
                      ? 'text-slate-400 cursor-not-allowed opacity-65'
                      : status === 'IN_PROGRESS'
                        ? 'bg-amber-500 text-white shadow-2xs cursor-pointer'
                        : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                  }`}
                >
                  Proses
                </button>
                <button
                  type="button"
                  disabled={card.isTierLockedForTeacher}
                  onClick={() => {
                    setStatus('COMPLETED');
                    setShowFeedbackError(false);
                  }}
                  title={card.tierRestrictionLabel || 'Sahkan Tuntas'}
                  className={`min-h-[38px] px-2 rounded-xl text-xs font-bold transition inline-flex items-center justify-center gap-1 ${
                    isTierLockedCompleted
                      ? 'bg-emerald-600/85 text-white shadow-2xs cursor-not-allowed'
                      : card.isTierLockedForTeacher
                        ? 'text-slate-400 cursor-not-allowed opacity-70'
                        : status === 'COMPLETED'
                          ? 'bg-emerald-600 text-white shadow-2xs cursor-pointer'
                          : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                  }`}
                >
                  {card.isTierLockedForTeacher ? (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Tuntas</span>
                </button>
              </div>

              {isTierLockedCompleted && card.tierRestrictionLabel && (
                <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-xl px-3 py-2 flex items-start gap-2">
                  <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                  <span>
                    Sudah disahkan tuntas (Skor {student.score ?? 85}) · {card.tierRestrictionLabel}. Anda tetap dapat menyunting <strong>Adab &amp; Catatan Sesi</strong> di bawah.
                  </span>
                </p>
              )}

              {!isTierLockedCompleted && card.isTierLockedForTeacher && card.tierRestrictionLabel && (
                <p className="text-xs text-slate-600 inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>{card.tierRestrictionLabel}. Anda tetap dapat mencatat status Proses.</span>
                </p>
              )}
            </div>

            {/* Pilihan Skor Cepat Saat Tuntas (hanya bila user berhak mengubah capaian) */}
            {status === 'COMPLETED' && !card.isTierLockedForTeacher && (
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
            )}

            {/* Catatan Kemajuan (hanya bila status dapat disunting) */}
            {!isTierLockedCompleted && status !== 'NOT_STARTED' && (
              <div className="space-y-2">
                <label
                  htmlFor={feedbackInputId}
                  className="block text-xs font-bold text-slate-700"
                >
                  Catatan Kemajuan{' '}
                  {status === 'IN_PROGRESS' ? (
                    <span className="text-amber-700 font-semibold">(Wajib)</span>
                  ) : (
                    <span className="text-slate-400 font-normal">(Opsional)</span>
                  )}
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
                    if (status === 'IN_PROGRESS' && !feedback.trim()) {
                      setShowFeedbackError(true);
                    }
                  }}
                  aria-invalid={showFeedbackError ? 'true' : 'false'}
                  aria-describedby={showFeedbackError ? feedbackErrorId : undefined}
                  placeholder="Tulis catatan capaian singkat..."
                  className={`w-full min-h-[40px] px-3 rounded-xl border text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                    showFeedbackError
                      ? 'border-rose-400 bg-rose-50/60 focus:ring-rose-500/20'
                      : 'border-slate-200 bg-white focus:border-teal-500 focus:ring-teal-500/20'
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

            {/* Akordeon Opsional: Adab, Keaktifan & Catatan Sesi */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setExpandAdab((prev) => !prev)}
                aria-expanded={expandAdab || isTierLockedCompleted}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-slate-800 hover:bg-slate-100/70 transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span className="truncate">Adab &amp; Catatan Sesi</span>
                  {isAdabTouched && (
                    <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[11px] font-bold shrink-0">
                      Diubah
                    </span>
                  )}
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-semibold shrink-0 tabular-nums">
                  <span>
                    {existingSessionEval || isAdabTouched
                      ? `Adab ${adabScore} · Aktif ${keaktifanScore}`
                      : 'Opsional'}
                  </span>
                  {expandAdab || isTierLockedCompleted ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>

              {(expandAdab || isTierLockedCompleted) && (
                <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-200/80 space-y-2.5">
                  <AdabSessionFieldsSection
                    compact
                    adabScore={adabScore}
                    keaktifanScore={keaktifanScore}
                    selectedTags={selectedTags}
                    teacherNote={teacherNote}
                    onAdabScoreChange={(v) => {
                      setAdabScore(v);
                      setIsAdabTouched(true);
                    }}
                    onKeaktifanScoreChange={(v) => {
                      setKeaktifanScore(v);
                      setIsAdabTouched(true);
                    }}
                    onToggleTag={(tag) => {
                      setSelectedTags((prev) =>
                        prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                      );
                      setIsAdabTouched(true);
                    }}
                    onTeacherNoteChange={(text) => {
                      setTeacherNote(text);
                      setIsAdabTouched(true);
                    }}
                    helperText={
                      isAdabTouched
                        ? 'Perubahan Adab & Catatan Sesi ini akan ikut disimpan.'
                        : 'Nilai Adab & Catatan sebelumnya tetap dijaga bila tidak diubah.'
                    }
                  />

                  {isAdabTouched && (
                    <button
                      type="button"
                      onClick={handleResetAdabDraft}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                    >
                      Urungkan perubahan Adab &amp; Catatan
                    </button>
                  )}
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
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (isTierLockedCompleted && !isAdabTouched)}
              className="flex-1 sm:flex-none min-h-[40px] px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition shadow-2xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
              <span>
                {isSubmitting
                  ? 'Menyimpan...'
                  : isTierLockedCompleted
                    ? 'Simpan Adab & Catatan'
                    : 'Simpan Nilai'}
              </span>
            </button>
          </div>
        </form>
      )}
    </SheetDialog>
  );
}
