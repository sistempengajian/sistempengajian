'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Calendar, Inbox } from 'lucide-react';
import IssueResolutionPanel, {
  type IssueReportRecordForPj,
} from '@/components/jadwal/kendala/IssueResolutionPanel';
import { getBaseDisplayName } from '@/lib/student-name';

interface IssueConfirmClientViewProps {
  token: string;
  report: IssueReportRecordForPj & {
    schedule: IssueReportRecordForPj['schedule'] & {
      issueReports?: Array<{
        id: string;
        description: string;
        reporterRole: string;
        createdAt: string | Date;
        reporter: { id: string; fullName: string; nickname?: string | null };
      }>;
    };
  };
  pjUser: {
    id: string;
    fullName: string;
    nickname?: string | null;
  };
}

export default function IssueConfirmClientView({
  token,
  report,
  pjUser,
}: IssueConfirmClientViewProps) {
  const router = useRouter();
  const siblingReports = (report.schedule.issueReports || []).filter(
    (r) => r.id !== report.id
  );

  return (
    <div className="min-h-screen bg-slate-50 py-6 px-3 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="rounded-3xl bg-white border border-slate-200/90 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900">
                Konfirmasi Kendala Sesi (PJ)
              </h1>
              <p className="text-xs text-slate-600 truncate">
                Peninjau: {getBaseDisplayName(pjUser)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/jadwal/kendala"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
            >
              <Inbox className="w-3.5 h-3.5" />
              <span>Semua Kendala</span>
            </Link>
            <Link
              href="/jadwal"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 text-xs font-bold transition-colors"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Jadwal</span>
            </Link>
          </div>
        </div>

        <IssueResolutionPanel
          report={report}
          confirmToken={token}
          onResolved={() => router.refresh()}
        />

        {siblingReports.length > 0 && (
          <div className="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 space-y-2.5 shadow-2xs">
            <h2 className="text-xs sm:text-sm font-bold text-slate-900">
              Laporan Tambahan pada Sesi yang Sama ({siblingReports.length})
            </h2>
            <p className="text-xs text-slate-500">
              Laporan di bawah ini digabung tanpa mengirim notifikasi WA berulang.
            </p>
            <div className="space-y-2">
              {siblingReports.map((s) => (
                <div
                  key={s.id}
                  className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3 text-xs space-y-1"
                >
                  <p className="font-bold text-slate-800">
                    {getBaseDisplayName(s.reporter)} ({s.reporterRole})
                  </p>
                  <p className="text-slate-700 leading-relaxed">{s.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
