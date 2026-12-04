'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  Search,
  User,
  Users,
  X,
} from 'lucide-react';
import StudentAttendanceStatusBadge from './StudentAttendanceStatusBadge';
import type {
  MaterialStudentItemStatus,
  MaterialStudentTargetSummary,
  ScheduleMaterialStudentTargetsResult,
} from './scheduleDetailTypes';

export type ActiveStudentTargetSheet =
  | {
      type: 'material';
      materialId: string;
      materialTitle: string;
      generationName?: string | null;
    }
  | {
      type: 'item';
      materialId: string;
      materialTitle: string;
      checklistItemId: string;
      itemTitle: string;
    };

interface StudentTargetsSheetModalProps {
  activeSheet: ActiveStudentTargetSheet | null;
  data: ScheduleMaterialStudentTargetsResult | null;
  isLoading: boolean;
  error: string | null;
  showClassTag: boolean;
  onRetry: () => void;
  onClose: () => void;
}

export default function StudentTargetsSheetModal({
  activeSheet,
  data,
  isLoading,
  error,
  showClassTag,
  onRetry,
  onClose,
}: StudentTargetsSheetModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [searchQuery, setSearchQuery] = useState('');
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    setSearchQuery('');
  }, [activeSheet]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (activeSheet) {
      if (!dialog.open) {
        dialog.showModal();
      }
      // Sembunyikan Floating BottomNav / StickyPortal sementara modal terbuka
      document.body.classList.add('modal-open');
    } else {
      if (dialog.open) {
        dialog.close();
      }
      document.body.classList.remove('modal-open');
    }

    return () => {
      document.body.classList.remove('modal-open');
    };
  }, [activeSheet]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      document.body.classList.remove('modal-open');
      onCloseRef.current();
    };

    dialog.addEventListener('close', handleClose);

    // Fallback light-dismiss untuk browser tanpa dukungan atribut HTML `closedby` (mis. Safari)
    let cleanupOutsideClick: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };

      let pressedOutside = false;
      const handlePointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const handlePointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };

      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
      cleanupOutsideClick = () => {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupOutsideClick?.();
    };
  }, []);

  const categorizedStudents = useMemo(() => {
    if (!activeSheet || !data) {
      return {
        totalCount: 0,
        completed: [] as Array<MaterialStudentTargetSummary | MaterialStudentItemStatus>,
        inProgress: [] as Array<MaterialStudentTargetSummary | MaterialStudentItemStatus>,
        notStarted: [] as Array<MaterialStudentTargetSummary | MaterialStudentItemStatus>,
      };
    }

    const rawList: Array<MaterialStudentTargetSummary | MaterialStudentItemStatus> =
      activeSheet.type === 'material'
        ? data.studentsSummary
        : data.checklistStudentTargets[activeSheet.checklistItemId] || [];

    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? rawList.filter(
          (st) =>
            st.displayName.toLowerCase().includes(q) ||
            st.fullName.toLowerCase().includes(q) ||
            (st.className ? st.className.toLowerCase().includes(q) : false)
        )
      : rawList;

    const completed: Array<MaterialStudentTargetSummary | MaterialStudentItemStatus> = [];
    const inProgress: Array<MaterialStudentTargetSummary | MaterialStudentItemStatus> = [];
    const notStarted: Array<MaterialStudentTargetSummary | MaterialStudentItemStatus> = [];

    for (const st of filtered) {
      if (st.status === 'COMPLETED') completed.push(st);
      else if (st.status === 'IN_PROGRESS') inProgress.push(st);
      else notStarted.push(st);
    }

    return {
      totalCount: rawList.length,
      filteredCount: filtered.length,
      completed,
      inProgress,
      notStarted,
    };
  }, [activeSheet, data, searchQuery]);

  const isMaterialMode = activeSheet?.type === 'material';
  const hasManyStudents = categorizedStudents.totalCount > 10;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      className="sheet-dialog animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150"
    >
      <div className="bg-white w-full rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[85dvh] overflow-hidden">
        {/* Mobile bottom-sheet handle bar */}
        <div className="flex justify-center sm:hidden pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 bg-slate-300 rounded-full" />
        </div>

        {/* Sticky Header Modal */}
        <div className="px-4 sm:px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 flex items-start justify-between gap-2.5 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 border border-teal-200/70 flex items-center justify-center shrink-0 mt-0.5">
              {isMaterialMode ? (
                <Users className="w-4 h-4" />
              ) : (
                <User className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h1
                id={titleId}
                className="text-xs sm:text-sm font-bold text-slate-900 leading-snug break-words"
              >
                {activeSheet
                  ? activeSheet.type === 'material'
                    ? activeSheet.materialTitle
                    : `Status Santri: ${activeSheet.itemTitle}`
                  : 'Status Target Santri'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {activeSheet?.type === 'item'
                  ? `${activeSheet.materialTitle} · ${categorizedStudents.totalCount} santri target`
                  : `${activeSheet?.generationName ? `${activeSheet.generationName} · ` : ''}${categorizedStudents.totalCount} santri target materi`}
              </p>
            </div>
          </div>

          <button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close()}
            aria-label="Tutup rincian status santri"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto flex-1">
          {isLoading && !data ? (
            <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
              <span>Memuat daftar santri...</span>
            </div>
          ) : error && !data ? (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="break-words">{error}</span>
              </div>
              <button
                type="button"
                onClick={onRetry}
                className="px-3 py-1.5 rounded-xl bg-white border border-rose-200 font-bold hover:bg-rose-100 shrink-0 cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          ) : categorizedStudents.totalCount === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              Belum ada santri aktif pada cakupan materi ini.
            </div>
          ) : (
            <>
              {hasManyStudents && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama santri..."
                    className="w-full min-h-[36px] pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-500"
                  />
                </div>
              )}

              {categorizedStudents.filteredCount === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Tidak ada santri yang sesuai dengan pencarian &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                <>
                  {/* 1. Kategori Tuntas */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-700 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span>Tuntas ({categorizedStudents.completed.length})</span>
                  </span>
                </div>

                {categorizedStudents.completed.length === 0 ? (
                  <p className="text-xs text-slate-500 italic pl-3.5">
                    Belum ada santri tuntas
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                    {categorizedStudents.completed.map((st) => {
                      const summary = isMaterialMode
                        ? (st as MaterialStudentTargetSummary)
                        : null;
                      const itemRow = !isMaterialMode
                        ? (st as MaterialStudentItemStatus)
                        : null;

                      return (
                        <div
                          key={st.studentId}
                          className="p-2.5 rounded-xl border bg-emerald-50/60 border-emerald-200/75 text-slate-800 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-900 truncate">
                                {st.displayName}
                              </span>
                              {showClassTag && st.className && (
                                <span className="text-[11px] font-medium bg-white text-slate-600 border border-slate-200/80 px-1.5 py-0.5 rounded">
                                  {st.className}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <StudentAttendanceStatusBadge status={st.attendanceStatus} compact />
                              {summary ? (
                                <span className="text-[11px] font-bold text-emerald-800 bg-white px-1.5 py-0.5 rounded border border-emerald-200 tabular-nums">
                                  {summary.completedCount}/{summary.totalCount}
                                  {summary.averageScore > 0 ? ` · ★${summary.averageScore}` : ''}
                                </span>
                              ) : itemRow && typeof itemRow.score === 'number' && itemRow.score > 0 ? (
                                <span className="text-[11px] font-mono font-bold text-emerald-700 bg-white px-1.5 py-0.5 rounded border border-emerald-200 tabular-nums">
                                  {itemRow.score}
                                </span>
                              ) : null}
                            </div>
                          </div>

                          {itemRow?.teacherFeedback && (
                            <p className="text-xs text-slate-600 flex items-start gap-1 pl-0.5 italic">
                              <MessageSquare className="w-3 h-3 text-teal-600 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{itemRow.teacherFeedback}</span>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2. Kategori Dalam Proses */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-amber-700 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                    <span>Dalam Proses ({categorizedStudents.inProgress.length})</span>
                  </span>
                </div>

                {categorizedStudents.inProgress.length === 0 ? (
                  <p className="text-xs text-slate-500 italic pl-3.5">
                    Tidak ada santri dalam proses
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                    {categorizedStudents.inProgress.map((st) => {
                      const summary = isMaterialMode
                        ? (st as MaterialStudentTargetSummary)
                        : null;
                      const itemRow = !isMaterialMode
                        ? (st as MaterialStudentItemStatus)
                        : null;

                      return (
                        <div
                          key={st.studentId}
                          className="p-2.5 rounded-xl border bg-amber-50/55 border-amber-200/70 text-slate-800 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-900 truncate">
                                {st.displayName}
                              </span>
                              {showClassTag && st.className && (
                                <span className="text-[11px] font-medium bg-white text-slate-600 border border-slate-200/80 px-1.5 py-0.5 rounded">
                                  {st.className}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <StudentAttendanceStatusBadge status={st.attendanceStatus} compact />
                              {summary && (
                                <span className="text-[11px] font-bold text-amber-800 bg-white px-1.5 py-0.5 rounded border border-amber-200 tabular-nums">
                                  {summary.completedCount}/{summary.totalCount} Capaian
                                </span>
                              )}
                            </div>
                          </div>

                          {itemRow?.teacherFeedback && (
                            <p className="text-xs text-amber-900 flex items-start gap-1 pl-0.5 italic">
                              <MessageSquare className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{itemRow.teacherFeedback}</span>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 3. Kategori Belum Tuntas */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-600 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0" />
                    <span>Belum Tuntas ({categorizedStudents.notStarted.length})</span>
                  </span>
                </div>

                {categorizedStudents.notStarted.length === 0 ? (
                  <p className="text-xs text-slate-500 italic pl-3.5">
                    Semua santri sudah mulai atau tuntas
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-0.5">
                    {categorizedStudents.notStarted.map((st) => {
                      const isPresent =
                        st.attendanceStatus === 'HADIR' ||
                        st.attendanceStatus === 'TERLAMBAT';

                      return (
                        <span
                          key={st.studentId}
                          title={`${st.fullName}${showClassTag && st.className ? ` · ${st.className}` : ''}`}
                          className="inline-flex items-center gap-1.5 text-xs font-medium bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg border border-slate-200/90"
                        >
                          <span>{st.displayName}</span>
                          {showClassTag && st.className && (
                            <span className="text-[11px] text-slate-500">({st.className})</span>
                          )}
                          {isPresent && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                              title="Hadir pada sesi ini"
                            />
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
