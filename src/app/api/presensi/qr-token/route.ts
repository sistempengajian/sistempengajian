import { NextRequest, NextResponse } from 'next/server';
import { getEffectiveAuthUser } from '@/lib/auth';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import prisma from '@/lib/prisma';
import { generateQrPayload } from '@/lib/totp';
import type { UserRole } from '@prisma/client';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const sessionId = searchParams.get('sessionId');

    if (!sessionId) {
      return NextResponse.json(
        { success: false, message: 'Session ID diperlukan' },
        { status: 400 }
      );
    }

    const { authUser, dbUser: userProfile } = await getEffectiveAuthUser();

    if (!authUser || !userProfile) {
      return NextResponse.json(
        { success: false, message: 'Tidak terautentikasi' },
        { status: 401 }
      );
    }

    const session = await prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        dynamicQrSecret: true,
        qrRefreshSeconds: true,
        isActive: true,
        schedule: {
          select: {
            organizationId: true,
            teachers: { select: { teacherId: true } },
            class: { select: { homeroomTeacherId: true } },
            targetClasses: {
              select: { class: { select: { homeroomTeacherId: true } } },
            },
          },
        },
      },
    });

    if (!session || !session.isActive) {
      return NextResponse.json(
        {
          success: false,
          message: 'Sesi presensi telah ditutup atau tidak ditemukan.',
        },
        { status: 200 }
      );
    }

    const roleCodes = userProfile.roles.map((r) => r.role as UserRole);
    const isPjOrAdmin = roleCodes.some((rc) =>
      ['PJ_KELOMPOK', 'PJ_DESA', 'PJ_DAERAH', 'ADMIN_MASTER'].includes(rc)
    );

    let isAuthorized = false;
    if (isPjOrAdmin) {
      const scopedOrgIds = await getScopedOrganizationIds(
        roleCodes,
        userProfile.organizationId
      );
      if (scopedOrgIds === null || scopedOrgIds.includes(session.schedule.organizationId)) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      const isAssigned =
        session.schedule.teachers.some((t) => t.teacherId === userProfile.id) ||
        session.schedule.class?.homeroomTeacherId === userProfile.id ||
        session.schedule.targetClasses.some(
          (tc) => tc.class?.homeroomTeacherId === userProfile.id
        );
      isAuthorized = isAssigned;
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Anda tidak memiliki akses ke QR sesi ini.' },
        { status: 403 }
      );
    }

    const payload = generateQrPayload(
      session.id,
      session.dynamicQrSecret,
      session.qrRefreshSeconds
    );

    return NextResponse.json(
      {
        success: true,
        sessionId: session.id,
        ...payload,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (error) {
    console.error('Error in GET /api/presensi/qr-token:', error);
    return NextResponse.json(
      { success: false, message: 'Gagal memproses token QR' },
      { status: 500 }
    );
  }
}
