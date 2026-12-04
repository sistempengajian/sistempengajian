import React from 'react';
import type { UserRole } from '@prisma/client';
import PageContainer from '@/components/ui/PageContainer';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import PjTerritoryMonitor from '@/components/presensi/PjTerritoryMonitor';
import type { RoleTabItem } from '@/components/navigation/RoleNavTabs';
import { loadPjTerritorySessions } from '../lib/presensi-queries';

interface PjMonitorServerProps {
  roleCodes: UserRole[];
  organizationId: string | null | undefined;
  availablePresensiRoles: RoleTabItem[];
}

export default async function PjMonitorServer({
  roleCodes,
  organizationId,
  availablePresensiRoles: _availablePresensiRoles,
}: PjMonitorServerProps) {
  const data = await loadPjTerritorySessions(roleCodes, organizationId);

  return (
    <PageContainer
      variant="medium"
      className="space-y-3.5 sm:space-y-4 animate-fade-in"
    >
      <ErrorBoundary sectionName="Monitor Presensi Wilayah">
        <PjTerritoryMonitor
          roleCodes={roleCodes}
          sessions={data.sessions}
          organizations={data.organizations}
          pendingLeaveTotal={data.pendingLeaveTotal}
          summary={data.summary}
        />
      </ErrorBoundary>
    </PageContainer>
  );
}
