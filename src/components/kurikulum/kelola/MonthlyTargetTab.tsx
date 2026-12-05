'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarCheck,
  Check,
  Copy,
  Loader2,
  Lock,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  addMaterialsToMonthlyTarget,
  getAvailableMaterialsForMonthSelection,
  getMonthlyCurriculumTargets,
  removeMaterialFromMonthlyTarget,
  setMonthlyCurriculumTargets,
  type MonthlyTargetWithMaterial,
} from '@/app/(protected)/kurikulum/actions';
import { useToast } from '@/components/ui/Toast';
import DeleteConfirmModal from '@/components/kurikulum/DeleteConfirmModal';
import { KelolaBottomSheetDialog } from './KelolaBottomSheetDialog';
import KurikulumStickyActionBar from './KurikulumStickyActionBar';
import {
  KURIKULUM_MONTHS,
  buildYearSelectOptions,
} from '@/lib/kurikulum-month-helpers';
import type { KurikulumAccentTokens } from '@/lib/kurikulum-rbac';

interface GenerationItem {
  id: string;
  code: string;
  name: string;
}

interface AvailablePickerMaterial {
  id: string;
  title: string;
  description: string | null;
  isMandatoryForTarget: boolean;
  checklistCount: number;
  creatorTierLevel: string;
  scheduledMonths: number[];
}

interface MonthlyTargetTabProps {
  generations: GenerationItem[];
  activeGenCode: string;
  onChangeGenCode: (code: string) => void;
  userTierLevel: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  userOrganizationId: string | null;
  initialYear: number;
  initialMonth: number;
  currentWibYear: number;
  currentWibMonth: number;
  accentTokens: KurikulumAccentTokens;
  onRefreshWorkspace: () => Promise<void>;
}

export default function MonthlyTargetTab({
  generations,
  activeGenCode,
  onChangeGenCode,
  userTierLevel,
  userOrganizationId,
  initialYear,
  initialMonth,
  currentWibYear,
  currentWibMonth,
  accentTokens,
  onRefreshWorkspace,
}: MonthlyTargetTabProps) {
  const toast = useToast();
  const monthStripRef = useRef<HTMLDivElement>(null);

  const selectedGen =
    generations.find((g) => g.code === activeGenCode) || generations[0];
  const selectedGenId = selectedGen?.id || '';

  const [selectedYear, setSelectedYear] = useState<number>(initialYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialMonth);
  const [inheritedTargets, setInheritedTargets] = useState<MonthlyTargetWithMaterial[]>(
    []
  );
  const [ownTargets, setOwnTargets] = useState<MonthlyTargetWithMaterial[]>([]);
  const [monthCounts, setMonthCounts] = useState<Record<number, number>>({});
  const [effectiveWriteOrgId, setEffectiveWriteOrgId] = useState<string | null>(
    userTierLevel === 'DAERAH' ? null : userOrganizationId
  );
  const [isLoading, setIsLoading] = useState(false);

  // Batch Syllabus Picker Bottom Sheet
  const [isPickerSheetOpen, setIsPickerSheetOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerCategory, setPickerCategory] = useState<'ALL' | 'UNSCHEDULED'>('ALL');
  const [availableMaterials, setAvailableMaterials] = useState<
    AvailablePickerMaterial[]
  >([]);
  const [pickedMaterialIds, setPickedMaterialIds] = useState<string[]>([]);
  const [isLoadingPicker, setIsLoadingPicker] = useState(false);
  const [isPending, startTransition] = useTransition();

  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);

  const fetchTargets = useCallback(async () => {
    if (!selectedGenId) return;
    setIsLoading(true);
    try {
      const res = await getMonthlyCurriculumTargets({
        generationId: selectedGenId,
        year: selectedYear,
        month: selectedMonth,
        organizationId: userOrganizationId,
      });

      if (res.success) {
        setInheritedTargets(res.inheritedTargets);
        setOwnTargets(res.ownTargets);
        setMonthCounts(res.monthCounts || {});
        setEffectiveWriteOrgId(res.effectiveWriteOrgId);
      } else {
        toast.error(res.error || 'Gagal memuat target bulanan.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Gagal memuat target bulanan.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedGenId, selectedMonth, selectedYear, toast, userOrganizationId]);

  useEffect(() => {
    if (selectedGenId) {
      void fetchTargets();
    }
  }, [fetchTargets, selectedGenId]);

  // Auto-center bulan aktif pada strip horizontal
  useEffect(() => {
    const container = monthStripRef.current;
    if (!container) return;
    const activeBtn = container.querySelector<HTMLButtonElement>(
      `[data-month-num="${selectedMonth}"]`
    );
    if (!activeBtn) return;

    const targetLeft =
      activeBtn.offsetLeft -
      container.clientWidth / 2 +
      activeBtn.clientWidth / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth',
    });
  }, [selectedMonth]);

  // Ambil daftar silabus tersedia saat sheet terbuka
  useEffect(() => {
    if (!isPickerSheetOpen || !selectedGenId) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setIsLoadingPicker(true);
      try {
        const res = await getAvailableMaterialsForMonthSelection({
          generationId: selectedGenId,
          search: pickerSearch,
          organizationId: userOrganizationId,
          year: selectedYear,
        });
        if (!cancelled && res.success) {
          const existingIds = new Set([
            ...inheritedTargets.map((tItem) => tItem.materialId),
            ...ownTargets.map((tItem) => tItem.materialId),
          ]);
          setAvailableMaterials(res.data.filter((m) => !existingIds.has(m.id)));
        }
      } finally {
        if (!cancelled) setIsLoadingPicker(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [
    isPickerSheetOpen,
    selectedGenId,
    pickerSearch,
    selectedYear,
    inheritedTargets,
    ownTargets,
    userOrganizationId,
  ]);

  const displayedAvailableMaterials = useMemo(() => {
    if (pickerCategory === 'UNSCHEDULED') {
      return availableMaterials.filter((m) => m.scheduledMonths.length === 0);
    }
    return availableMaterials;
  }, [availableMaterials, pickerCategory]);

  const openPickerSheet = () => {
    setPickedMaterialIds([]);
    setPickerSearch('');
    setIsPickerSheetOpen(true);
  };

  const togglePickerMaterial = (matId: string) => {
    setPickedMaterialIds((prev) =>
      prev.includes(matId) ? prev.filter((id) => id !== matId) : [...prev, matId]
    );
  };

  const handleBatchAdd = () => {
    if (!selectedGenId || pickedMaterialIds.length === 0) return;
    startTransition(async () => {
      const res = await addMaterialsToMonthlyTarget({
        generationId: selectedGenId,
        year: selectedYear,
        month: selectedMonth,
        materialIds: pickedMaterialIds,
        organizationId: effectiveWriteOrgId,
      });

      if (res.success) {
        toast.success(
          `${pickedMaterialIds.length} materi ditambahkan ke target bulan ini`
        );
        setPickedMaterialIds([]);
        setIsPickerSheetOpen(false);
        await fetchTargets();
        await onRefreshWorkspace();
      } else {
        toast.error(res.error || 'Gagal menambahkan target bulanan.');
      }
    });
  };

  const prevPeriod =
    selectedMonth === 1
      ? { month: 12, year: selectedYear - 1 }
      : { month: selectedMonth - 1, year: selectedYear };
  const prevMonthShort =
    KURIKULUM_MONTHS.find((m) => m.num === prevPeriod.month)?.short || '';
  const prevMonthName =
    KURIKULUM_MONTHS.find((m) => m.num === prevPeriod.month)?.name || '';

  const handleCopyFromPreviousMonth = () => {
    if (!selectedGenId) return;
    startTransition(async () => {
      const prevRes = await getMonthlyCurriculumTargets({
        generationId: selectedGenId,
        year: prevPeriod.year,
        month: prevPeriod.month,
        organizationId: userOrganizationId,
      });

      if (!prevRes.success) {
        toast.error(prevRes.error || `Gagal membaca target ${prevMonthName} ${prevPeriod.year}.`);
        return;
      }

      const existingIds = new Set([
        ...inheritedTargets.map((t) => t.materialId),
        ...ownTargets.map((t) => t.materialId),
      ]);

      const candidateMaterialIds = prevRes.ownTargets
        .map((t) => t.materialId)
        .filter((id) => !existingIds.has(id));

      if (candidateMaterialIds.length === 0) {
        toast.info(
          `Tidak ada target unit tambahan dari ${prevMonthName} ${prevPeriod.year} untuk disalin.`
        );
        return;
      }

      const addRes = await addMaterialsToMonthlyTarget({
        generationId: selectedGenId,
        year: selectedYear,
        month: selectedMonth,
        materialIds: candidateMaterialIds,
        organizationId: effectiveWriteOrgId,
      });

      if (addRes.success) {
        toast.success(
          `${candidateMaterialIds.length} materi disalin dari ${prevMonthName} ${prevPeriod.year}`
        );
        await fetchTargets();
        await onRefreshWorkspace();
      } else {
        toast.error(addRes.error || 'Gagal menyalin target dari bulan sebelumnya.');
      }
    });
  };

  const handleMoveOrder = (index: number, direction: 'UP' | 'DOWN') => {
    const newIndex = direction === 'UP' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= ownTargets.length) return;

    const nextOwn = [...ownTargets];
    const temp = nextOwn[index];
    nextOwn[index] = nextOwn[newIndex];
    nextOwn[newIndex] = temp;
    setOwnTargets(nextOwn);

    startTransition(async () => {
      const res = await setMonthlyCurriculumTargets({
        generationId: selectedGenId,
        year: selectedYear,
        month: selectedMonth,
        materialIds: nextOwn.map((t) => t.materialId),
        organizationId: effectiveWriteOrgId,
      });
      if (!res.success) {
        toast.error(res.error || 'Gagal memperbarui urutan target.');
        void fetchTargets();
      }
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    startTransition(async () => {
      const res = await removeMaterialFromMonthlyTarget(deleteTarget.id);
      if (res.success) {
        toast.success('Materi dihapus dari target bulan ini');
        setDeleteTarget(null);
        await fetchTargets();
        await onRefreshWorkspace();
      } else {
        toast.error(res.error || 'Gagal menghapus target bulanan.');
      }
    });
  };

  const yearOptions = buildYearSelectOptions(currentWibYear, [selectedYear]);
  const selectedMonthInfo = KURIKULUM_MONTHS.find((m) => m.num === selectedMonth);
  const selectedMonthName = selectedMonthInfo?.name || '';
  const selectedMonthShort = selectedMonthInfo?.short || '';
  const totalCount = inheritedTargets.length + ownTargets.length;

  return (
    <>
      <div className="space-y-4">
        {/* Bar Kontrol Ringkas: Jenjang + Tahun + Strip Horizontal 12 Bulan */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            {/* Pilihan Jenjang */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {generations.map((g) => {
                const isSelected = g.code === activeGenCode;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onChangeGenCode(g.code)}
                    aria-pressed={isSelected}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer shrink-0 ${
                      isSelected
                        ? accentTokens.activeGenTab
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {g.name}
                  </button>
                );
              })}
            </div>

            {/* Pilihan Tahun Dinamis */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/70 self-start sm:self-auto shrink-0">
              {yearOptions.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(yr)}
                  aria-pressed={selectedYear === yr}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    selectedYear === yr
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>

          {/* Strip Horizontal 12 Bulan dengan Auto-Center & Jumlah Materi per Bulan */}
          <div
            ref={monthStripRef}
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2.5 border-t border-slate-100 scroll-smooth"
          >
            {KURIKULUM_MONTHS.map((m) => {
              const isActive = m.num === selectedMonth;
              const isWibNow =
                m.num === currentWibMonth && selectedYear === currentWibYear;
              const monthCount = monthCounts[m.num] ?? 0;

              return (
                <button
                  key={m.num}
                  data-month-num={m.num}
                  type="button"
                  onClick={() => setSelectedMonth(m.num)}
                  aria-pressed={isActive}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 ${
                    isActive
                      ? accentTokens.primaryBtn
                      : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-slate-100'
                  }`}
                >
                  <span>{m.short}</span>
                  {monthCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold leading-none tabular-nums ${
                        isActive
                          ? 'bg-white/95 text-slate-900'
                          : accentTokens.softBadge
                      }`}
                    >
                      {monthCount}
                    </span>
                  )}
                  {isWibNow && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isActive ? 'bg-white' : 'bg-emerald-500'
                      }`}
                      title="Bulan berjalan"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Kartu Tunggal Full-Width: Daftar Target Terjadwal */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <CalendarCheck className={`w-4 h-4 ${accentTokens.iconText}`} />
                <span>
                  Target {selectedMonthName} {selectedYear}
                </span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Jenjang <strong className="text-slate-700">{selectedGen?.name}</strong> •{' '}
                {totalCount} materi terjadwal
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isPending}
                onClick={handleCopyFromPreviousMonth}
                title={`Salin target dari ${prevMonthName} ${prevPeriod.year}`}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Salin {prevMonthShort}</span>
              </button>

              <button
                type="button"
                onClick={openPickerSheet}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${accentTokens.softBtn}`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Pilih Materi</span>
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className={`w-6 h-6 animate-spin ${accentTokens.iconText}`} />
              <span className="text-xs">Memuat target bulanan...</span>
            </div>
          ) : totalCount === 0 ? (
            <div className="py-10 px-4 rounded-2xl border border-dashed border-slate-200 text-center bg-slate-50/50 space-y-3">
              <BookOpen className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-bold text-slate-700">
                  Belum ada target di {selectedMonthName} {selectedYear}
                </p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Tambahkan satu atau beberapa materi dari silabus, atau salin dari jadwal bulan
                  sebelumnya.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleCopyFromPreviousMonth}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin {prevMonthShort} {prevPeriod.year}</span>
                </button>
                <button
                  type="button"
                  onClick={openPickerSheet}
                  className={`min-h-[40px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${accentTokens.primaryBtn}`}
                >
                  <Plus className="w-4 h-4" />
                  <span>Pilih Materi dari Silabus</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {inheritedTargets.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 uppercase tracking-wider">
                    <Lock className="w-3.5 h-3.5 text-amber-600" />
                    <span>Target Bawaan Wilayah Atas ({inheritedTargets.length})</span>
                  </div>
                  <div className="space-y-2">
                    {inheritedTargets.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/90 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span className="w-6 h-6 rounded-lg bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                              {item.material.title}
                            </h3>
                            <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                                <Lock className="w-2.5 h-2.5" />
                                <span>
                                  {item.tierLevel === 'DAERAH'
                                    ? 'Baku Daerah'
                                    : `Baku ${item.organization?.name || 'Desa'}`}
                                </span>
                              </span>
                              <span className="text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                                {item.material.checklistItems.length} Capaian
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {inheritedTargets.length > 0 && (
                  <div className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Target Unit Anda ({ownTargets.length})
                  </div>
                )}

                {ownTargets.length === 0 ? (
                  <p className="p-3.5 rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 text-center bg-slate-50/40">
                    Belum ada target khusus unit Anda untuk bulan ini.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {ownTargets.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xs flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span
                            className={`w-6 h-6 rounded-lg font-black text-xs flex items-center justify-center shrink-0 border mt-0.5 ${accentTokens.softBadge}`}
                          >
                            #{idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <h3 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                              {item.material.title}
                            </h3>
                            <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                              <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                                {item.material.checklistItems.length} Capaian
                              </span>
                              <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                {item.material.creatorTierLevel}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0 || isPending}
                            onClick={() => handleMoveOrder(idx, 'UP')}
                            aria-label={`Geser ${item.material.title} ke atas`}
                            className="min-w-[38px] min-h-[38px] rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors disabled:opacity-30 cursor-pointer"
                            title="Geser ke Atas"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === ownTargets.length - 1 || isPending}
                            onClick={() => handleMoveOrder(idx, 'DOWN')}
                            aria-label={`Geser ${item.material.title} ke bawah`}
                            className="min-w-[38px] min-h-[38px] rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors disabled:opacity-30 cursor-pointer"
                            title="Geser ke Bawah"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() =>
                              setDeleteTarget({
                                id: item.id,
                                title: item.material.title,
                              })
                            }
                            aria-label={`Hapus ${item.material.title} dari target bulan`}
                            className="min-w-[38px] min-h-[38px] rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition-colors cursor-pointer"
                            title="Hapus dari Bulan Ini"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sticky Bottom Action Bar (menggantikan BottomNav) */}
      <KurikulumStickyActionBar
        leftSlot={
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-slate-800 truncate">
              {selectedMonthShort} {selectedYear} • {totalCount} target
            </span>
          </div>
        }
        rightSlot={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isPending}
              onClick={handleCopyFromPreviousMonth}
              title={`Salin target dari ${prevMonthName} ${prevPeriod.year}`}
              className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Salin {prevMonthShort}</span>
            </button>
            <button
              type="button"
              onClick={openPickerSheet}
              className={`min-h-[42px] px-4 sm:px-5 py-2 rounded-xl border text-xs sm:text-sm font-bold shadow-xs transition-all active:scale-98 cursor-pointer inline-flex items-center gap-1.5 ${accentTokens.primaryBtn}`}
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Tambah Materi</span>
            </button>
          </div>
        }
      />

      {/* Bottom Sheet Pilih Silabus Batch untuk Target Bulan Ini */}
      <KelolaBottomSheetDialog
        isOpen={isPickerSheetOpen}
        onClose={() => setIsPickerSheetOpen(false)}
        title={`Tambah ke ${selectedMonthName} ${selectedYear}`}
        subtitle={`Jenjang ${selectedGen?.name || ''} • Pilih satu atau beberapa materi`}
        headerIcon={
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${accentTokens.softBadge}`}
          >
            <CalendarCheck className="w-4 h-4" aria-hidden="true" />
          </div>
        }
        headerExtra={
          <div className="space-y-2">
            <search className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                autoFocus
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Cari materi silabus..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className={`w-full min-h-[42px] pl-9 ${
                  pickerSearch ? 'pr-9' : 'pr-3'
                } py-2 rounded-xl bg-slate-50 border border-slate-200/90 text-base sm:text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 ${accentTokens.ringFocus}`}
              />
              {pickerSearch && (
                <button
                  type="button"
                  onClick={() => setPickerSearch('')}
                  aria-label="Hapus pencarian materi"
                  className="min-w-[38px] min-h-[38px] absolute right-0.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </search>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={pickerCategory === 'ALL'}
                onClick={() => setPickerCategory('ALL')}
                className={`min-h-[34px] px-3 py-1 rounded-xl border text-xs font-bold cursor-pointer ${
                  pickerCategory === 'ALL'
                    ? accentTokens.filterAccent.selectedChip
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                Semua ({availableMaterials.length})
              </button>
              <button
                type="button"
                aria-pressed={pickerCategory === 'UNSCHEDULED'}
                onClick={() => setPickerCategory('UNSCHEDULED')}
                className={`min-h-[34px] px-3 py-1 rounded-xl border text-xs font-bold cursor-pointer ${
                  pickerCategory === 'UNSCHEDULED'
                    ? accentTokens.filterAccent.selectedChip
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                Belum Terjadwal ({selectedYear})
              </button>
            </div>
          </div>
        }
        footer={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsPickerSheetOpen(false)}
              disabled={isPending}
              className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={pickedMaterialIds.length === 0 || isPending}
              onClick={handleBatchAdd}
              className={`flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold shadow-xs transition-all disabled:opacity-45 cursor-pointer flex items-center justify-center gap-1.5 ${accentTokens.primaryBtn}`}
            >
              {isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4 stroke-[2.5]" />
              )}
              <span>
                {pickedMaterialIds.length > 0
                  ? `Tambahkan (${pickedMaterialIds.length}) Materi`
                  : 'Pilih Materi dari Daftar'}
              </span>
            </button>
          </div>
        }
      >
        {isLoadingPicker ? (
          <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 className={`w-5 h-5 animate-spin ${accentTokens.iconText}`} />
            <span className="text-xs">Memuat silabus...</span>
          </div>
        ) : displayedAvailableMaterials.length === 0 ? (
          <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-500">
            Semua materi jenjang ini sudah ditambahkan atau tidak ditemukan yang cocok.
          </div>
        ) : (
          <div className="space-y-2">
            {displayedAvailableMaterials.map((mat) => {
              const isPicked = pickedMaterialIds.includes(mat.id);
              const scheduledLabels = mat.scheduledMonths
                .map((mNum) => KURIKULUM_MONTHS.find((m) => m.num === mNum)?.short)
                .filter(Boolean);

              return (
                <button
                  key={mat.id}
                  type="button"
                  onClick={() => togglePickerMaterial(mat.id)}
                  aria-pressed={isPicked}
                  className={`w-full min-h-[56px] text-left p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                    isPicked
                      ? accentTokens.filterAccent.selectedChip
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-xs sm:text-sm font-bold text-slate-900 line-clamp-2 leading-snug">
                      {mat.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-600 font-semibold bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-md">
                        {mat.checklistCount} Capaian
                      </span>
                      {scheduledLabels.length > 0 ? (
                        <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                          {scheduledLabels.join(', ')}
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                          Umum ({selectedYear})
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                      isPicked
                        ? `${accentTokens.filterAccent.checkBadge} border-transparent`
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {isPicked && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </KelolaBottomSheetDialog>

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        title={`Hapus Target "${deleteTarget?.title || ''}"?`}
        description={`Hapus materi ini dari target ${selectedMonthName} ${selectedYear}?`}
        isPending={isPending}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </>
  );
}
