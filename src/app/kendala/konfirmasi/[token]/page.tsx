import React from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { getIssueConfirmPageData } from '@/app/kendala/actions';
import IssueConfirmClientView from './IssueConfirmClientView';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Konfirmasi Kendala Sesi | Sistem Pengajian',
  description:
    'Tindak lanjut cepat laporan kendala sesi pengajian oleh PJ Wilayah langsung dari tautan WhatsApp.',
};

export default async function IssueConfirmTokenPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const pageData = await getIssueConfirmPageData(token);

  if (!pageData.success || !pageData.report || !pageData.pjUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/80 shadow-md text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200/60 shadow-2xs">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">
            Tautan Konfirmasi Kendala Tidak Berlaku
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            {pageData.error ||
              'Tautan konfirmasi kendala ini tidak valid atau telah kedaluwarsa (masa aktif 72 jam). Anda tetap dapat meninjau kendala melalui menu Jadwal.'}
          </p>
          <div className="pt-2 flex items-center justify-center gap-2">
            <Link
              href="/jadwal/kendala"
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
            >
              Buka Inbox Kendala
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
            >
              Masuk
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <IssueConfirmClientView
      token={token}
      report={pageData.report as any}
      pjUser={pageData.pjUser}
    />
  );
}
