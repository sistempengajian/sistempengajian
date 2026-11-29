'use client';

import React from 'react';
import {
  UserCheck,
  BookOpen,
  HeartHandshake,
  Users,
  TrendingUp,
  AlertTriangle,
  Flame,
} from 'lucide-react';
import { AnalyticsSummaryKPI, AnalyticsDashboardData } from '@/app/(protected)/analisis/types';
import CircularGauge from './CircularGauge';

interface ExecutiveKPIBannerProps {
  summary: AnalyticsSummaryKPI;
  scopeInfo: AnalyticsDashboardData['scopeInfo'];
}

export const ExecutiveKPIBanner: React.FC<ExecutiveKPIBannerProps> = ({ summary, scopeInfo }) => {
  const getAttendanceBadge = (rate: number, totalStudents: number) => {
    if (totalStudents === 0) return { label: 'Kosong', bg: 'bg-slate-100 text-slate-600 border-slate-200' };
    if (rate === 0) return { label: '0 Sesi', bg: 'bg-slate-100 text-slate-600 border-slate-200' };
    if (rate >= 90) return { label: 'Optimal', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    if (rate >= 75) return { label: 'Cukup', bg: 'bg-amber-50 text-amber-700 border-amber-200' };
    return { label: 'Perlu Bina', bg: 'bg-rose-50 text-rose-700 border-rose-200' };
  };

  const getCurriculumBadge = (rate: number, totalStudents: number) => {
    if (totalStudents === 0 || rate === 0) return { label: 'Belum Ada', bg: 'bg-slate-100 text-slate-600 border-slate-200' };
    if (rate >= 80) return { label: 'Sesuai Target', bg: 'bg-cyan-50 text-cyan-700 border-cyan-200' };
    if (rate >= 50) return { label: 'Berjalan', bg: 'bg-blue-50 text-blue-700 border-blue-200' };
    return { label: 'Akselerasi', bg: 'bg-amber-50 text-amber-700 border-amber-200' };
  };

  const getCharacterBadge = (score: number, totalStudents: number) => {
    if (totalStudents === 0 || score === 0) return { label: 'Belum Dinilai', bg: 'bg-slate-100 text-slate-600 border-slate-200' };
    if (score >= 85) return { label: 'Teladan', bg: 'bg-purple-50 text-purple-700 border-purple-200' };
    if (score >= 70) return { label: 'Baik', bg: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    return { label: 'Bina Rutin', bg: 'bg-rose-50 text-rose-700 border-rose-200' };
  };

  const attBadge = getAttendanceBadge(summary.attendanceRate, summary.totalStudents);
  const curBadge = getCurriculumBadge(summary.curriculumMasteryRate, summary.totalStudents);
  const chrBadge = getCharacterBadge(summary.characterAverage, summary.totalStudents);

  const total = summary.totalStudents || 1;
  const topPercent = Math.round((summary.topPerformerCount / total) * 100);
  const atRiskPercent = Math.round((summary.atRiskCount / total) * 100);
  const stablePercent = Math.max(0, 100 - topPercent - atRiskPercent);

  const cohortSegments = [
    { value: topPercent, color: 'stroke-emerald-500' },
    { value: stablePercent, color: 'stroke-indigo-400' },
    { value: atRiskPercent, color: 'stroke-rose-500' },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
      {/* 1. Tingkat Kehadiran */}
      <div className="rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white p-3.5 sm:p-5 shadow-xs transition-all hover:border-emerald-300 hover:shadow-sm flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200/70">
                <UserCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </span>
              <p className="text-[11px] sm:text-xs font-bold text-slate-600 truncate">Kehadiran</p>
            </div>
            <span className={`hidden sm:inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold shrink-0 ${attBadge.bg}`}>
              {attBadge.label}
            </span>
          </div>

          <div className="mt-2.5 sm:mt-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight">
                {summary.attendanceRate}%
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                {summary.completedSessionsCount} Sesi selesai
              </p>
            </div>

            <div className="hidden sm:block shrink-0">
              <CircularGauge
                value={summary.attendanceRate}
                size={56}
                strokeWidth={5.5}
                strokeColor="stroke-emerald-500"
                trackColor="stroke-emerald-100"
              >
                <span className="text-[11px] font-black text-emerald-950">{summary.attendanceRate}%</span>
              </CircularGauge>
            </div>
          </div>

          {/* Mobile slim progress bar */}
          <div className="sm:hidden mt-2.5 h-1.5 w-full rounded-full bg-emerald-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${Math.min(100, Math.max(0, summary.attendanceRate))}%` }}
            />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-1 border-t border-slate-100 pt-2.5 text-[11px] sm:text-xs">
          <span className="font-semibold text-emerald-700">Tepat {summary.onTimeRate}%</span>
          <span className="font-semibold text-rose-700">Alpa {summary.absentRate}%</span>
        </div>
      </div>

      {/* 2. Target Kurikulum */}
      <div className="rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white p-3.5 sm:p-5 shadow-xs transition-all hover:border-cyan-300 hover:shadow-sm flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600 border border-cyan-200/70">
                <BookOpen className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </span>
              <p className="text-[11px] sm:text-xs font-bold text-slate-600 truncate">Kurikulum</p>
            </div>
            <span className={`hidden sm:inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold shrink-0 ${curBadge.bg}`}>
              {curBadge.label}
            </span>
          </div>

          <div className="mt-2.5 sm:mt-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight">
                {summary.curriculumMasteryRate}%
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                Materi checklist tuntas
              </p>
            </div>

            <div className="hidden sm:block shrink-0">
              <CircularGauge
                value={summary.curriculumMasteryRate}
                size={56}
                strokeWidth={5.5}
                strokeColor="stroke-cyan-600"
                trackColor="stroke-cyan-100"
              >
                <span className="text-[11px] font-black text-cyan-950">{summary.curriculumMasteryRate}%</span>
              </CircularGauge>
            </div>
          </div>

          <div className="sm:hidden mt-2.5 h-1.5 w-full rounded-full bg-cyan-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-cyan-600 transition-all duration-500"
              style={{ width: `${Math.min(100, Math.max(0, summary.curriculumMasteryRate))}%` }}
            />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-1 border-t border-slate-100 pt-2.5 text-[11px] sm:text-xs">
          <span className="text-slate-500 font-medium truncate">{scopeInfo.periodLabel}</span>
          <span className="font-bold text-cyan-700 shrink-0">{curBadge.label}</span>
        </div>
      </div>

      {/* 3. Indeks Karakter & Adab */}
      <div className="rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white p-3.5 sm:p-5 shadow-xs transition-all hover:border-purple-300 hover:shadow-sm flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-600 border border-purple-200/70">
                <HeartHandshake className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </span>
              <p className="text-[11px] sm:text-xs font-bold text-slate-600 truncate">Adab &amp; Karakter</p>
            </div>
            <span className={`hidden sm:inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold shrink-0 ${chrBadge.bg}`}>
              {chrBadge.label}
            </span>
          </div>

          <div className="mt-2.5 sm:mt-4 flex items-center justify-between gap-2">
            <div>
              <div className="flex items-baseline gap-0.5">
                <h3 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight">
                  {summary.characterAverage}
                </h3>
                <span className="text-[11px] sm:text-xs font-semibold text-slate-400">/100</span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                Rerata dimensi sikap
              </p>
            </div>

            <div className="hidden sm:block shrink-0">
              <CircularGauge
                value={summary.characterAverage}
                size={56}
                strokeWidth={5.5}
                strokeColor="stroke-purple-600"
                trackColor="stroke-purple-100"
              >
                <span className="text-[11px] font-black text-purple-950">{summary.characterAverage}</span>
              </CircularGauge>
            </div>
          </div>

          <div className="sm:hidden mt-2.5 h-1.5 w-full rounded-full bg-purple-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-purple-600 transition-all duration-500"
              style={{ width: `${Math.min(100, Math.max(0, summary.characterAverage))}%` }}
            />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-1 border-t border-slate-100 pt-2.5 text-[11px] sm:text-xs">
          <span className="text-slate-500 font-medium truncate">Status Sikap</span>
          <span className="font-bold text-purple-700 shrink-0">{chrBadge.label}</span>
        </div>
      </div>

      {/* 4. Santri Terpantau */}
      <div className="rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white p-3.5 sm:p-5 shadow-xs transition-all hover:border-indigo-300 hover:shadow-sm flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-200/70">
                <Users className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </span>
              <p className="text-[11px] sm:text-xs font-bold text-slate-600 truncate">Santri</p>
            </div>
            <span className="inline-flex items-center gap-0.5 rounded-full border border-indigo-200 bg-indigo-50 px-1.5 sm:px-2 py-0.5 text-[11px] font-bold text-indigo-700 shrink-0">
              <Flame className="h-3 w-3 text-indigo-600" />
              {summary.averageStreak}x
            </span>
          </div>

          <div className="mt-2.5 sm:mt-4 flex items-center justify-between gap-2">
            <div>
              <div className="flex items-baseline gap-1">
                <h3 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight">
                  {summary.totalStudents}
                </h3>
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500">anak</span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 truncate max-w-[115px] sm:max-w-[140px]">
                {scopeInfo.name}
              </p>
            </div>

            <div className="hidden sm:block shrink-0">
              <CircularGauge
                value={100}
                size={56}
                strokeWidth={5.5}
                segments={cohortSegments}
              >
                <span className="text-[11px] font-black text-slate-800">{summary.totalStudents}</span>
              </CircularGauge>
            </div>
          </div>

          {/* Mobile proportional segmented composition bar */}
          <div className="sm:hidden mt-2.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
            <div className="h-full bg-emerald-500" style={{ width: `${topPercent}%` }} />
            <div className="h-full bg-indigo-400" style={{ width: `${stablePercent}%` }} />
            <div className="h-full bg-rose-500" style={{ width: `${atRiskPercent}%` }} />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-1 border-t border-slate-100 pt-2.5 text-[11px] sm:text-xs">
          <span className="font-bold text-emerald-700 flex items-center gap-0.5 truncate">
            <TrendingUp className="h-3 w-3 text-emerald-600 shrink-0" />
            {summary.topPerformerCount} Unggul
          </span>
          <span className="font-bold text-rose-700 flex items-center gap-0.5 shrink-0">
            <AlertTriangle className="h-3 w-3 text-rose-600 shrink-0" />
            {summary.atRiskCount} Bina
          </span>
        </div>
      </div>
    </div>
  );
};
export default ExecutiveKPIBanner;
