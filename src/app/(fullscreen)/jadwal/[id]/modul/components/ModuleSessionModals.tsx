'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, X } from 'lucide-react';
import { formatTagsAndNote } from '@/components/presensi/evaluation/types';
import { AdabSessionFieldsSection } from './AdabSessionFieldsSection';
import { SheetDialog } from './SheetDialog';
import type { ModuleCohortStudentSummary } from './types';

interface ModuleAdabSessionModalProps {
  isOpen: boolean;
  students: ModuleCohortStudentSummary[];
  hasAttendanceSession: boolean;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    studentIds: string[];
    adabScore: number;
    keaktifanScore: number;
    teacherPrivateNote: string | null;
  }) => void;
}

export function ModuleAdabSessionModal({
  isOpen,
  students,
  hasAttendanceSession,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: ModuleAdabSessionModalProps) {
  const titleId = useId();
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [adabScore, setAdabScore] = useState<number>(85);
  const [keaktifanScore, setKeaktifanScore] = useState<number>(90);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [teacherNote, setTeacherNote] = useState<string>('');
  const wasOpenRef = useRef<boolean>(false);

  const presentStudentIds = useMemo(
    () =>
      students
        .filter((s) => s.attendanceStatus === 'HADIR' || s.attendanceStatus === 'TERLAMBAT')
        .map((s) => s.studentId),
    [students]
  );

  // Inisialisasi hanya saat transisi tertutup -> terbuka agar refresh latar belakang tidak menghapus pilihan.
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setSelectedStudentIds(
        presentStudentIds.length > 0
          ? presentStudentIds
          : students.map((s) => s.studentId)
      );
      setAdabScore(85);
      setKeaktifanScore(90);
      setSelectedTags([]);
      setTeacherNote('');
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, presentStudentIds, students]);

  const toggleStudent = (id: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStudentIds.length === 0) return;

    onSubmit({
      studentIds: selectedStudentIds,
      adabScore,
      keaktifanScore,
      teacherPrivateNote: formatTagsAndNote(selectedTags, teacherNote) || null,
    });
  };

  return (
    <SheetDialog
      isOpen={isOpen}
      preventClose={isSubmitting}
      onClose={onClose}
      ariaLabelledBy={titleId}
    >
      <form onSubmit={handleSubmit} className="flex flex-col min-h-0 max-h-[85dvh]">
        <div className="px-4 py-3.5 border-b border-slate-200/80 bg-slate-50/75 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-bold text-slate-900 truncate">
              Penilaian Adab &amp; Sesi Santri
            </h2>
            <p className="text-xs text-slate-500">
              Terapkan Adab, Keaktifan, dan catatan untuk santri terpilih ({selectedStudentIds.length}/{students.length}).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup modal Adab Sesi"
            className="w-8 h-8 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-900 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto overscroll-contain">
          {/* Pemilihan Cepat Santri Target */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-700">Sasaran Santri</span>
              <div className="flex items-center gap-1.5">
                {hasAttendanceSession && presentStudentIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedStudentIds(presentStudentIds)}
                    className="px-2.5 py-1 rounded-full bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-semibold cursor-pointer"
                  >
                    Hadir ({presentStudentIds.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds(students.map((s) => s.studentId))}
                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Semua ({students.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds([])}
                  className="px-2.5 py-1 rounded-full bg-white hover:bg-slate-50 text-slate-500 border border-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl bg-slate-50/75 border border-slate-200/80">
              {students.map((st) => {
                const isSelected = selectedStudentIds.includes(st.studentId);
                const isPresent =
                  st.attendanceStatus === 'HADIR' || st.attendanceStatus === 'TERLAMBAT';
                return (
                  <button
                    key={st.studentId}
                    type="button"
                    onClick={() => toggleStudent(st.studentId)}
                    title={st.fullName}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3 shrink-0" />}
                    <span>{st.nicknameDisplay}</span>
                    {hasAttendanceSession && isPresent && !isSelected && (
                      <span className="w-1.5 h-1.5 rounded-full bg-teal-500 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <AdabSessionFieldsSection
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
          />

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

        <div className="px-4 py-3 border-t border-slate-200 bg-white flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSubmitting || selectedStudentIds.length === 0}
            className="flex-1 sm:flex-none min-h-[40px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            <span>
              {isSubmitting
                ? 'Menyimpan...'
                : `Terapkan ke ${selectedStudentIds.length} Santri`}
            </span>
          </button>
        </div>
      </form>
    </SheetDialog>
  );
}

interface ModuleHandoverModalProps {
  isOpen: boolean;
  initialNotes: string;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (notes: string) => void;
}

export function ModuleHandoverModal({
  isOpen,
  initialNotes,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: ModuleHandoverModalProps) {
  const titleId = useId();
  const textareaId = useId();
  const [notes, setNotes] = useState<string>(initialNotes);
  const wasOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setNotes(initialNotes);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialNotes]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(notes);
  };

  return (
    <SheetDialog
      isOpen={isOpen}
      preventClose={isSubmitting}
      onClose={onClose}
      ariaLabelledBy={titleId}
    >
      <form onSubmit={handleSubmit} className="flex flex-col min-h-0">
        <div className="px-4 py-3.5 border-b border-slate-200/80 bg-slate-50/75 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-bold text-slate-900 truncate">
              Catatan Estafet Mengajar
            </h2>
            <p className="text-xs text-slate-500">
              Ringkasan kemajuan kelas untuk dibaca pengajar pertemuan berikutnya.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup modal Estafet"
            className="w-8 h-8 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-900 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="space-y-2">
            <label htmlFor={textareaId} className="block text-xs font-bold text-slate-700">
              Catatan Serah-Terima Sesi
            </label>
            <textarea
              id={textareaId}
              rows={4}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Misal: Bab Idzhar selesai. Pertemuan berikutnya lanjutkan praktik Idgham pada QS. Al-Mulk ayat 11-20."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-500"
            />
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

        <div className="px-4 py-3 border-t border-slate-200 bg-white flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 sm:flex-none min-h-[40px] px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            <span>{isSubmitting ? 'Menyimpan...' : 'Simpan Estafet'}</span>
          </button>
        </div>
      </form>
    </SheetDialog>
  );
}
