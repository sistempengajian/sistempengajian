import React from 'react';
import prisma from '@/lib/prisma';
import PageContainer from '@/components/ui/PageContainer';
import MaterialRollingListView from '@/components/jadwal/rolling-materi/MaterialRollingListView';
import { requireRollingPageContext } from '@/app/(protected)/jadwal/lib/rolling-auth';
import { getMaterialRollings } from './actions';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Pustaka Template Materi Rolling | Sistem Pengajian Terstruktur',
  description: 'Konfigurasi antrean materi bergulir per pengajian, mingguan, dan bulanan.',
};

interface PageProps {
  searchParams: Promise<{ role?: string }>;
}

export default async function RollingMateriPage({ searchParams }: PageProps) {
  const resolvedParams = await searchParams;
  const ctx = await requireRollingPageContext(resolvedParams?.role);

  const [rollingsRes, generations] = await Promise.all([
    getMaterialRollings(),
    prisma.generation.findMany({
      select: { id: true, name: true, code: true },
      orderBy: { minAge: 'asc' },
    }),
  ]);

  return (
    <PageContainer
      variant="medium"
      className="space-y-3.5 sm:space-y-4 animate-fade-in"
    >
      <MaterialRollingListView
        initialRollings={rollingsRes.data || []}
        generations={generations}
        canManage={true}
        scopedOrganizations={ctx.scopedOrganizations}
        userOrganizationId={ctx.userOrganizationId}
        roleCodes={ctx.roleCodes}
      />
    </PageContainer>
  );
}
