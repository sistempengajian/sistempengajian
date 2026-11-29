import React from 'react';
import Link from 'next/link';
import { Calendar, QrCode, ArrowLeft } from 'lucide-react';
import { formatWibTime } from '@/lib/utils';
import PageContainer from '@/components/ui/PageContainer';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import ClassroomCockpit from '@/components/presensi/ClassroomCockpit';
import type { RoleTabItem } from '@/components/navigation/RoleNavTabs';
import type { RoleTabId } from '@/lib/role-context';
import {
  PresensiUserProfile,
  loadDirectSchedule,
  loadTeacherCockpitData,
  resolveCockpitTab,
} from '../lib/presensi-queries';

interface TeacherCockpitServerProps {
  userProfile: PresensiUserProfile;
  directSchedule: Awaited<ReturnType<typeof loadDirectSchedule>>;
  roleCodes: string[];
  isPengajar: boolean;
  isPjOrAdmin: boolean;
  hasDualRole: boolean;
  availablePresensiRoles: RoleTabItem[];
  activePresensiRole?: RoleTabId;
  tabParam?: string;
}

export default async function TeacherCockpitServer({
  userProfile,
  directSchedule,
  roleCodes,
  isPengajar,
  isPjOrAdmin,
  hasDualRole,
  availablePresensiRoles: _availablePresensiRoles,
  activePresensiRole,
  tabParam,
}: TeacherCockpitServerProps) {
  const data = await loadTeacherCockpitData({
    userProfile,
    directSchedule,
    roleCodes,
    isPengajar,
    isPjOrAdmin,
  });

  const isManagerView = activePresensiRole === 'manage';
  const viewerRoleTheme: 'teal' | 'sky' | 'purple' = isManagerView
    ? roleCodes.includes('ADMIN_MASTER')
      ? 'purple'
      : 'sky'
    : 'teal';

  if (!data.activeSchedule) {
    const emptyAccent =
      viewerRoleTheme === 'purple'
        ? {
            iconBg: 'bg-purple-50 text-purple-700 border-purple-200/60',
            btn: 'bg-purple-600 hover:bg-purple-700',
          }
        : viewerRoleTheme === 'sky'
        ? {
            iconBg: 'bg-blue-50 text-blue-700 border-blue-200/60',
            btn: 'bg-blue-600 hover:bg-blue-700',
          }
        : {
            iconBg: 'bg-teal-50 text-teal-700 border-teal-200/60',
            btn: 'bg-teal-600 hover:bg-teal-700',
          };

    return (
      <PageContainer variant="standard" className="space-y-4">
        <div className="bg-white/75 backdrop-blur-md p-6 rounded-3xl border border-slate-200/70 shadow-xs text-center space-y-3">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border ${emptyAccent.iconBg}`}
          >
            <Calendar className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">
            Belum Ada Sesi Pengajian Terjadwal
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Anda tidak memiliki jadwal pengajian aktif saat ini. Buat atau aktifkan jadwal di menu Jadwal Pengajian.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {isManagerView && (
              <Link
                href="/presensi?role=manage"
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Kembali ke Kendali Wilayah
              </Link>
            )}
            <Link
              href="/jadwal"
              className={`min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-white text-xs font-semibold shadow-xs transition-colors ${emptyAccent.btn}`}
            >
              Buka Kalender Jadwal
            </Link>
            {hasDualRole && (
              <Link
                href="/presensi?role=student"
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold border border-emerald-200/80 transition-colors"
              >
                <QrCode className="w-3.5 h-3.5" />
                Buka Presensi Santri
              </Link>
            )}
          </div>
        </div>
      </PageContainer>
    );
  }

  const initialCockpitTab = resolveCockpitTab(tabParam);

  return (
    <PageContainer variant="standard" className="space-y-4">
      <ErrorBoundary sectionName="Cockpit Presensi">
        <ClassroomCockpit
          key={data.activeSchedule.id}
          sessionId={data.session?.id ?? null}
          scheduleId={data.activeSchedule.id}
          scheduleTitle={data.activeSchedule.title}
          scheduleTierLevel={data.activeSchedule.tierLevel}
          organizationName={data.activeSchedule.organization?.name}
          venueName={data.activeSchedule.venuePlaceName}
          scheduleDate={data.scheduleDate}
          startTime={formatWibTime(data.activeSchedule.startTime)}
          endTime={formatWibTime(data.activeSchedule.endTime)}
          students={data.studentItems}
          materials={data.resolvedMaterials}
          initialTotalMaterials={data.totalMaterialsCount}
          initialHasMore={data.initialHasMore}
          generations={data.allGenerations}
          initialProgress={data.initialProgress}
          initialEvaluatedStudentIds={data.initialEvaluatedStudentIds}
          initialSessionEvaluations={data.initialSessionEvaluations}
          canCompleteDaerah={data.canCompleteDaerah}
          canCompleteDesa={data.canCompleteDesa}
          availableSchedules={data.availableSchedulesProp}
          isSessionActive={data.isSessionActive}
          isStandby={data.isStandby}
          isScheduleCompleted={data.activeSchedule.status === 'COMPLETED'}
          cutoffMinutes={data.cutoffMinutes}
          lateDeadlineTime={formatWibTime(
            new Date(
              data.activeSchedule.startTime.getTime() + data.cutoffMinutes * 60_000
            )
          )}
          closedAt={
            data.session?.closedAt ? data.session.closedAt.toISOString() : null
          }
          initialQrPayload={data.initialQrPayload}
          classes={data.classesProp}
          teacherInfo={data.teacherInfo}
          teachersList={data.teachersList}
          currentTeachingSummaryNotes={
            data.activeSchedule.teachingSummaryNotes || null
          }
          plannedChecklistItemIds={
            data.activeSchedule.plannedChecklistItemIds || []
          }
          previousSessionNotes={data.previousSessionNotes}
          initialTab={initialCockpitTab}
          sessionMonth={data.sessionMonth}
          sessionYear={data.sessionYear}
          initialScopeCounts={data.initialScopeCounts}
          viewerRoleTheme={viewerRoleTheme}
          showBackToTerritory={isPjOrAdmin}
        />
      </ErrorBoundary>
    </PageContainer>
  );
}
