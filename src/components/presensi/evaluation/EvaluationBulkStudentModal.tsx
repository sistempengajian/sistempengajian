'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, Users, UserX, X } from 'lucide-react';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { getDisplayName } from '@/lib/student-name';
import type { StudentItem } from '../RealtimeEvaluationSheet';

interface EvaluationBulkStudentModalProps {
  isOpen: boolean;
  students: StudentItem[];
  filteredStudents: StudentItem[];
  availableGenerations: Array<{ id: string; name: string }>;
  genFilter: string;
  onGenFilterChange: (genId: string) => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  selectedStudentIds: string[];
  onSelectedStudentIdsChange: React.Dispatch<React.SetStateAction<string[]>>;
  onClose: () => void;
  onConfirm: (selectedIds: string[]) => void;
}

/**
 * Modal pemilihan daftar santri hadir untuk mode penilaian massal.
 */
export function EvaluationBulkStudentModal({
  isOpen,
  students,
  filteredStudents,
  availableGenerations,
  genFilter,
  onGenFilterChange,
  searchQuery,
  onSearchQueryChange,
  selectedStudentIds,
  onSelectedStudentIdsChange,
  onClose,
  onConfirm,
}: EvaluationBulkStudentModalProps) {
  const [mounted, setMounted] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isOpen);
  useFocusTrap(isOpen, dialogRef, onClose);

  if (!mounted || !isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-student-modal-title"
        className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col max-h-[85vh] sm:max-h-[80vh] animate-in slide-in-from-bottom-4 sm:zoom-in-95"
      >
        <div className="flex-shrink-0 pt-3 pb-1 flex justify-center sm:hidden">
          <div className="w-10 h-1 bg-slate-300 rounded-full" />
        </div>

        <div className="flex-shrink-0 px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="min-w-0 pr-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold text-xs border border-teal-200/60">
                <Users className="w-3.5 h-3.5" />
              </div>
              <h3
                id="bulk-student-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 truncate"
              >
                Pilih Santri yang Hadir
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Centang santri yang akan dinilai bersamaan dengan nilai yang sama
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal pilih santri"
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-base leading-none cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-shrink-0 p-3.5 bg-slate-50 border-b border-slate-100 space-y-2.5">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              data-autofocus
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari nama santri, generasi, kelas..."
              className="w-full pl-8 pr-9 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                aria-label="Hapus pencarian santri"
                className="absolute right-2.5 p-1 rounded-md hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {availableGenerations.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => onGenFilterChange('ALL')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  genFilter === 'ALL'
                    ? 'bg-teal-600 text-white shadow-2xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                Semua Jenjang ({students.length})
              </button>
              {availableGenerations.map((gen) => {
                const count = students.filter((s) => (s.generationId || 'NO_GEN') === gen.id).length;
                return (
                  <button
                    key={gen.id}
                    type="button"
                    onClick={() => onGenFilterChange(gen.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      genFilter === gen.id
                        ? 'bg-teal-600 text-white shadow-2xs'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {gen.name} ({count})
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between text-xs gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  const visibleIds = filteredStudents.map((s) => s.id);
                  onSelectedStudentIdsChange((prev) => Array.from(new Set([...prev, ...visibleIds])));
                }}
                className="text-xs font-bold text-teal-700 hover:text-teal-900 cursor-pointer"
              >
                Pilih Semua di Tampilan ({filteredStudents.length})
              </button>
              <span className="text-slate-300">•</span>
              <button
                type="button"
                onClick={() => {
                  const visibleIds = new Set(filteredStudents.map((s) => s.id));
                  onSelectedStudentIdsChange((prev) => prev.filter((id) => !visibleIds.has(id)));
                }}
                className="text-xs font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                Hapus Pilihan di Tampilan
              </button>
            </div>
            <span className="text-xs font-extrabold text-teal-800 bg-teal-100/80 px-2 py-0.5 rounded-lg shrink-0">
              {selectedStudentIds.length} Dipilih
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-2 divide-y divide-slate-100">
          {filteredStudents.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 space-y-1">
              <UserX className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="font-semibold text-slate-700">Santri tidak ditemukan</p>
              <p className="text-xs text-slate-500">
                Tidak ada santri yang cocok dengan kata kunci pencarian
              </p>
            </div>
          ) : (
            filteredStudents.map((s) => {
              const isChecked = selectedStudentIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  role="checkbox"
                  aria-checked={isChecked}
                  onClick={() => {
                    onSelectedStudentIdsChange((prev) =>
                      isChecked ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                    );
                  }}
                  className={`w-full text-left flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-colors ${
                    isChecked ? 'bg-teal-50/70 hover:bg-teal-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors border shrink-0 ${
                        isChecked
                          ? 'bg-teal-600 border-teal-600 text-white shadow-2xs'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </div>

                    <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center shrink-0 border border-slate-200/60">
                      {getDisplayName(s).charAt(0).toUpperCase()}
                    </div>

                    <div className="min-w-0">
                      <p className={`text-xs font-bold truncate ${isChecked ? 'text-teal-950' : 'text-slate-900'}`}>
                        {getDisplayName(s)}
                      </p>
                      <p className="text-xs text-slate-500 truncate flex items-center gap-1.5 mt-0.5">
                        <span>{s.generationName || 'Santri'}</span>
                        {s.className && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-xs border border-slate-200/80">
                            {s.className}
                          </span>
                        )}
                        <span>•</span>
                        <span className="text-teal-700 font-medium">Masuk {s.checkInTime || 'Hadir'}</span>
                      </p>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex-shrink-0 p-4 border-t border-slate-100 bg-slate-50/60 flex items-center justify-end gap-2.5 rounded-b-3xl">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200 shadow-2xs transition-all cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={selectedStudentIds.length === 0}
            onClick={() => {
              if (selectedStudentIds.length === 0) return;
              onConfirm([...selectedStudentIds]);
            }}
            className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 active:scale-95 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Terapkan ({selectedStudentIds.length} Santri)</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
