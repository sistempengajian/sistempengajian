import { NextResponse } from 'next/server';
import { resolveCallerAnalyticsContext } from '@/lib/analytics-scope-server';
import { redis } from '@/lib/redis';
import { processQueuedReportCardBatch } from '@/lib/whatsapp/monthlyEvaluationNotificationService';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const LOCK_KEY = 'cron:lock:dispatch-report-cards';
const LOCK_TTL_SECONDS = 28;

/**
 * Trigger awal terautentikasi dari aplikasi saat user baru memasukkan batch antrean rapor,
 * agar pesan gelombang pertama langsung mulai berjalan tanpa menunggu menit cron berikutnya.
 * Berbagi lock Redis yang sama dengan /api/cron/dispatch-report-cards.
 */
export async function POST() {
  try {
    const ctx = await resolveCallerAnalyticsContext();
    if (!ctx.isManager && !ctx.isTeacher) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const runId = `kick_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  let lockAcquired = false;

  if (redis) {
    try {
      const acquired = await redis.set(LOCK_KEY, runId, { nx: true, ex: LOCK_TTL_SECONDS });
      if (!acquired) {
        return NextResponse.json({
          success: true,
          skipped: true,
          message: 'Worker antrean rapor sedang berjalan.',
        });
      }
      lockAcquired = true;
    } catch {
      // Lanjut tanpa Redis lock
    }
  }

  try {
    const result = await processQueuedReportCardBatch({
      maxDurationMs: 22000,
      minDelayMs: 6000,
      maxDelayMs: 12000,
      maxMessagesPerRun: 5,
    });
    return NextResponse.json(result);
  } catch (err: any) {
    console.error('[ReportQueue Kick Error]:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Gagal menjalankan batch antrean awal.' },
      { status: 500 }
    );
  } finally {
    if (redis && lockAcquired) {
      try {
        const currentLock = await redis.get(LOCK_KEY);
        if (currentLock === runId) {
          await redis.del(LOCK_KEY);
        }
      } catch {
        // Ignore unlock error
      }
    }
  }
}
