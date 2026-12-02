import React from 'react';
import { redirect } from 'next/navigation';
import { getAnalyticsFilterOptions, getAnalyticsDashboardData } from './actions';
import { AnalyticsPeriod, AnalyticsScopeType } from './types';
import AnalisisClientWrapper from '@/components/analisis/AnalisisClientWrapper';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { UserX, ShieldAlert, ArrowRightLeft } from 'lucide-react';
import Link from 'next/link';

import { getEffectiveAuthUser } from '@/lib/auth';
import { buildGlobalRoleItems } from '@/lib/role-context';
import { getCachedUserRoleSignals, resolveGlobalActiveRole } from '@/lib/role-context-server';

export const metadata = {
  title: 'Analitika & Presentasi Eksekutif | Sistem Pengajian',
  description:
    'Analisis multi-skop data santri, agregasi kehadiran, ketuntasan kurikulum, evaluasi karakter, serta mode presentasi layar penuh untuk rapat pengurus.',
};

export default async function AnalisisPage({
  searchParams,
}: {
  searchParams: Promise<{
    scopeType?: string;
    scopeId?: string;
    period?: string;
    role?: string;
  }>;
}) {
  const resolvedParams = await searchParams;

  const { authUser, dbUser: user, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !user) {
    redirect('/login');
  }

  const currentUserId = effectiveUserId || user.id;

  const roleCodes = user.roles.map((r) => r.role);
  const roleSignals = await getCachedUserRoleSignals(currentUserId);
  const { items: globalRoleItems, isManager, isTeacher } = buildGlobalRoleItems({
    roleCodes,
    hasChildren: roleSignals.hasChildren,
    hasHomeroomClasses: roleSignals.hasHomeroomClasses,
    hasScheduleAssignments: roleSignals.hasScheduleAssignments,
    generationId: user.generationId,
    organizationId: user.organizationId,
  });

  const canAccess = isManager || isTeacher;

  if (!canAccess) {
    return (
      <div className="max-w-md mx-auto py-16 px-4 text-center space-y-4">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 text-center space-y-4 shadow-xs">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 mx-auto shadow-2xs">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Akses Dibatasi</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Halaman Analitika &amp; Presentasi Eksekutif hanya dapat diakses oleh Pengajar, Wali Kelas, dan Pengurus Wilayah (PJ Kelompok / Desa / Daerah).
          </p>
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 transition-colors shadow-2xs"
          >
            Kembali ke Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const availableRoleIds = globalRoleItems.map((i) => i.id);
  const { activeRole } = await resolveGlobalActiveRole({
    searchParamRole: resolvedParams.role,
    availableRoleIds,
  });

  if (activeRole === 'parent' || activeRole === 'student') {
    const preferredStaffRole = isManager ? 'manage' : 'teacher';
    const staffLabel = isManager ? 'Pengurus Wilayah' : 'Pengajar / Wali Kelas';
    return (
      <div className="max-w-md mx-auto py-16 px-4 text-center space-y-4">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 text-center space-y-4 shadow-xs">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 mx-auto shadow-2xs">
            <ArrowRightLeft className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Mode Peran Tidak Sesuai</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Anda sedang melihat sistem sebagai{' '}
            <span className="font-bold text-slate-700">
              {globalRoleItems.find((i) => i.id === activeRole)?.label || 'Santri / Wali Santri'}
            </span>
            . Modul Analitika Eksekutif hanya tersedia pada mode Pengurus atau Pengajar.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
            <Link
              href={`/analisis?role=${preferredStaffRole}`}
              className="w-full sm:w-auto inline-flex items-center justify-center rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700 transition-colors shadow-2xs"
            >
              Masuk sebagai {staffLabel}
            </Link>
            <Link
              href={`/laporan?role=${activeRole}`}
              className="w-full sm:w-auto inline-flex items-center justify-center rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-200 transition-colors"
            >
              Buka Rapor Santri
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // 2. Ambil opsi filter yang diizinkan untuk pengguna & peran aktif
  const filterOptions = await getAnalyticsFilterOptions(
    currentUserId,
    activeRole === 'teacher' ? 'teacher' : 'manage'
  );

  // Jika tidak ada kelas atau santri yang terhubung
  if (
    filterOptions.classes.length === 0 &&
    filterOptions.kelompoks.length === 0 &&
    filterOptions.desas.length === 0 &&
    filterOptions.daerahs.length === 0 &&
    filterOptions.availableStudents.length === 0
  ) {
    return (
      <div className="max-w-md mx-auto py-16 px-4 text-center space-y-4">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 text-center space-y-4 shadow-xs">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 border border-slate-200 mx-auto shadow-2xs">
            <UserX className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Belum Ada Data Terhubung</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Akun Anda belum memiliki kelas binaan atau organisasi wilayah yang ditugaskan. Hubungi administrator untuk penugasan kelas atau wilayah.
          </p>
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-white hover:bg-slate-700 transition-colors shadow-2xs"
          >
            Kembali ke Dashboard
          </Link>
        </div>
      </div>
    );
  }

  // 3. Tentukan skop & periode awal
  const validPeriods: AnalyticsPeriod[] = ['THIS_MONTH', 'LAST_MONTH', 'THIS_SEMESTER', 'ALL'];
  const targetPeriod: AnalyticsPeriod = validPeriods.includes(resolvedParams.period as AnalyticsPeriod)
    ? (resolvedParams.period as AnalyticsPeriod)
    : 'THIS_MONTH';

  let targetScopeType: AnalyticsScopeType = filterOptions.defaultScope.type;
  let targetScopeId: string | undefined = filterOptions.defaultScope.id;
  let targetSelectedClassIds: string[] | undefined = filterOptions.defaultScope.classIds;

  if (resolvedParams.scopeType && filterOptions.allowedScopeTypes.includes(resolvedParams.scopeType as AnalyticsScopeType)) {
    targetScopeType = resolvedParams.scopeType as AnalyticsScopeType;
    if (resolvedParams.scopeId) {
      targetScopeId = resolvedParams.scopeId;
      targetSelectedClassIds = targetScopeType === 'CLASS' ? [resolvedParams.scopeId] : undefined;
    } else if (targetScopeType !== filterOptions.defaultScope.type) {
      targetSelectedClassIds = undefined;
    }
  }

  // 4. Ambil data analitika awal (terjaga sesuai peran aktif)
  const activeRoleMode = activeRole === 'teacher' ? 'teacher' : 'manage';
  const initialData = await getAnalyticsDashboardData(currentUserId, {
    scopeType: targetScopeType,
    scopeId: targetScopeId,
    selectedClassIds: targetSelectedClassIds,
    period: targetPeriod,
    roleMode: activeRoleMode,
  });

  return (
    <ErrorBoundary sectionName="Analitika & Presentasi">
      <AnalisisClientWrapper
        userId={currentUserId}
        filterOptions={filterOptions}
        initialData={initialData}
        roleMode={activeRoleMode}
      />
    </ErrorBoundary>
  );
}
