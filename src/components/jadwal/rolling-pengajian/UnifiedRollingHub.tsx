'use client';

import React, { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  History,
  Layers,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import type { RollingTargetScope } from '@prisma/client';
import { getBaseDisplayName, matchesNameQuery } from '@/lib/student-name';
import {
  deleteRollingPengajian,
  duplicateRollingPengajian,
} from '@/app/(protected)/jadwal/rolling-pengajian/actions';
import {
  deleteRollingJadwalBatch,
  type RollingBatchItem,
} from '@/app/(protected)/jadwal/rolling-jadwal/actions';
import {
  deleteTeacherRolling,
  duplicateTeacherRolling,
} from '@/app/(protected)/jadwal/rolling-pengajar/actions';
import {
  deleteMaterialRolling,
  duplicateMaterialRolling,
} from '@/app/(protected)/jadwal/rolling-materi/actions';
import RotationProjectionTable from './RotationProjectionTable';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmModal';
import { useStickyAccordion } from '@/hooks/useStickyAccordion';
import { StickyAccordionPortal } from '@/components/ui/StickyAccordionPortal';
import {
  resolveRollingUiAccent,
  ROLLING_FIELD_INPUT_CLASS,
  ROLLING_FIELD_SELECT_CLASS,
  getTierLabelId,
  getTierBadgeStyle,
  getIntervalLabel,
  computeAllowedOrgSet,
  type RollingScopedOrganization,
} from '../rolling-shared/rollingTheme';

const UnifiedProgramFormModal = dynamic(
  () => import('./UnifiedProgramFormModal'),
  { ssr: false }
);
const RollingScheduleGeneratorModal = dynamic(
  () => import('../rolling-jadwal/RollingScheduleGeneratorModal'),
  { ssr: false }
);
const TeacherRollingFormModal = dynamic(
  () => import('../rolling-pengajar/TeacherRollingFormModal'),
  { ssr: false }
);
const MaterialRollingFormModal = dynamic(
  () => import('../rolling-materi/MaterialRollingFormModal'),
  { ssr: false }
);

export type UnifiedRollingTab = 'programs' | 'history' | 'templates';

interface UnifiedRollingHubProps {
  defaultTab?: UnifiedRollingTab;
  initialPrograms: any[];
  initialBatches: RollingBatchItem[];
  referenceData: any;
  scopedOrganizations: RollingScopedOrganization[];
  userOrganizationId: string | null;
  roleCodes: string[];
}

function formatWibDateShort(date: Date | string): string {
  return new Date(date).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });
}

export default function UnifiedRollingHub({
  defaultTab = 'programs',
  initialPrograms = [],
  initialBatches = [],
  referenceData,
  scopedOrganizations = [],
  userOrganizationId = null,
  roleCodes = [],
}: UnifiedRollingHubProps) {
  const router = useRouter();
  const toast = useToast();
  const { open: openConfirm, ConfirmModalComponent } = useConfirm();
  const accent = useMemo(() => resolveRollingUiAccent(roleCodes), [roleCodes]);

  const [activeTab, setActiveTab] = useState<UnifiedRollingTab>(defaultTab);
  const [programs, setPrograms] = useState<any[]>(initialPrograms);
  const [batches, setBatches] = useState<RollingBatchItem[]>(initialBatches);
  const [searchQuery, setSearchQuery] = useState('');
  const [orgFilterId, setOrgFilterId] = useState('ALL');
  const [scopeFilter, setScopeFilter] = useState<'ALL' | RollingTargetScope>('ALL');
  const [isPending, startTransition] = useTransition();

  // Modals State
  const [isProgramModalOpen, setIsProgramModalOpen] = useState(false);
  const [programToEdit, setProgramToEdit] = useState<any | null>(null);

  const [isGeneratorOpen, setIsGeneratorOpen] = useState(false);
  const [generatorProgramId, setGeneratorProgramId] = useState<string | null>(null);

  const [isTeacherTplModalOpen, setIsTeacherTplModalOpen] = useState(false);
  const [teacherTplToEdit, setTeacherTplToEdit] = useState<any | null>(null);

  const [isMaterialTplModalOpen, setIsMaterialTplModalOpen] = useState(false);
  const [materialTplToEdit, setMaterialTplToEdit] = useState<any | null>(null);

  // Sync SSR refresh props without full window reload
  useEffect(() => {
    setPrograms(initialPrograms);
  }, [initialPrograms]);

  useEffect(() => {
    setBatches(initialBatches);
  }, [initialBatches]);

  useEffect(() => {
    router.prefetch('/jadwal');
  }, [router]);

  const showOrgSelector = scopedOrganizations.length > 1;
  const primaryOrg =
    scopedOrganizations.find((o) => o.id === userOrganizationId) ||
    scopedOrganizations[0] ||
    null;

  const allowedOrgFilterSet = useMemo(
    () =>
      orgFilterId === 'ALL'
        ? null
        : computeAllowedOrgSet(orgFilterId, scopedOrganizations),
    [orgFilterId, scopedOrganizations]
  );

  const filteredPrograms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return programs.filter((item) => {
      if (allowedOrgFilterSet && !allowedOrgFilterSet.has(item.organizationId)) {
        return false;
      }
      if (scopeFilter !== 'ALL' && item.targetScope !== scopeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.name?.toLowerCase().includes(q) ||
        item.venuePlaceName?.toLowerCase().includes(q) ||
        item.teacherRolling?.name?.toLowerCase().includes(q) ||
        item.materialRolling?.name?.toLowerCase().includes(q) ||
        item.teacherRolling?.queues?.some((qu: any) =>
          qu.items?.some((it: any) => it.teacher && matchesNameQuery(it.teacher, q))
        ) ||
        item.targetClasses?.some((tc: any) =>
          tc.class?.name?.toLowerCase().includes(q)
        )
      );
    });
  }, [programs, allowedOrgFilterSet, scopeFilter, searchQuery]);

  const accordion = useStickyAccordion({
    defaultExpandedId: null,
    recheckKey: `${activeTab}:${filteredPrograms.length}`,
  });
  const { setExpandedId: setAccordionExpandedId } = accordion;

  useEffect(() => {
    if (activeTab !== 'programs') {
      setAccordionExpandedId(null);
    }
  }, [activeTab, setAccordionExpandedId]);

  const expandedProgram =
    activeTab === 'programs'
      ? filteredPrograms.find((p) => p.id === accordion.expandedId) || null
      : null;

  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter(
      (b) =>
        b.blueprintName.toLowerCase().includes(q) ||
        (b.organizationName || '').toLowerCase().includes(q) ||
        formatWibDateShort(b.firstSession).toLowerCase().includes(q)
    );
  }, [batches, searchQuery]);

  const teacherRollings = referenceData?.teacherRollings || [];
  const materialRollings = referenceData?.materialRollings || [];
  const templateTotalCount = teacherRollings.length + materialRollings.length;

  // Actions handlers
  const handleDuplicateProgram = (programId: string) => {
    startTransition(async () => {
      const res = await duplicateRollingPengajian(programId);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success('Salinan program berhasil dibuat.');
        router.refresh();
      }
    });
  };

  const handleDeleteProgram = (programId: string, name: string) => {
    openConfirm(
      {
        title: 'Hapus Program Rolling?',
        description: `Hapus program "${name}"? Jadwal yang sudah terlanjur dibuat di kalender tetap tersimpan aman.`,
        variant: 'danger',
        confirmText: 'Ya, Hapus',
      },
      async () => {
        const res = await deleteRollingPengajian(programId);
        if (res.error) {
          toast.error(res.error);
        } else {
          setPrograms((prev) => prev.filter((p) => p.id !== programId));
          toast.success('Program rolling dihapus.');
          router.refresh();
        }
      }
    );
  };

  const handleDeleteBatch = (batch: RollingBatchItem) => {
    if (batch.deletableSessionsCount === 0) {
      toast.warning(
        'Seluruh sesi dalam batch ini sudah berjalan atau memiliki absensi santri.'
      );
      return;
    }

    if (batch.protectedSessionsCount > 0) {
      openConfirm(
        {
          title: 'Hapus Sesi Mendatang Saja?',
          description: `${batch.protectedSessionsCount} sesi pada batch "${batch.blueprintName}" sudah memiliki absensi/berjalan dan akan DILINDUNGI. Hapus hanya ${batch.deletableSessionsCount} sesi terjadwal lainnya?`,
          variant: 'warning',
          confirmText: `Hapus ${batch.deletableSessionsCount} Sesi Saja`,
        },
        async () => {
          const res = await deleteRollingJadwalBatch(batch.batchId, 'FUTURE_ONLY');
          if (!res.success) {
            toast.error(res.error || 'Gagal menghapus sebagian sesi batch.');
          } else {
            toast.success(
              `${res.deletedCount} sesi mendatang dihapus (${res.protectedCount} sesi ber-presensi tetap aman).`
            );
            router.refresh();
          }
        }
      );
      return;
    }

    openConfirm(
      {
        title: 'Hapus Batch Jadwal?',
        description: `Hapus seluruh ${batch.totalSessions} sesi dari batch "${batch.blueprintName}"?`,
        variant: 'danger',
        confirmText: 'Ya, Hapus Semua',
      },
      async () => {
        const res = await deleteRollingJadwalBatch(batch.batchId, 'SAFE_ALL');
        if (!res.success) {
          toast.error(res.error || 'Gagal menghapus batch.');
        } else {
          setBatches((prev) => prev.filter((b) => b.batchId !== batch.batchId));
          toast.success('Batch jadwal berhasil dihapus.');
          router.refresh();
        }
      }
    );
  };

  const handleDuplicateTemplate = (kind: 'teacher' | 'material', id: string) => {
    startTransition(async () => {
      const res =
        kind === 'teacher'
          ? await duplicateTeacherRolling(id)
          : await duplicateMaterialRolling(id);
      if ('error' in res && res.error) {
        toast.error(res.error);
      } else {
        toast.success('Salinan template berhasil dibuat.');
        router.refresh();
      }
    });
  };

  const handleDeleteTemplate = (
    kind: 'teacher' | 'material',
    id: string,
    name: string
  ) => {
    openConfirm(
      {
        title: kind === 'teacher' ? 'Hapus Template Ustadz?' : 'Hapus Template Materi?',
        description: `Apakah Anda yakin ingin menghapus template "${name}"?`,
        variant: 'danger',
        confirmText: 'Ya, Hapus',
      },
      async () => {
        const res =
          kind === 'teacher'
            ? await deleteTeacherRolling(id)
            : await deleteMaterialRolling(id);
        if (res.error) {
          toast.error(res.error);
        } else {
          toast.success('Template berhasil dihapus.');
          router.refresh();
        }
      }
    );
  };

  const renderScopeLabel = (item: any) => {
    if (item.targetScope === 'KELAS') {
      const names =
        item.targetClasses?.map((tc: any) => tc.class?.name).filter(Boolean) || [];
      return names.length > 0 ? names.join(', ') : 'Kelas Terpilih';
    }
    if (item.targetScope === 'GENERASI') {
      const names =
        item.targetGenerations
          ?.map((tg: any) => tg.generation?.name)
          .filter(Boolean) || [];
      return names.length > 0 ? `Jenjang: ${names.join(', ')}` : 'Jenjang Usia';
    }
    return 'Umum Se-Wilayah';
  };

  return (
    <div className="space-y-4">
      {/* Header Bar 1-Pintu */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/jadwal"
              prefetch={true}
              aria-label="Kembali ke Kalender Jadwal"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
                  Otomatisasi Jadwal Rolling
                </h1>
                {!showOrgSelector && primaryOrg && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                    {primaryOrg.name}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Kelola rotasi ustadz, materi, &amp; generate sesi otomatis dalam 1 alur terpadu.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setProgramToEdit(null);
                setIsProgramModalOpen(true);
              }}
              className={`min-h-[44px] flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all ${accent.primaryButton}`}
            >
              <Plus className="w-4 h-4" />
              <span>Buat Program</span>
            </button>
          </div>
        </div>

        {/* 3 Clean Hub Tabs */}
        <div className="px-4 sm:px-5 border-t border-slate-100 bg-slate-50/50 flex items-center gap-5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('programs')}
            className={`min-h-[44px] py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'programs'
                ? accent.activeTab
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Program Pengajian</span>
            <span className="px-1.5 py-0.5 rounded-full bg-slate-200/70 text-slate-700 text-xs font-bold">
              {programs.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`min-h-[44px] py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'history'
                ? accent.activeTab
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Riwayat Generate</span>
            <span className="px-1.5 py-0.5 rounded-full bg-slate-200/70 text-slate-700 text-xs font-bold">
              {batches.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('templates')}
            className={`min-h-[44px] py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'templates'
                ? accent.activeTab
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Pustaka Template</span>
            <span className="px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-500 text-xs font-semibold">
              {templateTotalCount} · Opsional
            </span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar (Programs & History) */}
      {activeTab !== 'templates' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4 shadow-2xs flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'programs'
                  ? 'Cari program, masjid, ustadz, atau kelas...'
                  : 'Cari riwayat batch atau nama program...'
              }
              className={`${ROLLING_FIELD_INPUT_CLASS} pl-10 ${accent.inputFocus}`}
            />
          </div>

          {activeTab === 'programs' && (
            <div className="grid grid-cols-1 sm:flex items-center gap-2">
              {showOrgSelector && (
                <select
                  value={orgFilterId}
                  onChange={(e) => setOrgFilterId(e.target.value)}
                  className={`${ROLLING_FIELD_SELECT_CLASS} sm:w-52 ${accent.inputFocus}`}
                >
                  <option value="ALL">Semua Unit Wilayah</option>
                  {scopedOrganizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {getTierLabelId(org.type)} — {org.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value as any)}
                className={`${ROLLING_FIELD_SELECT_CLASS} sm:w-44 ${accent.inputFocus}`}
              >
                <option value="ALL">Semua Sasaran</option>
                <option value="WILAYAH_UMUM">Umum Se-Wilayah</option>
                <option value="KELAS">Per Kelas</option>
                <option value="GENERASI">Per Jenjang</option>
              </select>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 1: PROGRAM PENGAJIAN                                             */}
      {/* ==================================================================== */}
      {activeTab === 'programs' && (
        <div className="space-y-3.5">
          {filteredPrograms.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-10 text-center flex flex-col items-center justify-center gap-2.5">
              <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center ${accent.softBadge}`}>
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Belum Ada Program Rolling Pengajian
              </h3>
              <p className="text-xs text-slate-500 max-w-md">
                Buat 1 program untuk mengatur jadwal rutin dan giliran Ustadz otomatis secara berurutan atau acak adil.
              </p>
              <button
                type="button"
                onClick={() => {
                  setProgramToEdit(null);
                  setIsProgramModalOpen(true);
                }}
                className={`mt-1 min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer ${accent.primaryButton}`}
              >
                <Plus className="w-4 h-4" />
                <span>Buat Program Pertama</span>
              </button>
            </div>
          ) : (
            filteredPrograms.map((item) => {
              const isExpanded = accordion.isExpanded(item.id);
              const queues = item.teacherRolling?.queues || [];
              const nextIdx = item.lastGeneratedSummary?.nextTeacherStepIndex ?? 0;

              return (
                <div
                  key={item.id}
                  ref={accordion.getCardRef(item.id)}
                  className="bg-white rounded-2xl border border-slate-200/85 p-4 sm:p-5 shadow-2xs space-y-3.5"
                >
                  {/* Card Top Header */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getTierBadgeStyle(
                            item.tierLevel
                          )}`}
                        >
                          {item.organization?.name || getTierLabelId(item.tierLevel)}
                        </span>

                        {item.materialRolling ? (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                            Silabus Khusus ({item.materialRolling.queues?.length || 0} Antrean)
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Kurikulum Bulanan Otomatis
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-extrabold text-slate-900 tracking-tight break-words">
                        {item.name}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{item.venuePlaceName}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{renderScopeLabel(item)}</span>
                        </span>
                      </div>
                    </div>

                    {/* Quick CRUD Actions */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setProgramToEdit(item);
                          setIsProgramModalOpen(true);
                        }}
                        aria-label="Edit program"
                        title="Edit Program"
                        className="min-w-[38px] min-h-[38px] px-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDuplicateProgram(item.id)}
                        disabled={isPending}
                        aria-label="Duplikat program"
                        title="Duplikat Program"
                        className="min-w-[38px] min-h-[38px] px-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Duplikat</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteProgram(item.id, item.name)}
                        disabled={isPending}
                        aria-label="Hapus program"
                        title="Hapus Program"
                        className="min-w-[38px] min-h-[38px] px-2.5 rounded-xl bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-500 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Inline Ustadz Sequence + Direct Generate Button */}
                  <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap text-xs">
                        <span className="font-bold text-slate-500">
                          Ustadz ({getIntervalLabel(item.teacherRolling?.rollingType || 'PER_PENGAJIAN')}):
                        </span>
                        {queues.slice(0, 6).map((q: any, qIdx: number) => {
                          const tName = q.items?.[0]?.teacher
                            ? getBaseDisplayName(q.items[0].teacher)
                            : `Antrean #${q.stepOrder}`;
                          const isNext =
                            Boolean(item.lastGeneratedSummary) && qIdx === nextIdx;
                          return (
                            <span
                              key={q.id}
                              className={`px-2 py-0.5 rounded-lg border text-xs font-semibold ${
                                isNext
                                  ? accent.softBadge
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              {qIdx + 1}. {tName}
                              {isNext ? ' (Berikutnya)' : ''}
                            </span>
                          );
                        })}
                        {queues.length > 6 && (
                          <span className="text-xs text-slate-500 font-semibold">
                            +{queues.length - 6} lainnya
                          </span>
                        )}
                      </div>

                      {item.lastGeneratedSummary && (
                        <p className="text-xs text-slate-500">
                          Batch terakhir menjadwalkan hingga{' '}
                          <strong className="text-slate-700">
                            {formatWibDateShort(item.lastGeneratedSummary.lastStartTime)}
                          </strong>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => accordion.toggle(item.id)}
                        className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Simulasi</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setGeneratorProgramId(item.id);
                          setIsGeneratorOpen(true);
                        }}
                        className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all ${accent.primaryButton}`}
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>Generate Periode</span>
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <>
                      <div
                        ref={accordion.headerSentinelRef}
                        className="!mt-0 h-0 w-full pointer-events-none"
                      />
                      <div className="pt-2">
                        <RotationProjectionTable
                          materialRolling={item.materialRolling}
                          teacherRolling={item.teacherRolling}
                          projectionCount={6}
                        />
                      </div>
                      <div
                        ref={accordion.footerSentinelRef}
                        className="!mt-0 h-0 w-full pointer-events-none"
                      />
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: RIWAYAT GENERATE (BATCH)                                      */}
      {/* ==================================================================== */}
      {activeTab === 'history' && (
        <div className="space-y-3">
          {filteredBatches.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-10 text-center flex flex-col items-center justify-center gap-2.5">
              <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center ${accent.softBadge}`}>
                <Calendar className="w-6 h-6" />
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Belum Ada Riwayat Batch Generate
              </h3>
              <p className="text-xs text-slate-500 max-w-sm">
                Setelah Anda menekan <strong>Generate Periode</strong> pada suatu Program Pengajian, riwayat batch jadwal akan tampil di sini.
              </p>
            </div>
          ) : (
            filteredBatches.map((batch) => (
              <div
                key={batch.batchId}
                className="bg-white rounded-2xl border border-slate-200/85 p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                      {batch.blueprintName}
                    </h3>
                    {batch.organizationName && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                        {batch.organizationName}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-0.5 rounded-lg bg-slate-50 border border-slate-200 font-semibold text-slate-700">
                      {formatWibDateShort(batch.firstSession)} –{' '}
                      {formatWibDateShort(batch.lastSession)}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-lg bg-slate-50 border border-slate-200 font-semibold text-slate-700">
                      Total {batch.totalSessions} Sesi
                    </span>
                    {batch.protectedSessionsCount > 0 && (
                      <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 font-semibold text-emerald-700 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {batch.protectedSessionsCount} Dilindungi Presensi
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 justify-end">
                  <Link
                    href="/jadwal"
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 inline-flex items-center gap-1"
                  >
                    <span>Buka Kalender</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => handleDeleteBatch(batch)}
                    disabled={isPending || batch.deletableSessionsCount === 0}
                    className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      batch.protectedSessionsCount > 0
                        ? 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800'
                        : 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {batch.deletableSessionsCount === 0
                        ? 'Semua Dilindungi'
                        : batch.protectedSessionsCount > 0
                          ? `Hapus ${batch.deletableSessionsCount} Sesi Saja`
                          : 'Hapus Batch'}
                    </span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: PUSTAKA TEMPLATE (OPSIONAL REUSABLE)                          */}
      {/* ==================================================================== */}
      {activeTab === 'templates' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-white border border-slate-200/80 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="font-bold text-slate-900 text-sm">
                Pustaka Template Bersama (Opsional)
              </p>
              <p className="mt-0.5">
                Untuk Desa/Daerah atau kelompok besar yang ingin memakai susunan Ustadz atau Silabus Materi yang sama di banyak program. Untuk program tunggal, susun langsung lewat tombol <strong>+ Buat Program</strong>.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Kolom Template Ustadz */}
            <div className="bg-white rounded-2xl border border-slate-200/85 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-600" />
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Template Ustadz ({teacherRollings.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTeacherTplToEdit(null);
                    setIsTeacherTplModalOpen(true);
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah</span>
                </button>
              </div>

              {teacherRollings.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Belum ada template ustadz tersimpan.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {teacherRollings.map((t: any) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-xl bg-slate-50/70 border border-slate-200/80 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                          {t.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {t.queues?.length || 0} Antrean ·{' '}
                          {getIntervalLabel(t.rollingType)} ·{' '}
                          {t.organization?.name || 'Unit'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setTeacherTplToEdit(t);
                            setIsTeacherTplModalOpen(true);
                          }}
                          title="Edit Template"
                          className="w-9 h-9 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateTemplate('teacher', t.id)}
                          title="Duplikat Template"
                          className="w-9 h-9 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDeleteTemplate('teacher', t.id, t.name)
                          }
                          title="Hapus Template"
                          className="w-9 h-9 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Kolom Template Materi */}
            <div className="bg-white rounded-2xl border border-slate-200/85 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-teal-600" />
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Template Silabus Materi ({materialRollings.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMaterialTplToEdit(null);
                    setIsMaterialTplModalOpen(true);
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah</span>
                </button>
              </div>

              {materialRollings.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Belum ada template silabus materi tersimpan.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {materialRollings.map((m: any) => (
                    <div
                      key={m.id}
                      className="p-3 rounded-xl bg-slate-50/70 border border-slate-200/80 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                          {m.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {m.queues?.length || 0} Antrean ·{' '}
                          {getIntervalLabel(m.rollingType)} ·{' '}
                          {m.organization?.name || 'Unit'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setMaterialTplToEdit(m);
                            setIsMaterialTplModalOpen(true);
                          }}
                          title="Edit Template"
                          className="w-9 h-9 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateTemplate('material', m.id)}
                          title="Duplikat Template"
                          className="w-9 h-9 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDeleteTemplate('material', m.id, m.name)
                          }
                          title="Hapus Template"
                          className="w-9 h-9 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {isProgramModalOpen && (
        <UnifiedProgramFormModal
          isOpen={isProgramModalOpen}
          onClose={() => {
            setIsProgramModalOpen(false);
            setProgramToEdit(null);
          }}
          programToEdit={programToEdit}
          referenceData={referenceData}
          scopedOrganizations={scopedOrganizations}
          userOrganizationId={userOrganizationId}
          roleCodes={roleCodes}
          onSaved={(savedProgramId, openGeneratorAfter) => {
            setIsProgramModalOpen(false);
            setProgramToEdit(null);
            toast.success('Program pengajian rolling tersimpan.');
            router.refresh();
            if (openGeneratorAfter) {
              setGeneratorProgramId(savedProgramId);
              setIsGeneratorOpen(true);
            }
          }}
        />
      )}

      {isGeneratorOpen && (
        <RollingScheduleGeneratorModal
          isOpen={isGeneratorOpen}
          onClose={() => {
            setIsGeneratorOpen(false);
            setGeneratorProgramId(null);
          }}
          initialBlueprintId={generatorProgramId}
          roleCodes={roleCodes}
          onSuccess={() => {
            router.refresh();
            setActiveTab('history');
          }}
        />
      )}

      {isTeacherTplModalOpen && (
        <TeacherRollingFormModal
          isOpen={isTeacherTplModalOpen}
          onClose={() => {
            setIsTeacherTplModalOpen(false);
            setTeacherTplToEdit(null);
          }}
          rollingToEdit={teacherTplToEdit}
          scopedOrganizations={scopedOrganizations}
          userOrganizationId={userOrganizationId}
          roleCodes={roleCodes}
          onSuccess={() => {
            setIsTeacherTplModalOpen(false);
            setTeacherTplToEdit(null);
            router.refresh();
          }}
        />
      )}

      {isMaterialTplModalOpen && (
        <MaterialRollingFormModal
          isOpen={isMaterialTplModalOpen}
          onClose={() => {
            setIsMaterialTplModalOpen(false);
            setMaterialTplToEdit(null);
          }}
          rollingToEdit={materialTplToEdit}
          generations={referenceData?.generations || []}
          scopedOrganizations={scopedOrganizations}
          userOrganizationId={userOrganizationId}
          roleCodes={roleCodes}
          onSuccess={() => {
            setIsMaterialTplModalOpen(false);
            setMaterialTplToEdit(null);
            router.refresh();
          }}
        />
      )}

      {ConfirmModalComponent()}

      <StickyAccordionPortal
        containerVariant="wide"
        hasBottomNav={true}
        accent="indigo"
        isExpanded={activeTab === 'programs' && Boolean(expandedProgram)}
        isStickyHeaderVisible={accordion.isStickyHeaderVisible}
        isInputFocused={accordion.isInputFocused}
        title={expandedProgram?.name ?? ''}
        subtitle={expandedProgram?.venuePlaceName}
        pillLabel="Tutup Simulasi"
        headerCloseLabel="Tutup"
        onClose={accordion.closeAndScroll}
      />
    </div>
  );
}
