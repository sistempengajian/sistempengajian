import React from 'react';
import PageContainer from '@/components/ui/PageContainer';
import UnifiedRollingHub from '@/components/jadwal/rolling-pengajian/UnifiedRollingHub';
import { requireRollingPageContext } from '@/app/(protected)/jadwal/lib/rolling-auth';
import {
  getRollingPengajianList,
  getRollingReferenceData,
} from '../rolling-pengajian/actions';
import { getRollingJadwalBatches } from './actions';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Riwayat & Generate Rolling | Sistem Pengajian',
  description:
    'Kelola riwayat batch jadwal rolling serta generate sesi otomatis dari Program Pengajian Rolling.',
};

interface PageProps {
  searchParams: Promise<{ role?: string }>;
}

export default async function RollingJadwalPage({ searchParams }: PageProps) {
  const resolvedParams = await searchParams;
  const ctx = await requireRollingPageContext(resolvedParams?.role);

  const [listRes, refRes, batchesRes] = await Promise.all([
    getRollingPengajianList(),
    getRollingReferenceData(),
    getRollingJadwalBatches(),
  ]);

  const referenceData = refRes.data ?? {
    classes: [],
    generations: [],
    materialRollings: [],
    teacherRollings: [],
    teachers: [],
    materials: [],
  };

  return (
    <PageContainer
      variant="medium"
      className="space-y-3.5 sm:space-y-4 animate-fade-in"
    >
      <UnifiedRollingHub
        defaultTab="history"
        initialPrograms={listRes.data || []}
        initialBatches={batchesRes.data || []}
        referenceData={referenceData}
        scopedOrganizations={ctx.scopedOrganizations}
        userOrganizationId={ctx.userOrganizationId}
        roleCodes={ctx.roleCodes}
      />
    </PageContainer>
  );
}
