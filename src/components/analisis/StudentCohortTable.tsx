'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import {
  Search,
  ArrowUpDown,
  GraduationCap,
  MessageCircle,
  Trophy,
  AlertTriangle,
  UserCheck,
  Sparkles,
  CheckCircle2,
  Shield,
  Send,
} from 'lucide-react';
import { PerformerStudentItem, AnalyticsPeriod } from '@/app/(protected)/analisis/types';
import { maskStudentName } from './privacyUtils';
import { getJakartaDateParts } from '@/lib/analytics-ssot';
import ShareEvaluationModal from './ShareEvaluationModal';
import BulkShareEvaluationModal from './BulkShareEvaluationModal';
import { FormalNameWithNickname } from '@/components/ui/FormalNameWithNickname';
import { matchesNameQuery } from '@/lib/student-name';
import { useActiveRole } from '@/components/navigation/ActiveRoleContext';
import { isOneOf } from '@/lib/filter-storage';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';

export type CohortFilterStatus = 'ALL' | 'TOP' | 'STABLE' | 'AT_RISK';
type SortField = 'fullName' | 'attendanceRate' | 'curriculumRate' | 'characterScore' | 'compositeScore';

interface CohortPersistedFilters extends Record<string, unknown> {
  searchTerm: string;
  internalStatusFilter: CohortFilterStatus;
  sortField: SortField;
  sortAsc: boolean;
}

const VALID_SORT_FIELDS: readonly SortField[] = [
  'fullName',
  'attendanceRate',
  'curriculumRate',
  'characterScore',
  'compositeScore',
];
const VALID_COHORT_STATUS: readonly CohortFilterStatus[] = ['ALL', 'TOP', 'STABLE', 'AT_RISK'];

interface StudentCohortTableProps {
  students: PerformerStudentItem[];
  isPrivacyMode: boolean;
  period?: AnalyticsPeriod;
  scopeName?: string;
  statusFilter?: CohortFilterStatus;
  onStatusFilterChange?: (status: CohortFilterStatus) => void;
}

export const StudentCohortTable: React.FC<StudentCohortTableProps> = ({
  students,
  isPrivacyMode,
  period = 'THIS_MONTH',
  scopeName,
  statusFilter: controlledStatusFilter,
  onStatusFilterChange,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [internalStatusFilter, setInternalStatusFilter] = useState<CohortFilterStatus>('ALL');
  const [sortField, setSortField] = useState<SortField>('compositeScore');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const [selectedShareStudent, setSelectedShareStudent] = useState<PerformerStudentItem | null>(null);
  const [isBulkShareOpen, setIsBulkShareOpen] = useState<boolean>(false);
  const pageSize = 10;

  const activeRoleCtx = useActiveRole();

  usePersistedSessionFilters<CohortPersistedFilters>({
    scopeKey: `analisis_cohort:${activeRoleCtx?.activeRole || 'default'}`,
    currentState: {
      searchTerm,
      internalStatusFilter,
      sortField,
      sortAsc,
    },
    onRestore: (saved) => {
      if (typeof saved.searchTerm === 'string') setSearchTerm(saved.searchTerm);
      if (isOneOf(saved.sortField, VALID_SORT_FIELDS)) setSortField(saved.sortField);
      if (typeof saved.sortAsc === 'boolean') setSortAsc(saved.sortAsc);
      if (!controlledStatusFilter && isOneOf(saved.internalStatusFilter, VALID_COHORT_STATUS)) {
        setInternalStatusFilter(saved.internalStatusFilter);
      }
    },
  });

  const statusFilter = controlledStatusFilter ?? internalStatusFilter;

  const handleStatusChange = (nextStatus: CohortFilterStatus) => {
    if (onStatusFilterChange) {
      onStatusFilterChange(nextStatus);
    } else {
      setInternalStatusFilter(nextStatus);
    }
    setPage(1);
  };

  useEffect(() => {
    setPage(1);
  }, [students, controlledStatusFilter]);

  const { targetMonth, targetYear } = useMemo(() => {
    const jakartaNow = getJakartaDateParts(new Date());
    if (period === 'LAST_MONTH') {
      const m = jakartaNow.month === 1 ? 12 : jakartaNow.month - 1;
      const y = jakartaNow.month === 1 ? jakartaNow.year - 1 : jakartaNow.year;
      return { targetMonth: m, targetYear: y };
    }
    return { targetMonth: jakartaNow.month, targetYear: jakartaNow.year };
  }, [period]);

  const formatName = (name: string) => maskStudentName(name, isPrivacyMode);

  const handleWhatsApp = (student: PerformerStudentItem) => {
    setSelectedShareStudent(student);
  };

  const filteredAndSortedStudents = useMemo(() => {
    let result = [...students];

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      result = result.filter(
        (s) =>
          matchesNameQuery(s, q) ||
          s.className.toLowerCase().includes(q) ||
          s.organizationName.toLowerCase().includes(q) ||
          s.generationName.toLowerCase().includes(q)
      );
    }

    if (statusFilter !== 'ALL') {
      result = result.filter((s) => s.status === statusFilter);
    }

    result.sort((a, b) => {
      const valA: string | number = a[sortField];
      const valB: string | number = b[sortField];

      if (typeof valA === 'string' && typeof valB === 'string') {
        return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      return sortAsc ? (valA as number) - (valB as number) : (valB as number) - (valA as number);
    });

    return result;
  }, [students, searchTerm, statusFilter, sortField, sortAsc]);

  const totalPages = Math.ceil(filteredAndSortedStudents.length / pageSize) || 1;
  const paginatedStudents = filteredAndSortedStudents.slice((page - 1) * pageSize, page * pageSize);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
    setPage(1);
  };

  const topCount = students.filter((s) => s.status === 'TOP').length;
  const atRiskCount = students.filter((s) => s.status === 'AT_RISK').length;
  const stableCount = students.filter((s) => s.status === 'STABLE').length;

  return (
    <div className="rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-xs">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 border-b border-slate-100 pb-4 sm:pb-5">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-600 border border-teal-200/70 shadow-2xs">
              <UserCheck className="h-4 w-4" />
            </span>
            <h3 className="font-bold text-slate-900 text-base">Segmentasi &amp; Kohort Santri</h3>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
              {filteredAndSortedStudents.length} santri
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Daftar santri berdasarkan performa presensi, kurikulum, adab, status pembinaan, serta akses WhatsApp &amp; rapor
          </p>
        </div>

        {/* Search Bar + Tombol Kirim Banyak WA Rapor */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 sm:w-64 lg:w-72">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              placeholder="Cari santri / kelas..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-xs sm:text-sm text-slate-800 placeholder-slate-400 transition-colors focus:border-teal-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-500 shadow-2xs"
            />
          </div>

          {!isPrivacyMode && students.length > 0 && (
            <button
              type="button"
              onClick={() => setIsBulkShareOpen(true)}
              title="Kirim pesan WhatsApp link rapor sekaligus ke orang tua santri terpilih"
              className="min-h-[40px] shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition-all active:scale-95 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Kirim WA Rapor</span>
            </button>
          )}
        </div>
      </div>

      {/* Unified Segmentation Filter Tabs (Merged from TopAndAtRiskPerformers) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3.5 pb-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:pb-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => handleStatusChange('ALL')}
            className={`min-h-[38px] shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'ALL'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            Semua ({students.length})
          </button>
          <button
            type="button"
            onClick={() => handleStatusChange('TOP')}
            className={`min-h-[38px] shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'TOP'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-200/70 hover:bg-emerald-100'
            }`}
          >
            <Trophy className={`h-3.5 w-3.5 ${statusFilter === 'TOP' ? 'text-amber-300' : 'text-emerald-600'}`} />
            Unggul ({topCount})
          </button>
          <button
            type="button"
            onClick={() => handleStatusChange('STABLE')}
            className={`min-h-[38px] shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'STABLE'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'bg-blue-50 text-blue-800 border border-blue-200/70 hover:bg-blue-100'
            }`}
          >
            <CheckCircle2 className={`h-3.5 w-3.5 ${statusFilter === 'STABLE' ? 'text-white' : 'text-blue-500'}`} />
            Stabil ({stableCount})
          </button>
          <button
            type="button"
            onClick={() => handleStatusChange('AT_RISK')}
            className={`min-h-[38px] shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'AT_RISK'
                ? 'bg-rose-600 text-white shadow-2xs'
                : 'bg-rose-50 text-rose-800 border border-rose-200/70 hover:bg-rose-100'
            }`}
          >
            <AlertTriangle className={`h-3.5 w-3.5 ${statusFilter === 'AT_RISK' ? 'text-white' : 'text-rose-500'}`} />
            Perlu Bina ({atRiskCount})
          </button>
        </div>

        {isPrivacyMode && (
          <div className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 shadow-2xs">
            <Shield className="h-3.5 w-3.5 text-amber-600" />
            <span>Mode Privasi Aktif (Nama Disamarkan)</span>
          </div>
        )}
      </div>

      {/* Mobile Quick Sort Controls (< md) */}
      <div className="md:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 pb-2 text-xs">
        <span className="text-[11px] font-bold text-slate-500 shrink-0 mr-1">Urutkan:</span>
        {(
          [
            { key: 'compositeScore', label: 'Komposit' },
            { key: 'attendanceRate', label: 'Presensi' },
            { key: 'curriculumRate', label: 'Kurikulum' },
            { key: 'characterScore', label: 'Adab' },
            { key: 'fullName', label: 'Nama' },
          ] as { key: SortField; label: string }[]
        ).map((item) => {
          const active = sortField === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleSort(item.key)}
              className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                active
                  ? 'bg-teal-50 border-teal-300 text-teal-800'
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              <span>{item.label}</span>
              {active && <ArrowUpDown className="h-3 w-3" />}
            </button>
          );
        })}
      </div>

      {/* Mobile Cards View (< md, zero horizontal scroll) */}
      <div className="md:hidden mt-2 space-y-2.5">
        {paginatedStudents.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 py-10 px-4 text-center text-xs font-semibold text-slate-500">
            Tidak ada data santri yang cocok dengan kriteria pencarian/filter.
          </div>
        ) : (
          paginatedStudents.map((student, idx) => {
            const globalIdx = (page - 1) * pageSize + idx + 1;
            const hasReasons = student.reasons && student.reasons.length > 0;
            return (
              <div
                key={student.studentId}
                className={`rounded-2xl border p-3.5 space-y-3 transition ${
                  student.status === 'AT_RISK'
                    ? 'border-rose-200/80 bg-rose-50/20'
                    : student.status === 'TOP'
                    ? 'border-emerald-200/80 bg-emerald-50/20'
                    : 'border-slate-200/80 bg-slate-50/40'
                }`}
              >
                {/* Header: Rank + Avatar + Name + Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[11px] font-mono font-bold text-slate-400 shrink-0 w-4">
                      {globalIdx}
                    </span>
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold shrink-0 ${
                        student.gender === 'MALE'
                          ? 'bg-blue-50 text-blue-700 border border-blue-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {student.fullName.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 text-xs truncate">
                        <FormalNameWithNickname
                          fullName={student.fullName}
                          nickname={student.nickname}
                          isPrivacyMode={isPrivacyMode}
                        />
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {student.className} • {student.organizationName}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {student.status === 'TOP' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                        <Trophy className="h-3 w-3 text-emerald-600" />
                        Unggul
                      </span>
                    )}
                    {student.status === 'STABLE' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                        <CheckCircle2 className="h-3 w-3 text-blue-600" />
                        Stabil
                      </span>
                    )}
                    {student.status === 'AT_RISK' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                        <AlertTriangle className="h-3 w-3 text-rose-600" />
                        Perlu Bina
                      </span>
                    )}
                  </div>
                </div>

                {/* Segmentation Reason Chips */}
                {hasReasons && (
                  <div className="flex flex-wrap gap-1">
                    {student.reasons.slice(0, 2).map((reason, rIdx) => (
                      <span
                        key={rIdx}
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold border ${
                          student.status === 'TOP'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200/70'
                            : student.status === 'AT_RISK'
                            ? 'bg-rose-50 text-rose-800 border-rose-200/70'
                            : 'bg-blue-50/70 text-slate-700 border-blue-200/70'
                        }`}
                      >
                        {reason}
                      </span>
                    ))}
                  </div>
                )}

                {/* 4-column Compact Metrics */}
                <div className="grid grid-cols-4 gap-1.5 text-center">
                  <div className="rounded-xl bg-white p-2 border border-slate-200/60">
                    <span className="text-[11px] text-slate-500 block">Presensi</span>
                    <span className="text-xs font-black text-emerald-700">{student.attendanceRate}%</span>
                  </div>
                  <div className="rounded-xl bg-white p-2 border border-slate-200/60">
                    <span className="text-[11px] text-slate-500 block">Kurikulum</span>
                    <span className="text-xs font-black text-cyan-700">{student.curriculumRate}%</span>
                  </div>
                  <div className="rounded-xl bg-white p-2 border border-slate-200/60">
                    <span className="text-[11px] text-slate-500 block">Adab</span>
                    <span className="text-xs font-black text-purple-800">{student.characterScore}</span>
                  </div>
                  <div className="rounded-xl bg-white p-2 border border-slate-200/60">
                    <span className="text-[11px] text-slate-500 block">Komposit</span>
                    <span className="text-xs font-black text-slate-900">{student.compositeScore}</span>
                  </div>
                </div>

                {/* Touch-friendly Actions */}
                <div className="flex items-center gap-2 pt-1">
                  {!isPrivacyMode && student.parentPhone && (
                    <button
                      type="button"
                      onClick={() => handleWhatsApp(student)}
                      className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition cursor-pointer"
                    >
                      <MessageCircle className="h-4 w-4 text-emerald-600" />
                      <span>Evaluasi WA</span>
                    </button>
                  )}
                  <Link
                    href={`/laporan?studentId=${student.studentId}&period=${period}`}
                    className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:border-teal-400 hover:text-teal-700 transition"
                  >
                    <GraduationCap className="h-4 w-4 text-teal-600" />
                    <span>Buka Rapor</span>
                  </Link>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table View (>= md) */}
      <div className="hidden md:block mt-3 overflow-x-auto rounded-2xl border border-slate-200/80 shadow-2xs">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase tracking-wider text-xs font-bold">
            <tr>
              <th className="px-4 py-3.5">No &amp; Santri</th>
              <th className="px-4 py-3.5">Status</th>
              <th
                onClick={() => handleSort('attendanceRate')}
                className="px-4 py-3.5 cursor-pointer hover:text-slate-900 transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <span>Presensi</span>
                  <ArrowUpDown className="h-3 w-3" />
                </div>
              </th>
              <th
                onClick={() => handleSort('curriculumRate')}
                className="px-4 py-3.5 cursor-pointer hover:text-slate-900 transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <span>Kurikulum</span>
                  <ArrowUpDown className="h-3 w-3" />
                </div>
              </th>
              <th
                onClick={() => handleSort('characterScore')}
                className="px-4 py-3.5 cursor-pointer hover:text-slate-900 transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <span>Karakter</span>
                  <ArrowUpDown className="h-3 w-3" />
                </div>
              </th>
              <th
                onClick={() => handleSort('compositeScore')}
                className="px-4 py-3.5 cursor-pointer hover:text-slate-900 transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <span>Skor Komposit</span>
                  <ArrowUpDown className="h-3 w-3" />
                </div>
              </th>
              <th className="px-4 py-3.5 text-right">Tindakan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700">
            {paginatedStudents.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-slate-500 font-semibold text-xs">
                  Tidak ada data santri yang cocok dengan kriteria pencarian/filter.
                </td>
              </tr>
            ) : (
              paginatedStudents.map((student, idx) => {
                const globalIdx = (page - 1) * pageSize + idx + 1;
                return (
                  <tr
                    key={student.studentId}
                    className="group transition-colors hover:bg-slate-50/70"
                  >
                    {/* Santri Info */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-mono text-slate-500 w-5 text-right shrink-0">
                          {globalIdx}
                        </span>
                        <div
                          className={`flex h-8 w-8 items-center justify-center rounded-xl text-xs font-bold shrink-0 shadow-2xs ${
                            student.gender === 'MALE'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {student.fullName.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate text-xs sm:text-sm">
                            <FormalNameWithNickname
                              fullName={student.fullName}
                              nickname={student.nickname}
                              isPrivacyMode={isPrivacyMode}
                            />
                          </p>
                          <div className="flex flex-wrap items-center gap-1 text-xs text-slate-500 mt-0.5 font-medium">
                            <span>{student.className}</span>
                            <span>•</span>
                            <span className="truncate">{student.organizationName}</span>
                          </div>
                          {student.reasons && student.reasons.length > 0 && (
                            <p
                              className={`text-[11px] font-semibold mt-1 truncate ${
                                student.status === 'TOP'
                                  ? 'text-emerald-700'
                                  : student.status === 'AT_RISK'
                                  ? 'text-rose-700'
                                  : 'text-slate-600'
                              }`}
                            >
                              {student.reasons.slice(0, 2).join(' • ')}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="px-4 py-3.5">
                      {student.status === 'TOP' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                          <Trophy className="h-3 w-3 text-emerald-600" />
                          Unggul
                        </span>
                      )}
                      {student.status === 'STABLE' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                          <CheckCircle2 className="h-3 w-3 text-blue-600" />
                          Stabil
                        </span>
                      )}
                      {student.status === 'AT_RISK' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                          <AlertTriangle className="h-3 w-3 text-rose-600" />
                          Perlu Bina
                        </span>
                      )}
                    </td>

                    {/* Presensi */}
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col gap-1 w-24">
                        <div className="flex items-center justify-between text-xs">
                          <span
                            className={`font-black ${
                              student.attendanceRate >= 90
                                ? 'text-emerald-700'
                                : student.attendanceRate >= 75
                                ? 'text-amber-700'
                                : 'text-rose-700'
                            }`}
                          >
                            {student.attendanceRate}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden shadow-inner">
                          <div
                            className={`h-full rounded-full ${
                              student.attendanceRate >= 90
                                ? 'bg-emerald-500'
                                : student.attendanceRate >= 75
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.min(100, student.attendanceRate)}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Kurikulum */}
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col gap-1 w-24">
                        <div className="flex items-center justify-between text-xs">
                          <span
                            className={`font-black ${
                              student.curriculumRate >= 80
                                ? 'text-cyan-700'
                                : student.curriculumRate >= 50
                                ? 'text-blue-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {student.curriculumRate}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden shadow-inner">
                          <div
                            className={`h-full rounded-full ${
                              student.curriculumRate >= 80
                                ? 'bg-cyan-500'
                                : student.curriculumRate >= 50
                                ? 'bg-blue-500'
                                : 'bg-amber-500'
                            }`}
                            style={{ width: `${Math.min(100, student.curriculumRate)}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Karakter */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1">
                        <span className="font-black text-purple-900 text-sm">
                          {student.characterScore}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">/100</span>
                      </div>
                    </td>

                    {/* Skor Komposit */}
                    <td className="px-4 py-3.5">
                      <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-800 border border-slate-200">
                        <Sparkles className="h-3 w-3 text-amber-500" />
                        <span>{student.compositeScore}</span>
                      </div>
                    </td>

                    {/* Tindakan */}
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {!isPrivacyMode && student.parentPhone && (
                          <button
                            type="button"
                            onClick={() => handleWhatsApp(student)}
                            aria-label={`Bagikan evaluasi WhatsApp ${student.fullName}`}
                            title="Hubungi Wali Santri via WhatsApp"
                            className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 transition-colors hover:bg-emerald-600 hover:text-white cursor-pointer shadow-2xs"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </button>
                        )}
                        <Link
                          href={`/laporan?studentId=${student.studentId}&period=${period}`}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition-all hover:border-teal-400 hover:text-teal-700 shadow-2xs"
                          title="Buka Rapor Individual"
                        >
                          <GraduationCap className="h-3.5 w-3.5 text-teal-600" />
                          <span>Rapor</span>
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-4 text-xs font-semibold text-slate-500">
          <div>
            Halaman <span className="font-black text-slate-900">{page}</span> dari{' '}
            <span className="font-black text-slate-900">{totalPages}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-slate-700 disabled:opacity-40 hover:bg-slate-50 transition-colors shadow-2xs font-bold cursor-pointer"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-slate-700 disabled:opacity-40 hover:bg-slate-50 transition-colors shadow-2xs font-bold cursor-pointer"
            >
              Selanjutnya
            </button>
          </div>
        </div>
      )}

      {/* Modal Bagikan Lembar Evaluasi via WhatsApp & WAHA */}
      <ShareEvaluationModal
        isOpen={Boolean(selectedShareStudent)}
        onClose={() => setSelectedShareStudent(null)}
        student={selectedShareStudent}
        isPrivacyMode={isPrivacyMode}
        targetMonth={targetMonth}
        targetYear={targetYear}
      />

      {/* Modal Kirim Banyak Link Rapor via WhatsApp (Per Orang Tua + Anti Kirim Double) */}
      <BulkShareEvaluationModal
        isOpen={isBulkShareOpen}
        onClose={() => setIsBulkShareOpen(false)}
        studentIds={
          filteredAndSortedStudents.length > 0
            ? filteredAndSortedStudents.map((s) => s.studentId)
            : students.map((s) => s.studentId)
        }
        initialMonth={targetMonth}
        initialYear={targetYear}
        scopeName={scopeName}
      />
    </div>
  );
};
export default StudentCohortTable;
