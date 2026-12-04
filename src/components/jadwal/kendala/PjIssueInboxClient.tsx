'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Inbox,
  Search,
  X,
} from 'lucide-react';
import type { ScheduleIssueReportStatus } from '@prisma/client';
import IssueResolutionPanel, {
  type IssueReportRecordForPj,
} from './IssueResolutionPanel';
import { getBaseDisplayName } from '@/lib/student-name';
import JadwalSubpageHeader, {
  JADWAL_SUBPAGE_EMPTY_CLASS,
  JADWAL_SUBPAGE_TOOLBAR_CLASS,
} from '@/components/jadwal/shared/JadwalSubpageHeader';

interface PjIssueInboxClientProps {
  reports: IssueReportRecordForPj[];
}

type FilterTab = 'ACTIVE' | 'RESOLVED' | 'REJECTED' | 'ALL';

export default function PjIssueInboxClient({
  reports,
}: PjIssueInboxClientProps) {
  const router = useRouter();
  const [filterTab, setFilterTab] = useState<FilterTab>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');

  const counts = useMemo(() => {
    let active = 0;
    let resolved = 0;
    let rejected = 0;
    for (const r of reports) {
      if (r.status === 'PENDING' || r.status === 'ACKNOWLEDGED') active++;
      else if (r.status === 'RESOLVED') resolved++;
      else if (r.status === 'REJECTED') rejected++;
    }
    return { active, resolved, rejected, all: reports.length };
  }, [reports]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      const matchesStatus =
        filterTab === 'ALL'
          ? true
          : filterTab === 'ACTIVE'
            ? r.status === 'PENDING' || r.status === 'ACKNOWLEDGED'
            : r.status === (filterTab as ScheduleIssueReportStatus);

      if (!matchesStatus) return false;
      if (!q) return true;

      const reporterName = getBaseDisplayName(r.reporter).toLowerCase();
      return (
        r.schedule.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.schedule.venuePlaceName.toLowerCase().includes(q) ||
        reporterName.includes(q)
      );
    });
  }, [reports, filterTab, searchQuery]);

  const tabs: Array<{
    id: FilterTab;
    label: string;
    count: number;
  }> = [
    { id: 'ACTIVE', label: 'Menunggu Tindakan', count: counts.active },
    { id: 'RESOLVED', label: 'Selesai', count: counts.resolved },
    { id: 'REJECTED', label: 'Ditolak', count: counts.rejected },
    { id: 'ALL', label: 'Semua', count: counts.all },
  ];

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <JadwalSubpageHeader
        backHref="/jadwal?role=manage"
        backLabel="Jadwal"
        breadcrumbLabel="Inbox Kendala PJ"
        title="Inbox Laporan Kendala Sesi"
        description="Tinjau laporan kendala dari Pengajar, Wali Kelas, Santri, maupun Orang Tua serta eksekusi penyesuaian jadwal 1-klik."
        titleBadge={
          counts.active > 0 ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200/80 text-xs font-bold text-amber-900 shadow-2xs">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{counts.active} Menunggu PJ</span>
            </span>
          ) : undefined
        }
      />

      {/* Filter Tabs + Pencarian Terpadu */}
      <div
        className={`${JADWAL_SUBPAGE_TOOLBAR_CLASS} flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between`}
      >
        <div className="relative w-full sm:w-64 sm:order-2">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari sesi, pelapor, kendala..."
            className="w-full min-h-[38px] pl-9 pr-8 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Hapus pencarian laporan"
              className="min-w-[32px] min-h-[32px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="pt-2 border-t border-slate-100 sm:pt-0 sm:border-t-0 sm:order-1 min-w-0">
          {/* Mobile: Select ringkas 40px tanpa terpotong di 360px */}
          <div className="relative sm:hidden">
            <select
              value={filterTab}
              onChange={(e) => setFilterTab(e.target.value as FilterTab)}
              aria-label="Filter status laporan kendala"
              className="w-full min-h-[40px] appearance-none rounded-xl bg-slate-50 border border-slate-200/80 pl-3 pr-8 py-1.5 text-xs font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
            >
              {tabs.map((tab) => (
                <option key={tab.id} value={tab.id}>
                  {tab.label} ({tab.count})
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="w-4 h-4 text-slate-500 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
            />
          </div>

          {/* Desktop/Tablet: Pill status (>=38px touch target) */}
          <div
            role="group"
            aria-label="Filter status laporan kendala"
            className="hidden sm:inline-flex items-center p-0.5 rounded-full bg-slate-100/90 border border-slate-200/70"
          >
            {tabs.map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilterTab(tab.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  {(tab.id === 'ACTIVE' || tab.count > 0) && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-white text-slate-600 border border-slate-200/70'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Daftar Laporan */}
      <div className="space-y-3.5">
        {filteredReports.map((report) => (
          <IssueResolutionPanel
            key={report.id}
            report={report}
            onResolved={() => router.refresh()}
          />
        ))}

        {filteredReports.length === 0 && (
          <div className={JADWAL_SUBPAGE_EMPTY_CLASS}>
            {filterTab === 'ACTIVE' ? (
              <CheckCircle2 className="w-9 h-9 text-emerald-500" />
            ) : (
              <Inbox className="w-9 h-9 text-slate-400" />
            )}
            <p className="text-sm font-bold text-slate-800">
              {filterTab === 'ACTIVE'
                ? 'Semua laporan kendala sudah ditangani'
                : 'Belum ada laporan kendala pada kategori ini'}
            </p>
            <p className="text-xs text-slate-500 max-w-sm">
              Laporan baru dari pengajar, wali kelas, santri, atau orang tua akan muncul otomatis di sini.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
