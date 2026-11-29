'use client';

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Layers,
  Plus,
  Info,
  AlertCircle,
  Save,
  ArrowUp,
  ArrowDown,
  Trash2,
  BookOpen,
} from 'lucide-react';
import type { RollingIntervalType } from '@prisma/client';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import StepperInput from './StepperInput';
import MaterialSelectModal, { SelectedMaterialInfo } from './MaterialSelectModal';
import {
  createMaterialRolling,
  updateMaterialRolling,
  type MaterialRollingInput,
} from '@/app/(protected)/jadwal/rolling-materi/actions';
import { useToast } from '@/components/ui/Toast';
import {
  resolveRollingUiAccent,
  ROLLING_FIELD_INPUT_CLASS,
  ROLLING_FIELD_SELECT_CLASS,
  ROLLING_FIELD_LABEL_CLASS,
  getTierLabelId,
  type RollingScopedOrganization,
} from '../rolling-shared/rollingTheme';

interface GenerationOption {
  id: string;
  name: string;
  code: string;
}

interface MaterialRollingFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  rollingToEdit?: any | null;
  generations?: GenerationOption[];
  scopedOrganizations?: RollingScopedOrganization[];
  userOrganizationId?: string | null;
  roleCodes?: string[];
  onSuccess: () => void;
}

interface QueueState {
  stepOrder: number;
  title: string;
  slots: (SelectedMaterialInfo | null)[];
}

export default function MaterialRollingFormModal({
  isOpen,
  onClose,
  rollingToEdit,
  generations = [],
  scopedOrganizations = [],
  userOrganizationId = null,
  roleCodes = [],
  onSuccess,
}: MaterialRollingFormModalProps) {
  const isEditMode = Boolean(rollingToEdit);
  const accent = useMemo(() => resolveRollingUiAccent(roleCodes), [roleCodes]);
  const modalRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [isPending, startTransition] = useTransition();
  const toast = useToast();

  const [name, setName] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [rollingType, setRollingType] =
    useState<RollingIntervalType>('PER_PENGAJIAN');
  const [itemsPerSession, setItemsPerSession] = useState<number>(1);
  const [targetGenerationId, setTargetGenerationId] = useState<string>('');
  const [queues, setQueues] = useState<QueueState[]>([
    { stepOrder: 1, title: 'Antrean #1', slots: [null] },
    { stepOrder: 2, title: 'Antrean #2', slots: [null] },
  ]);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isMaterialModalOpen, setIsMaterialModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<{
    queueIndex: number;
    slotIndex?: number;
    isBatch: boolean;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isOpen && mounted);
  useFocusTrap(
    isOpen && mounted && !isMaterialModalOpen,
    modalRef,
    isPending ? undefined : onClose
  );

  useEffect(() => {
    if (!isOpen) return;

    if (rollingToEdit) {
      setName(rollingToEdit.name || '');
      setOrganizationId(
        rollingToEdit.organizationId ||
          rollingToEdit.organization?.id ||
          userOrganizationId ||
          scopedOrganizations[0]?.id ||
          ''
      );
      setRollingType(rollingToEdit.rollingType || 'PER_PENGAJIAN');
      const itemsCount = rollingToEdit.itemsPerSession || 1;
      setItemsPerSession(itemsCount);
      setTargetGenerationId(rollingToEdit.targetGenerationId || '');

      if (rollingToEdit.queues && rollingToEdit.queues.length >= 2) {
        const mappedQueues: QueueState[] = rollingToEdit.queues.map(
          (q: any, qIdx: number) => {
            const slots: (SelectedMaterialInfo | null)[] = Array(
              itemsCount
            ).fill(null);
            q.items?.forEach((it: any) => {
              if (it.slotIndex < itemsCount && it.material) {
                slots[it.slotIndex] = {
                  id: it.material.id,
                  title: it.material.title,
                  creatorTierLevel: it.material.creatorTierLevel,
                  targetGeneration: it.material.targetGeneration,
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
          { stepOrder: 1, title: 'Antrean #1', slots: Array(itemsCount).fill(null) },
          { stepOrder: 2, title: 'Antrean #2', slots: Array(itemsCount).fill(null) },
        ]);
      }
    } else {
      setName('');
      setOrganizationId(
        userOrganizationId || scopedOrganizations[0]?.id || ''
      );
      setRollingType('PER_PENGAJIAN');
      setItemsPerSession(1);
      setTargetGenerationId('');
      setQueues([
        { stepOrder: 1, title: 'Antrean #1', slots: [null] },
        { stepOrder: 2, title: 'Antrean #2', slots: [null] },
      ]);
    }

    setErrorMessage(null);
  }, [isOpen, rollingToEdit, userOrganizationId, scopedOrganizations]);

  const handleItemsPerSessionChange = (newCount: number) => {
    setItemsPerSession(newCount);
    setQueues((prevQueues) =>
      prevQueues.map((q) => {
        const newSlots = [...q.slots];
        if (newCount > newSlots.length) {
          while (newSlots.length < newCount) newSlots.push(null);
        } else if (newCount < newSlots.length) {
          newSlots.length = newCount;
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
      return next.map((q, idx) => ({
        ...q,
        stepOrder: idx + 1,
        title: q.title.startsWith('Antrean #') ? `Antrean #${idx + 1}` : q.title,
      }));
    });
  };

  const handleRemoveQueue = (queueIdx: number) => {
    if (queues.length <= 2) {
      toast.warning('Daftar antrean minimal harus memiliki 2 antrean.');
      return;
    }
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

  const handleConfirmMaterialSelection = (
    selectedMaterials: SelectedMaterialInfo[]
  ) => {
    if (!modalMode) return;
    const { queueIndex, slotIndex, isBatch } = modalMode;

    setQueues((prev) =>
      prev.map((q, qIdx) => {
        if (qIdx !== queueIndex) return q;
        const newSlots = [...q.slots];
        if (isBatch) {
          for (let i = 0; i < itemsPerSession; i++) {
            newSlots[i] = selectedMaterials[i] || null;
          }
        } else if (slotIndex !== undefined) {
          newSlots[slotIndex] = selectedMaterials[0] || null;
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
      setErrorMessage('Nama template materi wajib diisi.');
      return;
    }

    if (queues.length < 2) {
      setErrorMessage('Minimal harus memiliki 2 antrean materi.');
      return;
    }

    for (let i = 0; i < queues.length; i++) {
      if (!queues[i].slots.some((s) => s !== null)) {
        setErrorMessage(`Antrean #${i + 1} belum memiliki materi yang dipilih.`);
        return;
      }
    }

    const payload: MaterialRollingInput = {
      name: trimmedName,
      rollingType,
      itemsPerSession,
      organizationId: organizationId || null,
      targetGenerationId: targetGenerationId || null,
      queues: queues.map((q, qIdx) => ({
        stepOrder: qIdx + 1,
        title: q.title,
        items: q.slots
          .map((s, slotIdx) =>
            s ? { slotIndex: slotIdx, materialId: s.id } : null
          )
          .filter(Boolean) as any[],
      })),
    };

    startTransition(async () => {
      const res = isEditMode
        ? await updateMaterialRolling(rollingToEdit.id, payload)
        : await createMaterialRolling(payload);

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
        aria-labelledby="material-rolling-modal-title"
        className="!mt-0 fixed inset-0 z-[75] bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150"
        onClick={(e) => {
          if (e.target === e.currentTarget && !isPending && !isMaterialModalOpen) {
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
                id="material-rolling-modal-title"
                className="text-base sm:text-lg font-extrabold text-slate-900"
              >
                {isEditMode
                  ? 'Edit Template Silabus Materi'
                  : 'Buat Template Silabus Materi'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Daftar antrean kitab/materi bergulir untuk dipasangkan pada program pengajian.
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

          <form
            id="rolling-form"
            onSubmit={handleSubmit}
            className="flex-1 overflow-y-auto bg-white divide-y divide-slate-100"
          >
            <div className="px-4 sm:px-6 py-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className={ROLLING_FIELD_LABEL_CLASS}>
                    Nama Template Silabus <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Mis. Silabus Tahsin & Tajwid Caberawit"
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
                  <label className={ROLLING_FIELD_LABEL_CLASS}>Pola Perputaran</label>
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
                    Materi / Pengajian
                  </label>
                  <StepperInput
                    value={itemsPerSession}
                    min={1}
                    max={5}
                    onChange={handleItemsPerSessionChange}
                    suffix="Materi"
                  />
                </div>

                {generations.length > 0 && (
                  <div className="sm:col-span-2">
                    <label className={ROLLING_FIELD_LABEL_CLASS}>
                      Target Jenjang Usia (Opsional)
                    </label>
                    <select
                      value={targetGenerationId}
                      onChange={(e) => setTargetGenerationId(e.target.value)}
                      className={`${ROLLING_FIELD_SELECT_CLASS} ${accent.inputFocus}`}
                    >
                      <option value="">-- Semua Jenjang Usia --</option>
                      {generations.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 flex items-start gap-2">
                <Info className={`w-4 h-4 shrink-0 mt-0.5 ${accent.iconColor}`} />
                <span>
                  {rollingType === 'PER_PENGAJIAN' &&
                    'Materi berganti ke antrean berikutnya setiap sesi pertemuan.'}
                  {rollingType === 'MINGGUAN' &&
                    'Materi berlaku selama 1 pekan penuh sebelum berganti di pekan baru.'}
                  {rollingType === 'BULANAN' &&
                    'Materi berlaku selama 1 bulan kalender penuh sebelum berganti.'}
                </span>
              </div>
            </div>

            <div className="px-4 sm:px-6 py-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Layers className={`w-4 h-4 ${accent.iconColor}`} />
                  <span>Antrean Materi ({queues.length})</span>
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    setQueues((prev) => [
                      ...prev,
                      {
                        stepOrder: prev.length + 1,
                        title: `Antrean #${prev.length + 1}`,
                        slots: Array(itemsPerSession).fill(null),
                      },
                    ])
                  }
                  className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${accent.softBadge}`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Antrean</span>
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                {queues.map((q, qIdx) => (
                  <div key={qIdx} className="p-3 bg-white space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-lg border text-xs font-bold ${accent.softBadge}`}
                      >
                        #{qIdx + 1}
                      </span>

                      <div className="flex items-center gap-1">
                        {itemsPerSession > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setModalMode({ queueIndex: qIdx, isBatch: true });
                              setIsMaterialModalOpen(true);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                          >
                            Pilih Sekaligus
                          </button>
                        )}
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
                      {Array.from({ length: itemsPerSession }).map(
                        (_, slotIdx) => {
                          const mat = q.slots[slotIdx];
                          return (
                            <button
                              key={slotIdx}
                              type="button"
                              onClick={() => {
                                setModalMode({
                                  queueIndex: qIdx,
                                  slotIndex: slotIdx,
                                  isBatch: false,
                                });
                                setIsMaterialModalOpen(true);
                              }}
                              className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 hover:bg-white border border-slate-200 text-left text-xs font-semibold text-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <span className="truncate flex items-center gap-1.5">
                                <BookOpen className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                                {mat ? (
                                  <span>{mat.title}</span>
                                ) : (
                                  <span className="text-slate-400">
                                    Pilih Materi #{slotIdx + 1}...
                                  </span>
                                )}
                              </span>
                            </button>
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
              form="rolling-form"
              disabled={isPending}
              className={`min-h-[44px] px-5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50 ${accent.primaryButton}`}
            >
              <Save className="w-4 h-4" />
              <span>{isPending ? 'Menyimpan...' : 'Simpan Template'}</span>
            </button>
          </div>
        </div>
      </div>

      <MaterialSelectModal
        isOpen={isMaterialModalOpen}
        onClose={() => setIsMaterialModalOpen(false)}
        maxSelectCount={modalMode?.isBatch ? itemsPerSession : 1}
        targetGenerationId={targetGenerationId}
        onConfirm={handleConfirmMaterialSelection}
      />
    </>,
    document.body
  );
}
