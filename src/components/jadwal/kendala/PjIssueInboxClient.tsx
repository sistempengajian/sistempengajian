'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Inbox,
  Search,
} from 'lucide-react';
import type { ScheduleIssueReportStatus } from '@prisma/client';
import IssueResolutionPanel, {
  type IssueReportRecordForPj,
} from './IssueResolutionPanel';
import { getBaseDisplayName } from '@/lib/student-name';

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

  const tabs: Array<{ id: FilterTab; label: string; count: number }> = [
    { id: 'ACTIVE', label: 'Menunggu Tindakan', count: counts.active },
    { id: 'RESOLVED', label: 'Selesai', count: counts.resolved },
    { id: 'REJECTED', label: 'Ditolak', count: counts.rejected },
    { id: 'ALL', label: 'Semua', count: counts.all },
  ];

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link
              href="/jadwal?role=manage"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-slate-200/80 text-xs font-bold text-slate-700 shadow-2xs transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Jadwal</span>
            </Link>
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight pt-1">
            Inbox Laporan Kendala Sesi
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Tinjau laporan kendala dari Pengajar, Wali Kelas, Santri, maupun Orang Tua serta eksekusi penyesuaian jadwal 1-klik.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-amber-50 border border-amber-200/80 text-xs font-bold text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{counts.active} Menunggu Konfirmasi PJ</span>
        </div>
      </div>

      {/* Filter Tabs + Pencarian */}
      <div className="rounded-2xl bg-white/90 border border-slate-200/80 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-800 border border-blue-200 shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none ${
                    active ? 'bg-blue-100 text-blue-900' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari sesi, pelapor, kendala..."
            className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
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
          <div className="rounded-3xl bg-white/90 border border-dashed border-slate-200 p-10 text-center space-y-2 flex flex-col items-center">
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
