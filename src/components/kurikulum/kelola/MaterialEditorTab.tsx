'use client';

import React, { useEffect, useId, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Lock,
  Plus,
  RotateCcw,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { CompletionTierLevel, TierLevel } from '@prisma/client';
import {
  createMaterial,
  updateMaterial,
  type WorkspaceMaterialItem,
} from '@/app/(protected)/kurikulum/actions';
import { useToast } from '@/components/ui/Toast';
import MaterialPickerSheet, { MaterialPickerTrigger } from './MaterialPickerSheet';
import KurikulumStickyActionBar from './KurikulumStickyActionBar';
import {
  KURIKULUM_MONTHS,
  buildYearSelectOptions,
  formatShortMonthYearLabel,
} from '@/lib/kurikulum-month-helpers';
import type { KurikulumAccentTokens } from '@/lib/kurikulum-rbac';

interface DraftChecklistItem {
  localId: string;
  itemTitle: string;
  description: string;
  pointsWeight: number;
  completionTierLevel: CompletionTierLevel;
}

interface GenerationOption {
  id: string;
  code: string;
  name: string;
}

interface MaterialEditorTabProps {
  generations: GenerationOption[];
  activeGenCode: string;
  materials: WorkspaceMaterialItem[];
  selectedMaterialId: string | null;
  onSelectMaterialId: (id: string | null) => void;
  userTierLevel: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  currentWibYear: number;
  currentWibMonth: number;
  defaultYear: number;
  defaultMonth: number;
  accentTokens: KurikulumAccentTokens;
  backToListHref: string;
  onRefreshWorkspace: () => Promise<void>;
  onJumpToChecklistTab: (materialId: string) => void;
}

const TIER_RANK: Record<string, number> = {
  DAERAH: 3,
  DESA: 2,
  KELOMPOK: 1,
};

function getMaterialMonthsForYear(
  material: WorkspaceMaterialItem | null,
  year: number
): number[] {
  if (!material) return [];
  return Array.from(
    new Set(
      (material.scheduledPeriods || [])
        .filter((p) => p.year === year)
        .map((p) => p.month)
    )
  ).sort((a, b) => a - b);
}

export default function MaterialEditorTab({
  generations,
  activeGenCode,
  materials,
  selectedMaterialId,
  onSelectMaterialId,
  userTierLevel,
  currentWibYear,
  currentWibMonth,
  defaultYear,
  defaultMonth,
  accentTokens,
  backToListHref,
  onRefreshWorkspace,
  onJumpToChecklistTab,
}: MaterialEditorTabProps) {
  const toast = useToast();
  const formId = useId();
  const titleInputId = useId();
  const descInputId = useId();
  const urlInputId = useId();

  const ownedMaterials = useMemo(
    () => materials.filter((m) => m.isOwner),
    [materials]
  );
  const materialToEdit =
    (selectedMaterialId && ownedMaterials.find((m) => m.id === selectedMaterialId)) ||
    null;
  const isEditMode = Boolean(materialToEdit);

  const currentTier =
    (materialToEdit?.creatorTierLevel as TierLevel) || TierLevel.KELOMPOK;
  const materialRank = TIER_RANK[currentTier] ?? 1;
  const userRank = userTierLevel ? (TIER_RANK[userTierLevel] ?? 0) : 0;
  const canUpgradeTier = isEditMode && userRank > materialRank;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [targetGenCode, setTargetGenCode] = useState<string>(activeGenCode);
  const [isMandatory, setIsMandatory] = useState(false);
  const [upgradeTier, setUpgradeTier] = useState<TierLevel>(currentTier);

  const [targetYear, setTargetYear] = useState<number>(defaultYear);
  const [selectedMonths, setSelectedMonths] = useState<number[]>([defaultMonth]);
  const [monthlyTargetEnabled, setMonthlyTargetEnabled] = useState<boolean>(true);

  const [draftChecklistItems, setDraftChecklistItems] = useState<DraftChecklistItem[]>([]);
  const [draftItemTitle, setDraftItemTitle] = useState('');
  const [draftItemDesc, setDraftItemDesc] = useState('');
  const [draftItemWeight, setDraftItemWeight] = useState('10');
  const [draftItemAuthority, setDraftItemAuthority] = useState<CompletionTierLevel>(
    CompletionTierLevel.ANY_TIER
  );

  // Progressive disclosure & picker bottom sheet
  const [isMonthlyExpanded, setIsMonthlyExpanded] = useState(false);
  const [isChecklistExpanded, setIsChecklistExpanded] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  const [lastSavedMaterialId, setLastSavedMaterialId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (materialToEdit) {
      const yearMonths = getMaterialMonthsForYear(materialToEdit, defaultYear);
      setTitle(materialToEdit.title || '');
      setDescription(materialToEdit.description || '');
      setFileUrl(materialToEdit.fileUrl || '');
      setTargetGenCode(materialToEdit.targetGeneration?.code || activeGenCode);
      setIsMandatory(materialToEdit.isMandatoryForTarget);
      setUpgradeTier(materialToEdit.creatorTierLevel);
      setTargetYear(defaultYear);
      setSelectedMonths(yearMonths);
      setMonthlyTargetEnabled(yearMonths.length > 0);
      setIsMonthlyExpanded(false);
      setIsChecklistExpanded(false);
    } else {
      setTitle('');
      setDescription('');
      setFileUrl('');
      setTargetGenCode(activeGenCode);
      setIsMandatory(false);
      setUpgradeTier(TierLevel.KELOMPOK);
      setTargetYear(defaultYear);
      setSelectedMonths([defaultMonth]);
      setMonthlyTargetEnabled(true);
      setIsMonthlyExpanded(false);
      setIsChecklistExpanded(false);
    }
    setDraftChecklistItems([]);
    setDraftItemTitle('');
    setDraftItemDesc('');
    setDraftItemWeight('10');
    setDraftItemAuthority(CompletionTierLevel.ANY_TIER);
    setErrorMessage(null);
  }, [materialToEdit, activeGenCode, defaultYear, defaultMonth]);

  const handleChangeTargetYear = (nextYear: number) => {
    setTargetYear(nextYear);
    if (materialToEdit) {
      const nextMonths = getMaterialMonthsForYear(materialToEdit, nextYear);
      setSelectedMonths(nextMonths);
      setMonthlyTargetEnabled(nextMonths.length > 0);
    }
  };

  const handleResetForm = () => {
    if (materialToEdit) {
      const yearMonths = getMaterialMonthsForYear(materialToEdit, targetYear);
      setTitle(materialToEdit.title || '');
      setDescription(materialToEdit.description || '');
      setFileUrl(materialToEdit.fileUrl || '');
      setTargetGenCode(materialToEdit.targetGeneration?.code || activeGenCode);
      setIsMandatory(materialToEdit.isMandatoryForTarget);
      setUpgradeTier(materialToEdit.creatorTierLevel);
      setSelectedMonths(yearMonths);
      setMonthlyTargetEnabled(yearMonths.length > 0);
    } else {
      setTitle('');
      setDescription('');
      setFileUrl('');
      setTargetGenCode(activeGenCode);
      setIsMandatory(false);
      setUpgradeTier(TierLevel.KELOMPOK);
      setTargetYear(defaultYear);
      setSelectedMonths([defaultMonth]);
      setMonthlyTargetEnabled(true);
    }
    setDraftChecklistItems([]);
    setDraftItemTitle('');
    setDraftItemDesc('');
    setErrorMessage(null);
  };

  const isDirty = useMemo(() => {
    if (draftChecklistItems.length > 0) return true;
    if (materialToEdit) {
      const baselineMonths = getMaterialMonthsForYear(materialToEdit, targetYear);
      const currentMonths = monthlyTargetEnabled ? selectedMonths : [];
      const monthsChanged =
        baselineMonths.length !== currentMonths.length ||
        baselineMonths.some((m, i) => m !== currentMonths[i]);

      return (
        title.trim() !== (materialToEdit.title || '').trim() ||
        description.trim() !== (materialToEdit.description || '').trim() ||
        fileUrl.trim() !== (materialToEdit.fileUrl || '').trim() ||
        targetGenCode !== (materialToEdit.targetGeneration?.code || activeGenCode) ||
        isMandatory !== materialToEdit.isMandatoryForTarget ||
        upgradeTier !== materialToEdit.creatorTierLevel ||
        monthsChanged
      );
    }
    return Boolean(title.trim() || description.trim() || fileUrl.trim() || isMandatory);
  }, [
    activeGenCode,
    description,
    draftChecklistItems.length,
    fileUrl,
    isMandatory,
    materialToEdit,
    monthlyTargetEnabled,
    selectedMonths,
    targetGenCode,
    targetYear,
    title,
    upgradeTier,
  ]);

  const toggleMonthSelection = (mNum: number) => {
    setMonthlyTargetEnabled(true);
    setSelectedMonths((prev) =>
      prev.includes(mNum) ? prev.filter((m) => m !== mNum) : [...prev, mNum].sort((a, b) => a - b)
    );
  };

  const handleAddDraftItem = () => {
    const trimmed = draftItemTitle.trim();
    if (!trimmed) {
      setErrorMessage('Isi judul sub-capaian terlebih dahulu.');
      return;
    }
    const parsedWeight = Number.parseInt(draftItemWeight || '10', 10);
    const clampedWeight = Number.isFinite(parsedWeight)
      ? Math.max(5, Math.min(parsedWeight, 100))
      : 10;

    setDraftChecklistItems((prev) => [
      ...prev,
      {
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        itemTitle: trimmed,
        description: draftItemDesc.trim(),
        pointsWeight: clampedWeight,
        completionTierLevel: draftItemAuthority,
      },
    ]);
    setDraftItemTitle('');
    setDraftItemDesc('');
    setDraftItemWeight('10');
    setDraftItemAuthority(CompletionTierLevel.ANY_TIER);
    setErrorMessage(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMessage('Judul materi wajib diisi.');
      return;
    }

    const formData = new FormData();
    if (materialToEdit) {
      formData.append('materialId', materialToEdit.id);
    }
    formData.append('title', title.trim());
    formData.append('description', description.trim());
    formData.append('fileUrl', fileUrl.trim());
    formData.append('targetGenerationCode', targetGenCode);
    formData.append('isMandatory', isMandatory ? 'true' : 'false');

    if (canUpgradeTier && upgradeTier && upgradeTier !== currentTier) {
      formData.append('upgradeTierLevel', upgradeTier);
    }

    const pendingItemsPayload = draftChecklistItems.map((d) => ({
      itemTitle: d.itemTitle,
      description: d.description || null,
      pointsWeight: d.pointsWeight,
      completionTierLevel: d.completionTierLevel,
    }));

    if (isEditMode) {
      if (pendingItemsPayload.length > 0) {
        formData.append('newChecklistItems', JSON.stringify(pendingItemsPayload));
      }
      const baselineYearMonths = getMaterialMonthsForYear(materialToEdit, targetYear);
      if (monthlyTargetEnabled || baselineYearMonths.length > 0) {
        formData.append(
          'monthlyTargetsSync',
          JSON.stringify({
            year: targetYear,
            selectedMonths: monthlyTargetEnabled ? selectedMonths : [],
          })
        );
      }
    } else {
      if (pendingItemsPayload.length > 0) {
        formData.append('initialChecklistItems', JSON.stringify(pendingItemsPayload));
      }
      if (monthlyTargetEnabled && selectedMonths.length > 0) {
        formData.append(
          'monthlyTargets',
          JSON.stringify(selectedMonths.map((m) => ({ year: targetYear, month: m })))
        );
      }
    }

    startTransition(async () => {
      const res = isEditMode
        ? await updateMaterial(formData)
        : await createMaterial(formData);

      if (res.error) {
        setErrorMessage(res.error);
        return;
      }

      const targetId = isEditMode
        ? materialToEdit?.id || null
        : 'materialId' in res
          ? (res.materialId as string)
          : null;

      toast.success(
        isEditMode ? 'Perubahan materi berhasil disimpan' : 'Materi baru berhasil dibuat'
      );
      await onRefreshWorkspace();
      if (targetId) {
        onSelectMaterialId(targetId);
        setLastSavedMaterialId(targetId);
      }
    });
  };

  const currentTierLabel =
    currentTier === TierLevel.DESA
      ? 'Desa'
      : currentTier === TierLevel.DAERAH
        ? 'Daerah'
        : 'Kelompok';

  const upgradeOptions: {
    tier: TierLevel;
    label: string;
    isUpgrade: boolean;
    helperText: string;
  }[] = [];

  if (canUpgradeTier) {
    upgradeOptions.push({
      tier: currentTier,
      label: `${currentTierLabel} (Saat Ini)`,
      isUpgrade: false,
      helperText: `Materi tetap berada pada tingkatan ${currentTierLabel}.`,
    });

    if (
      currentTier === TierLevel.KELOMPOK &&
      (userTierLevel === 'DESA' || userTierLevel === 'DAERAH')
    ) {
      upgradeOptions.push({
        tier: TierLevel.DESA,
        label: 'Upgrade ke Tingkat Desa',
        isUpgrade: true,
        helperText: 'Dapat diakses seluruh kelompok dalam naungan Desa ini.',
      });
    }

    if (userTierLevel === 'DAERAH' && currentTier !== TierLevel.DAERAH) {
      upgradeOptions.push({
        tier: TierLevel.DAERAH,
        label: 'Upgrade ke Tingkat Daerah',
        isUpgrade: true,
        helperText: 'Menjadi silabus baku Daerah yang dapat diakses semua wilayah.',
      });
    }
  }

  const yearOptions = buildYearSelectOptions(currentWibYear, [targetYear]);

  const monthlySummaryLabel =
    monthlyTargetEnabled && selectedMonths.length > 0
      ? `${selectedMonths.length} bulan (${targetYear})`
      : 'Umum (Belum dijadwalkan)';

  const existingChecklistCount =
    materialToEdit?.checklistCount ?? materialToEdit?.checklistItems.length ?? 0;

  const checklistSummaryLabel = isEditMode
    ? `${existingChecklistCount} butir aktif${
        draftChecklistItems.length > 0 ? ` • +${draftChecklistItems.length} draft` : ''
      }`
    : draftChecklistItems.length > 0
      ? `${draftChecklistItems.length} butir disiapkan`
      : 'Opsional • Tambah butir awal';

  return (
    <>
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {/* Bar Switcher Mode + Pemilih Materi Bottom Sheet */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/70">
              <button
                type="button"
                onClick={() => {
                  onSelectMaterialId(null);
                  setLastSavedMaterialId(null);
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  !isEditMode
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Materi Baru</span>
              </button>
              <button
                type="button"
                disabled={ownedMaterials.length === 0}
                onClick={() => {
                  if (ownedMaterials.length === 1 && ownedMaterials[0]) {
                    onSelectMaterialId(ownedMaterials[0].id);
                  } else {
                    setIsPickerOpen(true);
                  }
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 ${
                  isEditMode
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Edit Materi ({ownedMaterials.length})</span>
              </button>
            </div>

            {!isEditMode && ownedMaterials.length > 0 && (
              <span className="text-xs text-slate-500">
                Ketuk <strong>Edit Materi</strong> untuk mencari & menyunting silabus yang ada.
              </span>
            )}
          </div>

          {isEditMode && (
            <MaterialPickerTrigger
              label="Materi yang Sedang Disunting"
              selectedMaterial={materialToEdit}
              totalAvailableCount={ownedMaterials.length}
              currentWibYear={currentWibYear}
              accentTokens={accentTokens}
              onOpen={() => setIsPickerOpen(true)}
            />
          )}
        </div>

        {lastSavedMaterialId && (
          <div
            role="status"
            className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2.5 animate-fade-in ${accentTokens.softBadge}`}
          >
            <div className="flex items-center gap-2 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Materi tersimpan. Anda dapat langsung mengatur sub-capaiannya.</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onJumpToChecklistTab(lastSavedMaterialId)}
                className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${accentTokens.primaryBtn}`}
              >
                <span>Kelola Sub-Capaian</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <Link
                href={backToListHref}
                className="min-h-[36px] inline-flex items-center px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
              >
                Lihat Daftar
              </Link>
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
          >
            {errorMessage}
          </div>
        )}

        {/* Kartu 1 (Fokus Inti): Informasi Materi */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <BookOpen className={`w-4 h-4 ${accentTokens.iconText}`} />
              <h2 className="text-sm font-bold text-slate-900">Informasi Materi</h2>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
              {title.length}/150 karakter
            </span>
          </div>

          <div>
            <label
              htmlFor={titleInputId}
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Judul Materi <span className="text-rose-500">*</span>
            </label>
            <input
              id={titleInputId}
              name="title"
              type="text"
              required
              maxLength={150}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Tahsin Makhorijul Huruf & Tajwid Dasar"
              className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50/70 border border-slate-200 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition-colors ${accentTokens.ringFocus}`}
            />
          </div>

          <div>
            <span className="block text-xs font-bold text-slate-700 mb-1.5">
              Jenjang Generasi <span className="text-rose-500">*</span>
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {generations.map((gen) => {
                const isPicked = gen.code === targetGenCode;
                return (
                  <button
                    key={gen.id}
                    type="button"
                    onClick={() => setTargetGenCode(gen.code)}
                    aria-pressed={isPicked}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer truncate ${
                      isPicked
                        ? accentTokens.activeGenTab
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {gen.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor={descInputId}
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Deskripsi Silabus (Opsional)
            </label>
            <textarea
              id={descInputId}
              name="description"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan ringkasan materi, target hafalan, atau panduan pengajaran..."
              className={`w-full px-3.5 py-2.5 rounded-xl bg-slate-50/70 border border-slate-200 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition-colors leading-relaxed ${accentTokens.ringFocus}`}
            />
          </div>

          <div>
            <label
              htmlFor={urlInputId}
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Tautan E-Kitab / Modul PDF (Opsional)
            </label>
            <input
              id={urlInputId}
              name="fileUrl"
              type="url"
              maxLength={500}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={fileUrl}
              onChange={(e) => setFileUrl(e.target.value)}
              placeholder="https://drive.google.com/..."
              className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50/70 border border-slate-200 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition-colors ${accentTokens.ringFocus}`}
            />
          </div>

          <label className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3 cursor-pointer select-none">
            <div className="space-y-0.5">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                <span>Materi Wajib Kelulusan Jenjang</span>
              </span>
              <span className="text-xs text-slate-500 block">
                Wajib tuntas sebelum naik ke jenjang berikutnya.
              </span>
            </div>
            <input
              type="checkbox"
              name="isMandatory"
              checked={isMandatory}
              onChange={(e) => setIsMandatory(e.target.checked)}
              className="w-5 h-5 accent-teal-600 rounded cursor-pointer shrink-0"
            />
          </label>

          {canUpgradeTier && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
              <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                Promosi Tingkatan Materi
              </span>
              <div className="flex flex-wrap gap-1.5">
                {upgradeOptions.map((opt) => {
                  const isSelected = upgradeTier === opt.tier;
                  return (
                    <button
                      key={opt.tier}
                      type="button"
                      onClick={() => setUpgradeTier(opt.tier)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                        isSelected
                          ? opt.isUpgrade
                            ? accentTokens.primaryBtn
                            : 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.isUpgrade && <TrendingUp className="w-3.5 h-3.5 shrink-0" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-600">
                {upgradeOptions.find((o) => o.tier === upgradeTier)?.helperText || ''}
              </p>
            </div>
          )}
        </div>

        {/* Kartu 2 (Accordion): Target Bulanan */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <button
            type="button"
            aria-expanded={isMonthlyExpanded}
            onClick={() => setIsMonthlyExpanded((prev) => !prev)}
            className="w-full min-h-[54px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CalendarDays className={`w-4 h-4 shrink-0 ${accentTokens.iconText}`} />
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900">Target Bulanan</h2>
                <p className="text-xs text-slate-500 truncate">{monthlySummaryLabel}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                  monthlyTargetEnabled && selectedMonths.length > 0
                    ? accentTokens.softBadge
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {monthlyTargetEnabled && selectedMonths.length > 0 ? 'Terjadwal' : 'Umum'}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                  isMonthlyExpanded ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          {isMonthlyExpanded && (
            <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-slate-100 space-y-3 animate-fade-in">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-600">
                  Masukkan materi ke target bulanan unit Anda
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={monthlyTargetEnabled}
                  onClick={() => setMonthlyTargetEnabled((p) => !p)}
                  className={`min-h-[34px] px-3 py-1 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                    monthlyTargetEnabled
                      ? accentTokens.primaryBtn
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {monthlyTargetEnabled ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>

              {monthlyTargetEnabled ? (
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {yearOptions.map((y) => (
                        <button
                          key={y}
                          type="button"
                          onClick={() => handleChangeTargetYear(y)}
                          aria-pressed={targetYear === y}
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                            targetYear === y
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}
                        >
                          {y}
                        </button>
                      ))}
                    </div>
                    <span className="text-xs font-semibold text-slate-500">
                      {selectedMonths.length} bulan dipilih
                    </span>
                  </div>

                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                    {KURIKULUM_MONTHS.map((m) => {
                      const isPicked = selectedMonths.includes(m.num);
                      const isCurrent =
                        m.num === currentWibMonth && targetYear === currentWibYear;
                      return (
                        <button
                          key={m.num}
                          type="button"
                          onClick={() => toggleMonthSelection(m.num)}
                          aria-pressed={isPicked}
                          className={`min-h-[38px] px-2 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                            isPicked
                              ? accentTokens.primaryBtn
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <span>{m.short}</span>
                          {isCurrent && !isPicked && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-slate-500">
                    Bulan berjalan:{' '}
                    <strong className="text-slate-700">
                      {formatShortMonthYearLabel(currentWibMonth, currentWibYear)}
                    </strong>
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Nonaktif — materi tersimpan sebagai kategori <strong>Umum</strong> (tidak
                  terikat bulan tertentu).
                </p>
              )}
            </div>
          )}
        </div>

        {/* Kartu 3 (Accordion): Sub-Capaian Awal / Tambah Cepat */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={isChecklistExpanded}
              onClick={() => setIsChecklistExpanded((prev) => !prev)}
              className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Target className={`w-4 h-4 shrink-0 ${accentTokens.iconText}`} />
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900">
                    {isEditMode ? 'Tambah Sub-Capaian Cepat' : 'Sub-Capaian Awal'}
                  </h2>
                  <p className="text-xs text-slate-500 truncate">{checklistSummaryLabel}</p>
                </div>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0 ${
                  isChecklistExpanded ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isEditMode && materialToEdit && (
              <button
                type="button"
                onClick={() => onJumpToChecklistTab(materialToEdit.id)}
                className="min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-blue-700 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                Buka Tab →
              </button>
            )}
          </div>

          {isChecklistExpanded && (
            <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-slate-100 space-y-3 animate-fade-in">
              {draftChecklistItems.length > 0 && (
                <div className="space-y-1.5">
                  {draftChecklistItems.map((item, idx) => (
                    <div
                      key={item.localId}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {idx + 1}. {item.itemTitle}
                        </p>
                        <p className="text-[11px] text-slate-500">+{item.pointsWeight} Poin</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftChecklistItems((prev) =>
                            prev.filter((d) => d.localId !== item.localId)
                          )
                        }
                        aria-label={`Hapus draft ${item.itemTitle}`}
                        className="min-w-[36px] min-h-[36px] rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2.5 p-3 rounded-xl bg-slate-50/80 border border-slate-200/80">
                <input
                  type="text"
                  maxLength={150}
                  value={draftItemTitle}
                  onChange={(e) => setDraftItemTitle(e.target.value)}
                  placeholder="Judul sub-capaian (contoh: Hafal Ayat 1–10)"
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-base sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    maxLength={500}
                    value={draftItemDesc}
                    onChange={(e) => setDraftItemDesc(e.target.value)}
                    placeholder="Kriteria (opsional)"
                    className="col-span-2 min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-base sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  <input
                    type="number"
                    min={5}
                    max={100}
                    step={5}
                    value={draftItemWeight}
                    onChange={(e) => setDraftItemWeight(e.target.value)}
                    aria-label="Bobot poin"
                    className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-base sm:text-xs font-bold text-slate-900"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDraftItemAuthority(CompletionTierLevel.ANY_TIER)}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                        draftItemAuthority === CompletionTierLevel.ANY_TIER
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      Ustadz
                    </button>
                    {(userTierLevel === 'DAERAH' || userTierLevel === 'DESA') && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftItemAuthority(CompletionTierLevel.DESA_AND_ABOVE)
                        }
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          draftItemAuthority === CompletionTierLevel.DESA_AND_ABOVE
                            ? 'bg-purple-600 text-white border-purple-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        Desa+
                      </button>
                    )}
                    {userTierLevel === 'DAERAH' && (
                      <button
                        type="button"
                        onClick={() => setDraftItemAuthority(CompletionTierLevel.DAERAH_ONLY)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          draftItemAuthority === CompletionTierLevel.DAERAH_ONLY
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        Daerah
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddDraftItem}
                    className={`min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${accentTokens.softBtn}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Butir</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </form>

      {/* Sticky Bottom Action Bar (menggantikan BottomNav) */}
      <KurikulumStickyActionBar
        leftSlot={
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href={backToListHref}
              className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
              title="Kembali ke Daftar Kurikulum"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Kembali</span>
            </Link>

            {isDirty ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold text-amber-800 truncate">
                  Belum disimpan
                </span>
                {isEditMode && (
                  <button
                    type="button"
                    onClick={handleResetForm}
                    aria-label="Reset perubahan formulir"
                    title="Reset perubahan"
                    className="min-w-[32px] min-h-[32px] rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <span className="text-xs text-slate-500 truncate">
                {isEditMode ? 'Siap diperbarui' : 'Formulir materi baru'}
              </span>
            )}
          </div>
        }
        rightSlot={
          <button
            type="submit"
            form={formId}
            disabled={isPending}
            className={`min-h-[42px] px-4 sm:px-5 py-2 rounded-xl border text-xs sm:text-sm font-bold shadow-xs transition-all active:scale-98 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5 ${accentTokens.primaryBtn}`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {isPending
                ? 'Menyimpan...'
                : isEditMode
                  ? upgradeTier !== currentTier
                    ? 'Simpan & Upgrade'
                    : 'Simpan Perubahan'
                  : 'Buat Materi Baru'}
            </span>
          </button>
        }
      />

      {/* Bottom Sheet Pemilih Materi untuk Mode Edit */}
      <MaterialPickerSheet
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        title="Pilih Materi untuk Diedit"
        materials={ownedMaterials}
        selectedMaterialId={materialToEdit?.id || null}
        onSelect={(matId) => {
          onSelectMaterialId(matId);
          setLastSavedMaterialId(null);
        }}
        generations={generations}
        currentWibYear={currentWibYear}
        currentWibMonth={currentWibMonth}
        accentTokens={accentTokens}
      />
    </>
  );
}
