import React from 'react';
import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import PageContainer from '@/components/ui/PageContainer';
import { requireProtectedAuth } from '@/lib/auth';
import {
  getCurrentWibMonthYear,
  resolveKurikulumMonthParam,
} from '@/lib/kurikulum-month-helpers';
import { getManageableMaterialsForWorkspace } from '@/app/(protected)/kurikulum/actions';
import KurikulumManageWorkspace, {
  type KurikulumManageTabId,
} from '@/components/kurikulum/kelola/KurikulumManageWorkspace';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Kelola Kurikulum | Sistem Pengajian Terstruktur',
  description:
    'Sub-halaman terpadu untuk menambah dan menyunting materi silabus, sub-capaian santri, serta target kurikulum bulanan.',
};

interface KurikulumKelolaPageProps {
  searchParams: Promise<{
    tab?: string;
    gen?: string;
    materialId?: string;
    itemId?: string;
    month?: string;
    year?: string;
    local?: string;
  }>;
}

const VALID_TABS: readonly KurikulumManageTabId[] = [
  'materi',
  'capaian',
  'target',
];

export default async function KurikulumKelolaPage({
  searchParams,
}: KurikulumKelolaPageProps) {
  const { dbUser: userProfile } = await requireProtectedAuth('full');
  const roleCodes = (userProfile?.roles.map((r) => r.role) || []) as string[];

  const isManager = roleCodes.some((r) =>
    ['PJ_KELOMPOK', 'PJ_DESA', 'PJ_DAERAH', 'ADMIN_MASTER'].includes(r)
  );

  if (!isManager) {
    redirect('/kurikulum');
  }

  const resolvedParams = await searchParams;
  const rawTab = (resolvedParams.tab || 'materi').toLowerCase() as KurikulumManageTabId;
  const initialTab: KurikulumManageTabId = VALID_TABS.includes(rawTab)
    ? rawTab
    : 'materi';

  const wibNow = getCurrentWibMonthYear();
  const monthFilter = resolveKurikulumMonthParam({
    rawMonth: resolvedParams.month,
    rawYear: resolvedParams.year,
    currentYear: wibNow.year,
    currentMonth: wibNow.month,
  });

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const initialMaterialId =
    resolvedParams.materialId && uuidPattern.test(resolvedParams.materialId)
      ? resolvedParams.materialId
      : null;
  const initialItemId =
    resolvedParams.itemId && uuidPattern.test(resolvedParams.itemId)
      ? resolvedParams.itemId
      : null;

  const [generations, workspaceRes] = await Promise.all([
    prisma.generation.findMany({
      orderBy: { minAge: 'asc' },
      select: { id: true, code: true, name: true },
    }),
    getManageableMaterialsForWorkspace({
      year: monthFilter.year,
      activeMaterialId: initialMaterialId,
    }),
  ]);

  let userTierLevel: 'DAERAH' | 'DESA' | 'KELOMPOK' | null = null;
  if (roleCodes.includes('ADMIN_MASTER') || roleCodes.includes('PJ_DAERAH')) {
    userTierLevel = 'DAERAH';
  } else if (roleCodes.includes('PJ_DESA')) {
    userTierLevel = 'DESA';
  } else if (roleCodes.includes('PJ_KELOMPOK')) {
    userTierLevel = 'KELOMPOK';
  }

  const requestedGen = resolvedParams.gen || 'CABERAWIT';
  const initialGenCode = generations.some((g) => g.code === requestedGen)
    ? requestedGen
    : generations[0]?.code || 'CABERAWIT';

  return (
    <PageContainer
      variant="standard"
      className="space-y-4 animate-fade-in pb-24 sm:pb-10"
    >
      <KurikulumManageWorkspace
        initialTab={initialTab}
        initialGenCode={initialGenCode}
        initialMaterialId={initialMaterialId}
        initialItemId={initialItemId}
        initialLocalOnly={resolvedParams.local === '1'}
        initialYear={monthFilter.year}
        initialMonth={monthFilter.month}
        currentWibYear={wibNow.year}
        currentWibMonth={wibNow.month}
        generations={generations}
        initialMaterials={workspaceRes.data}
        userTierLevel={userTierLevel}
        userOrganizationId={userProfile?.organization?.id || null}
        userOrganizationName={userProfile?.organization?.name || ''}
        roleCodes={roleCodes}
      />
    </PageContainer>
  );
}
