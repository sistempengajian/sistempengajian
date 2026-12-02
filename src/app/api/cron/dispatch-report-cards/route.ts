import { NextRequest, NextResponse } from 'next/server';
import { timingSafeCompare } from '@/lib/security-utils';
import prisma from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { processQueuedReportCardBatch } from '@/lib/whatsapp/monthlyEvaluationNotificationService';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const LOCK_KEY = 'cron:lock:dispatch-report-cards';
const LOCK_TTL_SECONDS = 28;

/**
 * Endpoint Cron Scheduler Khusus Antrean Link Rapor WhatsApp (Terpisah dari Pengingat Jadwal).
 * Mendukung autentikasi Header (direkomendasikan agar CRON_SECRET tidak tertulis di URL):
 * - Authorization: Bearer <CRON_SECRET>
 * - x-cron-secret: <CRON_SECRET>
 * Serta fallback query ?key=<CRON_SECRET>.
 *
 * Ritme pengiriman: bertahap 6–12 detik per pesan dengan cutoff maksimal 22 detik per siklus
 * (~3–4 pesan/menit) agar aman dari batas timeout & deteksi spam WhatsApp.
 */
export async function GET(request: NextRequest) {
  return handleDispatchReportCards(request);
}

export async function POST(request: NextRequest) {
  return handleDispatchReportCards(request);
}

async function handleDispatchReportCards(request: NextRequest) {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret) {
    console.error('[Cron DispatchReportCards]: CRON_SECRET is not configured.');
    return NextResponse.json(
      { success: false, message: 'Server configuration error: CRON_SECRET is not configured.' },
      { status: 500 }
    );
  }

  const authHeader = request.headers.get('authorization');
  const cronHeader = request.headers.get('x-cron-secret');
  const secretParam = request.nextUrl.searchParams.get('key');

  const bearerSecret = authHeader?.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : null;

  const isAuthorized =
    (bearerSecret ? timingSafeCompare(bearerSecret, expectedSecret) : false) ||
    (cronHeader ? timingSafeCompare(cronHeader.trim(), expectedSecret) : false) ||
    (secretParam ? timingSafeCompare(secretParam.trim(), expectedSecret) : false);

  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized: Header otorisasi cron tidak valid.' },
      { status: 401 }
    );
  }

  const runId = `rc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  let lockAcquired = false;

  if (redis) {
    try {
      const acquired = await redis.set(LOCK_KEY, runId, { nx: true, ex: LOCK_TTL_SECONDS });
      if (!acquired) {
        return NextResponse.json({
          success: true,
          skipped: true,
          message: 'Siklus pengiriman rapor sebelumnya masih aktif berjalan.',
        });
      }
      lockAcquired = true;
    } catch (lockErr) {
      console.warn('[Cron DispatchReportCards] Redis lock fallback:', lockErr);
    }
  }

  try {
    // Fast-path jika tidak ada antrean REPORT_CARD
    const pendingCount = await prisma.whatsAppMessageLog.count({
      where: { messageType: 'REPORT_CARD', status: 'QUEUED' },
    });
    if (pendingCount === 0) {
      return NextResponse.json({
        success: true,
        processedCount: 0,
        sentCount: 0,
        failedCount: 0,
        remainingQueuedCount: 0,
        message: 'Tidak ada antrean link rapor yang menunggu.',
      });
    }

    const summary = await processQueuedReportCardBatch({
      maxDurationMs: 22000,
      minDelayMs: 6000,
      maxDelayMs: 12000,
      maxMessagesPerRun: 5,
    });

    return NextResponse.json(summary);
  } catch (err: any) {
    console.error('[Cron DispatchReportCards Error]:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Gagal memproses antrean WhatsApp rapor.',
      },
      { status: 500 }
    );
  } finally {
    if (redis && lockAcquired) {
      try {
        const currentLock = await redis.get(LOCK_KEY);
        if (currentLock === runId) {
          await redis.del(LOCK_KEY);
        }
      } catch (unlockErr) {
        console.warn('[Cron DispatchReportCards] Gagal melepas lock:', unlockErr);
      }
    }
  }
}
