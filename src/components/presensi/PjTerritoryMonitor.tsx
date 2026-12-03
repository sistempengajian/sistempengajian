'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Search,
  MapPin,
  Clock,
  Users,
  FileText,
  ArrowRight,
  Calendar,
} from 'lucide-react';
import type { UserRole } from '@prisma/client';
import type {
  PjTerritorySessionItem,
  PjTerritoryOrgOption,
} from '@/app/(protected)/presensi/lib/presensi-queries';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';
import { isOneOf, isValidIdInList } from '@/lib/filter-storage';

interface PjTerritoryMonitorProps {
  roleCodes: UserRole[];
  sessions: PjTerritorySessionItem[];
  organizations: PjTerritoryOrgOption[];
  pendingLeaveTotal: number;
  summary: {
    activeCount: number;
    scheduledCount: number;
    completedCount: number;
    attendanceRate: number;
  };
}

type StatusTab = 'ALL' | 'ACTIVE' | 'SCHEDULED' | 'COMPLETED' | 'PENDING_LEAVE';
const VALID_PJ_STATUS_TABS: readonly StatusTab[] = [
  'ALL',
  'ACTIVE',
  'SCHEDULED',
  'COMPLETED',
  'PENDING_LEAVE',
];

export default function PjTerritoryMonitor({
  roleCodes,
  sessions,
  organizations,
  pendingLeaveTotal,
  summary,
}: PjTerritoryMonitorProps) {
  const isAdminMaster = roleCodes.includes('ADMIN_MASTER');
  const [statusTab, setStatusTab] = useState<StatusTab>('ALL');
  const [selectedOrgId, setSelectedOrgId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  usePersistedSessionFilters<{
    statusTab: StatusTab;
    selectedOrgId: string;
    searchQuery: string;
  }>({
    scopeKey: 'presensi:pj',
    currentState: { statusTab, selectedOrgId, searchQuery },
    onRestore: (saved) => {
      if (isOneOf(saved.statusTab, VALID_PJ_STATUS_TABS)) setStatusTab(saved.statusTab);
      if (
        saved.selectedOrgId === 'ALL' ||
        isValidIdInList(saved.selectedOrgId, organizations.map((o) => o.id))
      ) {
        setSelectedOrgId(saved.selectedOrgId);
      }
      if (typeof saved.searchQuery === 'string') setSearchQuery(saved.searchQuery);
    },
  });

  const accent = isAdminMaster
    ? {
        roleBadge: 'bg-purple-50 text-purple-800 border-purple-200',
        icon: 'text-purple-600',
        activeTab: 'bg-purple-600 text-white border-purple-600',
        ctaBtn: 'bg-purple-600 hover:bg-purple-700 text-white',
        roleLabel: 'Admin Master',
      }
    : {
        roleBadge: 'bg-blue-50 text-blue-800 border-blue-200',
        icon: 'text-blue-600',
        activeTab: 'bg-blue-600 text-white border-blue-600',
        ctaBtn: 'bg-blue-600 hover:bg-blue-700 text-white',
        roleLabel: roleCodes.includes('PJ_DAERAH')
          ? 'PJ Daerah'
          : roleCodes.includes('PJ_DESA')
          ? 'PJ Desa'
          : 'PJ Kelompok',
      };

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (selectedOrgId !== 'ALL' && s.organizationId !== selectedOrgId) return false;
      if (statusTab === 'PENDING_LEAVE') {
        if (s.pendingLeaveCount === 0) return false;
      } else if (statusTab !== 'ALL' && s.status !== statusTab) {
        return false;
      }
      if (q) {
        const hay = `${s.title} ${s.organizationName} ${s.venueName} ${s.teacherNames.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, selectedOrgId, statusTab, searchQuery]);

  return (
    <div className="space-y-4">
      <div className="bg-white/85 backdrop-blur-md p-4 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
        {/* Header Wilayah */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <ShieldCheck className={`w-5 h-5 shrink-0 ${accent.icon}`} />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
                Kendali &amp; Monitor Presensi Wilayah
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${accent.roleBadge}`}
              >
                {accent.roleLabel}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Pantau pengajian berlangsung, terjadwal 7 hari ke depan, selesai 7 hari terakhir, dan surat izin wilayah binaan.
            </p>
          </div>
          <Link
            href="/jadwal?role=manage"
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold shrink-0 transition-colors"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Kalender Jadwal</span>
          </Link>
        </div>

        {/* 3 KPI Strip */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="p-3 rounded-2xl bg-slate-50/90 border border-slate-200/80">
            <p className="text-xs font-semibold text-slate-500">Berlangsung</p>
            <p className="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5">
              {summary.activeCount}{' '}
              <span className="text-xs font-bold text-emerald-600">Live</span>
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50/90 border border-slate-200/80">
            <p className="text-xs font-semibold text-slate-500">Kehadiran</p>
            <p className="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5">
              {summary.attendanceRate}%
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setStatusTab((prev) =>
                prev === 'PENDING_LEAVE' ? 'ALL' : 'PENDING_LEAVE'
              )
            }
            className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
              pendingLeaveTotal > 0
                ? 'bg-amber-50 border-amber-300 hover:bg-amber-100/70'
                : 'bg-slate-50/90 border-slate-200/80'
            }`}
          >
            <p className="text-xs font-semibold text-amber-800">Izin Baru</p>
            <p className="text-lg sm:text-xl font-extrabold text-amber-950 mt-0.5">
              {pendingLeaveTotal}
            </p>
          </button>
        </div>

        {/* Filter Bar & Tabs */}
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari pengajian, lokasi, atau pengajar..."
                className="w-full min-h-[42px] pl-9 pr-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
              />
            </div>

            {organizations.length > 1 && (
              <select
                aria-label="Filter unit organisasi"
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
                className="sm:w-56 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                <option value="ALL">Semua Unit Wilayah ({organizations.length})</option>
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.type})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar pb-0.5">
            {(
              [
                { k: 'ALL', label: `Semua (${sessions.length})` },
                { k: 'ACTIVE', label: `Berlangsung (${summary.activeCount})` },
                { k: 'SCHEDULED', label: `Terjadwal (${summary.scheduledCount})` },
                { k: 'COMPLETED', label: `Selesai (${summary.completedCount})` },
                ...(pendingLeaveTotal > 0
                  ? [{ k: 'PENDING_LEAVE', label: `Izin Pending (${pendingLeaveTotal})` }]
                  : []),
              ] as Array<{ k: StatusTab; label: string }>
            ).map((tab) => {
              const isAct = statusTab === tab.k;
              return (
                <button
                  key={tab.k}
                  type="button"
                  onClick={() => setStatusTab(tab.k)}
                  className={`shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    isAct
                      ? accent.activeTab
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Daftar Sesi Wilayah */}
        {filteredSessions.length === 0 ? (
          <div className="p-8 text-center text-slate-600 text-xs rounded-2xl bg-slate-50 border border-slate-200">
            Tidak ada sesi pengajian yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSessions.map((s) => {
              const presentTotal = s.hadirCount + s.terlambatCount;
              const hadirPct =
                s.totalRecorded > 0
                  ? Math.round((s.hadirCount / s.totalRecorded) * 100)
                  : 0;
              const latePct =
                s.totalRecorded > 0
                  ? Math.round((s.terlambatCount / s.totalRecorded) * 100)
                  : 0;
              const excPct =
                s.totalRecorded > 0
                  ? Math.round(((s.izinCount + s.sakitCount) / s.totalRecorded) * 100)
                  : 0;

              return (
                <div
                  key={s.scheduleId}
                  className="p-4 rounded-2xl border border-slate-200/90 bg-white space-y-3 shadow-2xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {s.status === 'ACTIVE' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span>LIVE AKTIF</span>
                          </span>
                        ) : s.status === 'COMPLETED' ? (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            SELESAI
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            STANDBY (BELUM DIBUKA)
                          </span>
                        )}
                        <span className="text-xs font-semibold text-slate-600">
                          {s.organizationName}
                        </span>
                      </div>

                      <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                        {s.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>{s.dateLabel}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            {s.startTime} - {s.endTime} WIB
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          <span className="truncate max-w-[180px]">{s.venueName}</span>
                        </span>
                        {s.teacherNames.length > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-slate-400" />
                            <span className="truncate max-w-[200px]">
                              {s.teacherNames.join(', ')}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bar Kehadiran atau Info Standby */}
                  {s.totalRecorded > 0 ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-slate-700">
                          {s.hadirCount} Hadir ·{' '}
                          <span className="text-amber-700">{s.terlambatCount} Telat</span> ·{' '}
                          {s.izinCount + s.sakitCount} Izin/Sakit
                        </span>
                        <span className="text-slate-500">
                          {presentTotal}/{s.totalRecorded} Masuk
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden flex">
                        <div className="bg-emerald-500 h-full" style={{ width: `${hadirPct}%` }} />
                        <div className="bg-amber-400 h-full" style={{ width: `${latePct}%` }} />
                        <div className="bg-sky-400 h-full" style={{ width: `${excPct}%` }} />
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      {s.status === 'COMPLETED'
                        ? 'Sesi telah selesai tanpa catatan presensi.'
                        : s.status === 'ACTIVE'
                        ? s.isSessionActive
                          ? 'QR presensi sedang aktif dibuka (belum ada santri tercatat).'
                          : 'Sesi berstatus berlangsung (belum ada catatan presensi).'
                        : `Sesi dalam status Standby (belum dibuka pengajar — toleransi terlambat ${s.cutoffMinutes} menit).`}
                    </p>
                  )}

                  {/* Footer Actions */}
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      {s.pendingLeaveCount > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold">
                          <FileText className="w-3.5 h-3.5" />
                          <span>{s.pendingLeaveCount} Izin Perlu Review</span>
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500 font-medium">
                          {s.organizationType} · Toleransi telat {s.cutoffMinutes} menit
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        href={`/jadwal/${s.scheduleId}`}
                        className="min-h-[42px] inline-flex items-center px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
                      >
                        Rincian Jadwal
                      </Link>
                      <Link
                        href={`/presensi?scheduleId=${s.scheduleId}&role=manage`}
                        className={`min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs transition-all active:scale-95 ${accent.ctaBtn}`}
                      >
                        <span>Buka Cockpit</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
