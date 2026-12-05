'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Search,
  Star,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  getChecklistItemStudentsProgress,
  getMaterialStudentsProgress,
  type ChecklistItemStudentProgressRow,
  type MaterialStudentProgressRow,
} from '@/app/(protected)/kurikulum/actions';
import { acquireBodyClass, releaseBodyClass } from '@/lib/body-class-registry';
import type { KurikulumAccentTokens } from '@/lib/kurikulum-rbac';

export type StudentProgressInspectorTarget =
  | {
      type: 'MATERIAL';
      materialId: string;
      materialTitle: string;
    }
  | {
      type: 'CHECKLIST_ITEM';
      materialId: string;
      checklistItemId: string;
      materialTitle: string;
      itemTitle: string;
    };

interface StudentProgressInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: StudentProgressInspectorTarget | null;
  genCode: string;
  classId?: string | null;
  accentTokens: KurikulumAccentTokens;
}

export default function StudentProgressInspectorModal({
  isOpen,
  onClose,
  target,
  genCode,
  classId = null,
  accentTokens,
}: StudentProgressInspectorModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scopeLabel, setScopeLabel] = useState('');
  const [resolvedTitle, setResolvedTitle] = useState('');
  const [resolvedSubTitle, setResolvedSubTitle] = useState('');
  const [materialRows, setMaterialRows] = useState<MaterialStudentProgressRow[]>([]);
  const [itemRows, setItemRows] = useState<ChecklistItemStudentProgressRow[]>([]);

  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DONE' | 'PENDING'>('ALL');

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!isOpen) {
      if (dialog.open) dialog.close();
      return;
    }

    if (!dialog.open) {
      dialog.showModal();
    }
    acquireBodyClass('modal-open');

    return () => {
      releaseBodyClass('modal-open');
    };
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };
    dialog.addEventListener('close', handleClose);

    let cleanupOutside: (() => void) | undefined;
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
      cleanupOutside = () => {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupOutside?.();
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !target) return;

    let cancelled = false;
    setSearchText('');
    setStatusFilter('ALL');
    setErrorMsg(null);
    setIsLoading(true);
    setResolvedTitle(
      target.type === 'MATERIAL' ? target.materialTitle : target.itemTitle
    );
    setResolvedSubTitle(
      target.type === 'MATERIAL' ? 'Progres Materi Santri' : target.materialTitle
    );

    const fetchRows = async () => {
      try {
        if (target.type === 'MATERIAL') {
          const res = await getMaterialStudentsProgress({
            materialId: target.materialId,
            genCode,
            classId,
          });
          if (cancelled) return;
          if (!res.success) {
            setErrorMsg(res.error || 'Gagal memuat daftar progres santri.');
            setMaterialRows([]);
          } else {
            setResolvedTitle(res.materialTitle || target.materialTitle);
            setScopeLabel(res.scopeLabel || 'Kelas Binaan');
            setMaterialRows(res.students || []);
            setItemRows([]);
          }
        } else {
          const res = await getChecklistItemStudentsProgress({
            materialId: target.materialId,
            checklistItemId: target.checklistItemId,
            genCode,
            classId,
          });
          if (cancelled) return;
          if (!res.success) {
            setErrorMsg(res.error || 'Gagal memuat progres sub-capaian santri.');
            setItemRows([]);
          } else {
            setResolvedTitle(res.itemTitle || target.itemTitle);
            setResolvedSubTitle(
              `${res.materialTitle || target.materialTitle}${
                res.pointsWeight ? ` • +${res.pointsWeight} Poin` : ''
              }`
            );
            setScopeLabel(res.scopeLabel || 'Kelas Binaan');
            setItemRows(res.students || []);
            setMaterialRows([]);
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Terjadi kesalahan saat memuat data santri.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void fetchRows();

    return () => {
      cancelled = true;
    };
  }, [isOpen, target, genCode, classId]);

  const query = searchText.trim().toLowerCase();

  const filteredMaterialRows = useMemo(() => {
    return materialRows.filter((r) => {
      if (query && !r.fullName.toLowerCase().includes(query)) return false;
      if (statusFilter === 'DONE') return r.status === 'COMPLETED';
      if (statusFilter === 'PENDING') return r.status !== 'COMPLETED';
      return true;
    });
  }, [materialRows, query, statusFilter]);

  const filteredItemRows = useMemo(() => {
    return itemRows.filter((r) => {
      if (query && !r.fullName.toLowerCase().includes(query)) return false;
      if (statusFilter === 'DONE') return r.isCompleted;
      if (statusFilter === 'PENDING') return !r.isCompleted;
      return true;
    });
  }, [itemRows, query, statusFilter]);

  const totalStudents =
    target?.type === 'MATERIAL' ? materialRows.length : itemRows.length;
  const doneCount =
    target?.type === 'MATERIAL'
      ? materialRows.filter((r) => r.status === 'COMPLETED').length
      : itemRows.filter((r) => r.isCompleted).length;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      className="sheet-dialog sheet-dialog-slide outline-none"
    >
      <div className="bg-white rounded-t-3xl sm:rounded-3xl border-t border-x sm:border border-slate-200/90 shadow-2xl overflow-hidden flex flex-col max-h-[88dvh] text-slate-900">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-5 pt-2 pb-3 border-b border-slate-100 flex items-start justify-between gap-2.5 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 mt-0.5 ${accentTokens.softBadge}`}
            >
              {target?.type === 'CHECKLIST_ITEM' ? (
                <User className="w-4 h-4" />
              ) : (
                <Users className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h1
                id={titleId}
                className="text-sm sm:text-base font-bold text-slate-900 leading-snug line-clamp-2"
              >
                {resolvedTitle}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {scopeLabel ? `${scopeLabel} • ` : ''}
                {resolvedSubTitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Tutup daftar progres santri"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Ringkasan & Pencarian */}
        {!isLoading && !errorMsg && totalStudents > 0 && (
          <div className="px-4 sm:px-5 py-2.5 bg-slate-50/80 border-b border-slate-100 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                  {doneCount}/{totalStudents} Tuntas
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-white text-slate-600 border border-slate-200 font-semibold">
                  {totalStudents - doneCount} Belum Tuntas
                </span>
              </div>

              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'ALL', label: 'Semua' },
                    { id: 'DONE', label: 'Tuntas' },
                    { id: 'PENDING', label: 'Belum' },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStatusFilter(pill.id)}
                    aria-pressed={statusFilter === pill.id}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      statusFilter === pill.id
                        ? accentTokens.activeGenTab
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {totalStudents > 4 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Cari nama santri..."
                  className="w-full min-h-[38px] pl-8 pr-8 py-1.5 rounded-xl bg-white border border-slate-200 text-base sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                />
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText('')}
                    aria-label="Hapus pencarian nama santri"
                    className="min-w-[36px] min-h-[36px] absolute right-0 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Daftar Santri */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3 space-y-2.5">
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className={`w-6 h-6 animate-spin ${accentTokens.iconText}`} />
              <span className="text-xs font-medium">Memuat progres santri...</span>
            </div>
          ) : errorMsg ? (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold text-center">
              {errorMsg}
            </div>
          ) : totalStudents === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Belum ada santri aktif terdaftar pada lingkup kelas/kelompok ini.
            </div>
          ) : target?.type === 'MATERIAL' ? (
            filteredMaterialRows.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Tidak ada santri yang sesuai dengan filter saat ini.
              </div>
            ) : (
              filteredMaterialRows.map((student) => {
                const isDone = student.status === 'COMPLETED';
                const isInProgress = student.status === 'IN_PROGRESS';
                return (
                  <div
                    key={student.id}
                    className="p-3 rounded-2xl border border-slate-200/90 bg-white space-y-2 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 border ${
                            isDone
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : `${accentTokens.softBadge}`
                          }`}
                        >
                          {student.fullName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                            {student.fullName}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            {student.completedCount}/{student.totalItems} capaian tuntas
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {student.averageScore > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                            <span>{student.averageScore}</span>
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold ${
                            isDone
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : isInProgress
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {isDone && <CheckCircle2 className="w-3 h-3" />}
                          <span>
                            {isDone ? 'Tuntas' : isInProgress ? 'Berjalan' : 'Belum'}
                          </span>
                        </span>
                      </div>
                    </div>

                    {student.totalItems > 0 && (
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isDone
                              ? 'bg-emerald-500'
                              : student.completionPercentage > 0
                                ? 'bg-amber-500'
                                : 'bg-transparent'
                          }`}
                          style={{ width: `${student.completionPercentage}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : filteredItemRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Tidak ada santri yang sesuai dengan filter saat ini.
            </div>
          ) : (
            filteredItemRows.map((student) => (
              <div
                key={student.id}
                className="p-3 rounded-2xl border border-slate-200/90 bg-white space-y-2 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 border ${
                        student.isCompleted
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      {student.isCompleted ? (
                        <Check className="w-4 h-4 stroke-[2.5]" />
                      ) : (
                        student.fullName.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {student.fullName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {student.evaluatedAt
                          ? `Dinilai ${new Date(student.evaluatedAt).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}`
                          : 'Belum dievaluasi'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {typeof student.score === 'number' && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold ${
                          student.score >= 80
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : student.score >= 60
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        <Star className="w-3 h-3 fill-current" />
                        <span>Nilai: {student.score}</span>
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${
                        student.isCompleted
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {student.isCompleted ? 'Tuntas' : 'Belum'}
                    </span>
                  </div>
                </div>

                {student.teacherFeedback && (
                  <div className="p-2.5 rounded-xl bg-teal-50/70 border border-teal-200/60 space-y-1">
                    <div className="flex items-center gap-1.5 text-teal-800 text-xs font-bold">
                      <MessageSquare className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                      <span>Catatan Ustadz:</span>
                    </div>
                    <p className="text-xs text-slate-700 italic leading-relaxed">
                      &ldquo;{student.teacherFeedback}&rdquo;
                    </p>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-slate-100 px-4 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] bg-white">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="w-full min-h-[42px] py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold transition-colors cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </dialog>
  );
}
