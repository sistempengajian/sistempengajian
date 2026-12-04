import React from 'react';
import PageContainer from '@/components/ui/PageContainer';
import UnifiedRollingHub, {
  type UnifiedRollingTab,
} from '@/components/jadwal/rolling-pengajian/UnifiedRollingHub';
import { requireRollingPageContext } from '@/app/(protected)/jadwal/lib/rolling-auth';
import { getRollingPengajianList, getRollingReferenceData } from './actions';
import { getRollingJadwalBatches } from '../rolling-jadwal/actions';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Program Rolling Pengajian | Sistem Pengajian Terstruktur',
  description:
    'Pusat konfigurasi Program Pengajian Rolling, rotasi pengajar & materi, serta generator jadwal otomatis.',
};

interface PageProps {
  searchParams: Promise<{ role?: string; tab?: string }>;
}

const VALID_TABS: UnifiedRollingTab[] = ['programs', 'history', 'templates'];

export default async function RollingPengajianPage({ searchParams }: PageProps) {
  const resolvedParams = await searchParams;
  const ctx = await requireRollingPageContext(resolvedParams?.role);

  const requestedTab = resolvedParams?.tab as UnifiedRollingTab | undefined;
  const defaultTab: UnifiedRollingTab =
    requestedTab && VALID_TABS.includes(requestedTab) ? requestedTab : 'programs';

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
        defaultTab={defaultTab}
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
