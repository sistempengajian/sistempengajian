import React from 'react';
import PageContainer from '@/components/ui/PageContainer';
import TeacherRollingListView from '@/components/jadwal/rolling-pengajar/TeacherRollingListView';
import { requireRollingPageContext } from '@/app/(protected)/jadwal/lib/rolling-auth';
import { getTeacherRollings } from './actions';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Pustaka Template Pengajar Rolling | Sistem Pengajian Terstruktur',
  description: 'Konfigurasi antrean dewan pengajar/ustadz bergulir per pengajian, mingguan, dan bulanan.',
};

interface PageProps {
  searchParams: Promise<{ role?: string }>;
}

export default async function RollingPengajarPage({ searchParams }: PageProps) {
  const resolvedParams = await searchParams;
  const ctx = await requireRollingPageContext(resolvedParams?.role);

  const rollingsRes = await getTeacherRollings();

  return (
    <PageContainer
      variant="medium"
      className="space-y-3.5 sm:space-y-4 animate-fade-in"
    >
      <TeacherRollingListView
        initialRollings={rollingsRes.data || []}
        canManage={true}
        scopedOrganizations={ctx.scopedOrganizations}
        userOrganizationId={ctx.userOrganizationId}
        roleCodes={ctx.roleCodes}
      />
    </PageContainer>
  );
}
