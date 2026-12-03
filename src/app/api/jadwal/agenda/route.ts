import { NextRequest, NextResponse } from 'next/server';
import { getEffectiveAuthUser } from '@/lib/auth';
import type { RoleTabId } from '@/components/navigation/RoleNavTabs';
import {
  buildUserJadwalContext,
  fetchAgendaCursorSchedules,
} from '@/app/(protected)/jadwal/lib/jadwal-queries';

const VALID_TIME_RANGES = ['UPCOMING', 'PAST', 'ALL'] as const;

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
    const rawTimeRange = searchParams.get('timeRange') || 'PAST';
    const cursorStartTimeIso = searchParams.get('cursorStartTime');
    const cursorId = searchParams.get('cursorId');
    const limitParam = Number(searchParams.get('limit') || '20');

    const timeRange = (VALID_TIME_RANGES as readonly string[]).includes(rawTimeRange)
      ? (rawTimeRange as (typeof VALID_TIME_RANGES)[number])
      : 'PAST';

    const ctx = await buildUserJadwalContext(dbUser, effectiveUserId);
    const allowedRoleIds = ctx.availableRoles.map((r) => r.id);
    const targetRole: RoleTabId | null = requestedRole
      ? allowedRoleIds.includes(requestedRole)
        ? requestedRole
        : null
      : allowedRoleIds[0] || null;

    if (!targetRole) {
      return NextResponse.json(
        { ok: false, error: 'Akses peran jadwal ditolak.' },
        { status: 403 }
      );
    }

    const result = await fetchAgendaCursorSchedules({
      roleId: targetRole,
      config: ctx.roleConfigs[targetRole],
      actorUserId: effectiveUserId,
      timeRange,
      cursorStartTimeIso,
      cursorId,
      limit: Number.isFinite(limitParam) ? limitParam : 20,
    });

    return NextResponse.json({
      ok: true,
      roleId: targetRole,
      timeRange,
      items: result.items,
      hasMore: result.hasMore,
      nextCursor: result.nextCursor,
    });
  } catch (err: any) {
    console.error('[GET /api/jadwal/agenda] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat lanjutan agenda jadwal.' },
      { status: 500 }
    );
  }
}
