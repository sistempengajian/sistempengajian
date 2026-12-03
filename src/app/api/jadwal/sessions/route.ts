import { NextRequest, NextResponse } from 'next/server';
import { getEffectiveAuthUser } from '@/lib/auth';
import type { RoleTabId } from '@/components/navigation/RoleNavTabs';
import {
  buildUserJadwalContext,
  getCachedPendingScheduleIssuesCount,
  getCachedRoleSchedulesForMonths,
} from '@/app/(protected)/jadwal/lib/jadwal-queries';
import {
  getCurrentWibYearMonth,
  parseYearMonth,
} from '@/app/(protected)/jadwal/lib/jadwal-window-utils';

export async function GET(request: NextRequest) {
  try {
    const { authUser, dbUser, effectiveUserId } = await getEffectiveAuthUser();
    if (!authUser || !dbUser || !effectiveUserId) {
      return NextResponse.json(
        { ok: false, error: 'Tidak terautentikasi.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const requestedRole = searchParams.get('role') as RoleTabId | null;
    const monthsRaw = searchParams.get('months') || searchParams.get('month') || '';

    const ctx = await buildUserJadwalContext(dbUser, effectiveUserId);
    const allowedRoleIds = ctx.availableRoles.map((r) => r.id);
    const targetRole: RoleTabId =
      requestedRole && allowedRoleIds.includes(requestedRole)
        ? requestedRole
        : requestedRole
          ? (null as any)
          : allowedRoleIds[0];

    if (!targetRole) {
      return NextResponse.json(
        { ok: false, error: 'Akses peran jadwal ditolak.' },
        { status: 403 }
      );
    }

    const parsedMonths = Array.from(
      new Set(
        monthsRaw
          .split(',')
          .map((m) => parseYearMonth(m)?.key)
          .filter((v): v is string => Boolean(v))
      )
    ).slice(0, 6);

    const targetMonths =
      parsedMonths.length > 0 ? parsedMonths : [getCurrentWibYearMonth()];

    const config = ctx.roleConfigs[targetRole];
    const [bundle, pendingIssuesTotalCount] = await Promise.all([
      getCachedRoleSchedulesForMonths({
        roleId: targetRole,
        config,
        actorUserId: effectiveUserId,
        yearMonths: targetMonths,
      }),
      targetRole === 'manage' && ctx.isManager
        ? getCachedPendingScheduleIssuesCount({
            isManager: ctx.isManager,
            scopedOrgIds: ctx.scopedOrgIds,
          })
        : Promise.resolve(0),
    ]);

    return NextResponse.json({
      ok: true,
      roleId: targetRole,
      loadedMonths: bundle.loadedMonths,
      schedules: bundle.schedules,
      canManage: config.canManage,
      canPropose: config.canPropose,
      userTierLevel: config.userTierLevel,
      headerTitle: config.headerTitle,
      headerSubtitle: config.headerSubtitle,
      pendingIssuesTotalCount,
    });
  } catch (err: any) {
    console.error('[GET /api/jadwal/sessions] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat sesi jadwal.' },
      { status: 500 }
    );
  }
}
