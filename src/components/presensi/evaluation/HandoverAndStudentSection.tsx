'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  List,
  MessageSquareQuote,
  Search,
  UserCheck,
  Users,
  UserX,
  X,
} from 'lucide-react';
import type { StudentItem } from './types';
import { getDisplayName, matchesNameQuery } from '@/lib/student-name';
import { AnchoredPopover } from '@/components/ui/AnchoredPopover';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface HandoverBannerProps {
  previousSessionNotes: {
    scheduleTitle: string;
    date: string;
    notes: string;
  } | null;
}

/**
 * Strip serah-terima sesi sebelumnya dalam 1 baris ringkas yang dapat dibuka penuh saat diklik.
 */
export function PreviousSessionHandoverBanner({ previousSessionNotes }: HandoverBannerProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  if (!previousSessionNotes) return null;

  return (
    <div className="rounded-xl bg-amber-50/90 border border-amber-200/80 px-3 py-2 text-xs text-amber-950 shadow-2xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquareQuote className="w-4 h-4 text-amber-600 shrink-0" />
          <p className="min-w-0 truncate">
            <span className="font-bold text-amber-900">Handover kemarin:</span>{' '}
            <span className="italic text-slate-700">&ldquo;{previousSessionNotes.notes}&rdquo;</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="text-xs font-bold text-amber-800 hover:text-amber-950 underline shrink-0 cursor-pointer"
        >
          {isExpanded ? 'Tutup' : 'Detail'}
        </button>
      </div>

      {isExpanded && (
        <div className="mt-2 pt-2 border-t border-amber-200/70 space-y-1 animate-fade-in">
          <p className="text-xs font-bold text-amber-900">
            {previousSessionNotes.scheduleTitle} ({previousSessionNotes.date})
          </p>
          <p className="italic text-slate-700 leading-relaxed whitespace-pre-line text-xs">
            &ldquo;{previousSessionNotes.notes}&rdquo;
          </p>
        </div>
      )}
    </div>
  );
}

interface EmptyPresentStudentsCardProps {
  onGoToAttendance?: () => void;
}

/**
 * Tampilan ketika belum ada santri yang tercatat hadir pada sesi ini.
 */
export function EmptyPresentStudentsCard({ onGoToAttendance }: EmptyPresentStudentsCardProps) {
  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 text-center space-y-3 bg-white/90 rounded-2xl border border-dashed border-slate-200">
      <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center border border-teal-200/60 shadow-2xs">
        <UserCheck className="w-4 h-4" />
      </div>
      <div className="space-y-1">
        <h4 className="text-sm font-bold text-slate-800">Belum Ada Santri yang Hadir</h4>
        <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
          Jurnal penilaian hanya dapat diisi untuk santri yang sudah tercatat <strong>Hadir</strong> (melalui Scan QR Sesi, Absensi Manual, atau Scan Kartu).
        </p>
      </div>
      {onGoToAttendance && (
        <button
          type="button"
          onClick={onGoToAttendance}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs shadow-xs transition-all active:scale-95 cursor-pointer mt-1"
        >
          <UserCheck className="w-4 h-4" />
          <span>Buka Tab Absensi Manual</span>
        </button>
      )}
    </div>
  );
}

function CrossGenerationSwitchRow({
  applyToAllGenerations,
  onToggleApplyToAllGenerations,
  variant = 'bulk',
}: {
  applyToAllGenerations: boolean;
  onToggleApplyToAllGenerations: () => void;
  variant?: 'bulk' | 'single';
}) {
  const isBulk = variant === 'bulk';
  return (
    <div
      className={`pt-2 border-t flex items-center justify-between gap-2 ${
        isBulk ? 'border-teal-200/70' : 'border-slate-100'
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
        <span className={`text-xs font-semibold ${isBulk ? 'text-teal-950' : 'text-slate-700'}`}>
          Terapkan lintas jenjang berbeda
        </span>
        {applyToAllGenerations && (
          <span className="text-xs font-bold text-teal-800 bg-teal-100/90 border border-teal-300/80 px-1.5 py-0.5 rounded-md">
            Aktif
          </span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={applyToAllGenerations}
        aria-label="Toggle simpan nilai lintas jenjang"
        onClick={onToggleApplyToAllGenerations}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-1 ${
          applyToAllGenerations ? 'bg-teal-600' : 'bg-slate-300'
        }`}
        title={applyToAllGenerations ? 'Mode Lintas Jenjang Aktif' : 'Aktifkan Mode Lintas Jenjang'}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
            applyToAllGenerations ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

interface StudentSelectionSectionProps {
  students: StudentItem[];
  isBulkMode: boolean;
  bulkSelectedStudentIds: string[];
  bulkGenerationQuickOptions: Array<{ id: string; name: string; studentIds: string[] }>;
  onActivateBulkMode: (studentIds: string[]) => void;
  onSetBulkSelectedStudentIds: React.Dispatch<React.SetStateAction<string[]>>;
  onRemoveStudentFromBulk: (id: string) => void;
  onOpenBulkModal: () => void;
  onDeactivateBulkMode: (targetStudentId?: string) => void;
  applyToAllGenerations: boolean;
  showCrossGenSwitch?: boolean;
  onToggleApplyToAllGenerations: () => void;
  selectedStudentId: string;
  currentStudent?: StudentItem;
  onSelectStudentId: (id: string) => void;
  evaluatedStudentIds: string[];
  draftStudentIds?: string[];
  hasBulkDraft?: boolean;
  progressStats: { totalItems: number; completedItems: number; percentage: number };
}

/**
 * Header sasaran penilaian terpadu: segmented switcher (Per Santri | Massal),
 * navigasi cepat < / > per santri, dan ringkasan pill ringkas untuk Mode Massal.
 */
export function StudentSelectionSection({
  students,
  isBulkMode,
  bulkSelectedStudentIds,
  bulkGenerationQuickOptions,
  onActivateBulkMode,
  onSetBulkSelectedStudentIds,
  onRemoveStudentFromBulk,
  onOpenBulkModal,
  onDeactivateBulkMode,
  applyToAllGenerations,
  showCrossGenSwitch = false,
  onToggleApplyToAllGenerations,
  selectedStudentId,
  currentStudent,
  onSelectStudentId,
  evaluatedStudentIds,
  draftStudentIds = [],
  hasBulkDraft = false,
  progressStats,
}: StudentSelectionSectionProps) {
  const [mounted, setMounted] = useState(false);
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [debouncedStudentSearch, setDebouncedStudentSearch] = useState<string>('');
  const [studentGenFilter, setStudentGenFilter] = useState<string>('ALL');
  const [isStudentModalOpen, setIsStudentModalOpen] = useState<boolean>(false);
  const [isSearchingStudent, setIsSearchingStudent] = useState<boolean>(false);
  const [isBulkOptionsOpen, setIsBulkOptionsOpen] = useState<boolean>(false);
  const [showBulkChipsDrawer, setShowBulkChipsDrawer] = useState<boolean>(false);

  const studentModalRef = useRef<HTMLDivElement>(null);
  const bulkOptionsTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const closeStudentModal = useCallback(() => {
    setIsStudentModalOpen(false);
    setStudentSearch('');
    setDebouncedStudentSearch('');
    setStudentGenFilter('ALL');
  }, []);

  useBodyModalLock(mounted && isStudentModalOpen);
  useFocusTrap(mounted && isStudentModalOpen, studentModalRef, closeStudentModal);

  useEffect(() => {
    setIsSearchingStudent(true);
    const handler = setTimeout(() => {
      setDebouncedStudentSearch(studentSearch);
      setIsSearchingStudent(false);
    }, 200);
    return () => clearTimeout(handler);
  }, [studentSearch]);

  const studentGenerations = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    students.forEach((s) => {
      const id = s.generationId || 'UMUM';
      const name = s.generationName || 'Umum';
      const prev = map.get(id) || { id, name, count: 0 };
      prev.count += 1;
      map.set(id, prev);
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [students]);

  const filteredStudents = useMemo(() => {
    let list = students;
    if (studentGenFilter !== 'ALL') {
      list = list.filter((s) => (s.generationId || 'UMUM') === studentGenFilter);
    }
    const query = debouncedStudentSearch.trim().toLowerCase();
    if (!query) return list;
    return list.filter(
      (s) =>
        matchesNameQuery(s, query) ||
        (s.generationName && s.generationName.toLowerCase().includes(query)) ||
        (s.className && s.className.toLowerCase().includes(query))
    );
  }, [students, studentGenFilter, debouncedStudentSearch]);

  const currentIdx = useMemo(
    () => students.findIndex((s) => s.id === selectedStudentId),
    [students, selectedStudentId]
  );

  const handleStepStudent = (direction: -1 | 1) => {
    if (students.length <= 1) return;
    const baseIdx = currentIdx >= 0 ? currentIdx : 0;
    const nextIdx = (baseIdx + direction + students.length) % students.length;
    onSelectStudentId(students[nextIdx].id);
  };

  const bulkGenerationSummary = useMemo(() => {
    const counts = new Map<string, number>();
    students
      .filter((s) => bulkSelectedStudentIds.includes(s.id))
      .forEach((s) => {
        const label = s.generationName || 'Umum';
        counts.set(label, (counts.get(label) || 0) + 1);
      });
    return Array.from(counts.entries())
      .map(([name, count]) => `${name} (${count})`)
      .join(' • ');
  }, [students, bulkSelectedStudentIds]);

  return (
    <div
      className={`rounded-2xl border p-3 space-y-2.5 shadow-2xs transition-colors ${
        isBulkMode ? 'bg-teal-50/90 border-teal-300/90' : 'bg-white border-slate-200/90'
      }`}
    >
      {/* Baris 1: Segmented Mode Switcher + Ringkasan Progres */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div
          role="tablist"
          aria-label="Mode Penilaian Santri"
          className="inline-flex p-0.5 rounded-xl bg-slate-100 border border-slate-200/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isBulkMode}
            onClick={() => {
              if (isBulkMode) {
                setShowBulkChipsDrawer(false);
                onDeactivateBulkMode();
              }
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              !isBulkMode ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Per Santri ({students.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isBulkMode}
            onClick={() => {
              if (!isBulkMode) {
                onActivateBulkMode(students.map((s) => s.id));
              } else {
                setIsBulkOptionsOpen((prev) => !prev);
              }
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
              isBulkMode ? 'bg-teal-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>{isBulkMode ? `Massal (${bulkSelectedStudentIds.length})` : 'Massal'}</span>
            {hasBulkDraft && !isBulkMode && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300/80 text-[11px] font-bold">
                Draft
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {isBulkMode ? (
            <>
              <button
                ref={bulkOptionsTriggerRef}
                type="button"
                aria-expanded={isBulkOptionsOpen}
                aria-haspopup="dialog"
                onClick={() => setIsBulkOptionsOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-teal-100/70 text-teal-800 border border-teal-200 text-xs font-bold cursor-pointer shadow-2xs"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Atur Santri</span>
                <ChevronDown
                  className={`w-3 h-3 transition-transform duration-200 ${
                    isBulkOptionsOpen ? 'rotate-180 text-teal-700' : ''
                  }`}
                />
              </button>

              <AnchoredPopover
                isOpen={isBulkOptionsOpen}
                onClose={() => setIsBulkOptionsOpen(false)}
                triggerRef={bulkOptionsTriggerRef}
                preferredWidth={272}
                align="right"
                ariaLabel="Atur daftar santri mode massal"
                className="p-2 space-y-1 divide-y divide-slate-100"
              >
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsBulkOptionsOpen(false);
                      onActivateBulkMode(students.map((s) => s.id));
                    }}
                    className="w-full text-left p-2 rounded-xl hover:bg-slate-50 flex items-center justify-between text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <CheckCheck className="w-3.5 h-3.5 text-teal-600" />
                      Pilih Semua Hadir
                    </span>
                    <span className="text-teal-700">{students.length}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsBulkOptionsOpen(false);
                      onOpenBulkModal();
                    }}
                    className="w-full text-left p-2 rounded-xl hover:bg-slate-50 flex items-center justify-between text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Users className="w-3.5 h-3.5 text-indigo-600" />
                      Pilih Beberapa (Custom)
                    </span>
                  </button>
                </div>

                {bulkGenerationQuickOptions.length > 0 && (
                  <div className="pt-1.5 space-y-0.5 max-h-40 overflow-y-auto">
                    <p className="px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                      Per Jenjang
                    </p>
                    {bulkGenerationQuickOptions.map((gen) => {
                      const isSingle = gen.studentIds.length === 1;
                      const singleStudent = isSingle
                        ? students.find((s) => s.id === gen.studentIds[0])
                        : undefined;
                      return (
                        <button
                          key={gen.id}
                          type="button"
                          onClick={() => {
                            setIsBulkOptionsOpen(false);
                            if (isSingle && gen.studentIds[0]) {
                              setShowBulkChipsDrawer(false);
                              onDeactivateBulkMode(gen.studentIds[0]);
                            } else {
                              onActivateBulkMode(gen.studentIds);
                            }
                          }}
                          className="w-full text-left p-2 rounded-xl hover:bg-slate-50 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 truncate">
                              <GraduationCap className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                              <span className="truncate">{gen.name}</span>
                            </span>
                            {singleStudent && (
                              <span className="block pl-5 text-xs font-normal text-slate-500 truncate">
                                {getDisplayName(singleStudent)} • Mode Per Santri
                              </span>
                            )}
                          </div>
                          <span className="text-teal-700 font-bold shrink-0">{gen.studentIds.length}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </AnchoredPopover>
            </>
          ) : (
            <span className="text-xs font-bold text-teal-800 bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-200/70">
              {progressStats.completedItems}/{progressStats.totalItems} Tuntas ({progressStats.percentage}%)
            </span>
          )}
        </div>
      </div>

      {/* Baris 2: Konten sesuai mode aktif */}
      {isBulkMode ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <p className="font-bold text-teal-950 truncate">
                {bulkSelectedStudentIds.length} dari {students.length} santri dipilih
              </p>
              {bulkGenerationSummary && (
                <p className="text-xs text-teal-900/80 truncate">{bulkGenerationSummary}</p>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowBulkChipsDrawer((prev) => !prev)}
                className="px-2 py-1 rounded-lg bg-white hover:bg-teal-100/70 border border-teal-200 text-xs font-bold text-teal-800 cursor-pointer"
              >
                {showBulkChipsDrawer ? 'Tutup Daftar' : 'Lihat Nama'}
              </button>
              {bulkSelectedStudentIds.length < students.length && (
                <button
                  type="button"
                  onClick={() => onSetBulkSelectedStudentIds(students.map((s) => s.id))}
                  className="text-xs font-bold text-teal-800 underline cursor-pointer"
                >
                  Semua
                </button>
              )}
            </div>
          </div>

          {showBulkChipsDrawer && (
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pt-1 border-t border-teal-200/60">
              {students
                .filter((s) => bulkSelectedStudentIds.includes(s.id))
                .map((s) => (
                  <span
                    key={s.id}
                    className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-lg bg-white border border-teal-200/80 text-teal-950 text-xs"
                  >
                    <span className="font-semibold truncate max-w-[140px]">{getDisplayName(s)}</span>
                    <button
                      type="button"
                      onClick={() => onRemoveStudentFromBulk(s.id)}
                      aria-label={`Hapus ${getDisplayName(s)} dari penilaian massal`}
                      className="p-0.5 rounded hover:bg-rose-50 text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
            </div>
          )}

          <CrossGenerationSwitchRow
            applyToAllGenerations={applyToAllGenerations}
            onToggleApplyToAllGenerations={onToggleApplyToAllGenerations}
            variant="bulk"
          />
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleStepStudent(-1)}
              disabled={students.length <= 1}
              aria-label="Santri sebelumnya"
              title="Santri sebelumnya"
              className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setIsStudentModalOpen(true)}
                className={`w-full px-3 py-1.5 rounded-xl bg-slate-50/70 border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                  isStudentModalOpen
                    ? 'border-teal-500 ring-2 ring-teal-500/20 bg-white'
                    : 'border-slate-200 hover:border-teal-500/60'
                }`}
                aria-expanded={isStudentModalOpen}
                aria-haspopup="dialog"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div
                    className={`w-7 h-7 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 border ${
                      currentStudent && evaluatedStudentIds.includes(currentStudent.id)
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : 'bg-teal-50 text-teal-700 border-teal-200/70'
                    }`}
                  >
                    {currentStudent && evaluatedStudentIds.includes(currentStudent.id) ? (
                      <Check className="w-3.5 h-3.5 stroke-[2.5] text-emerald-700" />
                    ) : currentStudent ? (
                      getDisplayName(currentStudent).charAt(0).toUpperCase()
                    ) : (
                      <UserCheck className="w-3.5 h-3.5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {currentStudent ? getDisplayName(currentStudent) : 'Pilih Santri Hadir'}
                      </p>
                      {currentStudent && draftStudentIds.includes(currentStudent.id) && (
                        <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 shrink-0">
                          Draft
                        </span>
                      )}
                      {currentStudent && evaluatedStudentIds.includes(currentStudent.id) && (
                        <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 shrink-0">
                          Dinilai
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      {currentStudent?.generationName || 'Santri'} • Masuk {currentStudent?.checkInTime || 'Hadir'}
                    </p>
                  </div>
                </div>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                    isStudentModalOpen ? 'rotate-180 text-teal-600' : ''
                  }`}
                />
              </button>
            </div>

            {mounted &&
              isStudentModalOpen &&
              createPortal(
                <div
                  className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) closeStudentModal();
                  }}
                >
                  <div
                    ref={studentModalRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="student-picker-modal-title"
                    onClick={(e) => e.stopPropagation()}
                    className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col max-h-[85vh] sm:max-h-[80vh] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150"
                  >
                    <div className="flex-shrink-0 pt-3 pb-1 flex justify-center sm:hidden">
                      <div className="w-10 h-1 bg-slate-300 rounded-full" />
                    </div>

                    <div className="flex-shrink-0 px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center border border-teal-200/70 shrink-0">
                            <UserCheck className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <h3
                              id="student-picker-modal-title"
                              className="text-sm sm:text-base font-bold text-slate-900 truncate"
                            >
                              Pilih Santri Hadir
                            </h3>
                            <p className="text-xs text-slate-500">
                              {evaluatedStudentIds.length} dari {students.length} santri sudah dinilai
                            </p>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={closeStudentModal}
                        aria-label="Tutup modal pilih santri"
                        className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex-shrink-0 p-3 sm:px-5 bg-slate-50/75 border-b border-slate-100 space-y-2.5">
                      <div className="relative flex items-center">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                        <input
                          type="text"
                          data-autofocus
                          value={studentSearch}
                          onChange={(e) => setStudentSearch(e.target.value)}
                          placeholder="Ketik nama santri, jenjang, atau kelas..."
                          className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                        />
                        {studentSearch && (
                          <button
                            type="button"
                            onClick={() => setStudentSearch('')}
                            aria-label="Hapus pencarian nama santri"
                            className="absolute right-2.5 p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {studentGenerations.length > 1 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                          <button
                            type="button"
                            onClick={() => setStudentGenFilter('ALL')}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                              studentGenFilter === 'ALL'
                                ? 'bg-teal-600 text-white border-teal-700'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            Semua ({students.length})
                          </button>
                          {studentGenerations.map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => setStudentGenFilter(g.id)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                                studentGenFilter === g.id
                                  ? 'bg-teal-600 text-white border-teal-700 font-bold'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {g.name} ({g.count})
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between text-xs text-slate-500 px-0.5">
                        <span>
                          {isSearchingStudent
                            ? 'Menyaring nama santri...'
                            : `Menampilkan ${filteredStudents.length} santri`}
                        </span>
                      </div>
                    </div>

                    <div
                      className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-100 px-2 sm:px-3 py-1.5"
                      role="listbox"
                      aria-label="Daftar santri hadir"
                    >
                      {filteredStudents.length === 0 ? (
                        <div className="py-10 px-4 text-center text-xs text-slate-500 space-y-1.5">
                          <UserX className="w-6 h-6 text-slate-400 mx-auto" />
                          <p className="font-semibold text-slate-700">Santri tidak ditemukan</p>
                          <p className="text-slate-500">Coba kata kunci lain atau pilih filter Semua jenjang.</p>
                        </div>
                      ) : (
                        filteredStudents.map((s) => {
                          const isSelected = s.id === selectedStudentId;
                          const isEvaluated = evaluatedStudentIds.includes(s.id);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => {
                                onSelectStudentId(s.id);
                                closeStudentModal();
                              }}
                              className={`w-full text-left px-3 py-2.5 rounded-xl my-0.5 flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-teal-50 text-teal-950 ring-1 ring-teal-500/40'
                                  : 'hover:bg-slate-50 text-slate-700'
                              }`}
                              role="option"
                              aria-selected={isSelected}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <div
                                  className={`w-9 h-9 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 border ${
                                    isEvaluated
                                      ? 'bg-emerald-100 text-emerald-700 border-emerald-300'
                                      : isSelected
                                      ? 'bg-teal-600 text-white border-teal-700'
                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  {isEvaluated ? (
                                    <Check className="w-4 h-4 stroke-[2.5]" />
                                  ) : (
                                    getDisplayName(s).charAt(0).toUpperCase()
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p
                                    className={`text-xs sm:text-sm truncate ${
                                      isSelected ? 'font-bold text-teal-950' : 'font-semibold text-slate-900'
                                    }`}
                                  >
                                    {getDisplayName(s)}
                                  </p>
                                  <p className="text-xs text-slate-500 truncate mt-0.5">
                                    {s.generationName || 'Santri'}
                                    {s.className ? ` • ${s.className}` : ''}
                                    {s.checkInTime ? ` • Masuk ${s.checkInTime}` : ''}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {draftStudentIds.includes(s.id) && (
                                  <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                                    Draft
                                  </span>
                                )}
                                {isEvaluated ? (
                                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                    Dinilai
                                  </span>
                                ) : (
                                  <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                                    Belum
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>,
                document.body
              )}

            <button
              type="button"
              onClick={() => handleStepStudent(1)}
              disabled={students.length <= 1}
              aria-label="Santri berikutnya"
              title="Santri berikutnya"
              className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all duration-500 rounded-full"
              style={{ width: `${progressStats.percentage}%` }}
            />
          </div>

          {(showCrossGenSwitch || applyToAllGenerations || studentGenerations.length > 1) && (
            <CrossGenerationSwitchRow
              applyToAllGenerations={applyToAllGenerations}
              onToggleApplyToAllGenerations={onToggleApplyToAllGenerations}
              variant="single"
            />
          )}
        </div>
      )}
    </div>
  );
}
