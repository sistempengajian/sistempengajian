'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare, Users, X } from 'lucide-react';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { getDisplayName } from '@/lib/student-name';
import type {
  ChecklistItemData,
  MaterialWithChecklists,
  StudentItem,
} from '../RealtimeEvaluationSheet';

export interface ItemStudentStatusDetails {
  relevantStudents: StudentItem[];
  completed: Array<{
    student: StudentItem;
    score: number | null;
    feedback: string | null;
    isJustModified?: boolean;
  }>;
  inProgress: Array<{
    student: StudentItem;
    feedback: string | null;
    isJustModified?: boolean;
  }>;
  notStarted: Array<{ student: StudentItem }>;
}

interface EvaluationAudienceModalProps {
  material: MaterialWithChecklists | null;
  students: StudentItem[];
  bulkSelectedStudentIds: string[];
  applyToAllGenerations: boolean;
  onClose: () => void;
}

/**
 * Dialog sasaran audiens santri untuk satu materi dalam mode penilaian massal.
 */
export function EvaluationAudienceModal({
  material,
  students,
  bulkSelectedStudentIds,
  applyToAllGenerations,
  onClose,
}: EvaluationAudienceModalProps) {
  const [mounted, setMounted] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(!!material);
  useFocusTrap(!!material, dialogRef, onClose);

  const { selectedStudents, directTargetStudents, otherGenerationStudents } = useMemo(() => {
    if (!material) {
      return { selectedStudents: [], directTargetStudents: [], otherGenerationStudents: [] };
    }
    const selectedSet = new Set(bulkSelectedStudentIds);
    const chosen = students.filter((s) => selectedSet.has(s.id));
    if (!material.targetGenerationId) {
      return { selectedStudents: chosen, directTargetStudents: chosen, otherGenerationStudents: [] };
    }
    return {
      selectedStudents: chosen,
      directTargetStudents: chosen.filter((s) => s.generationId === material.targetGenerationId),
      otherGenerationStudents: chosen.filter((s) => s.generationId !== material.targetGenerationId),
    };
  }, [material, students, bulkSelectedStudentIds]);

  if (!mounted || !material) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="audience-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5 animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150 max-h-[85vh] overflow-y-auto"
      >
        <div className="flex justify-center sm:hidden pb-1 -mt-1">
          <div className="w-10 h-1 bg-slate-300 rounded-full" />
        </div>

        <div className="flex items-start justify-between pb-2.5 border-b border-slate-100 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center border border-teal-200/60 shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 id="audience-modal-title" className="text-xs sm:text-sm font-bold text-slate-900 leading-snug break-words">
                {material.title}
              </h4>
              <div className="flex items-center gap-1.5 flex-wrap mt-1">
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-md inline-block ${
                    !material.targetGenerationId
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                  }`}
                >
                  {!material.targetGenerationId
                    ? 'Materi Tambahan / Umum'
                    : `Jenjang: ${material.targetGeneration?.name || 'Khusus'}`}
                </span>
                {material.targetGenerationId && applyToAllGenerations && (
                  <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-teal-100 text-teal-800 border border-teal-300">
                    Lintas Jenjang Aktif ({selectedStudents.length} Terdampak)
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup rincian sasaran materi"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center text-xs transition-colors cursor-pointer shrink-0 mt-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {!material.targetGenerationId ? (
          <div className="space-y-2.5 text-xs text-slate-600 bg-emerald-50/60 p-3.5 rounded-2xl border border-emerald-200/70">
            <p className="font-bold text-slate-800 flex items-center gap-1.5 text-xs">
              🌐 Berlaku untuk Semua Santri Sesi
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Penilaian materi ini akan diberikan kepada seluruh{' '}
              <strong className="text-emerald-950 font-bold">{selectedStudents.length} santri terpilih</strong> tanpa
              memandang jenjang kelas.
            </p>
            <div className="flex flex-wrap gap-1 pt-1 max-h-36 overflow-y-auto">
              {selectedStudents.map((s) => (
                <span
                  key={s.id}
                  className="text-xs font-semibold bg-white text-emerald-900 border border-emerald-200/80 px-2 py-0.5 rounded-md shadow-2xs"
                >
                  {getDisplayName(s)}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="bg-emerald-50/60 p-3.5 rounded-2xl border border-emerald-200/70 space-y-2">
              <p className="font-bold text-slate-800 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Sasaran Langsung ({directTargetStudents.length} Santri):
              </p>
              <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto pt-0.5">
                {directTargetStudents.map((s) => (
                  <span
                    key={s.id}
                    className="text-xs font-semibold bg-white text-emerald-900 border border-emerald-200/80 px-2 py-0.5 rounded-md shadow-2xs"
                  >
                    {getDisplayName(s)}
                  </span>
                ))}
                {directTargetStudents.length === 0 && (
                  <span className="text-xs text-slate-500 italic">
                    Tidak ada santri terpilih di jenjang ini.
                  </span>
                )}
              </div>
            </div>

            {otherGenerationStudents.length > 0 &&
              (applyToAllGenerations ? (
                <div className="bg-teal-50/75 p-3.5 rounded-2xl border border-teal-200/90 space-y-2">
                  <p className="font-bold text-teal-950 flex items-center gap-1.5 text-xs">
                    <span className="w-2 h-2 rounded-full bg-teal-600" />
                    Terdampak Lintas Jenjang ({otherGenerationStudents.length} Santri Jenjang Lain):
                  </p>
                  <p className="text-xs text-teal-900/90 leading-relaxed">
                    Karena fitur <strong>Terapkan lintas jenjang berbeda</strong> aktif, santri jenjang lain berikut
                    juga ikut terdampak dan akan menerima penilaian materi ini saat disimpan.
                  </p>
                  <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto pt-0.5">
                    {otherGenerationStudents.map((s) => (
                      <span
                        key={s.id}
                        className="text-xs font-semibold bg-white text-teal-900 border border-teal-200/80 px-2 py-0.5 rounded-md shadow-2xs"
                      >
                        {getDisplayName(s)}
                        {s.generationName ? ` (${s.generationName})` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80 space-y-2">
                  <p className="font-semibold text-slate-700 flex items-center gap-1.5 text-xs">
                    <span className="w-2 h-2 rounded-full bg-slate-400" />
                    Dilewati Otomatis ({otherGenerationStudents.length} Santri Jenjang Lain):
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Santri dari jenjang berbeda tidak akan dinilai atau terpengaruh pada materi ini saat disimpan
                    (aktifkan <em>Terapkan lintas jenjang berbeda</em> jika ingin menyertakannya).
                  </p>
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pt-0.5">
                    {otherGenerationStudents.map((s) => (
                      <span
                        key={s.id}
                        className="text-xs font-medium bg-white text-slate-600 border border-slate-200 px-1.5 py-0.5 rounded"
                      >
                        {getDisplayName(s)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

interface EvaluationItemStatusModalProps {
  item: ChecklistItemData | null;
  details: ItemStudentStatusDetails | null;
  onClose: () => void;
}

/**
 * Dialog rincian status santri per butir capaian pembelajaran.
 */
export function EvaluationItemStatusModal({
  item,
  details,
  onClose,
}: EvaluationItemStatusModalProps) {
  const [mounted, setMounted] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isOpen = Boolean(item && details);
  useBodyModalLock(isOpen);
  useFocusTrap(isOpen, dialogRef, onClose);

  if (!mounted || !item || !details) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-status-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 p-4 sm:p-5 space-y-3 animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150 max-h-[85vh] overflow-y-auto"
      >
        <div className="flex justify-center sm:hidden pb-1 -mt-1">
          <div className="w-10 h-1 bg-slate-300 rounded-full" />
        </div>

        <div className="flex items-start justify-between pb-2.5 border-b border-slate-100 gap-2">
          <div className="min-w-0">
            <h4 id="item-status-modal-title" className="text-xs sm:text-sm font-bold text-slate-900 leading-snug break-words">
              Status Santri: {item.itemTitle}
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              {details.relevantStudents.length} santri dalam cakupan penilaian
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup rincian status capaian"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center text-xs transition-colors cursor-pointer shrink-0 mt-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-emerald-700 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Tuntas ({details.completed.length})
            </span>
          </div>
          {details.completed.length === 0 ? (
            <p className="text-xs text-slate-500 italic pl-3.5">Belum ada santri tuntas</p>
          ) : (
            <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
              {details.completed.map(({ student, score, feedback, isJustModified }) => (
                <div
                  key={student.id}
                  className={`p-2 rounded-xl border text-xs space-y-0.5 ${
                    isJustModified
                      ? 'bg-teal-50/90 border-teal-200 text-teal-950'
                      : 'bg-emerald-50/60 border-emerald-200/70 text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-bold text-xs truncate">{getDisplayName(student)}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {isJustModified ? (
                        <span className="text-xs font-extrabold bg-teal-600 text-white px-1.5 py-0.5 rounded-full">
                          Baru Diperbarui
                        </span>
                      ) : (
                        <span className="text-xs font-medium bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">
                          Sudah Tuntas (Nilai Tetap)
                        </span>
                      )}
                      <span className="text-xs font-mono font-bold text-emerald-700 bg-white px-1.5 py-0.5 rounded border border-emerald-200">
                        {score ?? 85}
                      </span>
                    </div>
                  </div>
                  {feedback && (
                    <p className="text-xs text-slate-600 flex items-start gap-1 pl-0.5 italic mt-0.5">
                      <MessageSquare className="w-3 h-3 text-teal-600 shrink-0 mt-0.5" />
                      <span className="line-clamp-2">{feedback}</span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1.5 pt-2 border-t border-slate-100">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-amber-700 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Dalam Proses ({details.inProgress.length})
            </span>
          </div>
          {details.inProgress.length === 0 ? (
            <p className="text-xs text-slate-500 italic pl-3.5">Tidak ada santri dalam proses</p>
          ) : (
            <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
              {details.inProgress.map(({ student, feedback, isJustModified }) => (
                <div
                  key={student.id}
                  className={`p-2 rounded-xl border text-xs space-y-0.5 ${
                    isJustModified
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-amber-50/50 border-amber-200/60 text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-bold text-xs truncate">{getDisplayName(student)}</span>
                    {isJustModified && (
                      <span className="text-xs font-extrabold bg-amber-500 text-white px-1.5 py-0.5 rounded-full">
                        Baru Diperbarui
                      </span>
                    )}
                  </div>
                  {feedback && (
                    <p className="text-xs text-amber-900 flex items-start gap-1 pl-0.5 italic mt-0.5">
                      <MessageSquare className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />
                      <span className="line-clamp-2">{feedback}</span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1.5 pt-2 border-t border-slate-100">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-300" />
              Belum Tuntas ({details.notStarted.length})
            </span>
          </div>
          {details.notStarted.length > 0 ? (
            <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pr-1">
              {details.notStarted.map(({ student }) => (
                <span
                  key={student.id}
                  className="text-xs font-medium bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded border border-slate-200"
                >
                  {getDisplayName(student)}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 italic pl-3.5">Semua santri telah dimulai</p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
