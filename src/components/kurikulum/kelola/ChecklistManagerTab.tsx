'use client';

import React, { useCallback, useEffect, useId, useMemo, useState, useTransition } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { CompletionTierLevel } from '@prisma/client';
import {
  createChecklistItem,
  deleteChecklistItem,
  getWorkspaceMaterialChecklist,
  reorderChecklistItems,
  resetChecklistItemOverride,
  updateChecklistItem,
  type WorkspaceChecklistItem,
  type WorkspaceMaterialItem,
} from '@/app/(protected)/kurikulum/actions';
import { useToast } from '@/components/ui/Toast';
import DeleteConfirmModal from '@/components/kurikulum/DeleteConfirmModal';
import { KelolaBottomSheetDialog } from './KelolaBottomSheetDialog';
import MaterialPickerSheet, { MaterialPickerTrigger } from './MaterialPickerSheet';
import KurikulumStickyActionBar from './KurikulumStickyActionBar';
import type { KurikulumAccentTokens } from '@/lib/kurikulum-rbac';

interface GenerationOption {
  id: string;
  code: string;
  name: string;
}

interface ChecklistManagerTabProps {
  generations: GenerationOption[];
  materials: WorkspaceMaterialItem[];
  selectedMaterialId: string | null;
  onSelectMaterialId: (id: string) => void;
  initialItemId?: string | null;
  initialLocalOnly?: boolean;
  userTierLevel: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  userOrganizationId: string | null;
  currentWibYear: number;
  currentWibMonth: number;
  accentTokens: KurikulumAccentTokens;
  onRefreshWorkspace: () => Promise<void>;
}

const POINT_PRESETS = [5, 10, 15, 20, 25, 50] as const;

export default function ChecklistManagerTab({
  generations,
  materials,
  selectedMaterialId,
  onSelectMaterialId,
  initialItemId = null,
  initialLocalOnly = false,
  userTierLevel,
  userOrganizationId,
  currentWibYear,
  currentWibMonth,
  accentTokens,
  onRefreshWorkspace,
}: ChecklistManagerTabProps) {
  const toast = useToast();
  const sheetFormId = useId();
  const titleInputId = useId();
  const descInputId = useId();
  const weightInputId = useId();

  const manageableMaterials = useMemo(
    () => materials.filter((m) => m.isOwner || m.canCustomizeLocal),
    [materials]
  );

  const selectedMaterial =
    (selectedMaterialId &&
      manageableMaterials.find((m) => m.id === selectedMaterialId)) ||
    manageableMaterials[0] ||
    null;

  const isOwnerOfMaterial = Boolean(selectedMaterial?.isOwner);
  const tierLabel =
    userTierLevel === 'DESA'
      ? 'Desa'
      : userTierLevel === 'KELOMPOK'
        ? 'Kelompok'
        : 'Daerah';

  const [checklistCache, setChecklistCache] = useState<
    Record<string, WorkspaceChecklistItem[]>
  >(() => {
    const seed: Record<string, WorkspaceChecklistItem[]> = {};
    for (const m of materials) {
      if (m.checklistLoaded) {
        seed[m.id] = m.checklistItems;
      }
    }
    return seed;
  });
  const [loadingChecklistId, setLoadingChecklistId] = useState<string | null>(null);

  const selectedChecklistItems = useMemo(() => {
    if (!selectedMaterial) return [];
    if (selectedMaterial.checklistLoaded) {
      return selectedMaterial.checklistItems;
    }
    return checklistCache[selectedMaterial.id] ?? selectedMaterial.checklistItems;
  }, [checklistCache, selectedMaterial]);

  const isSelectedChecklistReady = Boolean(
    selectedMaterial &&
      (selectedMaterial.checklistLoaded ||
        checklistCache[selectedMaterial.id] !== undefined)
  );

  // Bottom sheet pemilih materi & bottom sheet form sub-capaian
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isFormSheetOpen, setIsFormSheetOpen] = useState(() => Boolean(initialItemId));

  const [editingItemId, setEditingItemId] = useState<string | null>(initialItemId);
  const [itemTitle, setItemTitle] = useState('');
  const [description, setDescription] = useState('');
  const [pointsWeight, setPointsWeight] = useState('10');
  const [completionTierLevel, setCompletionTierLevel] = useState<CompletionTierLevel>(
    CompletionTierLevel.ANY_TIER
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);

  const editingItem =
    selectedChecklistItems.find((i) => i.id === editingItemId) || null;

  useEffect(() => {
    if (!selectedMaterial && manageableMaterials[0]) {
      onSelectMaterialId(manageableMaterials[0].id);
    }
  }, [selectedMaterial, manageableMaterials, onSelectMaterialId]);

  // Sinkronkan cache jika parent memuat checklist aktif saat refresh
  useEffect(() => {
    setChecklistCache((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const m of materials) {
        if (m.checklistLoaded) {
          next[m.id] = m.checklistItems;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [materials]);

  const loadChecklistForMaterial = useCallback(
    async (matId: string) => {
      setLoadingChecklistId(matId);
      try {
        const res = await getWorkspaceMaterialChecklist(matId);
        if (res.success) {
          setChecklistCache((prev) => ({
            ...prev,
            [matId]: res.data,
          }));
        } else {
          toast.error(res.error || 'Gagal memuat sub-capaian materi.');
        }
      } finally {
        setLoadingChecklistId((curr) => (curr === matId ? null : curr));
      }
    },
    [toast]
  );

  useEffect(() => {
    if (!selectedMaterial) return;
    if (
      !selectedMaterial.checklistLoaded &&
      checklistCache[selectedMaterial.id] === undefined
    ) {
      void loadChecklistForMaterial(selectedMaterial.id);
    }
  }, [selectedMaterial, checklistCache, loadChecklistForMaterial]);

  useEffect(() => {
    if (editingItem) {
      setItemTitle(editingItem.itemTitle || '');
      setDescription(editingItem.description || '');
      setPointsWeight(String(editingItem.pointsWeight || 10));
      setCompletionTierLevel(editingItem.completionTierLevel);
    } else {
      setItemTitle('');
      setDescription('');
      setPointsWeight('10');
      setCompletionTierLevel(CompletionTierLevel.ANY_TIER);
    }
    setErrorMessage(null);
  }, [editingItem, selectedMaterial?.id]);

  const openCreateSheet = () => {
    setEditingItemId(null);
    setItemTitle('');
    setDescription('');
    setPointsWeight('10');
    setCompletionTierLevel(CompletionTierLevel.ANY_TIER);
    setErrorMessage(null);
    setIsFormSheetOpen(true);
  };

  const openEditSheet = (itemId: string) => {
    setEditingItemId(itemId);
    setErrorMessage(null);
    setIsFormSheetOpen(true);
  };

  const closeFormSheet = () => {
    setIsFormSheetOpen(false);
    setEditingItemId(null);
    setErrorMessage(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMaterial) return;
    if (!itemTitle.trim()) {
      setErrorMessage('Judul sub-capaian wajib diisi.');
      return;
    }

    const formData = new FormData();
    if (editingItem) {
      formData.append('itemId', editingItem.id);
    }
    formData.append('materialId', selectedMaterial.id);
    formData.append('itemTitle', itemTitle.trim());
    formData.append('description', description.trim());
    formData.append('pointsWeight', pointsWeight);
    formData.append('completionTierLevel', completionTierLevel);
    if (!editingItem && !isOwnerOfMaterial && (initialLocalOnly || userTierLevel !== 'DAERAH')) {
      formData.append('isLocalItem', 'true');
    }

    startTransition(async () => {
      const res = editingItem
        ? await updateChecklistItem(formData)
        : await createChecklistItem(formData);

      if ('error' in res && res.error) {
        setErrorMessage(String(res.error));
        return;
      }

      toast.success(
        editingItem
          ? 'Sub-capaian berhasil diperbarui'
          : 'Sub-capaian baru berhasil ditambahkan'
      );
      await Promise.all([
        onRefreshWorkspace(),
        loadChecklistForMaterial(selectedMaterial.id),
      ]);
      closeFormSheet();
    });
  };

  const handleMoveOrder = (index: number, direction: 'UP' | 'DOWN') => {
    if (!selectedMaterial || !isOwnerOfMaterial) return;
    const items = selectedChecklistItems;
    const targetIdx = direction === 'UP' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= items.length) return;

    const reordered = [...items];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setChecklistCache((prev) => ({
      ...prev,
      [selectedMaterial.id]: reordered,
    }));

    startTransition(async () => {
      const res = await reorderChecklistItems({
        materialId: selectedMaterial.id,
        orderedItemIds: reordered.map((i) => i.id),
      });
      if (!res.success) {
        toast.error(res.error || 'Gagal memperbarui urutan sub-capaian.');
        await loadChecklistForMaterial(selectedMaterial.id);
        return;
      }
      toast.success('Urutan sub-capaian diperbarui');
      await Promise.all([
        onRefreshWorkspace(),
        loadChecklistForMaterial(selectedMaterial.id),
      ]);
    });
  };

  const handleResetOverride = (matId: string, itemId: string) => {
    startTransition(async () => {
      const res = await resetChecklistItemOverride(matId, itemId);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success('Penyesuaian lokal dikembalikan ke bawaan asli');
        await Promise.all([
          onRefreshWorkspace(),
          loadChecklistForMaterial(matId),
        ]);
        if (editingItemId === itemId) closeFormSheet();
      }
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const targetMatId = selectedMaterial?.id;
    startTransition(async () => {
      const res = await deleteChecklistItem(deleteTarget.id);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success('Sub-capaian berhasil dihapus');
        if (editingItemId === deleteTarget.id) closeFormSheet();
        setDeleteTarget(null);
        await Promise.all([
          onRefreshWorkspace(),
          targetMatId ? loadChecklistForMaterial(targetMatId) : Promise.resolve(),
        ]);
      }
    });
  };

  if (manageableMaterials.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
        <Target className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-sm font-bold text-slate-800">Belum Ada Materi Tersedia</h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Buat materi terlebih dahulu di tab <strong>Materi</strong> sebelum menyusun butir
          sub-capaiannya.
        </p>
      </div>
    );
  }

  const checklistItems = selectedChecklistItems;
  const isChecklistLoading =
    Boolean(selectedMaterial) &&
    (!isSelectedChecklistReady || loadingChecklistId === selectedMaterial?.id);
  const displayCount =
    isSelectedChecklistReady || !selectedMaterial
      ? checklistItems.length
      : selectedMaterial.checklistCount;
  const totalPoints = checklistItems.reduce((sum, item) => sum + (item.pointsWeight || 0), 0);

  const authorityOptions: ReadonlyArray<{
    value: CompletionTierLevel;
    label: string;
    helper: string;
  }> = [
    {
      value: CompletionTierLevel.ANY_TIER,
      label: 'Semua Tingkat (Ustadz)',
      helper: 'Dapat dinilai oleh Pengajar & semua pengurus.',
    },
    ...(userTierLevel === 'DAERAH' ||
    userTierLevel === 'DESA' ||
    completionTierLevel === CompletionTierLevel.DESA_AND_ABOVE
      ? [
          {
            value: CompletionTierLevel.DESA_AND_ABOVE,
            label: 'Khusus Desa ke Atas',
            helper: 'Hanya diverifikasi PJ Desa, PJ Daerah, atau Admin.',
          },
        ]
      : []),
    ...(userTierLevel === 'DAERAH' ||
    completionTierLevel === CompletionTierLevel.DAERAH_ONLY
      ? [
          {
            value: CompletionTierLevel.DAERAH_ONLY,
            label: 'Khusus Daerah',
            helper: 'Hanya diverifikasi pengurus tingkat Daerah atau Admin.',
          },
        ]
      : []),
  ];

  return (
    <>
      <div className="space-y-4">
        {/* Kartu Pemilih Materi Target (Trigger Bottom Sheet) */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 space-y-2.5">
          <MaterialPickerTrigger
            label="Materi Kurikulum Target"
            selectedMaterial={selectedMaterial}
            totalAvailableCount={manageableMaterials.length}
            currentWibYear={currentWibYear}
            showOwnershipBadge={true}
            userTierLabel={tierLabel}
            accentTokens={accentTokens}
            onOpen={() => setIsPickerOpen(true)}
          />
          <p className="text-xs text-slate-500">
            {selectedMaterial?.isOwner
              ? 'Materi milik wilayah Anda — butir capaian berlaku langsung untuk seluruh unit terkait.'
              : `Materi dari tingkat induk — penyesuaian atau tambahan disimpan khusus untuk versi ${tierLabel}.`}
          </p>
        </div>

        {/* Kartu Daftar Sub-Capaian Full-Width (1 Kolom Lega) */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Target className={`w-4 h-4 shrink-0 ${accentTokens.iconText}`} />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Daftar Sub-Capaian ({displayCount})
                </h2>
                <p className="text-xs text-slate-500">
                  {isChecklistLoading
                    ? 'Memuat daftar sub-capaian...'
                    : `Total bobot ${totalPoints} poin`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={openCreateSheet}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${accentTokens.softBtn}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Butir</span>
            </button>
          </div>

          {isChecklistLoading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className={`w-6 h-6 animate-spin ${accentTokens.iconText}`} />
              <span className="text-xs">Memuat sub-capaian materi...</span>
            </div>
          ) : !selectedMaterial || checklistItems.length === 0 ? (
            <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-2xl bg-slate-50/50 space-y-3">
              <Target className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-bold text-slate-700">
                  Belum ada sub-capaian pada materi ini
                </p>
                <p className="text-xs text-slate-500">
                  Tambahkan butir target penilaian untuk materi ini.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateSheet}
                className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${accentTokens.primaryBtn}`}
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Sub-Capaian Pertama</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {checklistItems.map((item, idx) => {
                const isEditingThis = isFormSheetOpen && editingItemId === item.id;
                const canDeleteItem =
                  isOwnerOfMaterial ||
                  (item.isNewLocal &&
                    Boolean(
                      userOrganizationId && item.organizationId === userOrganizationId
                    ));

                return (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                      isEditingThis
                        ? accentTokens.filterAccent.selectedChip
                        : 'bg-slate-50/70 border-slate-200/80 hover:border-slate-300'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start gap-2">
                        <span className="w-6 h-6 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                          {item.itemTitle}
                        </span>
                      </div>

                      {item.description && (
                        <p className="text-xs text-slate-600 pl-8 leading-relaxed">
                          {item.description}
                        </p>
                      )}

                      <div className="flex items-center gap-1.5 flex-wrap pl-8 pt-0.5">
                        <span className="text-[11px] font-bold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md">
                          +{item.pointsWeight} Poin
                        </span>
                        {item.completionTierLevel === CompletionTierLevel.DAERAH_ONLY && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                            <Lock className="w-2.5 h-2.5" />
                            <span>Khusus Daerah</span>
                          </span>
                        )}
                        {item.completionTierLevel === CompletionTierLevel.DESA_AND_ABOVE && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-800 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-md">
                            <Lock className="w-2.5 h-2.5" />
                            <span>Desa ke Atas</span>
                          </span>
                        )}
                        {(item.isOverridden || item.isNewLocal) && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>Lokal {tierLabel}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1 shrink-0">
                      {isOwnerOfMaterial && checklistItems.length > 1 && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0 || isPending}
                            onClick={() => handleMoveOrder(idx, 'UP')}
                            aria-label={`Geser ${item.itemTitle} ke atas`}
                            title="Geser ke Atas"
                            className="min-w-[36px] min-h-[36px] rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === checklistItems.length - 1 || isPending}
                            onClick={() => handleMoveOrder(idx, 'DOWN')}
                            aria-label={`Geser ${item.itemTitle} ke bawah`}
                            title="Geser ke Bawah"
                            className="min-w-[36px] min-h-[36px] rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditSheet(item.id)}
                          aria-label={`Edit ${item.itemTitle}`}
                          title={
                            isOwnerOfMaterial
                              ? 'Edit butir capaian'
                              : `Sesuaikan versi ${tierLabel}`
                          }
                          className="min-w-[38px] min-h-[38px] rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>

                        {item.isOverridden && (
                          <button
                            type="button"
                            onClick={() =>
                              handleResetOverride(selectedMaterial.id, item.id)
                            }
                            disabled={isPending}
                            aria-label={`Reset penyesuaian ${item.itemTitle}`}
                            title="Reset ke bawaan asli"
                            className="min-w-[38px] min-h-[38px] rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-amber-700 hover:bg-amber-50 flex items-center justify-center cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {canDeleteItem && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({ id: item.id, title: item.itemTitle })
                            }
                            disabled={isPending}
                            aria-label={`Hapus ${item.itemTitle}`}
                            title="Hapus sub-capaian"
                            className="min-w-[38px] min-h-[38px] rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-200 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Bottom Action Bar (menggantikan BottomNav) */}
      <KurikulumStickyActionBar
        leftSlot={
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsPickerOpen(true)}
              className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold shrink-0 cursor-pointer"
            >
              Ganti Materi
            </button>
            <span className="text-xs font-semibold text-slate-600 truncate">
              {displayCount} butir • {totalPoints} poin
            </span>
          </div>
        }
        rightSlot={
          <button
            type="button"
            onClick={openCreateSheet}
            className={`min-h-[42px] px-4 sm:px-5 py-2 rounded-xl border text-xs sm:text-sm font-bold shadow-xs transition-all active:scale-98 cursor-pointer inline-flex items-center gap-1.5 ${accentTokens.primaryBtn}`}
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Tambah Sub-Capaian</span>
          </button>
        }
      />

      {/* Bottom Sheet Form Tambah / Edit Sub-Capaian */}
      <KelolaBottomSheetDialog
        isOpen={isFormSheetOpen}
        onClose={closeFormSheet}
        title={
          editingItem
            ? isOwnerOfMaterial
              ? 'Edit Sub-Capaian'
              : `Sesuaikan Versi ${tierLabel}`
            : isOwnerOfMaterial
              ? 'Tambah Sub-Capaian'
              : `Tambah Capaian ${tierLabel}`
        }
        subtitle={selectedMaterial?.title}
        headerIcon={
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${accentTokens.softBadge}`}
          >
            <Target className="w-4 h-4" aria-hidden="true" />
          </div>
        }
        closeAriaLabel="Tutup form sub-capaian"
        footer={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={closeFormSheet}
              disabled={isPending}
              className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              form={sheetFormId}
              disabled={isPending}
              className={`flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold shadow-xs transition-all active:scale-98 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5 ${accentTokens.primaryBtn}`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {isPending
                  ? 'Menyimpan...'
                  : editingItem
                    ? 'Simpan Perubahan'
                    : 'Tambah Sub-Capaian'}
              </span>
            </button>
          </div>
        }
      >
        <form id={sheetFormId} onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
            >
              {errorMessage}
            </div>
          )}

          <div>
            <label
              htmlFor={titleInputId}
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Judul Sub-Capaian <span className="text-rose-500">*</span>
            </label>
            <input
              id={titleInputId}
              name="itemTitle"
              type="text"
              autoFocus
              required
              maxLength={150}
              value={itemTitle}
              onChange={(e) => setItemTitle(e.target.value)}
              placeholder="Contoh: Makhraj Huruf Halqiyah"
              className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50/70 border border-slate-200 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 ${accentTokens.ringFocus}`}
            />
          </div>

          <div>
            <label
              htmlFor={descInputId}
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Kriteria Kelulusan (Opsional)
            </label>
            <textarea
              id={descInputId}
              name="description"
              rows={3}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contoh: Bacaan jelas sesuai tajwid tanpa harakat salah..."
              className={`w-full px-3.5 py-2 rounded-xl bg-slate-50/70 border border-slate-200 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 leading-relaxed ${accentTokens.ringFocus}`}
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor={weightInputId}
              className="block text-xs font-bold text-slate-700"
            >
              Bobot Poin Reward
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {POINT_PRESETS.map((pts) => (
                <button
                  key={pts}
                  type="button"
                  onClick={() => setPointsWeight(String(pts))}
                  className={`min-h-[38px] px-3 py-1 rounded-xl border text-xs font-bold cursor-pointer ${
                    Number.parseInt(pointsWeight, 10) === pts
                      ? accentTokens.activeGenTab
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  +{pts}
                </button>
              ))}
              <input
                id={weightInputId}
                name="pointsWeight"
                type="number"
                min={5}
                max={100}
                step={5}
                value={pointsWeight}
                onChange={(e) => setPointsWeight(e.target.value)}
                className="w-20 min-h-[38px] px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-base sm:text-xs font-bold text-slate-900"
              />
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-bold text-slate-700">
              Otoritas Pengujian
            </span>
            <div className="space-y-1.5">
              {authorityOptions.map((opt) => {
                const isSelected = completionTierLevel === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setCompletionTierLevel(opt.value)}
                    className={`w-full min-h-[46px] p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                      isSelected
                        ? accentTokens.filterAccent.selectedChip
                        : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block text-xs font-bold text-slate-900">
                        {opt.label}
                      </span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        {opt.helper}
                      </span>
                    </div>
                    <span
                      className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                        isSelected
                          ? `${accentTokens.filterAccent.checkBadge} border-transparent`
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </KelolaBottomSheetDialog>

      {/* Bottom Sheet Pemilih Materi */}
      <MaterialPickerSheet
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        title="Pilih Materi Sub-Capaian"
        materials={manageableMaterials}
        selectedMaterialId={selectedMaterial?.id || null}
        onSelect={(id) => {
          onSelectMaterialId(id);
          setEditingItemId(null);
          setIsFormSheetOpen(false);
        }}
        generations={generations}
        currentWibYear={currentWibYear}
        currentWibMonth={currentWibMonth}
        showOwnershipBadge={true}
        userTierLabel={tierLabel}
        accentTokens={accentTokens}
      />

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        title={`Hapus Capaian "${deleteTarget?.title || ''}"?`}
        description="Sub-capaian ini akan dihapus dari daftar target materi kurikulum."
        isPending={isPending}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </>
  );
}
