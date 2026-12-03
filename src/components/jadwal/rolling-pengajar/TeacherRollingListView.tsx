'use client';

import React, { useState, useTransition, useEffect } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  Users,
  Plus,
  Search,
  Calendar,
  Clock,
  Trash2,
  Edit3,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  CalendarDays,
  Copy,
  Zap,
} from 'lucide-react';
import type { RollingIntervalType, TierLevel } from '@prisma/client';
import {
  deleteTeacherRolling,
  duplicateTeacherRolling,
} from '@/app/(protected)/jadwal/rolling-pengajar/actions';
import { getBaseDisplayName, matchesNameQuery } from '@/lib/student-name';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmModal';
import { useStickyAccordion } from '@/hooks/useStickyAccordion';
import { StickyAccordionPortal } from '@/components/ui/StickyAccordionPortal';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';
import {
  resolveRollingUiAccent,
  ROLLING_FIELD_INPUT_CLASS,
  ROLLING_FIELD_SELECT_CLASS,
  getTierLabelId,
  getTierBadgeStyle,
  getIntervalLabel,
  type RollingScopedOrganization,
} from '../rolling-shared/rollingTheme';

const TeacherRollingFormModal = dynamic(
  () => import('./TeacherRollingFormModal'),
  { ssr: false }
);

interface TeacherRollingListViewProps {
  initialRollings: any[];
  canManage?: boolean;
  scopedOrganizations?: RollingScopedOrganization[];
  userOrganizationId?: string | null;
  roleCodes?: string[];
}

export default function TeacherRollingListView({
  initialRollings = [],
  canManage = true,
  scopedOrganizations = [],
  userOrganizationId = null,
  roleCodes = [],
}: TeacherRollingListViewProps) {
  const router = useRouter();
  const accent = resolveRollingUiAccent(roleCodes);
  const [rollings, setRollings] = useState<any[]>(initialRollings);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTierFilter, setSelectedTierFilter] = useState('ALL');

  usePersistedSessionFilters<{ searchQuery: string; selectedTierFilter: string }>({
    scopeKey: 'jadwal_rolling_pengajar',
    currentState: { searchQuery, selectedTierFilter },
    onRestore: (saved) => {
      if (typeof saved.searchQuery === 'string') setSearchQuery(saved.searchQuery);
      if (typeof saved.selectedTierFilter === 'string') {
        setSelectedTierFilter(saved.selectedTierFilter);
      }
    },
  });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [rollingToEdit, setRollingToEdit] = useState<any | null>(null);
  const [isPending, startTransition] = useTransition();
  const toast = useToast();
  const { open: openConfirm, ConfirmModalComponent } = useConfirm();

  useEffect(() => {
    setRollings(initialRollings);
  }, [initialRollings]);

  useEffect(() => {
    router.prefetch('/jadwal');
    router.prefetch('/jadwal/rolling-pengajian');
  }, [router]);

  const filteredRollings = rollings.filter((r) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = r.name.toLowerCase().includes(q);
      const matchDesc = r.description?.toLowerCase().includes(q);
      const matchTeacher = r.queues?.some((queue: any) =>
        queue.items?.some(
          (it: any) =>
            (it.teacher && matchesNameQuery(it.teacher, q)) ||
            (it.substituteTeacher && matchesNameQuery(it.substituteTeacher, q))
        )
      );
      if (!matchName && !matchDesc && !matchTeacher) return false;
    }

    if (selectedTierFilter !== 'ALL' && r.tierLevel !== selectedTierFilter) {
      return false;
    }

    return true;
  });

  const accordion = useStickyAccordion({
    defaultExpandedId: null,
    recheckKey: filteredRollings.length,
  });
  const expandedRolling =
    filteredRollings.find((r) => r.id === accordion.expandedId) || null;

  const handleOpenCreateModal = () => {
    setRollingToEdit(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (rolling: any) => {
    setRollingToEdit(rolling);
    setIsModalOpen(true);
  };

  const handleDuplicate = (id: string) => {
    startTransition(async () => {
      const res = await duplicateTeacherRolling(id);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success('Template pengajar berhasil diduplikasi.');
        router.refresh();
      }
    });
  };

  const handleDelete = (id: string, name: string) => {
    openConfirm(
      {
        title: 'Hapus Template Pengajar?',
        description: `Apakah Anda yakin ingin menghapus template rolling pengajar "${name}"?`,
        variant: 'danger',
        confirmText: 'Ya, Hapus',
      },
      async () => {
        startTransition(async () => {
          const res = await deleteTeacherRolling(id);
          if (res.error) {
            toast.error(res.error);
          } else {
            toast.success('Template pengajar dihapus.');
            setRollings((prev) => prev.filter((r) => r.id !== id));
            router.refresh();
          }
        });
      }
    );
  };

  const handleSuccess = () => {
    toast.success('Template rolling pengajar disimpan.');
    router.refresh();
  };

  const getTierBadge = (tier: TierLevel) => (
    <span
      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getTierBadgeStyle(tier)}`}
    >
      {getTierLabelId(tier)}
    </span>
  );

  const getRollingTypeBadge = (type: RollingIntervalType) => {
    if (type === 'MINGGUAN') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200/80 inline-flex items-center gap-1">
          <CalendarDays className="w-3 h-3 text-blue-600" />
          Mingguan
        </span>
      );
    }
    if (type === 'BULANAN') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200/80 inline-flex items-center gap-1">
          <Calendar className="w-3 h-3 text-indigo-600" />
          Bulanan
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-50 text-sky-800 border border-sky-200/80 inline-flex items-center gap-1">
        <Clock className="w-3 h-3 text-sky-600" />
        Per Pengajian
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Navigasi Hub 1-Pintu */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/80 backdrop-blur-md rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
        <div className="flex items-center gap-3">
          <Link
            href="/jadwal"
            prefetch={true}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Kembali ke Kalender Jadwal"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900 tracking-tight leading-tight">
              Pustaka Template Pengajar
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Antrean dewan ustadz/pengajar bergulir yang dapat dipakai ulang antar program
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/jadwal/rolling-pengajian"
            prefetch={true}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-colors"
          >
            <Zap className={`w-3.5 h-3.5 ${accent.iconColor}`} />
            <span>Program Rolling</span>
          </Link>

          {canManage && (
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer ${accent.primaryButton}`}
            >
              <Plus className="w-4 h-4" />
              <span>Template Baru</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-slate-200/80 p-3 sm:p-4 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama template atau nama ustadz..."
            className={`${ROLLING_FIELD_INPUT_CLASS} pl-10 ${accent.inputFocus}`}
          />
        </div>

        <select
          value={selectedTierFilter}
          onChange={(e) => setSelectedTierFilter(e.target.value)}
          className={`${ROLLING_FIELD_SELECT_CLASS} sm:w-56 shrink-0 ${accent.inputFocus}`}
        >
          <option value="ALL">Semua Tingkatan Wilayah</option>
          <option value="KELOMPOK">Tingkat Kelompok</option>
          <option value="DESA">Tingkat Desa</option>
          <option value="DAERAH">Tingkat Daerah</option>
        </select>
      </div>

      {/* Daftar Template Cards */}
      <div className="space-y-3.5">
        {filteredRollings.map((rolling) => {
          const isExpanded = accordion.isExpanded(rolling.id);
          const queuesCount = rolling.queues?.length || 0;

          return (
            <div
              key={rolling.id}
              ref={accordion.getCardRef(rolling.id)}
              className="bg-white/80 backdrop-blur-md rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs hover:shadow-xs transition-all space-y-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {getTierBadge(rolling.tierLevel)}
                    {getRollingTypeBadge(rolling.rollingType)}
                  </div>

                  <h3 className="font-bold text-base text-slate-900 leading-snug break-words">
                    {rolling.name}
                  </h3>

                  {rolling.description && (
                    <p className="text-xs text-slate-500 line-clamp-2">{rolling.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-0.5">
                    <span>
                      Kapasitas:{' '}
                      <strong className="text-slate-900 font-semibold">
                        {rolling.teachersPerSession} Pengajar / Sesi
                      </strong>
                    </span>
                    <span>
                      Rotasi:{' '}
                      <strong className="text-slate-900 font-semibold">
                        {queuesCount} Langkah ({getIntervalLabel(rolling.rollingType)})
                      </strong>
                    </span>
                    <span>Wilayah: {rolling.organization?.name || 'Pusat'}</span>
                  </div>
                </div>

                {canManage && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDuplicate(rolling.id)}
                      disabled={isPending}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                      title="Duplikasi Template Pengajar"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(rolling)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:text-sky-700 hover:bg-sky-50 transition-colors cursor-pointer"
                      title="Edit Rolling Pengajar"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(rolling.id, rolling.name)}
                      disabled={isPending}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      title="Hapus Rolling Pengajar"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Collapsible Preview Antrean */}
              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => accordion.toggle(rolling.id)}
                  className="text-xs font-bold text-sky-700 hover:text-sky-800 inline-flex items-center gap-1 cursor-pointer py-1"
                >
                  <span>
                    {isExpanded ? 'Sembunyikan Urutan Pengajar' : 'Lihat Susunan Urutan Pengajar'}
                  </span>
                  {isExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {isExpanded && (
                  <>
                    <div
                      ref={accordion.headerSentinelRef}
                      className="!mt-0 h-0 w-full pointer-events-none"
                    />
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 animate-in fade-in">
                      {rolling.queues?.map((q: any) => (
                        <div
                          key={q.id}
                          className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/70 space-y-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between font-bold text-slate-800 border-b border-slate-200/60 pb-1.5">
                            <span className="flex items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded-md bg-sky-100 text-sky-800 text-xs font-bold">
                                #{q.stepOrder}
                              </span>
                              <span>{q.title || `Antrean #${q.stepOrder}`}</span>
                            </span>
                          </div>

                          <div className="space-y-2">
                            {q.items?.map((it: any, sIdx: number) => (
                              <div
                                key={it.id}
                                className="p-2.5 rounded-lg bg-white border border-slate-200 text-slate-800 text-xs space-y-1 shadow-2xs"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-bold text-slate-900 truncate">
                                    {it.teacher ? getBaseDisplayName(it.teacher) : 'Pengajar Belum Terpilih'}
                                  </span>
                                  <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200">
                                    Slot {sIdx + 1}
                                  </span>
                                </div>

                                <p className="text-xs text-slate-500 truncate">
                                  {it.teacher?.organization?.name || 'Pusat'}
                                </p>

                                {it.substituteTeacher && (
                                  <div className="pt-1 mt-1 border-t border-slate-100 flex items-center gap-1 text-xs text-amber-800">
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 font-semibold text-xs">
                                      Badal:
                                    </span>
                                    <span className="truncate">{getBaseDisplayName(it.substituteTeacher)}</span>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div
                      ref={accordion.footerSentinelRef}
                      className="!mt-0 h-0 w-full pointer-events-none"
                    />
                  </>
                )}
              </div>
            </div>
          );
        })}

        {filteredRollings.length === 0 && (
          <div className="text-center py-14 px-4 bg-white/80 backdrop-blur-md rounded-2xl border border-dashed border-slate-200/90 flex flex-col items-center justify-center gap-2.5">
            <div className="w-12 h-12 rounded-2xl bg-sky-50 text-sky-700 flex items-center justify-center border border-sky-200/60 shadow-2xs">
              <Users className="w-6 h-6" />
            </div>
            <h4 className="font-bold text-sm sm:text-base text-slate-800">
              Belum Ada Template Rolling Pengajar
            </h4>
            <p className="text-xs text-slate-500 max-w-md text-center leading-relaxed">
              Buat template rotasi pengajar/ustadz untuk dipakai ulang antar program pengajian,
              atau susun langsung melalui Program Rolling 1-Pintu.
            </p>
            {canManage && (
              <button
                type="button"
                onClick={handleOpenCreateModal}
                className={`mt-2 min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer ${accent.primaryButton}`}
              >
                <Plus className="w-4 h-4" />
                <span>Buat Template Pengajar</span>
              </button>
            )}
          </div>
        )}
      </div>

      <TeacherRollingFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        rollingToEdit={rollingToEdit}
        scopedOrganizations={scopedOrganizations}
        userOrganizationId={userOrganizationId}
        roleCodes={roleCodes}
        onSuccess={handleSuccess}
      />

      {ConfirmModalComponent()}

      <StickyAccordionPortal
        containerVariant="wide"
        hasBottomNav={true}
        accent="sky"
        isExpanded={Boolean(expandedRolling)}
        isStickyHeaderVisible={accordion.isStickyHeaderVisible}
        isInputFocused={accordion.isInputFocused}
        title={expandedRolling?.name ?? ''}
        subtitle={
          expandedRolling
            ? `${expandedRolling.teachersPerSession} Pengajar / Sesi • ${expandedRolling.queues?.length || 0} Langkah`
            : undefined
        }
        pillLabel="Tutup Urutan"
        headerCloseLabel="Tutup"
        onClose={accordion.closeAndScroll}
      />
    </div>
  );
}
