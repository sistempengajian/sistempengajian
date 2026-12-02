import fs from 'fs';
import path from 'path';
import prisma from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { whatsAppClient } from './WhatsAppClient';
import {
  isDuplicateInboundMessage,
  acquireDailyDefaultReplySlot,
  releaseDailyDefaultReplySlot,
} from './inboundDeduplication';
import {
  getUpcomingWeekRangeWIB,
  getGroupOrganizationScope,
  formatWeeklySessionItem,
} from './groupScheduleNotificationService';
import { loadPlannedChecklistItemsById } from './scheduleMaterialFormatter';
import { handleGroupMaterialInquiry } from './materialInquiryService';
import { isWhatsAppGroupJid, getBaseAppUrl } from './utils';
import { getBaseDisplayName } from '@/lib/student-name';

export interface GroupInboundPayload {
  groupId: string;
  senderParticipant?: string;
  text: string;
  mentionedJids?: string[];
  messageId?: string;
  fromMe?: boolean;
}

export interface GroupInboundResult {
  handled: boolean;
  action?:
    | 'BAYAR_KAS'
    | 'JADWAL_HARI_INI'
    | 'JADWAL_MINGGUAN'
    | 'JADWAL_BESOK'
    | 'MATERI_BULANAN'
    | 'PENGAJAR_HARI_INI'
    | 'LOKASI_PENGAJIAN'
    | 'KONTAK_PENGURUS'
    | 'IZIN_INFO'
    | 'MENU_BANTUAN'
    | 'COOLDOWN_ACTIVE'
    | 'IGNORED_NOT_MENTIONED'
    | 'IGNORED_UNREGISTERED'
    | 'RATE_LIMITED'
    | 'DUPLICATE_MESSAGE';
  replySent?: boolean;
  replyMessage?: string;
  groupId?: string;
}

// In-memory + Redis distributed rate limiter spam ketukan cepat per grup (maksimal 1 balasan bot per 4 detik di grup yang sama)
const recentGroupReplies = new Map<string, number>();

async function isGroupRateLimited(groupId: string): Promise<boolean> {
  const cleanGroupId = groupId.replace(/[^a-zA-Z0-9_-]/g, '');
  const now = Date.now();

  // 1. Cek Lapis 1 (In-Memory Map)
  const lastTime = recentGroupReplies.get(groupId);
  if (lastTime && now - lastTime < 4000) {
    return true;
  }

  // 2. Cek Lapis 2 (Upstash Redis Distributed Lock dengan TTL 4s)
  if (redis && cleanGroupId) {
    try {
      const setResult = await redis.set(`wa:ratelimit:group:${cleanGroupId}`, '1', {
        ex: 4, // 4 detik
        nx: true,
      });

      if (setResult === null) {
        recentGroupReplies.set(groupId, now);
        return true;
      }
    } catch (redisErr) {
      console.warn('[WhatsApp Group RateLimit] Peringatan saat akses Redis rate limit:', redisErr);
      // Fallback tenang ke Lapis 1
    }
  }

  recentGroupReplies.set(groupId, now);

  if (recentGroupReplies.size > 200) {
    for (const [k, v] of recentGroupReplies.entries()) {
      if (now - v > 60000) recentGroupReplies.delete(k);
    }
  }

  return false;
}

// =========================================================================
// SISTEM COOLDOWN 1 JAM PER PERINTAH DI GRUP
// Mencegah anggota grup melakukan perintah yang sama berulang kali
// jika sebelumnya sudah diminta oleh anggota lain dalam 1 jam terakhir.
// =========================================================================
export const GROUP_COMMAND_COOLDOWN_MS = 60 * 60 * 1000; // 1 Jam (3.600.000 ms)
export const groupCommandCooldowns = new Map<string, number>();
const groupCommandWarningTimes = new Map<string, number>();

const ACTION_LABELS: Record<string, string> = {
  BAYAR_KAS: 'Pembayaran Kas / QRIS',
  JADWAL_HARI_INI: 'Jadwal Hari Ini',
  JADWAL_MINGGUAN: 'Jadwal Mingguan',
  JADWAL_BESOK: 'Jadwal Besok',
  MATERI_BULANAN: 'Target Kurikulum Bulan Ini',
  PENGAJAR_HARI_INI: 'Informasi Pengajar Bertugas',
  LOKASI_PENGAJIAN: 'Lokasi Pengajian',
  KONTAK_PENGURUS: 'Kontak Pengurus',
  IZIN_INFO: 'Panduan Izin Santri',
  MENU_BANTUAN: 'Menu Bantuan Bot',
};

/**
 * Mengambil file QRIS Barcode dalam format Data URL (base64) atau URL absolut
 */
export function getQrisImageUrl(): string {
  try {
    const filePath = path.join(process.cwd(), 'public', 'images', 'qris-kas.jpeg');
    if (fs.existsSync(filePath)) {
      const base64Data = fs.readFileSync(filePath).toString('base64');
      return `data:image/jpeg;base64,${base64Data}`;
    }
  } catch (err) {
    console.warn('[QRIS] Gagal membaca gambar lokal:', err);
  }
  const baseUrl = getBaseAppUrl();
  return `${baseUrl}/images/qris-kas.jpeg`;
}

/**
 * Format tanggal dalam Bahasa Indonesia (Asia/Jakarta)
 */
function formatIndonesianDateWIB(date: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(date);
}

/**
 * Format jam dalam Bahasa Indonesia (Asia/Jakarta)
 */
function formatIndonesianTimeWIB(date: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(date);
}

/**
 * Menghitung rentang waktu 1 hari penuh (00:00:00 - 23:59:59.999 WIB)
 */
function getDayRangeWIB(targetDate = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const [y, m, d] = formatter.format(targetDate).split('-');
  const startOfDay = new Date(`${y}-${m}-${d}T00:00:00+07:00`);
  const endOfDay = new Date(`${y}-${m}-${d}T23:59:59.999+07:00`);
  return { startOfDay, endOfDay, dateIso: `${y}-${m}-${d}` };
}

/**
 * Mengekstrak seluruh daftar JID yang di-mention dari berbagai struktur payload webhook WhatsApp / WAHA
 */
export function extractMentionedJids(payload: any): string[] {
  const result = new Set<string>();
  const add = (arr: any) => {
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (typeof item === 'string' && item.trim()) {
          result.add(item.trim());
        }
      }
    }
  };

  add(payload?.payload?.mentionedJidList);
  add(payload?.payload?._data?.mentionedJidList);
  add(payload?.payload?._data?.message?.extendedTextMessage?.contextInfo?.mentionedJid);
  add(payload?.payload?.contextInfo?.mentionedJid);
  add(payload?.payload?.mentionedJids);
  add(payload?.payload?.mentionedIds);
  add(payload?.payload?._data?.mentionedIds);
  add(payload?.payload?._data?.message?.extendedTextMessage?.contextInfo?.mentionedJids);
  add(payload?.mentionedJidList);
  add(payload?.mentionedJids);
  add(payload?.mentionedIds);
  add(payload?.contextInfo?.mentionedJid);

  return Array.from(result);
}

/**
 * Memeriksa apakah bot di-tag/mention secara valid di pesan grup WhatsApp.
 * Aturan Anti-Spam: Bot HANYA akan merespon jika ditag secara eksplisit:
 * 1. Melalui fitur tag WhatsApp native (mentionedJidList berisi nomor / LID bot)
 * 2. Menyertakan tag nomor bot (@6285165868482 / @085165868482 atau WHATSAPP_BOT_NUMBER)
 * 3. Menyertakan tag keyword resmi (@no_bot / @bot / @asisten / @pengajian / @sipanji)
 * 4. Awalan slash / dot / bang command grup (/bot, /jadwal, /kas, /menu, .jadwal, !bot)
 */
export function isBotMentionedInGroup(
  text: string,
  mentionedJids: string[] = [],
  customBotIdentifiers: string[] = []
): boolean {
  const envBotNumber = process.env.WHATSAPP_BOT_NUMBER || '';
  const initialIdentifiers = [
    '6285165868482',
    '214006056919268',
    envBotNumber,
    ...customBotIdentifiers,
  ].filter(Boolean);

  const botIdentifiers = new Set<string>(initialIdentifiers);
  if (envBotNumber) {
    const digits = envBotNumber.replace(/\D/g, '');
    if (digits) {
      botIdentifiers.add(digits);
      if (digits.startsWith('0')) botIdentifiers.add('62' + digits.slice(1));
      if (digits.startsWith('62')) botIdentifiers.add('0' + digits.slice(2));
    }
  }

  const botIdArray = Array.from(botIdentifiers);

  // 1. Cek dari daftar JID yang di-tag resmi oleh WhatsApp (mentionedJidList)
  if (Array.isArray(mentionedJids) && mentionedJids.length > 0) {
    const isTag = mentionedJids.some((jid) =>
      botIdArray.some((botId) => {
        const cleanId = botId.replace(/\D/g, '');
        return jid.includes(botId) || (cleanId && jid.includes(cleanId));
      })
    );
    if (isTag) return true;
  }

  const clean = text.toLowerCase();

  // 2. Cek mention nomor telepon bot dalam teks (misal: @6285165868482, @085165868482, @85165868482)
  const mentionsBotNumber = botIdArray.some((botId) => {
    const digits = botId.replace(/\D/g, '');
    if (digits.length < 8) return false;
    const localFormat = digits.startsWith('62') ? '0' + digits.slice(2) : digits;
    const shortFormat = digits.startsWith('62') ? digits.slice(2) : digits;
    return (
      clean.includes(`@${digits}`) ||
      clean.includes(`@${localFormat}`) ||
      clean.includes(`@${shortFormat}`) ||
      clean.includes(`@+${digits}`)
    );
  });
  if (mentionsBotNumber) return true;

  // 3. Cek mention keyword bot resmi: @no_bot, @bot, @nobot, @asisten, @pengajian, @sistem, @admin, @sipanji
  const botKeywordRegex = /@\b(bot|no_bot|nobot|asisten|pengajian|sistem|admin|sipanji)\b/i;
  if (botKeywordRegex.test(clean)) {
    return true;
  }

  // 4. Perintah awalan slash / bang / dot di grup: /bot, /jadwal, /kas, /menu, .jadwal, !bot
  const commandPrefixRegex = /^[/!.](bot|jadwal|kas|bayar|qris|menu|bantuan|info|lokasi|pengajar|ustadz|materi|kurikulum)\b/i;
  if (commandPrefixRegex.test(clean.trim())) {
    return true;
  }

  return false;
}

/**
 * Membersihkan awalan tag / mention dari isi pesan
 */
export function cleanGroupQuery(text: string): string {
  return text
    .replace(/@\S+/g, ' ')
    .replace(/^[/!.]\S+/g, ' ')
    .replace(/\b(asisten|bot|no_bot|nobot|pengajian|sistem|admin|sipanji)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Memproses pesan masuk dari Grup WhatsApp
 */
export async function processGroupInboundWhatsAppMessage(
  payload: GroupInboundPayload
): Promise<GroupInboundResult> {
  // 0a. Proteksi Deduplikasi Pesan Masuk Grup (Anti Double-Reply dari WAHA / Gateway Re-delivery)
  if (payload.messageId && (await isDuplicateInboundMessage(payload.messageId))) {
    console.log(`[WhatsApp Group Inbound] 🛑 Pesan grup diabaikan karena messageId duplikat: ${payload.messageId}`);
    return {
      handled: false,
      action: 'DUPLICATE_MESSAGE',
      replySent: false,
      groupId: payload.groupId,
    };
  }

  // 0b. Proteksi Anti-Loop: Abaikan pesan dari akun bot sendiri
  if (payload.fromMe === true) {
    return { handled: false, action: 'IGNORED_NOT_MENTIONED' };
  }

  const groupId = (payload.groupId || '').trim();
  if (!isWhatsAppGroupJid(groupId)) {
    return { handled: false, action: 'IGNORED_UNREGISTERED' };
  }

  // 1. Validasi apakah Grup terdaftar pada sistem (Jenjang Generasi atau Kelas)
  const groupVariants = [
    groupId,
    groupId.replace(/@g\.us$/, ''),
    groupId.endsWith('@g.us') ? groupId : `${groupId}@g.us`,
  ];

  const allGenerationsInGroup = await prisma.generation.findMany({
    where: { whatsappGroupId: { in: groupVariants } },
    include: {
      _count: {
        select: {
          users: {
            where: {
              roles: { some: { role: 'SANTRI' } },
              status: 'ACTIVE',
            },
          },
        },
      },
    },
    orderBy: { minAge: 'asc' },
  });

  const activeGenerationsInGroup = allGenerationsInGroup.filter((g) => g._count.users > 0);
  const relevantGenerations = activeGenerationsInGroup.length > 0 ? activeGenerationsInGroup : allGenerationsInGroup;
  const generation = relevantGenerations[0] || null;
  const generationIds = relevantGenerations.map((g) => g.id);

  const registeredClass =
    relevantGenerations.length === 0
      ? await prisma.class.findFirst({
          where: { whatsappGroupId: { in: groupVariants } },
          include: { generation: true, organization: true },
        })
      : null;

  if (relevantGenerations.length === 0 && !registeredClass) {
    console.warn(`[WhatsApp Group Inbound] 🛑 Grup ${groupId} diabaikan: ID grup belum ditautkan pada Jenjang Generasi maupun Kelas di database.`);
    return { handled: false, action: 'IGNORED_UNREGISTERED' };
  }

  const isCombinedGroup = relevantGenerations.length > 1;
  const groupTargetName = isCombinedGroup
    ? relevantGenerations.map((g) => g.name).join(', ')
    : generation?.name || registeredClass?.name || 'Pengajian';
  const generationId = generation?.id || registeredClass?.generationId || null;
  const classId = registeredClass?.id || null;

  // Deteksi cakupan wilayah valid untuk grup ini (mencegah jadwal wilayah lain masuk)
  const { validOrgIds, organizationName } = await getGroupOrganizationScope(generationIds);
  const orgName = registeredClass?.organization?.name || organizationName;
  const orgSignature = `— *Sistem Pengajian ${orgName}*`;

  // 2. Proteksi Anti-Spam: Bot HANYA merespon jika ditag / dimention (@no_bot, @bot, dll)
  const rawText = (payload.text || '').trim();
  const mentionedJids = payload.mentionedJids || [];

  if (!isBotMentionedInGroup(rawText, mentionedJids)) {
    console.log(`[WhatsApp Group Inbound] ℹ️ Pesan di grup "${groupTargetName}" diabaikan karena tidak men-tag bot atau bukan perintah awalan (/!.)`);
    return { handled: false, action: 'IGNORED_NOT_MENTIONED' };
  }

  // 3. Proteksi Rate Limit Cepat per Grup (Maksimal 1 respons per 4 detik per grup)
  if (await isGroupRateLimited(groupId)) {
    console.warn(`[WhatsApp Group Inbound] ⏳ Grup ${groupId} terkena rate-limit pesan cepat (4s).`);
    return { handled: true, action: 'RATE_LIMITED', replySent: false, groupId };
  }

  // 4. Bersihkan query teks perintah
  const cleanQuery = cleanGroupQuery(rawText);

  // 5. Klasifikasi Aksi / Perintah
  const isKas =
    cleanQuery.includes('bayar kas') ||
    cleanQuery.includes('kas') ||
    cleanQuery.includes('qris') ||
    cleanQuery.includes('iuran') ||
    cleanQuery.includes('infaq') ||
    cleanQuery.includes('infak') ||
    cleanQuery.includes('rekening') ||
    cleanQuery.includes('donasi');

  const isToday =
    cleanQuery.includes('hari ini') ||
    cleanQuery.includes('sekarang') ||
    cleanQuery.includes('ada ngaji') ||
    cleanQuery === 'jadwal';

  const isWeekly =
    cleanQuery.includes('mingguan') ||
    cleanQuery.includes('pekan ini') ||
    cleanQuery.includes('minggu ini') ||
    cleanQuery.includes('seminggu') ||
    cleanQuery.includes('sepekan') ||
    cleanQuery.includes('1 minggu') ||
    cleanQuery.includes('seminggu ke depan') ||
    cleanQuery.includes('1 pekan');

  const isTomorrow =
    cleanQuery.includes('besok') ||
    cleanQuery.includes('esok') ||
    cleanQuery.includes('h+1') ||
    cleanQuery.includes('malam besok');

  const isMaterial =
    cleanQuery.includes('materi') ||
    cleanQuery.includes('kurikulum') ||
    cleanQuery.includes('target') ||
    cleanQuery.includes('capaian') ||
    cleanQuery.includes('pelajaran') ||
    cleanQuery.includes('hafalan') ||
    cleanQuery.includes('bahas apa') ||
    cleanQuery.includes('ngaji apa') ||
    cleanQuery.includes('mengaji apa') ||
    cleanQuery.includes('belajar apa') ||
    cleanQuery.includes('bab apa');

  const isMonthlyTargetExplicit =
    cleanQuery.includes('kurikulum') ||
    cleanQuery.includes('bulan ini') ||
    cleanQuery.includes('bulanan');

  const isTeacher =
    cleanQuery.includes('pengajar') ||
    cleanQuery.includes('ustadz') ||
    cleanQuery.includes('ustadzah') ||
    cleanQuery.includes('guru') ||
    cleanQuery.includes('ngajar') ||
    cleanQuery.includes('pemateri');

  const isLocation =
    cleanQuery.includes('lokasi') ||
    cleanQuery.includes('tempat') ||
    cleanQuery.includes('di mana') ||
    cleanQuery.includes('dimana') ||
    cleanQuery.includes('masjid');

  const isContact =
    cleanQuery.includes('kontak') ||
    cleanQuery.includes('admin') ||
    cleanQuery.includes('pengurus') ||
    cleanQuery.includes('musyrif') ||
    cleanQuery.includes('pj');

  const isAbsence =
    cleanQuery.includes('izin') ||
    cleanQuery.includes('ijin') ||
    cleanQuery.includes('sakit') ||
    cleanQuery.includes('tidak hadir') ||
    cleanQuery.includes('berhalangan') ||
    cleanQuery.includes('absen');

  const isHelp =
    cleanQuery.includes('menu') ||
    cleanQuery.includes('bantuan') ||
    cleanQuery.includes('help') ||
    cleanQuery.includes('perintah') ||
    cleanQuery.includes('panduan') ||
    cleanQuery === '';

  // Tentukan Aksi Sasaran
  let targetAction:
    | 'BAYAR_KAS'
    | 'JADWAL_HARI_INI'
    | 'JADWAL_MINGGUAN'
    | 'JADWAL_BESOK'
    | 'MATERI_BULANAN'
    | 'PENGAJAR_HARI_INI'
    | 'LOKASI_PENGAJIAN'
    | 'KONTAK_PENGURUS'
    | 'IZIN_INFO'
    | 'MENU_BANTUAN' = 'MENU_BANTUAN';

  if (isKas) targetAction = 'BAYAR_KAS';
  else if (isMaterial) targetAction = 'MATERI_BULANAN';
  else if (isToday) targetAction = 'JADWAL_HARI_INI';
  else if (isWeekly) targetAction = 'JADWAL_MINGGUAN';
  else if (isTomorrow) targetAction = 'JADWAL_BESOK';
  else if (isTeacher) targetAction = 'PENGAJAR_HARI_INI';
  else if (isLocation) targetAction = 'LOKASI_PENGAJIAN';
  else if (isContact) targetAction = 'KONTAK_PENGURUS';
  else if (isAbsence) targetAction = 'IZIN_INFO';
  else targetAction = 'MENU_BANTUAN';

  // Helper pengiriman balasan dengan typing presence (delay 2.0 - 3.2 detik)
  const sendGroupReply = async (
    message: string,
    mediaUrl?: string | null,
    extraOptions?: { templateCode?: string; magicToken?: string }
  ) => {
    await whatsAppClient.startTyping(groupId).catch(() => {});
    const delay = Math.floor(Math.random() * 1200) + 2000;
    await new Promise((resolve) => setTimeout(resolve, delay));

    const result = await whatsAppClient.sendMessage({
      to: groupId,
      messageType: 'CUSTOM_DIRECT',
      message,
      mediaUrl: mediaUrl || null,
      templateCode: extraOptions?.templateCode,
      magicToken: extraOptions?.magicToken,
    });

    await whatsAppClient.stopTyping(groupId).catch(() => {});
    return result;
  };

  // =========================================================================
  // 5b. BATASAN 1X/HARI UNTUK PERTANYAAN DI LUAR KATA KUNCI DI GRUP
  // Jika bot di-tag dengan pertanyaan bebas (bukan kata kunci menu/bantuan),
  // jawaban default hanya dikirim maksimal 1x per hari kalender WIB per grup.
  // =========================================================================
  const isFallbackUnknownQuery = targetAction === 'MENU_BANTUAN' && !isHelp;
  let dailyGroupFallbackSlot: {
    allowed: boolean;
    dateKey: string;
    magicToken: string;
    templateCode: string;
  } | null = null;

  if (isFallbackUnknownQuery) {
    dailyGroupFallbackSlot = await acquireDailyDefaultReplySlot({
      scope: 'group',
      identityKey: groupId,
      recipientPhoneVariants: groupVariants,
    });

    if (!dailyGroupFallbackSlot.allowed) {
      console.log(
        `[WhatsApp Group Inbound] Pertanyaan di luar kata kunci di grup "${groupTargetName}" diabaikan: jawaban default harian sudah dikirim hari ini (${dailyGroupFallbackSlot.dateKey}).`
      );
      return {
        handled: true,
        action: 'MENU_BANTUAN',
        replySent: false,
        groupId,
      };
    }
  }

  // =========================================================================
  // 6. PROTEKSI DELAY 1 JAM PER PERINTAH DI GRUP
  // Agar setiap user tidak dapat melakukan perintah yang sama berulang kali
  // jika sebelumnya sudah diminta oleh anggota lain dalam rentang 1 jam terakhir.
  // =========================================================================
  const recordCommandCooldown = (key: string) => {
    const executedAt = Date.now();
    groupCommandCooldowns.set(key, executedAt);
    if (redis) {
      redis.set(`wa:cooldown:cmd:${key}`, String(executedAt), { ex: 3600 }).catch(() => {});
    }
  };

  const cooldownKey = `${groupId}:${targetAction}`;
  const now = Date.now();
  let lastExecuted = groupCommandCooldowns.get(cooldownKey);

  if (!lastExecuted && redis) {
    try {
      const redisVal = await redis.get<string | number>(`wa:cooldown:cmd:${cooldownKey}`);
      if (redisVal) {
        lastExecuted = Number(redisVal);
        groupCommandCooldowns.set(cooldownKey, lastExecuted);
      }
    } catch {
      // Fallback tenang ke memory
    }
  }

  if (!isFallbackUnknownQuery && lastExecuted && now - lastExecuted < GROUP_COMMAND_COOLDOWN_MS) {
    const remainingMs = GROUP_COMMAND_COOLDOWN_MS - (now - lastExecuted);
    const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
    const actionLabel = ACTION_LABELS[targetAction] || targetAction;

    // Batasi pengiriman pesan pengingat cooldown (maks 1x per 3 menit per action)
    const lastWarn = groupCommandWarningTimes.get(cooldownKey);
    if (!lastWarn || now - lastWarn > 3 * 60 * 1000) {
      groupCommandWarningTimes.set(cooldownKey, now);

      const cooldownNotice =
        `⏳ *PERINTAH TELAH DIMINTA SEBELUMNYA*\n` +
        `🏷️ *Grup:* ${groupTargetName}\n\n` +
        `Informasi *${actionLabel}* baru saja diminta oleh anggota lain dalam 1 jam terakhir.\n\n` +
        `Mohon cek riwayat pesan sebelumnya di atas 👆 agar percakapan grup tetap rapi dan tidak banjir pesan duplikat.\n\n` +
        `Perintah ini dapat dipanggil kembali dalam *${remainingMinutes} menit*.\n` +
        `${orgSignature}`;

      await sendGroupReply(cooldownNotice);
      return {
        handled: true,
        action: 'COOLDOWN_ACTIVE',
        replySent: true,
        replyMessage: cooldownNotice,
        groupId,
      };
    }

    return {
      handled: true,
      action: 'COOLDOWN_ACTIVE',
      replySent: false,
      groupId,
    };
  }

  // Helper pencarian jadwal dengan isolasi wilayah & multi-jenjang
  const findSchedulesInRange = async (start: Date, end: Date) => {
    return prisma.schedule.findMany({
      where: {
        status: { in: ['SCHEDULED', 'ACTIVE'] },
        startTime: { gte: start, lte: end },
        organizationId: { in: Array.from(validOrgIds) },
        OR: [
          ...(generationIds.length > 0
            ? [
                { targetGenerations: { some: { generationId: { in: generationIds } } } },
                { class: { generationId: { in: generationIds } } },
                { targetClasses: { some: { class: { generationId: { in: generationIds } } } } },
              ]
            : []),
          ...(classId
            ? [{ classId }, { targetClasses: { some: { classId } } }]
            : []),
          { targetScope: 'WILAYAH_UMUM' },
        ],
      },
      include: {
        teachers: {
          where: { teacher: { status: 'ACTIVE' } },
          include: { teacher: true },
          orderBy: [{ isPrimary: 'desc' }, { isSubstitute: 'asc' }],
        },
        scheduleMaterials: {
          include: { material: true },
          orderBy: { slotIndex: 'asc' },
        },
        targetGenerations: {
          include: { generation: true },
        },
        class: {
          include: { generation: true },
        },
        targetClasses: {
          include: { class: { include: { generation: true } } },
        },
      },
      orderBy: { startTime: 'asc' },
    });
  };

  const formatScheduleListForInbound = async (scheduleList: any[]) => {
    const dedup = Array.from(new Map(scheduleList.map((s) => [s.id, s])).values());
    const plannedItemsById = await loadPlannedChecklistItemsById(
      dedup.flatMap((s) => s.plannedChecklistItemIds || [])
    );
    return dedup
      .map((s, idx) => {
        const sessionGenNames = new Set<string>();
        if (s.targetGenerations && s.targetGenerations.length > 0) {
          s.targetGenerations.forEach((tg: any) => {
            if (tg.generation?.name) sessionGenNames.add(tg.generation.name);
          });
        }
        if (s.class?.generation?.name) {
          sessionGenNames.add(s.class.generation.name);
        }
        if (s.targetClasses && s.targetClasses.length > 0) {
          s.targetClasses.forEach((tc: any) => {
            if (tc.class?.generation?.name) sessionGenNames.add(tc.class.generation.name);
          });
        }
        if (sessionGenNames.size === 0 && s.targetScope === 'WILAYAH_UMUM') {
          relevantGenerations.forEach((g) => sessionGenNames.add(g.name));
        }
        return formatWeeklySessionItem(s, idx + 1, Array.from(sessionGenNames), {
          plannedItemsById,
          groupGenerationIds: generationIds,
        });
      })
      .join('\n\n');
  };

  // =========================================================================
  // AKSI 1: BAYAR KAS & INFAQ (DENGAN GAMBAR QRIS)
  // =========================================================================
  if (targetAction === 'BAYAR_KAS') {
    const qrisImageUrl = getQrisImageUrl();
    const replyMessage =
      `*PEMBAYARAN KAS & INFAQ PENGAJIAN*\n` +
      `*• Metode Pembayaran:* Scan melalui seluruh aplikasi Mobile Banking (BCA, Mandiri, BRI, BNI, BSI, dll) atau E-Wallet (GoPay, OVO, DANA, ShopeePay, LinkAja)\n\n` +
      `*• Catatan:* Setelah melakukan scan/transfer, mohon simpan bukti transaksi dan konfirmasikan ke bendahara\n\n` +
      `Semoga kas dan infaq yang ditunaikan senantiasa barokah dan menjadi amal jariyah yang berlipat ganda. 🤲\n` +
      `${orgSignature}`;

    await sendGroupReply(replyMessage, qrisImageUrl);
    recordCommandCooldown(cooldownKey);

    return {
      handled: true,
      action: 'BAYAR_KAS',
      replySent: true,
      replyMessage,
      groupId,
    };
  }

  // =========================================================================
  // AKSI 2: JADWAL HARI INI
  // =========================================================================
  if (targetAction === 'JADWAL_HARI_INI') {
    const { startOfDay, endOfDay } = getDayRangeWIB(new Date());
    const schedules = await findSchedulesInRange(startOfDay, endOfDay);
    const dateLabel = formatIndonesianDateWIB(new Date());

    let replyMessage = '';
    if (schedules.length > 0) {
      const itemsText = await formatScheduleListForInbound(schedules);

      replyMessage =
        `*JADWAL PENGAJIAN HARI INI*\n` +
        `*${dateLabel}*\n\n` +
        `${itemsText}\n\n` +
        `Semoga Allah SWT memberikan kemudahan dan kelancaran untuk hadir tepat waktu. 🌟\n` +
        `${orgSignature}`;
    } else {
      replyMessage =
        `*JADWAL PENGAJIAN HARI INI*\n` +
        `*• Jenjang:* _${groupTargetName}_\n` +
        `*${dateLabel}*\n\n` +
        `Alhamdulillah, tidak ada jadwal pengajian terjadwal untuk hari ini. Selamat beristirahat atau muraja'ah mandiri di rumah! 🌿\n\n` +
        `${orgSignature}`;
    }

    await sendGroupReply(replyMessage);
    recordCommandCooldown(cooldownKey);

    return {
      handled: true,
      action: 'JADWAL_HARI_INI',
      replySent: true,
      replyMessage,
      groupId,
    };
  }

  // =========================================================================
  // AKSI 3: JADWAL MINGGUAN / PEKAN INI
  // =========================================================================
  if (targetAction === 'JADWAL_MINGGUAN') {
    const { weekStart, weekEnd, periodLabel } = getUpcomingWeekRangeWIB(new Date());
    const schedules = await findSchedulesInRange(weekStart, weekEnd);

    let replyMessage = '';
    if (schedules.length > 0) {
      const itemsText = await formatScheduleListForInbound(schedules);
      const uniqueCount = new Set(schedules.map((s) => s.id)).size;

      replyMessage =
        `*AGENDA PENGAJIAN PEKAN INI*\n` +
        `*Periode:* _${periodLabel}_\n\n` +
        `${itemsText}\n\n` +
        `Total ada *${uniqueCount} sesi pengajian* terjadwal untuk sepekan ini.\n` +
        `Alhamdulillah Jazakumullahu Khairan.\n` +
        `${orgSignature}`;
    } else {
      replyMessage =
        `*AGENDA PENGAJIAN PEKAN INI*\n` +
        `*• Jenjang:* _${groupTargetName}_\n` +
        `*• Periode:* _${periodLabel}_\n\n` +
        `Belum ada sesi pengajian yang diagendakan pada rentang pekan ini.\n\n` +
        `${orgSignature}`;
    }

    await sendGroupReply(replyMessage);
    recordCommandCooldown(cooldownKey);

    return {
      handled: true,
      action: 'JADWAL_MINGGUAN',
      replySent: true,
      replyMessage,
      groupId,
    };
  }

  // =========================================================================
  // AKSI 4: JADWAL BESOK (H-1)
  // =========================================================================
  if (targetAction === 'JADWAL_BESOK') {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const { startOfDay, endOfDay } = getDayRangeWIB(tomorrow);
    const schedules = await findSchedulesInRange(startOfDay, endOfDay);
    const dateLabel = formatIndonesianDateWIB(tomorrow);

    let replyMessage = '';
    if (schedules.length > 0) {
      const itemsText = await formatScheduleListForInbound(schedules);

      replyMessage =
        `*JADWAL PENGAJIAN BESOK*\n` +
        `*${dateLabel}*\n\n` +
        `${itemsText}\n\n` +
        `Persiapkan diri dan perlengkapan mengaji dari sekarang ya! 🌟\n` +
        `${orgSignature}`;
    } else {
      replyMessage =
        `*JADWAL PENGAJIAN BESOK*\n` +
        `*Jenjang:* _${groupTargetName}_\n` +
        `*${dateLabel}*\n\n` +
        `Alhamdulillah, tidak ada jadwal pengajian untuk esok hari.\n\n` +
        `${orgSignature}`;
    }

    await sendGroupReply(replyMessage);
    recordCommandCooldown(cooldownKey);

    return {
      handled: true,
      action: 'JADWAL_BESOK',
      replySent: true,
      replyMessage,
      groupId,
    };
  }

  // =========================================================================
  // AKSI 5: MATERI SESI TERDEKAT (INTERAKTIF) ATAU TARGET KURIKULUM BULAN INI
  // =========================================================================
  if (targetAction === 'MATERI_BULANAN') {
    if (!isMonthlyTargetExplicit) {
      const interactiveRes = await handleGroupMaterialInquiry({
        groupId,
        groupTargetName,
        generationIds,
        classId,
        validOrgIds,
        orgSignature,
      });

      if (interactiveRes) {
        await sendGroupReply(interactiveRes.replyMessage);
        recordCommandCooldown(cooldownKey);

        return {
          handled: true,
          action: 'MATERI_BULANAN',
          replySent: true,
          replyMessage: interactiveRes.replyMessage,
          groupId,
        };
      }
    }

    if (!generationId) {
      const replyMessage =
        `*MATERI SESI PENGAJIAN*\n` +
        `*Jenjang / Kelas:* _${groupTargetName}_\n\n` +
        `Saat ini belum ada sesi pengajian terdekat yang terjadwal dalam 7 hari ke depan.\n\n` +
        `${orgSignature}`;
      await sendGroupReply(replyMessage);
      recordCommandCooldown(cooldownKey);

      return {
        handled: true,
        action: 'MATERI_BULANAN',
        replySent: true,
        replyMessage,
        groupId,
      };
    }

    const now = new Date();
    const currentMonth = Number(
      new Intl.DateTimeFormat('id-ID', { month: 'numeric', timeZone: 'Asia/Jakarta' }).format(now)
    );
    const currentYear = Number(
      new Intl.DateTimeFormat('id-ID', { year: 'numeric', timeZone: 'Asia/Jakarta' }).format(now)
    );
    const monthName = new Intl.DateTimeFormat('id-ID', {
      month: 'long',
      timeZone: 'Asia/Jakarta',
    }).format(now);

    const targets = await prisma.materialMonthlyTarget.findMany({
      where: {
        generationId,
        year: currentYear,
        month: currentMonth,
        isActive: true,
      },
      include: {
        material: true,
      },
      orderBy: { orderIndex: 'asc' },
    });

    let replyMessage = '';
    if (targets.length > 0) {
      const itemsText = targets
        .map((t, idx) => {
          return `*${idx + 1}. ${t.material.title}*\n   _${t.material.description || 'Target kurikulum aktif'}_`;
        })
        .join('\n\n');

      replyMessage =
        `*TARGET KURIKULUM BULAN INI*\n` +
        `*Jenjang:* _${groupTargetName}_\n` +
        `*Bulan:* _${monthName} ${currentYear}_\n\n` +
        `${itemsText}\n\n` +
        `Mari bersama-sama kita capai target materi kurikulum ini dengan tekun dan istiqomah! 💪\n` +
        `${orgSignature}`;
    } else {
      replyMessage =
        `*TARGET KURIKULUM BULAN INI*\n` +
        `*Jenjang:* _${groupTargetName}_\n` +
        `*Bulan:* _${monthName} ${currentYear}_\n\n` +
        `Target kurikulum bulanan khusus belum diset oleh PJ Kurikulum. Kegiatan pengajian berjalan mengacu pada silabus materi rutin aktif.\n\n` +
        `${orgSignature}`;
    }

    await sendGroupReply(replyMessage);
    recordCommandCooldown(cooldownKey);

    return {
      handled: true,
      action: 'MATERI_BULANAN',
      replySent: true,
      replyMessage,
      groupId,
    };
  }

  // =========================================================================
  // AKSI 6: INFORMASI PENGAJAR BERTUGAS
  // =========================================================================
  if (targetAction === 'PENGAJAR_HARI_INI') {
    const { startOfDay, endOfDay } = getDayRangeWIB(new Date());
    const schedules = await findSchedulesInRange(startOfDay, endOfDay);
    const dateLabel = formatIndonesianDateWIB(new Date());

    let replyMessage = '';
    if (schedules.length > 0) {
      const itemsText = schedules
        .map((s) => {
          const teachers =
            s.teachers.map((t) => `*${getBaseDisplayName(t.teacher)}* (${t.isPrimary ? 'Utama' : 'Pendamping'})`).join('\n• ') ||
            'Dewan Pengajar';
          return `*${s.title}*\n• ${teachers}`;
        })
        .join('\n\n');

      replyMessage =
        `*PENGAJAR BERTUGAS HARI INI*\n` +
        `*• Jenjang:* _${groupTargetName}_\n` +
        `*${dateLabel}*\n\n` +
        `${itemsText}\n\n` +
        `Mari kita doakan para Ustadz/Ustadzah senantiasa diberikan kelancaran dan kesehatan dalam membimbing kita. 🤲\n` +
        `${orgSignature}`;
    } else {
      replyMessage =
        `*INFORMASI PENGAJAR*\n` +
        `*Jenjang:* _${groupTargetName}_\n` +
        `*${dateLabel}*\n\n` +
        `Tidak ada sesi pengajian terjadwal untuk hari ini.\n\n` +
        `${orgSignature}`;
    }

    await sendGroupReply(replyMessage);
    recordCommandCooldown(cooldownKey);

    return {
      handled: true,
      action: 'PENGAJAR_HARI_INI',
      replySent: true,
      replyMessage,
      groupId,
    };
  }

  // =========================================================================
  // AKSI 7: INFORMASI LOKASI / TEMPAT PENGAJIAN
  // =========================================================================
  if (targetAction === 'LOKASI_PENGAJIAN') {
    const { startOfDay, endOfDay } = getDayRangeWIB(new Date());
    const todaySchedules = await findSchedulesInRange(startOfDay, endOfDay);

    let replyMessage = '';
    if (todaySchedules.length > 0) {
      const itemsText = todaySchedules
        .map((s, idx) => {
          const time = `${formatIndonesianTimeWIB(s.startTime)} - ${formatIndonesianTimeWIB(s.endTime)} WIB`;
          return (
            `*${idx + 1}. ${s.title}*\n` +
            `• *Tempat:* _${s.venuePlaceName || 'Masjid'}_ (${s.venueType || 'MASJID'})\n` +
            `• *Waktu:* \`\`\`${time}\`\`\`\n` +
            (s.notes ? `• *Keterangan:* _${s.notes}_\n` : '')
          );
        })
        .join('\n\n');

      replyMessage =
        `*LOKASI PENGAJIAN HARI INI*\n` +
        `*• Jenjang:* ${groupTargetName}\n\n` +
        `${itemsText}\n` +
        `Mari hadir tepat waktu dengan pakaian rapi dan sopan. 🕌\n` +
        `${orgSignature}`;
    } else {
      replyMessage =
        `*INFORMASI LOKASI PENGAJIAN*\n` +
        `*• Jenjang:* _${groupTargetName}_\n\n` +
        `Hari ini tidak ada sesi pengajian terjadwal. Lokasi pengajian reguler jenjang ini bertempat di Masjid / Aula binaan *${orgName}*.\n\n` +
        `Ketik *@no_bot jadwal besok* atau *@no_bot jadwal mingguan* untuk melihat tempat sesi berikutnya! 🌿\n\n` +
        `${orgSignature}`;
    }

    await sendGroupReply(replyMessage);
    recordCommandCooldown(cooldownKey);

    return {
      handled: true,
      action: 'LOKASI_PENGAJIAN',
      replySent: true,
      replyMessage,
      groupId,
    };
  }

  // =========================================================================
  // AKSI 8: INFORMASI KONTAK PENGURUS & ADMINISTRASI
  // =========================================================================
  if (targetAction === 'KONTAK_PENGURUS') {
    const replyMessage =
      `*INFORMASI PENGURUS & ADMINISTRASI*\n` +
      `*• Jenjang:* _${groupTargetName}_\n` +
      `*• Organisasi:* _${orgName}_\n\n` +
      `Bagi Bapak/Ibu atau Santri yang memiliki pertanyaan seputar administrasi, pendaftaran, kurikulum, atau konfirmasi khusus, silakan menghubungi:\n` +
      `• *Musyrif / PJ Jenjang:* Hubungi kontak pengurus grup ini\n` +
      `• *Hotline Chatbot WhatsApp:* wa.me/6285165868482\n\n` +
      `Semoga senantiasa dimudahkan dalam segala urusan kebaikan. 🌟\n` +
      `— *Pengurus Pengajian ${orgName}*`;

    await sendGroupReply(replyMessage);
    recordCommandCooldown(cooldownKey);

    return {
      handled: true,
      action: 'KONTAK_PENGURUS',
      replySent: true,
      replyMessage,
      groupId,
    };
  }

  // =========================================================================
  // AKSI 9: INFORMASI PERMOHONAN IZIN (PRIVASI JAPRI)
  // =========================================================================
  if (targetAction === 'IZIN_INFO') {
    const replyMessage =
      `*PANDUAN PENGAJUAN IZIN SANTRI*\n` +
      `*• Grup:* _${groupTargetName}_\n\n` +
      `Untuk menjaga ketertiban administrasi dan privasi keluarga, permohonan izin santri dimohon untuk diajukan melalui *chat pribadi (japri)* ke nomor bot ini:\n` +
      `👉 wa.me/6285165868482\n\n` +
      `Cukup ketik *'izin'* atau *'sakit'* di chat pribadi bot untuk mendapatkan formulir konfirmasi digital instan tanpa login.\n\n` +
      `Alhamdulillah Jazakumullahu Khairan.\n` +
      `${orgSignature}`;

    await sendGroupReply(replyMessage);
    recordCommandCooldown(cooldownKey);

    return {
      handled: true,
      action: 'IZIN_INFO',
      replySent: true,
      replyMessage,
      groupId,
    };
  }

  // =========================================================================
  // AKSI 10: MENU BANTUAN & PERINTAH GRUP
  // =========================================================================
  const helpMessage =
    `*LAYANAN ASISTEN PENGAJIAN GRUP*\n` +
    `*Grup:* _${groupTargetName}_\n\n` +
    `Halo Bapak/Ibu & Rekan-Rekan sekalian! Saya adalah asisten bot sistem pengajian.\n` +
    `Agar bot merespon di grup, awali pesan dengan tag *@no_bot* atau *@bot* diikuti perintah berikut:\n\n` +
    `• *@no_bot bayar kas* — Barcode QRIS iuran kas & infaq\n` +
    `• *@no_bot jadwal hari ini* — Cek jadwal pengajian hari ini\n` +
    `• *@no_bot jadwal mingguan* — Cek agenda pengajian sepekan\n` +
    `• *@no_bot jadwal besok* — Cek jadwal pengajian esok hari (H-1)\n` +
    `• *@no_bot materi bulan ini* — Cek target kurikulum aktif\n` +
    `• *@no_bot pengajar* — Cek ustadz bertugas hari ini\n` +
    `• *@no_bot lokasi* — Cek tempat / masjid pengajian\n` +
    `• *@no_bot kontak* — Informasi kontak pengurus\n` +
    `• *@no_bot izin* — Info pengajuan izin santri via japri\n\n` +
    `💡 *Catatan:* Demi kenyamanan bersama agar grup tidak banjir pesan, setiap perintah memiliki jeda (cooldown) 1 jam antar permintaan di grup ini.\n\n` +
    `Semoga senantiasa lancar dan barokah! 🌟\n` +
    `— *Pengurus Pengajian ${orgName}*`;

  const sendResult = await sendGroupReply(
    helpMessage,
    null,
    dailyGroupFallbackSlot
      ? {
          templateCode: dailyGroupFallbackSlot.templateCode,
          magicToken: dailyGroupFallbackSlot.magicToken,
        }
      : undefined
  );

  if (isFallbackUnknownQuery) {
    if (!sendResult.success) {
      await releaseDailyDefaultReplySlot({
        scope: 'group',
        identityKey: groupId,
      });
      return {
        handled: true,
        action: 'MENU_BANTUAN',
        replySent: false,
        groupId,
      };
    }
  } else {
    recordCommandCooldown(cooldownKey);
  }

  return {
    handled: true,
    action: 'MENU_BANTUAN',
    replySent: true,
    replyMessage: helpMessage,
    groupId,
  };
}
