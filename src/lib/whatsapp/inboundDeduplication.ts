import prisma from '@/lib/prisma';
import { redis } from '@/lib/redis';

// =========================================================================
// DEDUPLIKASI INBOUND MESSAGE ID (TTL 10 Menit / 600 Detik)
// Mencegah double-reply akibat re-delivery webhook otomatis oleh WAHA / Gateway
// =========================================================================

const DEDUP_TTL_MS = 10 * 60 * 1000; // 10 menit
const inMemoryDedupMap = new Map<string, number>();

/**
 * Memeriksa apakah pesan masuk dengan ID tertentu adalah duplikat.
 * Menggunakan arsitektur 2 lapis:
 * - Lapis 1: In-Memory Map (TTL 10 menit) dengan auto-pruning saat > 500 entri
 * - Lapis 2: Upstash Redis atomic SET ... NX EX 600 (jika Redis terkonfigurasi)
 *
 * @param messageId ID pesan unik dari gateway (stanzaId / payload.id)
 * @returns true jika pesan duplikat (sudah pernah diterima), false jika pesan baru
 */
export async function isDuplicateInboundMessage(messageId?: string | null): Promise<boolean> {
  if (!messageId || typeof messageId !== 'string') {
    return false;
  }

  const cleanId = messageId.trim();
  if (!cleanId) return false;

  const now = Date.now();

  // Pruning memory map jika sudah melebihi 500 entri untuk mencegah memory leak
  if (inMemoryDedupMap.size > 500) {
    for (const [key, timestamp] of inMemoryDedupMap.entries()) {
      if (now - timestamp > DEDUP_TTL_MS) {
        inMemoryDedupMap.delete(key);
      }
    }
  }

  // Lapis 1: Cek cache in-memory lokal
  const cachedTime = inMemoryDedupMap.get(cleanId);
  if (cachedTime && now - cachedTime < DEDUP_TTL_MS) {
    return true;
  }

  // Lapis 2: Cek & Set atomik di Upstash Redis (Distributed Lock / NX)
  if (redis) {
    try {
      // SET wa:dedup:msg:<messageId> 1 EX 600 NX
      // Mengembalikan 'OK' jika key baru berhasil dibuat, atau null jika key sudah ada
      const setResult = await redis.set(`wa:dedup:msg:${cleanId}`, '1', {
        ex: 600, // 10 menit TTL
        nx: true,
      });

      if (setResult === null) {
        // Berarti key sudah dibuat oleh instance serverless lain -> DUPLIKAT
        inMemoryDedupMap.set(cleanId, now);
        return true;
      }
    } catch (redisErr) {
      console.warn('[WhatsApp Inbound Dedup] Peringatan saat akses Upstash Redis:', redisErr);
      // Fallback tenang ke Lapis 1 tanpa memutus alur webhook
    }
  }

  // Pesan baru belum pernah diproses, catat di in-memory map
  inMemoryDedupMap.set(cleanId, now);
  return false;
}

/**
 * Helper untuk pengujian / simulasi pembersihan cache deduplikasi
 */
export function resetInboundDeduplicationCache(): void {
  inMemoryDedupMap.clear();
  dailyDefaultReplyMap.clear();
}

// =========================================================================
// BATASAN JAWABAN DEFAULT HARIAN (MAKSIMAL 1X PER HARI KALENDER WIB)
// Mencegah bot membalas pesan di luar kata kunci dengan jawaban default
// lebih dari 1 kali dalam satu hari yang sama (00:00 - 23:59 WIB).
// =========================================================================

export type DailyDefaultReplyScope = 'direct' | 'group';

const dailyDefaultReplyMap = new Map<string, { dateKey: string; timestamp: number }>();

const jakartaDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Mengembalikan tanggal kalender WIB dalam format YYYY-MM-DD (mis. "2026-12-02").
 */
export function getJakartaDateKey(date: Date = new Date()): string {
  return jakartaDateFormatter.format(date);
}

/**
 * Mengembalikan timestamp awal hari kalender WIB (00:00:00+07:00).
 */
export function getJakartaStartOfDay(date: Date = new Date()): Date {
  const dateKey = getJakartaDateKey(date);
  return new Date(`${dateKey}T00:00:00+07:00`);
}

function getSecondsUntilJakartaMidnight(date: Date = new Date()): number {
  const startOfDayMs = getJakartaStartOfDay(date).getTime();
  const nextMidnightMs = startOfDayMs + 24 * 60 * 60 * 1000;
  return Math.max(60, Math.ceil((nextMidnightMs - date.getTime()) / 1000));
}

export function getDailyDefaultTemplateCode(scope: DailyDefaultReplyScope): string {
  return scope === 'group' ? 'INBOUND_GROUP_DEFAULT_FALLBACK' : 'INBOUND_DEFAULT_FALLBACK';
}

export function buildDailyDefaultReplyToken(
  scope: DailyDefaultReplyScope,
  identityKey: string,
  date: Date = new Date()
): string {
  const templateCode = getDailyDefaultTemplateCode(scope);
  const dateKey = getJakartaDateKey(date);
  return `${templateCode}:${dateKey}:${identityKey.trim()}`.slice(0, 250);
}

function buildDailyRedisKey(
  scope: DailyDefaultReplyScope,
  dateKey: string,
  identityKey: string
): string {
  const sanitized = identityKey.trim().replace(/[^a-zA-Z0-9:@._-]/g, '_');
  return `wa:daily-default:${scope}:${dateKey}:${sanitized}`;
}

export interface AcquireDailyDefaultSlotParams {
  scope: DailyDefaultReplyScope;
  identityKey: string;
  recipientUserId?: string | null;
  recipientPhoneVariants?: string[];
  date?: Date;
  checkExistingLog?: (query: {
    templateCode: string;
    magicToken: string;
    startOfDayWIB: Date;
  }) => Promise<boolean>;
}

/**
 * Mengklaim slot balasan default harian (maksimal 1x/hari WIB per pengirim/grup).
 * Menggunakan 3 lapis: In-Memory -> Upstash Redis SET NX -> Database WhatsAppMessageLog.
 */
export async function acquireDailyDefaultReplySlot(
  params: AcquireDailyDefaultSlotParams
): Promise<{
  allowed: boolean;
  dateKey: string;
  magicToken: string;
  templateCode: string;
}> {
  const now = params.date ?? new Date();
  const dateKey = getJakartaDateKey(now);
  const templateCode = getDailyDefaultTemplateCode(params.scope);
  const cleanIdentity = params.identityKey.trim();

  if (!cleanIdentity) {
    return { allowed: false, dateKey, magicToken: '', templateCode };
  }

  const magicToken = buildDailyDefaultReplyToken(params.scope, cleanIdentity, now);
  const cacheKey = `${params.scope}:${dateKey}:${cleanIdentity}`;
  const nowMs = now.getTime();

  // Prune entri lama agar ukuran map tetap terjaga
  if (dailyDefaultReplyMap.size > 500) {
    for (const [key, entry] of dailyDefaultReplyMap.entries()) {
      if (entry.dateKey !== dateKey || nowMs - entry.timestamp > 26 * 60 * 60 * 1000) {
        dailyDefaultReplyMap.delete(key);
      }
    }
  }

  // Lapis 1: Cek & klaim sinkron in-memory
  if (dailyDefaultReplyMap.has(cacheKey)) {
    return { allowed: false, dateKey, magicToken, templateCode };
  }
  dailyDefaultReplyMap.set(cacheKey, { dateKey, timestamp: nowMs });

  // Lapis 2: Cek & klaim atomik di Upstash Redis (berakhir setelah pergantian hari WIB)
  if (redis) {
    try {
      const redisKey = buildDailyRedisKey(params.scope, dateKey, cleanIdentity);
      const ttlSeconds = getSecondsUntilJakartaMidnight(now) + 300;
      const setResult = await redis.set(redisKey, '1', {
        ex: ttlSeconds,
        nx: true,
      });

      if (setResult === null) {
        return { allowed: false, dateKey, magicToken, templateCode };
      }
    } catch (redisErr) {
      console.warn('[WhatsApp DailyDefaultLimit] Peringatan saat akses Redis:', redisErr);
    }
  }

  // Lapis 3: Verifikasi persisten di PostgreSQL agar aman setelah serverless cold start
  const startOfDayWIB = getJakartaStartOfDay(now);
  let alreadySentInDb = false;

  if (params.checkExistingLog) {
    alreadySentInDb = await params.checkExistingLog({
      templateCode,
      magicToken,
      startOfDayWIB,
    });
  } else {
    try {
      const orConditions: Array<Record<string, unknown>> = [{ magicToken }];
      if (params.recipientUserId) {
        orConditions.push({
          templateCode,
          recipientUserId: params.recipientUserId,
        });
      }
      if (params.recipientPhoneVariants && params.recipientPhoneVariants.length > 0) {
        orConditions.push({
          templateCode,
          recipientPhone: { in: params.recipientPhoneVariants },
        });
      }

      const existing = await prisma.whatsAppMessageLog.findFirst({
        where: {
          createdAt: { gte: startOfDayWIB },
          status: { in: ['SENT', 'DELIVERED', 'READ', 'SENDING', 'QUEUED'] },
          OR: orConditions as any,
        },
        select: { id: true },
      });
      alreadySentInDb = Boolean(existing);
    } catch (dbErr) {
      console.warn('[WhatsApp DailyDefaultLimit] Peringatan saat cek DB log:', dbErr);
    }
  }

  if (alreadySentInDb) {
    return { allowed: false, dateKey, magicToken, templateCode };
  }

  return { allowed: true, dateKey, magicToken, templateCode };
}

/**
 * Melepas slot harian apabila pengiriman melalui gateway benar-benar gagal (error jaringan/WAHA),
 * agar gangguan sesaat tidak menghabiskan kuota 1x/hari pengguna.
 */
export async function releaseDailyDefaultReplySlot(params: {
  scope: DailyDefaultReplyScope;
  identityKey: string;
  date?: Date;
}): Promise<void> {
  const now = params.date ?? new Date();
  const dateKey = getJakartaDateKey(now);
  const cleanIdentity = params.identityKey.trim();
  if (!cleanIdentity) return;

  const cacheKey = `${params.scope}:${dateKey}:${cleanIdentity}`;
  dailyDefaultReplyMap.delete(cacheKey);

  if (redis) {
    try {
      await redis.del(buildDailyRedisKey(params.scope, dateKey, cleanIdentity));
    } catch {
      // Abaikan error saat rollback lock
    }
  }
}

export function resetDailyDefaultReplyCache(): void {
  dailyDefaultReplyMap.clear();
}
