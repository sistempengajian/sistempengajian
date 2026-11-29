'use client';

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Users,
  Plus,
  Sparkles,
  Info,
  AlertCircle,
  Save,
  Shuffle,
  ArrowUp,
  ArrowDown,
  Trash2,
  UserPlus,
  UserCheck,
} from 'lucide-react';
import type { RollingIntervalType } from '@prisma/client';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import StepperInput from '../rolling-materi/StepperInput';
import TeacherSelectModal, { SelectedTeacherInfo } from './TeacherSelectModal';
import type { TeacherSlotState } from './TeacherQueueCard';
import { getBaseDisplayName } from '@/lib/student-name';
import {
  createTeacherRolling,
  updateTeacherRolling,
  type TeacherRollingInput,
} from '@/app/(protected)/jadwal/rolling-pengajar/actions';
import {
  resolveRollingUiAccent,
  ROLLING_FIELD_INPUT_CLASS,
  ROLLING_FIELD_SELECT_CLASS,
  ROLLING_FIELD_LABEL_CLASS,
  getTierLabelId,
  shuffleFisherYates,
  type RollingScopedOrganization,
} from '../rolling-shared/rollingTheme';

interface TeacherRollingFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  rollingToEdit?: any | null;
  scopedOrganizations?: RollingScopedOrganization[];
  userOrganizationId?: string | null;
  roleCodes?: string[];
  onSuccess: () => void;
}

interface QueueState {
  stepOrder: number;
  title: string;
  slots: TeacherSlotState[];
}

export default function TeacherRollingFormModal({
  isOpen,
  onClose,
  rollingToEdit,
  scopedOrganizations = [],
  userOrganizationId = null,
  roleCodes = [],
  onSuccess,
}: TeacherRollingFormModalProps) {
  const isEditMode = Boolean(rollingToEdit);
  const accent = useMemo(() => resolveRollingUiAccent(roleCodes), [roleCodes]);
  const modalRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Form State
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [rollingType, setRollingType] =
    useState<RollingIntervalType>('PER_PENGAJIAN');
  const [teachersPerSession, setTeachersPerSession] = useState<number>(1);
  const [queues, setQueues] = useState<QueueState[]>([
    { stepOrder: 1, title: 'Antrean #1', slots: [{ teacher: null, substitute: null }] },
    { stepOrder: 2, title: 'Antrean #2', slots: [{ teacher: null, substitute: null }] },
  ]);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isTeacherModalOpen, setIsTeacherModalOpen] = useState(false);
  const [modalContext, setModalContext] = useState<{
    queueIndex: number;
    slotIndex?: number;
    isSubstitute?: boolean;
    isBatch?: boolean;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isOpen && mounted);
  useFocusTrap(
    isOpen && mounted && !isTeacherModalOpen,
    modalRef,
    isPending ? undefined : onClose
  );

  useEffect(() => {
    if (!isOpen) return;

    if (rollingToEdit) {
      setName(rollingToEdit.name || '');
      setDescription(rollingToEdit.description || '');
      setOrganizationId(
        rollingToEdit.organizationId ||
          rollingToEdit.organization?.id ||
          userOrganizationId ||
          scopedOrganizations[0]?.id ||
          ''
      );
      setRollingType(rollingToEdit.rollingType || 'PER_PENGAJIAN');
      const teacherCount = rollingToEdit.teachersPerSession || 1;
      setTeachersPerSession(teacherCount);

      if (rollingToEdit.queues && rollingToEdit.queues.length >= 2) {
        const mappedQueues: QueueState[] = rollingToEdit.queues.map(
          (q: any, qIdx: number) => {
            const slots: TeacherSlotState[] = Array.from(
              { length: teacherCount },
              () => ({
                teacher: null,
                substitute: null,
              })
            );

            q.items?.forEach((it: any) => {
              if (it.slotIndex < teacherCount && it.teacher) {
                slots[it.slotIndex] = {
                  teacher: {
                    id: it.teacher.id,
                    fullName: it.teacher.fullName,
                    nickname: it.teacher.nickname,
                    avatarUrl: it.teacher.avatarUrl,
                    gender: it.teacher.gender,
                    phoneNumber: it.teacher.phoneNumber,
                    organization: it.teacher.organization,
                    roles: it.teacher.roles,
                  },
                  substitute: it.substituteTeacher
                    ? {
                        id: it.substituteTeacher.id,
                        fullName: it.substituteTeacher.fullName,
                        nickname: it.substituteTeacher.nickname,
                        avatarUrl: it.substituteTeacher.avatarUrl,
                        gender: it.substituteTeacher.gender,
                        phoneNumber: it.substituteTeacher.phoneNumber,
                        organization: it.substituteTeacher.organization,
                        roles: it.substituteTeacher.roles,
                      }
                    : null,
                };
              }
            });

            return {
              stepOrder: q.stepOrder || qIdx + 1,
              title: q.title || `Antrean #${qIdx + 1}`,
              slots,
            };
          }
        );
        setQueues(mappedQueues);
      } else {
        setQueues([
          {
            stepOrder: 1,
            title: 'Antrean #1',
            slots: Array.from({ length: teacherCount }, () => ({
              teacher: null,
              substitute: null,
            })),
          },
          {
            stepOrder: 2,
            title: 'Antrean #2',
            slots: Array.from({ length: teacherCount }, () => ({
              teacher: null,
              substitute: null,
            })),
          },
        ]);
      }
    } else {
      setName('');
      setDescription('');
      setOrganizationId(
        userOrganizationId || scopedOrganizations[0]?.id || ''
      );
      setRollingType('PER_PENGAJIAN');
      setTeachersPerSession(1);
      setQueues([
        { stepOrder: 1, title: 'Antrean #1', slots: [{ teacher: null, substitute: null }] },
        { stepOrder: 2, title: 'Antrean #2', slots: [{ teacher: null, substitute: null }] },
      ]);
    }

    setErrorMessage(null);
  }, [isOpen, rollingToEdit, userOrganizationId, scopedOrganizations]);

  const handleTeachersPerSessionChange = (newCount: number) => {
    setTeachersPerSession(newCount);
    setQueues((prevQueues) =>
      prevQueues.map((q) => {
        const newSlots = [...q.slots];
        if (newCount > newSlots.length) {
          while (newSlots.length < newCount) {
            newSlots.push({ teacher: null, substitute: null });
          }
        } else if (newCount < newSlots.length) {
          newSlots.splice(newCount);
        }
        return { ...q, slots: newSlots };
      })
    );
  };

  const handleMoveQueue = (queueIdx: number, delta: -1 | 1) => {
    const targetIdx = queueIdx + delta;
    if (targetIdx < 0 || targetIdx >= queues.length) return;
    setQueues((prev) => {
      const next = [...prev];
      [next[queueIdx], next[targetIdx]] = [next[targetIdx], next[queueIdx]];
      return next.map((q, i) => ({
        ...q,
        stepOrder: i + 1,
        title: q.title.startsWith('Antrean #') ? `Antrean #${i + 1}` : q.title,
      }));
    });
  };

  const handleShuffleQueues = () => {
    setQueues((prev) =>
      shuffleFisherYates(prev).map((q, i) => ({
        ...q,
        stepOrder: i + 1,
        title: q.title.startsWith('Antrean #') ? `Antrean #${i + 1}` : q.title,
      }))
    );
  };

  const handleRemoveQueue = (queueIdx: number) => {
    if (queues.length <= 2) return;
    setQueues((prev) =>
      prev
        .filter((_, idx) => idx !== queueIdx)
        .map((q, idx) => ({
          ...q,
          stepOrder: idx + 1,
          title: q.title.startsWith('Antrean #') ? `Antrean #${idx + 1}` : q.title,
        }))
    );
  };

  const handleConfirmTeachers = (selected: SelectedTeacherInfo[]) => {
    if (!modalContext) return;
    const { queueIndex, slotIndex, isSubstitute, isBatch } = modalContext;

    setQueues((prev) =>
      prev.map((q, qI) => {
        if (qI !== queueIndex) return q;
        const newSlots = [...q.slots];

        if (isBatch) {
          for (let s = 0; s < teachersPerSession; s++) {
            if (s < selected.length) {
              newSlots[s] = {
                teacher: selected[s],
                substitute: newSlots[s]?.substitute || null,
              };
            }
          }
        } else if (slotIndex !== undefined) {
          if (isSubstitute) {
            newSlots[slotIndex] = {
              teacher: newSlots[slotIndex]?.teacher || null,
              substitute: selected[0] || null,
            };
          } else {
            newSlots[slotIndex] = {
              teacher: selected[0] || null,
              substitute: newSlots[slotIndex]?.substitute || null,
            };
          }
        }

        return { ...q, slots: newSlots };
      })
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage('Nama template pengajar wajib diisi.');
      return;
    }

    if (queues.length < 2) {
      setErrorMessage('Minimal harus memiliki 2 antrean.');
      return;
    }

    for (let qIdx = 0; qIdx < queues.length; qIdx++) {
      const q = queues[qIdx];
      for (let sIdx = 0; sIdx < teachersPerSession; sIdx++) {
        const slot = q.slots[sIdx];
        if (!slot || !slot.teacher) {
          setErrorMessage(
            `Antrean ke-${qIdx + 1} (Slot ${sIdx + 1}) belum memilih Ustadz.`
          );
          return;
        }
      }
    }

    const payload: TeacherRollingInput = {
      name: trimmedName,
      description: description.trim() || null,
      rollingType,
      teachersPerSession,
      organizationId: organizationId || null,
      queues: queues.map((q, qIdx) => ({
        stepOrder: qIdx + 1,
        title: q.title,
        items: q.slots
          .slice(0, teachersPerSession)
          .map((s, sIdx) => ({
            slotIndex: sIdx,
            teacherId: s.teacher!.id,
            substituteTeacherId: s.substitute?.id || null,
          })),
      })),
    };

    startTransition(async () => {
      const res = isEditMode
        ? await updateTeacherRolling(rollingToEdit.id, payload)
        : await createTeacherRolling(payload);

      if (res.error) {
        setErrorMessage(res.error);
      } else {
        onSuccess();
        onClose();
      }
    });
  };

  if (!isOpen || !mounted) return null;

  return createPortal(
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="teacher-rolling-modal-title"
        className="!mt-0 fixed inset-0 z-[75] bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150"
        onClick={(e) => {
          if (e.target === e.currentTarget && !isPending && !isTeacherModalOpen) {
            onClose();
          }
        }}
      >
        <div
          ref={modalRef}
          tabIndex={-1}
          className="w-full max-w-3xl bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200/90 flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden outline-none"
        >
          {/* Header */}
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
            <div>
              <h2
                id="teacher-rolling-modal-title"
                className="text-base sm:text-lg font-extrabold text-slate-900"
              >
                {isEditMode ? 'Edit Template Ustadz' : 'Buat Template Ustadz'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Susunan rotasi Ustadz yang dapat digunakan bersama oleh banyak program.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isPending}
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <form
            id="teacher-rolling-form"
            onSubmit={handleSubmit}
            className="flex-1 overflow-y-auto bg-white divide-y divide-slate-100"
          >
            <div className="px-4 sm:px-6 py-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className={ROLLING_FIELD_LABEL_CLASS}>
                    Nama Template Ustadz <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Mis. Dewan Ustadz Remaja Desa Sukamaju"
                    className={`${ROLLING_FIELD_INPUT_CLASS} font-semibold ${accent.inputFocus}`}
                  />
                </div>

                {scopedOrganizations.length > 1 && (
                  <div className="sm:col-span-2">
                    <label className={ROLLING_FIELD_LABEL_CLASS}>Unit Pemilik</label>
                    <select
                      value={organizationId}
                      onChange={(e) => setOrganizationId(e.target.value)}
                      className={`${ROLLING_FIELD_SELECT_CLASS} ${accent.inputFocus}`}
                    >
                      {scopedOrganizations.map((org) => (
                        <option key={org.id} value={org.id}>
                          {getTierLabelId(org.type)} — {org.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className={ROLLING_FIELD_LABEL_CLASS}>
                    Pola Perputaran
                  </label>
                  <select
                    value={rollingType}
                    onChange={(e) =>
                      setRollingType(e.target.value as RollingIntervalType)
                    }
                    className={`${ROLLING_FIELD_SELECT_CLASS} font-semibold ${accent.inputFocus}`}
                  >
                    <option value="PER_PENGAJIAN">Per Pengajian (Tiap Sesi)</option>
                    <option value="MINGGUAN">Mingguan (Tiap Pekan)</option>
                    <option value="BULANAN">Bulanan (Tiap Bulan)</option>
                  </select>
                </div>

                <div>
                  <label className={ROLLING_FIELD_LABEL_CLASS}>
                    Ustadz / Sesi
                  </label>
                  <StepperInput
                    value={teachersPerSession}
                    min={1}
                    max={4}
                    onChange={handleTeachersPerSessionChange}
                    suffix="Ustadz"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 flex items-start gap-2">
                <Info className={`w-4 h-4 shrink-0 mt-0.5 ${accent.iconColor}`} />
                <span>
                  {rollingType === 'PER_PENGAJIAN' &&
                    'Berganti ke antrean berikutnya pada setiap sesi pengajian.'}
                  {rollingType === 'MINGGUAN' &&
                    'Bertugas selama 1 pekan penuh sebelum berganti di pekan berikutnya.'}
                  {rollingType === 'BULANAN' &&
                    'Bertugas selama 1 bulan kalender penuh sebelum berganti di bulan baru.'}
                </span>
              </div>
            </div>

            <div className="px-4 sm:px-6 py-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Users className={`w-4 h-4 ${accent.iconColor}`} />
                    <span>Susunan Antrean ({queues.length})</span>
                  </h4>
                  <p className="text-xs text-slate-500">
                    Gunakan tombol Acak Urutan atau panah ↑/↓ untuk mengatur giliran.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleShuffleQueues}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Acak Urutan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setQueues((prev) => [
                        ...prev,
                        {
                          stepOrder: prev.length + 1,
                          title: `Antrean #${prev.length + 1}`,
                          slots: Array.from({ length: teachersPerSession }, () => ({
                            teacher: null,
                            substitute: null,
                          })),
                        },
                      ])
                    }
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${accent.softBadge}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Antrean</span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                {queues.map((q, qIdx) => (
                  <div key={qIdx} className="p-3 bg-white space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-lg border text-xs font-bold ${accent.softBadge}`}
                        >
                          #{qIdx + 1}
                        </span>
                        {teachersPerSession > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setModalContext({
                                queueIndex: qIdx,
                                isBatch: true,
                                isSubstitute: false,
                              });
                              setIsTeacherModalOpen(true);
                            }}
                            className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Pilih sekaligus</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMoveQueue(qIdx, -1)}
                          disabled={qIdx === 0}
                          className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveQueue(qIdx, 1)}
                          disabled={qIdx === queues.length - 1}
                          className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {queues.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveQueue(qIdx)}
                            className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {Array.from({ length: teachersPerSession }).map(
                        (_, sIdx) => {
                          const slot = q.slots[sIdx] || {
                            teacher: null,
                            substitute: null,
                          };
                          return (
                            <div
                              key={sIdx}
                              className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setModalContext({
                                    queueIndex: qIdx,
                                    slotIndex: sIdx,
                                    isSubstitute: false,
                                    isBatch: false,
                                  });
                                  setIsTeacherModalOpen(true);
                                }}
                                className="w-full text-left min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <span className="truncate">
                                  {slot.teacher
                                    ? getBaseDisplayName(slot.teacher)
                                    : `Pilih Ustadz #${sIdx + 1}...`}
                                </span>
                                <UserPlus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              </button>

                              {slot.teacher && (
                                <div className="flex items-center justify-between text-xs px-1">
                                  {slot.substitute ? (
                                    <>
                                      <span className="text-amber-700 font-medium flex items-center gap-1 truncate">
                                        <UserCheck className="w-3 h-3 shrink-0" />
                                        Badal: {getBaseDisplayName(slot.substitute)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setQueues((prev) =>
                                            prev.map((row, rI) =>
                                              rI === qIdx
                                                ? {
                                                    ...row,
                                                    slots: row.slots.map(
                                                      (sl, slI) =>
                                                        slI === sIdx
                                                          ? {
                                                              ...sl,
                                                              substitute: null,
                                                            }
                                                          : sl
                                                    ),
                                                  }
                                                : row
                                            )
                                          )
                                        }
                                        className="text-slate-500 hover:text-rose-600 font-semibold cursor-pointer"
                                      >
                                        Hapus
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setModalContext({
                                          queueIndex: qIdx,
                                          slotIndex: sIdx,
                                          isSubstitute: true,
                                          isBatch: false,
                                        });
                                        setIsTeacherModalOpen(true);
                                      }}
                                      className="text-slate-500 hover:text-amber-700 font-medium cursor-pointer"
                                    >
                                      + Tambah Badal
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        }
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </form>

          {errorMessage && (
            <div className="px-4 sm:px-6 py-2.5 border-t border-slate-100 bg-white">
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="border-t border-slate-200/80 bg-white px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shrink-0 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isPending}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              form="teacher-rolling-form"
              disabled={isPending}
              className={`min-h-[44px] px-5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50 ${accent.primaryButton}`}
            >
              <Save className="w-4 h-4" />
              <span>
                {isPending
                  ? 'Menyimpan...'
                  : isEditMode
                    ? 'Simpan Perubahan'
                    : 'Simpan Template'}
              </span>
            </button>
          </div>
        </div>
      </div>

      <TeacherSelectModal
        isOpen={isTeacherModalOpen}
        onClose={() => {
          setIsTeacherModalOpen(false);
          setModalContext(null);
        }}
        maxSelectCount={modalContext?.isBatch ? teachersPerSession : 1}
        title={
          modalContext?.isSubstitute
            ? 'Pilih Ustadz Badal'
            : modalContext?.isBatch
              ? `Pilih ${teachersPerSession} Ustadz`
              : 'Pilih Ustadz'
        }
        initialSelectedIds={
          modalContext && modalContext.queueIndex !== undefined
            ? modalContext.isSubstitute && modalContext.slotIndex !== undefined
              ? queues[modalContext.queueIndex]?.slots[modalContext.slotIndex]
                  ?.substitute?.id
                ? [
                    queues[modalContext.queueIndex].slots[
                      modalContext.slotIndex
                    ].substitute!.id,
                  ]
                : []
              : modalContext.slotIndex !== undefined
                ? queues[modalContext.queueIndex]?.slots[modalContext.slotIndex]
                    ?.teacher?.id
                  ? [
                      queues[modalContext.queueIndex].slots[
                        modalContext.slotIndex
                      ].teacher!.id,
                    ]
                  : []
                : []
            : []
        }
        onConfirm={handleConfirmTeachers}
      />
    </>,
    document.body
  );
}
