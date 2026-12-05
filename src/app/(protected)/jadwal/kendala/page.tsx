import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import PageContainer from '@/components/ui/PageContainer';
import { getPjIssueReportsForCurrentUser } from '@/app/kendala/actions';
import PjIssueInboxClient from '@/components/jadwal/kendala/PjIssueInboxClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Laporan Kendala Sesi | Sistem Pengajian',
  description:
    'Halaman khusus PJ Wilayah untuk meninjau dan menindaklanjuti laporan kendala sesi pengajian.',
};

export default async function PjScheduleIssuesPage() {
  const result = await getPjIssueReportsForCurrentUser();

  if (!result.authorized) {
    return (
      <PageContainer variant="medium" className="py-8">
        <div className="bg-white/95 rounded-3xl p-6 sm:p-8 border border-slate-200/80 shadow-xs text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-50 text-rose-700 border border-rose-200/80 flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Akses Khusus PJ Wilayah
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
            Halaman konfirmasi laporan kendala hanya dapat diakses oleh PJ Kelompok, PJ Desa, PJ Daerah, atau Admin Master.
          </p>
          <div className="pt-1">
            <Link
              href="/jadwal"
              className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Jadwal</span>
            </Link>
          </div>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer
      variant="medium"
      className="space-y-3.5 sm:space-y-4 animate-fade-in"
    >
      <PjIssueInboxClient
        reports={result.reports as any}
        organizations={result.organizations}
        roleCodes={result.roleCodes}
      />
    </PageContainer>
  );
}
