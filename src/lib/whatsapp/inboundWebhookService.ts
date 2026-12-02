import prisma from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { whatsAppClient } from './WhatsAppClient';
import { SendMessageOptions } from './types';
import {
  isDuplicateInboundMessage,
  acquireDailyDefaultReplySlot,
  releaseDailyDefaultReplySlot,
} from './inboundDeduplication';
import { handleDirectMaterialInquiry } from './materialInquiryService';
import {
  normalizePhoneNumber,
  extractCleanPhoneFromJid,
  getCanonicalPhoneVariants,
  formatParentSalutation,
  formatStudentSalutation,
  resolveParentSalutationRelation,
  getBaseAppUrl,
  isWhatsAppLidJid,
  cleanLidJid,
} from './utils';
import { generateStudentAbsenceRequestToken } from '@/lib/studentAbsenceToken';
import {
  buildDisambiguatedDisplayNameMap,
  getBaseDisplayName,
} from '@/lib/student-name';
import {
  getOrganizationAncestorIds,
  pickNearestMatchingScheduleForStudent,
  type OrganizationHierarchyLike,
} from '@/lib/schedule-scope';

/**
 * Mengirim balasan WhatsApp dengan simulasi status "sedang mengetik..." (typing indicator)
 * dan jeda waktu yang realistis (2.0s - 3.5s) agar interaksi terasa alami dan tidak kaku/robotik.
 */
async function sendReplyWithTyping(
  replyDestination: string,
  options: Omit<SendMessageOptions, 'to'>,
  minDelayMs = 2000,
  maxDelayMs = 3500
) {
  // 1. Tampilkan indikator status "mengetik..." di WhatsApp penerima
  await whatsAppClient.startTyping(replyDestination).catch(() => {});

  // 2. Berikan jeda waktu simulasi mengetik yang alami
  const delay = Math.floor(Math.random() * (maxDelayMs - minDelayMs + 1)) + minDelayMs;
  await new Promise((resolve) => setTimeout(resolve, delay));

  // 3. Eksekusi pengiriman pesan balasan
  const sendResult = await whatsAppClient.sendMessage({
    ...options,
    to: replyDestination,
  });

  // 4. Hentikan status mengetik
  await whatsAppClient.stopTyping(replyDestination).catch(() => {});

  return sendResult;
}

// Regex Intent Classifiers
export const INTENT_REGEX = {
  ABSENCE: /\b(izin|ijin|sakit|demam|panas|meriang|pusing|batuk|pilek|flu|berhalangan|halangan|keperluan|acara|kondangan|hajat|hajatan|dinas|tugas|tidak bisa hadir|tidak hadir|tidak masuk|tidak bisa ikut|ga bisa hadir|ga bisa masuk|ga bisa ikut|gak bisa hadir|gak bisa masuk|gak bisa ikut|gk bisa hadir|gk bisa masuk|gk bisa ikut|nggak bisa hadir|nggak bisa masuk|nggak bisa ikut|rawat|dirawat|opname|bedrest|keluar kota|ke luar kota|pulang kampung|mudik)\b/i,
  CLOSING_PRAYER: /^\s*(aamiin|amiin|amin|aamin)\b/i,
  AFFIRMATION: /\b(siap|oke|ok|baik|noted|insyaallah|insya allah|bismillah|inggih|siap hadir|bisa hadir|hadir ustadz|siap ustadz|siap ustadzah|siap kak|siap laksanakan)\b/i,
  GREETING: /\b(assalamu\w*|waalaikumsalam|wa'alaikumsalam|samlikum|halo+|hai+|helo+|hello+|hi+|selamat\s+(pagi|siang|sore|malam))\b|^p\b|^ping\b/i,
  THANKS: /\b(alhamdulillah|syukron|syukran|terima kasih|terimakasih|makasih|jazakallah|jazakillah|jazakumullah|jaza|jazza)\b/i,
  MATERIAL_INQUIRY: /\b(materi|kurikulum|target|capaian|pelajaran|hafalan|pembahasan|bahas\s+apa|ngaji\s+apa|mengaji\s+apa|belajar\s+apa|bab\s+apa|pasal\s+apa)\b/i,
  MENU: /\b(menu|bantuan|help|panduan|fitur|perintah|layanan|info|informasi|tes|test|ping)\b|^[/!](menu|bantuan|help|panduan|fitur|info)\b/i,
};

/**
 * Menentukan apakah pesan salam hanya berupa sapaan murni (mis. "Assalamu'alaikum", "Halo min", "Selamat pagi"),
 * bukan kalimat pertanyaan bebas di luar kata kunci yang kebetulan diawali salam.
 */
export function isPureGreetingMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes('?')) return false;

  const normalized = trimmed.toLowerCase().replace(/['’`]/g, '');
  const stripped = normalized
    .replace(
      /\b(assalamu\w*|waalaikum\w*|samlikum|warahmatullah\w*|wabarakatuh\w*|wr|wb|halo+|hai+|helo+|hello+|hi+|selamat\s+(?:pagi|siang|sore|malam)|pagi|siang|sore|malam|p|ping|pak|bapak|bp|bu|ibu|ustadz\w*|ustad\w*|ust|kak\w*|mas|mbak|admin|min|bot|semuanya|pengurus|wali)\b/gi,
      ' '
    )
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return stripped.length === 0;
}

/**
 * Mencari jadwal pengajian terdekat yang secara presisi ditargetkan untuk santri tertentu
 * berdasarkan hierarki organisasi (Kelompok, Desa, Daerah), jenjang (generationId), atau jadwal wilayah umum.
 */
export async function findMatchingScheduleForStudent(
  student: OrganizationHierarchyLike & {
    id: string;
    organizationId?: string | null;
    generationId?: string | null;
    organizationHierarchyIds?: string[];
  },
  windowStart: Date,
  windowEnd: Date
) {
  const orgHierarchyIds =
    student.organizationHierarchyIds && student.organizationHierarchyIds.length > 0
      ? student.organizationHierarchyIds
      : getOrganizationAncestorIds(student);

  if (orgHierarchyIds.length === 0) return null;

  const schedules = await prisma.schedule.findMany({
    where: {
      status: { in: ['SCHEDULED', 'ACTIVE'] },
      startTime: { gte: windowStart, lte: windowEnd },
      organizationId: { in: orgHierarchyIds },
      AND: [{ OR: [{ approvalStatus: 'APPROVED' }, { approvalStatus: null }] }],
    },
    include: {
      class: true,
      targetClasses: {
        include: {
          class: true,
        },
      },
      targetGenerations: true,
      organization: true,
    },
    orderBy: { startTime: 'asc' },
  });

  return pickNearestMatchingScheduleForStudent(
    schedules,
    orgHierarchyIds,
    student.generationId
  );
}

// In-memory + Redis distributed rate limiter: mencegah bot membalas lebih dari 1x per 15 detik ke nomor yang sama
const recentAutoReplies = new Map<string, number>();

async function isRateLimited(phone: string): Promise<boolean> {
  const cleanPhone = phone.replace(/[^a-zA-Z0-9]/g, '');
  const now = Date.now();

  // 1. Cek Lapis 1 (In-Memory Map)
  const lastTime = recentAutoReplies.get(phone);
  if (lastTime && now - lastTime < 15000) {
    return true;
  }

  // 2. Cek Lapis 2 (Upstash Redis Distributed Lock dengan TTL 15 detik)
  if (redis && cleanPhone) {
    try {
      const setResult = await redis.set(`wa:ratelimit:direct:${cleanPhone}`, '1', {
        ex: 15,
        nx: true,
      });

      if (setResult === null) {
        recentAutoReplies.set(phone, now);
        return true;
      }
    } catch (redisErr) {
      console.warn('[WhatsApp RateLimit] Peringatan saat akses Redis rate limit:', redisErr);
      // Fallback tenang ke Lapis 1
    }
  }

  recentAutoReplies.set(phone, now);

  // Bersihkan cache lama berkala (> 5 menit)
  if (recentAutoReplies.size > 500) {
    for (const [k, v] of recentAutoReplies.entries()) {
      if (now - v > 300000) recentAutoReplies.delete(k);
    }
  }

  return false;
}

function formatIndonesianDate(date: Date): string {
  const d = new Date(date);
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });
}

function formatIndonesianTime(date: Date): string {
  const d = new Date(date);
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  });
}

const INBOUND_USER_INCLUDE = {
  roles: true,
  children: {
    include: {
      student: {
        include: {
          generation: true,
          organization: {
            include: {
              parent: {
                select: {
                  id: true,
                  parentId: true,
                },
              },
            },
          },
        },
      },
    },
  },
  generation: true,
  organization: {
    include: {
      parent: {
        select: {
          id: true,
          parentId: true,
        },
      },
    },
  },
};

/**
 * Resolusi data pengguna pengirim melalui 4 lapisan identifikasi:
 * Lapisan 1: JID / Nomor HP kanonikal pengirim (membersihkan multi-device suffix seperti :1@c.us, :2@s.whatsapp.net, dll)
 * Lapisan 2: ID WhatsApp LID (@lid) yang sudah tersimpan pada profil user
 * Lapisan 3: Riwayat pesan keluar (whatsAppMessageLog) via quotedMessageId (stanzaId pengingat sebelumnya)
 * Lapisan 4: Nomor HP yang diketikkan di dalam teks pesan (fallback registrasi/penautan mandiri)
 *
 * Serta otomatis menautkan whatsappLid jika berhasil diidentifikasi dari kanal @lid.
 */
async function resolveInboundUser(params: {
  replyDestination: string;
  normalizedPhone: string | null;
  quotedMessageId?: string;
  rawText?: string;
  remoteJid?: string;
  remoteJidAlt?: string;
}) {
  const { replyDestination, normalizedPhone, quotedMessageId, rawText, remoteJid, remoteJidAlt } = params;

  // 1. Kumpulkan semua kandidat nomor HP dari remoteJidAlt, remoteJid, dan normalizedPhone
  const phoneCandidates: string[] = [];
  if (remoteJidAlt) {
    const p = extractCleanPhoneFromJid(remoteJidAlt) || normalizePhoneNumber(remoteJidAlt);
    if (p) phoneCandidates.push(p);
  }
  if (remoteJid && !remoteJid.includes('@lid') && !remoteJid.includes('@g.us')) {
    const p = extractCleanPhoneFromJid(remoteJid) || normalizePhoneNumber(remoteJid);
    if (p) phoneCandidates.push(p);
  }
  if (normalizedPhone) {
    phoneCandidates.push(normalizedPhone);
  }

  // 2. Kumpulkan semua kandidat LID dari remoteJid, replyDestination, dan remoteJidAlt
  const lidVariants: string[] = [];
  const addLidVariant = (lidStr?: string | null) => {
    if (!lidStr) return;
    const clean = cleanLidJid(lidStr);
    if (clean && !lidVariants.includes(clean)) lidVariants.push(clean);
    if (lidStr.includes('@lid') && !lidVariants.includes(lidStr)) lidVariants.push(lidStr);
  };

  addLidVariant(remoteJid);
  addLidVariant(replyDestination);
  if (remoteJidAlt && remoteJidAlt.includes('@lid')) {
    addLidVariant(remoteJidAlt);
  }

  const userConditions: any[] = [];
  if (lidVariants.length > 0) {
    userConditions.push({ whatsappLid: { in: lidVariants } });
  }

  const allPhoneVariants = new Set<string>();
  for (const pc of phoneCandidates) {
    for (const v of getCanonicalPhoneVariants(pc)) {
      allPhoneVariants.add(v);
    }
  }

  if (allPhoneVariants.size > 0) {
    userConditions.push({ phoneNumber: { in: Array.from(allPhoneVariants) } });
  }

  let user = userConditions.length > 0
    ? await prisma.user.findFirst({
        where: {
          OR: userConditions,
          status: 'ACTIVE',
        },
        include: INBOUND_USER_INCLUDE,
      })
    : null;

  // 2. Jika belum ditemukan dan ada quotedMessageId, cari dari riwayat pengiriman pesan keluar (whatsAppMessageLog)
  if (!user && quotedMessageId) {
    const cleanQuotedId = quotedMessageId.trim();
    const quotedLog = await prisma.whatsAppMessageLog.findFirst({
      where: {
        OR: [
          { gatewayMessageId: cleanQuotedId },
          { gatewayMessageId: { endsWith: cleanQuotedId } },
          { gatewayMessageId: { contains: cleanQuotedId } },
        ],
      },
      select: {
        recipientUserId: true,
        recipientPhone: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (quotedLog) {
      if (quotedLog.recipientUserId) {
        user = await prisma.user.findFirst({
          where: {
            id: quotedLog.recipientUserId,
            status: 'ACTIVE',
          },
          include: INBOUND_USER_INCLUDE,
        });
      }

      if (!user && quotedLog.recipientPhone) {
        const logCleanPhone = extractCleanPhoneFromJid(quotedLog.recipientPhone);
        if (logCleanPhone) {
          user = await prisma.user.findFirst({
            where: {
              phoneNumber: { in: getCanonicalPhoneVariants(logCleanPhone) },
              status: 'ACTIVE',
            },
            include: INBOUND_USER_INCLUDE,
          });
        }
      }
    }
  }

  // 3. Jika belum ditemukan, periksa apakah pengguna menyertakan nomor HP dalam pesan teksnya
  if (!user && rawText) {
    const phoneRegex = /\b(08\d{8,12}|628\d{8,12}|\+628\d{8,12})\b/;
    const match = rawText.match(phoneRegex);
    if (match) {
      const extractedPhone = normalizePhoneNumber(match[1]);
      if (extractedPhone) {
        user = await prisma.user.findFirst({
          where: {
            phoneNumber: { in: getCanonicalPhoneVariants(extractedPhone) },
            status: 'ACTIVE',
          },
          include: INBOUND_USER_INCLUDE,
        });
      }
    }
  }

  // 4. Auto-link whatsappLid jika user berhasil ditemukan dan kanal masuk adalah @lid
  const canonicalLidToSave = cleanLidJid(remoteJid) || cleanLidJid(replyDestination) || (isWhatsAppLidJid(replyDestination) ? replyDestination : null);
  if (user && canonicalLidToSave && user.whatsappLid !== canonicalLidToSave) {
    await prisma.user.update({
      where: { id: user.id },
      data: { whatsappLid: canonicalLidToSave },
    }).catch((err) => {
      console.error(`[WhatsApp Inbound] Gagal auto-link whatsappLid ${canonicalLidToSave} ke user ${user.id}:`, err);
    });
  }

  return user;
}

export interface InboundMessagePayload {
  from: string;
  body: string;
  fromMe?: boolean;
  messageId?: string;
  timestamp?: number;
  authorPhone?: string;
  quotedMessageId?: string;
  remoteJid?: string;
  remoteJidAlt?: string;
}

export interface InboundProcessResult {
  handled: boolean;
  intent:
    | 'ABSENCE'
    | 'MATERIAL_INQUIRY'
    | 'CLOSING_PRAYER'
    | 'AFFIRMATION'
    | 'GREETING'
    | 'THANKS'
    | 'MENU'
    | 'OTHER'
    | 'IGNORED_SELF'
    | 'RATE_LIMITED'
    | 'DUPLICATE_MESSAGE';
  replySent?: boolean;
  replyMessage?: string;
  recipientPhone?: string;
  error?: string;
}

/**
 * Memproses pesan masuk dari WhatsApp Webhook dan memberikan respons otomatis cerdas
 */
export async function processInboundWhatsAppMessage(
  payload: InboundMessagePayload
): Promise<InboundProcessResult> {
  // 0. Proteksi Deduplikasi Pesan Masuk (Anti Double-Reply dari WAHA / Gateway Re-delivery)
  if (payload.messageId && (await isDuplicateInboundMessage(payload.messageId))) {
    console.log(`[WhatsApp Inbound] 🛑 Pesan pribadi diabaikan karena messageId duplikat: ${payload.messageId}`);
    return {
      handled: false,
      intent: 'DUPLICATE_MESSAGE',
      replySent: false,
      recipientPhone: payload.from,
    };
  }

  // 1. Proteksi Anti-Loop: Abaikan pesan dari akun bot sendiri
  if (payload.fromMe === true) {
    return { handled: false, intent: 'IGNORED_SELF' };
  }

  // 1b. Proteksi Grup & Siaran: Hanya tangani percakapan langsung pribadi (1-on-1 direct chat)
  const rawSender = (payload.from || '').toLowerCase();
  if (
    rawSender.endsWith('@g.us') ||
    rawSender.includes('broadcast') ||
    rawSender.endsWith('@newsletter')
  ) {
    return { handled: false, intent: 'OTHER' };
  }

  const rawText = (payload.body || '').trim();
  if (!rawText) {
    return { handled: false, intent: 'OTHER' };
  }

  // Tujuan balasan pesan (chat thread asal: bisa @c.us atau @lid)
  const replyDestination = payload.from.trim();

  // Proteksi Rate Limiting
  if (await isRateLimited(replyDestination)) {
    return {
      handled: true,
      intent: 'RATE_LIMITED',
      replySent: false,
      recipientPhone: replyDestination,
    };
  }

  // 2. Normalisasi nomor telepon pengirim untuk pencarian database profil pengguna
  let cleanPhoneCandidate: string | null = null;
  if (payload.authorPhone) {
    cleanPhoneCandidate = extractCleanPhoneFromJid(payload.authorPhone) || normalizePhoneNumber(payload.authorPhone);
  }
  if (!cleanPhoneCandidate && payload.from) {
    cleanPhoneCandidate = extractCleanPhoneFromJid(payload.from);
  }
  if (!cleanPhoneCandidate && !payload.from.includes('@')) {
    cleanPhoneCandidate = normalizePhoneNumber(payload.from);
  }

  const normalizedPhone = cleanPhoneCandidate;

  const baseUrl = getBaseAppUrl();

  // 3. Deteksi Niat Percakapan (Intent Classification)
  const isAbsence = INTENT_REGEX.ABSENCE.test(rawText);
  const isMaterialInquiry = INTENT_REGEX.MATERIAL_INQUIRY.test(rawText);
  const isClosingPrayer = INTENT_REGEX.CLOSING_PRAYER.test(rawText);
  const isAffirmation = INTENT_REGEX.AFFIRMATION.test(rawText);
  const isGreeting = INTENT_REGEX.GREETING.test(rawText);
  const isThanks = INTENT_REGEX.THANKS.test(rawText);
  const isMenu = INTENT_REGEX.MENU.test(rawText);

  // =========================================================================
  // FITUR KHUSUS: PENAUTAN AKUN INSTAN VIA NOMOR HP (ACCOUNT LINKING)
  // Jika pengguna mengirimkan nomor teleponnya (misal: "0882007730579")
  // =========================================================================
  const phoneOnlyMatch = rawText.match(/^\s*(?:\+?62|0)8\d{8,12}\s*$/);
  if (phoneOnlyMatch && isWhatsAppLidJid(replyDestination)) {
    const rawNumber = rawText.trim();
    const candidatePhone = normalizePhoneNumber(rawNumber);
    if (candidatePhone) {
      const linkedUser = await prisma.user.findFirst({
        where: {
          phoneNumber: { in: getCanonicalPhoneVariants(candidatePhone) },
          status: 'ACTIVE',
        },
        include: { roles: true },
      });

      if (linkedUser) {
        const canonicalLidToSave = cleanLidJid(replyDestination) || replyDestination;
        await prisma.user.update({
          where: { id: linkedUser.id },
          data: { whatsappLid: canonicalLidToSave },
        });

        const rolesList = linkedUser.roles.map((r) => r.role).join(', ') || 'Santri/Wali';
        const linkedDisplayName = getBaseDisplayName(linkedUser);
        const linkSuccessReply =
          `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n\n` +
          `Alhamdulillah! Akun pengajian atas nama *${linkedDisplayName}* (${rolesList}) berhasil ditautkan ke WhatsApp ini. ✨\n\n` +
          `Nomor WhatsApp Anda sekarang telah terdaftar penuh di sistem pengajian.\n\n` +
          `Panduan Layanan:\n` +
          `• *Ketik 'izin' atau 'sakit'* untuk formulir konfirmasi izin instan\n` +
          `• *Ketik 'siap'* untuk konfirmasi kesiapan hadir\n\n` +
          `Alhamdulillah Jazakumullahu Khairan.\n` +
          `— *Pengurus Pengajian*`;

        await sendReplyWithTyping(replyDestination, {
          recipientName: linkedDisplayName,
          recipientUserId: linkedUser.id,
          messageType: 'CUSTOM_DIRECT',
          message: linkSuccessReply,
        });

        return {
          handled: true,
          intent: 'OTHER',
          replySent: true,
          replyMessage: linkSuccessReply,
          recipientPhone: replyDestination,
        };
      }
    }
  }

  // Resolusi data pengguna pengirim melalui strategi multi-lapisan (remoteJidAlt, remoteJid, WhatsApp LID, Phone Kanonikal, Quoted Log, dsb.)
  const resolvedUser = await resolveInboundUser({
    replyDestination,
    normalizedPhone,
    quotedMessageId: payload.quotedMessageId,
    rawText,
    remoteJid: payload.remoteJid,
    remoteJidAlt: payload.remoteJidAlt,
  });

  // =========================================================================
  // KASUS A: INTENT IZIN / SAKIT (SMART ABSENCE AUTO-RESPONDER)
  // =========================================================================
  if (isAbsence) {
    const user = resolvedUser;

    const now = new Date();
    const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000); // 24 jam ke belakang
    const windowEnd = new Date(now.getTime() + 48 * 60 * 60 * 1000); // 48 jam ke depan

    // Sub-Kasus A.1: Pengirim adalah Orang Tua / Wali Santri (memiliki anak terdaftar)
    if (user && user.children && user.children.length > 0) {
      const relationType = resolveParentSalutationRelation(user.children);
      const parentDisplayName = getBaseDisplayName(user);
      const sapaanOrtu = `*${formatParentSalutation(parentDisplayName, user.gender, relationType)}* *- Wali Santri.*`;

      const childDisplayMap = buildDisambiguatedDisplayNameMap(
        user.children.map((r) => r.student)
      );
      const childItemsText: string[] = [];

      for (const rel of user.children) {
        const student = rel.student;
        const studentDisplayName =
          childDisplayMap.get(student.id) || getBaseDisplayName(student);
        const studentGenName = student.generation?.name || 'Jenjang';

        // Cari jadwal terdekat yang cocok dengan santri ini
        const matchedSchedule = await findMatchingScheduleForStudent(
          student,
          windowStart,
          windowEnd
        );

        if (matchedSchedule) {
          const absenceToken = generateStudentAbsenceRequestToken(
            matchedSchedule.id,
            student.id,
            user.id,
            'PARENT'
          );
          const absenceUrl = `${baseUrl}/izin/ajukan/${absenceToken}`;
          const dayDate = formatIndonesianDate(matchedSchedule.startTime);
          const timeRange = `${formatIndonesianTime(matchedSchedule.startTime)} - ${formatIndonesianTime(matchedSchedule.endTime)} WIB`;

          childItemsText.push(
            `*${matchedSchedule.title}*\n` +
            `*${dayDate}*\n\n` +
            `*• Santri* _${studentDisplayName} (${studentGenName})_\n` +
            `*• Waktu* \`\`\`${timeRange}\`\`\`\n` +
            `*• Tempat* _${matchedSchedule.venuePlaceName || 'Masjid'}_\n\n` +
            `*Tautan Konfirmasi Izin Santri:*\n${absenceUrl}`
          );
        }
      }

      let replyBody = '';
      if (childItemsText.length > 0) {
        replyBody =
          `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
          `${sapaanOrtu}\n\n` +
          `Terima kasih atas informasinya. Untuk mencatatkan konfirmasi izin resmi ananda pada presensi digital pengajian, silakan klik tautan instan di bawah ini (tanpa perlu login):\n\n` +
          childItemsText.join('\n\n') +
          `\n\nSetelah formulir dikirimkan, surat izin ananda akan otomatis diverifikasi oleh Wali Kelas.\n\n` +
          `Alhamdulillah Jazakumullahu Khairan.\n` +
          `— *Sistem Notifikasi Pengajian*`;
      } else {
        replyBody =
          `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
          `${sapaanOrtu}\n\n` +
          `Terima kasih atas konfirmasinya. Saat ini tidak ditemukan agenda pengajian dalam kurun waktu 24 jam ke depan untuk santri Anda.\n\n` +
          `Apabila ingin mengajukan izin untuk sesi pengajian mendatang, mohon berkenan menghubungi langsung Wali Kelas atau Pengurus Wilayah setempat.\n\n` +
          `Alhamdulillah Jazakumullahu Khairan.\n` +
          `— *Sistem Notifikasi Pengajian*`;
      }

      await sendReplyWithTyping(replyDestination, {
        recipientName: parentDisplayName,
        recipientUserId: user.id,
        messageType: 'CUSTOM_DIRECT',
        message: replyBody,
      });

      return {
        handled: true,
        intent: 'ABSENCE',
        replySent: true,
        replyMessage: replyBody,
        recipientPhone: replyDestination,
      };
    }

    // Sub-Kasus A.2: Pengirim adalah Pengajar, Santri, atau Pengajar Multi-Role (Pengajar + Santri)
    if (user) {
      const isTeacherRole = user.roles?.some((r) => r.role === 'PENGAJAR' || r.role === 'WALI_KELAS');
      const isStudentRole = user.roles?.some((r) => r.role === 'SANTRI') || Boolean(user.generationId);

      // Cari apakah ada jadwal mengajar dalam kurun waktu aktif
      const teacherSchedule = isTeacherRole
        ? await prisma.scheduleTeacher.findFirst({
            where: {
              teacherId: user.id,
              schedule: {
                status: { in: ['SCHEDULED', 'ACTIVE'] },
                startTime: { gte: windowStart, lte: windowEnd },
              },
            },
            include: {
              schedule: {
                include: {
                  organization: true,
                },
              },
            },
            orderBy: {
              schedule: { startTime: 'asc' },
            },
          })
        : null;

      // Cari apakah ada jadwal belajar santri yang sesuai jenjang & hierarki wilayah
      const studentSchedule = isStudentRole
        ? await findMatchingScheduleForStudent(
            {
              id: user.id,
              organizationId: user.organizationId,
              generationId: user.generationId,
              organizationHierarchyIds: getOrganizationAncestorIds(user),
            },
            windowStart,
            windowEnd
          )
        : null;

      // Kasus A.2.1: Multi-Role Aktif (Terjadwal Mengajar DAN Terdaftar Santri di Window Waktu Ini)
      if (teacherSchedule && studentSchedule) {
        const schT = teacherSchedule.schedule;
        const dayDateT = formatIndonesianDate(schT.startTime);
        const timeRangeT = `${formatIndonesianTime(schT.startTime)} - ${formatIndonesianTime(schT.endTime)} WIB`;
        const scheduleUrlT = `${baseUrl}/jadwal/${schT.id}`;

        const schS = studentSchedule;
        const dayDateS = formatIndonesianDate(schS.startTime);
        const timeRangeS = `${formatIndonesianTime(schS.startTime)} - ${formatIndonesianTime(schS.endTime)} WIB`;
        const absenceTokenS = generateStudentAbsenceRequestToken(
          schS.id,
          user.id,
          user.id,
          'STUDENT'
        );
        const absenceUrlS = `${baseUrl}/izin/ajukan/${absenceTokenS}`;

        const userDisplayName = getBaseDisplayName(user);
        const studentGen = user.generation?.name || 'Muda-Mudi';
        const sapaanMulti = `*Ustadz ${userDisplayName}* *- Pengajar & Santri ${studentGen}.*`;

        const replyBody =
          `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
          `${sapaanMulti}\n\n` +
          `Terima kasih atas informasinya. Kami mencatat konfirmasi izin Anda untuk 2 agenda pengajian berikut:\n\n` +
          `*1. Amanah Mengajar:*\n` +
          `*${schT.title}*\n` +
          `*${dayDateT}*\n\n` +
          `*• Waktu* \`\`\`${timeRangeT}\`\`\`\n` +
          `*• Tempat* _${schT.venuePlaceName || 'Masjid'}_\n\n` +
          `*Detail Jadwal & Ruang Pengajar:*\n${scheduleUrlT}\n` +
          `_(Mohon koordinasikan permohonan badal mengajar dengan Koordinator Pengajar setempat)_\n\n` +
          `*2. Presensi Belajar Santri:*\n` +
          `*${schS.title}*\n` +
          `*${dayDateS}*\n\n` +
          `*• Waktu* \`\`\`${timeRangeS}\`\`\`\n` +
          `*• Tempat* _${schS.venuePlaceName || 'Masjid'}_\n\n` +
          `*Tautan Pengajuan Izin Santri:*\n${absenceUrlS}\n\n` +
          `Setelah formulir dikirimkan, pengajuan izin santri Anda akan langsung diverifikasi oleh Wali Kelas.\n\n` +
          `Alhamdulillah Jazakumullahu Khairan.\n` +
          `— *Sistem Notifikasi Pengajian*`;

        await sendReplyWithTyping(replyDestination, {
          recipientName: userDisplayName,
          recipientUserId: user.id,
          messageType: 'CUSTOM_DIRECT',
          message: replyBody,
        });

        return {
          handled: true,
          intent: 'ABSENCE',
          replySent: true,
          replyMessage: replyBody,
          recipientPhone: replyDestination,
        };
      }

      // Kasus A.2.2: Pengajar Biasa (Sedang Terjadwal Mengajar)
      if (teacherSchedule) {
        const sch = teacherSchedule.schedule;
        const dayDate = formatIndonesianDate(sch.startTime);
        const timeRange = `${formatIndonesianTime(sch.startTime)} - ${formatIndonesianTime(sch.endTime)} WIB`;
        const userDisplayName = getBaseDisplayName(user);
        const sapaanUstadz = `*Ustadz ${userDisplayName}* *- Pengajar.*`;
        const scheduleUrl = `${baseUrl}/jadwal/${sch.id}`;

        const replyBody =
          `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
          `${sapaanUstadz}\n\n` +
          `Terima kasih atas informasinya. Kami mencatat konfirmasi izin berhalangan mengajar Anda untuk sesi:\n\n` +
          `*${sch.title}*\n` +
          `*${dayDate}*\n\n` +
          `*• Waktu* \`\`\`${timeRange}\`\`\`\n` +
          `*• Tempat* _${sch.venuePlaceName || 'Masjid'}_\n\n` +
          `*Detail Jadwal & Ruang Pengajar:*\n${scheduleUrl}\n\n` +
          `Mohon berkenan mengoordinasikan permohonan badal mengajar dengan Koordinator Pengajar atau Pengurus Wilayah setempat.\n\n` +
          `Alhamdulillah Jazakumullahu Khairan.\n` +
          `— *Sistem Notifikasi Pengajian ${sch.organization?.name || ''}*`;

        await sendReplyWithTyping(replyDestination, {
          recipientName: userDisplayName,
          recipientUserId: user.id,
          messageType: 'CUSTOM_DIRECT',
          message: replyBody,
        });

        return {
          handled: true,
          intent: 'ABSENCE',
          replySent: true,
          replyMessage: replyBody,
          recipientPhone: replyDestination,
        };
      }

      // Kasus A.2.3: Santri Mandiri (Atau Pengajar yang Sesi Ini Berperan Sebagai Santri)
      if (studentSchedule) {
        const matchedSchedule = studentSchedule;
        const absenceToken = generateStudentAbsenceRequestToken(
          matchedSchedule.id,
          user.id,
          user.id,
          'STUDENT'
        );
        const absenceUrl = `${baseUrl}/izin/ajukan/${absenceToken}`;
        const dayDate = formatIndonesianDate(matchedSchedule.startTime);
        const timeRange = `${formatIndonesianTime(matchedSchedule.startTime)} - ${formatIndonesianTime(matchedSchedule.endTime)} WIB`;

        const userDisplayName = getBaseDisplayName(user);
        const studentGen = user.generation?.name || 'Santri';
        const sapaanSantri = isTeacherRole
          ? `*Ustadz ${userDisplayName}* *- Santri ${studentGen}.*`
          : `*${formatStudentSalutation(userDisplayName)}* *- ${studentGen}.*`;

        const replyBody =
          `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
          `${sapaanSantri}\n\n` +
          `Terima kasih atas informasinya. Untuk mengajukan izin resmi pada presensi digital pengajian, silakan klik tautan instan di bawah ini (tanpa perlu login):\n\n` +
          `*${matchedSchedule.title}*\n` +
          `*${dayDate}*\n\n` +
          `*• Waktu* \`\`\`${timeRange}\`\`\`\n` +
          `*• Tempat* _${matchedSchedule.venuePlaceName || 'Masjid'}_\n\n` +
          `*Tautan Pengajuan Izin:*\n${absenceUrl}\n\n` +
          `Setelah formulir dikirimkan, pengajuan izin Anda akan langsung diverifikasi oleh Wali Kelas.\n\n` +
          `Alhamdulillah Jazakumullahu Khairan.\n` +
          `— *Sistem Notifikasi Pengajian ${matchedSchedule.organization?.name || ''}*`;

        await sendReplyWithTyping(replyDestination, {
          recipientName: userDisplayName,
          recipientUserId: user.id,
          messageType: 'CUSTOM_DIRECT',
          message: replyBody,
        });

        return {
          handled: true,
          intent: 'ABSENCE',
          replySent: true,
          replyMessage: replyBody,
          recipientPhone: replyDestination,
        };
      }

      // Kasus A.2.4: Pengajar / Santri yang tidak memiliki jadwal dalam rentang 24 jam ke depan
      const userDisplayName = getBaseDisplayName(user);
      const sapaanFallback = isTeacherRole
        ? `*Ustadz ${userDisplayName}* *- Pengajar.*`
        : `*${formatStudentSalutation(userDisplayName)}* *- ${user.generation?.name || 'Santri'}.*`;

      const replyBody =
        `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
        `${sapaanFallback}\n\n` +
        `Terima kasih atas informasinya. Saat ini tidak ditemukan sesi pengajian aktif dalam kurun waktu 24 jam ke depan.\n\n` +
        `Apabila Anda berhalangan hadir pada pengajian mendatang, silakan koordinasi langsung dengan Pengurus Wilayah atau Wali Kelas setempat.\n\n` +
        `Alhamdulillah Jazakumullahu Khairan.\n` +
        `— *Sistem Notifikasi Pengajian*`;

      await sendReplyWithTyping(replyDestination, {
        recipientName: userDisplayName,
        recipientUserId: user.id,
        messageType: 'CUSTOM_DIRECT',
        message: replyBody,
      });

      return {
        handled: true,
        intent: 'ABSENCE',
        replySent: true,
        replyMessage: replyBody,
        recipientPhone: replyDestination,
      };
    }

    // Sub-Kasus A.3: Nomor Pengirim Belum Terdaftar di Sistem
    const fallbackUnregistered =
      `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n\n` +
      `Terima kasih telah menghubungi Layanan Notifikasi Pengajian.\n\n` +
      `Nomor atau identitas WhatsApp Anda belum tertaut dengan data santri atau pengajar pada sistem kami.\n\n` +
      `💡 *Petunjuk Penautan Akun:*\n` +
      `Silakan kirimkan balasan berisi *nomor HP* Anda yang terdaftar pada sistem (contoh: *081234567890*).\n` +
      `Sistem akan langsung memverifikasi dan menghubungkan WhatsApp Anda secara otomatis.\n\n` +
      `Alhamdulillah Jazakumullahu Khairan.\n` +
      `— *Layanan Notifikasi Sistem Pengajian*`;

    await sendReplyWithTyping(replyDestination, {
      messageType: 'CUSTOM_DIRECT',
      message: fallbackUnregistered,
    });

    return {
      handled: true,
      intent: 'ABSENCE',
      replySent: true,
      replyMessage: fallbackUnregistered,
      recipientPhone: replyDestination,
    };
  }

  // =========================================================================
  // KASUS A2: INTENT TANYA MATERI / TARGET SESI TERDEKAT (INTERAKTIF)
  // Dicek sebelum MENU & GREETING agar pertanyaan materi selalu mengecek portal persiapan ajar
  // dan menghubungi pengajar bila capaian belum dipilih.
  // =========================================================================
  if (isMaterialInquiry) {
    const materialRes = await handleDirectMaterialInquiry({
      resolvedUser,
      replyDestination,
    });

    const senderDisplayName = resolvedUser ? getBaseDisplayName(resolvedUser) : undefined;
    await sendReplyWithTyping(replyDestination, {
      recipientName: senderDisplayName,
      recipientUserId: resolvedUser?.id,
      messageType: 'CUSTOM_DIRECT',
      templateCode: materialRes.hasSchedule ? 'INBOUND_MATERIAL_INQUIRY' : undefined,
      message: materialRes.replyMessage,
    });

    return {
      handled: true,
      intent: 'MATERIAL_INQUIRY',
      replySent: true,
      replyMessage: materialRes.replyMessage,
      recipientPhone: replyDestination,
    };
  }

  // =========================================================================
  // KASUS B: INTENT DOA PENUTUP / AAMIIN / GESTUR (SILENT CLOSING)
  // Menghindari looping chat ping-pong saat pengguna membalas doa bot dengan Aamiin
  // =========================================================================
  const isCourtesyGesture = /^[\p{Emoji}\s.!-]{1,4}$/u.test(rawText);
  if (isClosingPrayer || isCourtesyGesture) {
    console.log(`[WhatsApp Inbound] Doa penutup/Aamiin/gestur diterima dari ${replyDestination}. Menutup percakapan secara tenang.`);
    return {
      handled: true,
      intent: 'CLOSING_PRAYER',
      replySent: false,
      recipientPhone: replyDestination,
    };
  }

  // =========================================================================
  // KASUS C: INTENT KONFIRMASI KESIAPAN / KEHADIRAN (SIAP / INSYAALLAH)
  // Pengguna membalas pengingat jadwal dengan kesiapan hadir
  // =========================================================================
  if (isAffirmation) {
    const userSender = resolvedUser;

    const isTeacher = userSender?.roles?.some((r) => r.role === 'PENGAJAR' || r.role === 'WALI_KELAS');
    const affirmationReply = isTeacher
      ? `Alhamdulillah, terima kasih atas konfirmasinya Ustadz/Ustadzah.\n\n` +
        `Semoga Allah SWT senantiasa memberikan kemudahan, kelancaran, dan keberkahan dalam mengemban amanah mengajar generasi penerus.\n\n` +
        `— *Pengurus Pengajian*`
      : `Alhamdulillah, terima kasih atas konfirmasinya.\n\n` +
        `Selamat mengikuti sesi pengajian, semoga Allah SWT senantiasa memberikan kemudahan, kelancaran, dan keberkahan.\n\n` +
        `— *Pengurus Pengajian*`;

    await sendReplyWithTyping(replyDestination, {
      messageType: 'CUSTOM_DIRECT',
      message: affirmationReply,
    });

    return {
      handled: true,
      intent: 'AFFIRMATION',
      replySent: true,
      replyMessage: affirmationReply,
      recipientPhone: replyDestination,
    };
  }

  // =========================================================================
  // KASUS MENU / BANTUAN: INTENT PANDUAN & DAFTAR LAYANAN CHATBOT
  // Pengguna meminta bantuan, menu, fitur, info layanan, atau mengetes bot
  // =========================================================================
  if (isMenu) {
    const userSender = resolvedUser;

    const orgName = userSender?.organization?.name || 'Sistem Pengajian';
    const isTeacher = userSender?.roles?.some((r) => r.role === 'PENGAJAR' || r.role === 'WALI_KELAS');
    const isParent = Boolean(userSender?.children && userSender.children.length > 0);
    const isStudent = userSender?.roles?.some((r) => r.role === 'SANTRI');

    let profileGreeting = `*LAYANAN ASISTEN SISTEM PENGAJIAN*\n`;
    const senderDisplayName = userSender ? getBaseDisplayName(userSender) : undefined;
    if (userSender) {
      const rolesLabel = userSender.roles?.map((r) => r.role).join(', ') || 'Pengguna';
      profileGreeting += `👤 *Akun Terhubung:* ${senderDisplayName} (${rolesLabel})\n`;
      if (userSender.organization?.name) {
        profileGreeting += `🏢 *Organisasi:* ${userSender.organization.name}\n`;
      }
    } else {
      profileGreeting += `📱 *Status Akun:* _Belum tertaut langsung dengan nomor ini_\n`;
    }

    let specificGuide = '';
    if (isParent) {
      const childDisplayMap = buildDisambiguatedDisplayNameMap(
        userSender!.children.map((c) => c.student)
      );
      const childNames = userSender!.children
        .map((c) => childDisplayMap.get(c.student.id) || getBaseDisplayName(c.student))
        .join(', ');
      specificGuide =
        `\n👨‍👩‍👦 *Layanan Wali Santri (${childNames}):*\n` +
        `• Ketik *izin* atau *sakit* untuk membuka formulir digital konfirmasi izin santri instan tanpa login.\n` +
        `• Ketik *siap* untuk konfirmasi kehadiran santri pada jadwal mendatang.\n`;
    } else if (isTeacher) {
      specificGuide =
        `\n📚 *Layanan Ustadz / Pengajar:*\n` +
        `• Ketik *siap* untuk konfirmasi kesiapan mengajar sesi berikutnya.\n` +
        `• Akses web pengajian untuk pencatatan presensi santri, jurnal mengajar, dan materi kurikulum.\n`;
    } else if (isStudent) {
      specificGuide =
        `\n📖 *Layanan Santri:*\n` +
        `• Ketik *izin* atau *sakit* jika berhalangan hadir pada sesi pengajian.\n` +
        `• Ketik *siap* untuk konfirmasi kesiapan mengikuti pengajian.\n`;
    } else if (!userSender) {
      specificGuide =
        `\n🔗 *Penautan Akun Mandiri:*\n` +
        `• Jika nomor WhatsApp ini berbeda dari yang terdaftar di akun, cukup ketikkan *Nomor HP terdaftar Anda* di chat ini (contoh: *081234567890*) untuk menautkannya langsung secara mandiri.\n`;
    }

    const menuReply =
      `${profileGreeting}\n` +
      `Halo! Saya adalah asisten bot WhatsApp resmi notifikasi dan administrasi *${orgName}*.\n` +
      specificGuide +
      `\n📌 *Daftar Kata Kunci Perintah Japri:*\n` +
      `• *materi* / *target* — Cek materi pengajian terdekat\n` +
      `• *izin* / *sakit* — Ajukan izin ketidakhadiran santri instan tanpa login\n` +
      `• *siap* / *insyaallah* — Konfirmasi kesiapan mengikuti pengajian\n` +
      `• *menu* / *bantuan* — Menampilkan menu panduan layanan ini\n` +
      `• *terima kasih* / *syukron* — Ucapan apresiasi\n\n` +
      `🌐 *Portal Web Pengajian:*\n` +
      `${baseUrl}\n\n` +
      `Alhamdulillah Jazakumullahu Khairan.\n` +
      `— *Pengurus Pengajian*`;

    await sendReplyWithTyping(replyDestination, {
      recipientName: senderDisplayName,
      recipientUserId: userSender?.id,
      messageType: 'CUSTOM_DIRECT',
      message: menuReply,
    });

    return {
      handled: true,
      intent: 'MENU',
      replySent: true,
      replyMessage: menuReply,
      recipientPhone: replyDestination,
    };
  }

  // =========================================================================
  // KASUS D: INTENT SALAM / SAPAAN (HANYA SAPAAN MURNI TANPA PERTANYAAN BEBAS)
  // =========================================================================
  if (isGreeting && isPureGreetingMessage(rawText)) {
    const resolvedDisplayName = resolvedUser ? getBaseDisplayName(resolvedUser) : undefined;
    const sapaanNama = resolvedDisplayName ? `*Kak ${resolvedDisplayName}*` : 'Bapak/Ibu/Saudara';
    const orgName = resolvedUser?.organization?.name || 'Sistem Pengajian';

    const greetingReply =
      `Wa'alaikumussalam Warahmatullahi Wabarakatuh,\n` +
      `Halo ${sapaanNama}! 👋\n\n` +
      `Terima kasih telah menghubungi Layanan Notifikasi ${orgName}.\n\n` +
      `Panduan Cepat:\n` +
      `*• Konfirmasi Izin/Sakit:* Ketik *'izin'* atau *'sakit'* untuk formulir instan\n` +
      `*• Konfirmasi Kehadiran:* Ketik *'siap'* atau *'hadir'*\n` +
      `*• Menu Layanan:* Ketik *'menu'* atau *'bantuan'*\n\n` +
      `Alhamdulillah Jazakumullahu Khairan.\n` +
      `— *Pengurus Pengajian*`;

    await sendReplyWithTyping(replyDestination, {
      recipientName: resolvedDisplayName,
      recipientUserId: resolvedUser?.id,
      messageType: 'CUSTOM_DIRECT',
      message: greetingReply,
    });

    return {
      handled: true,
      intent: 'GREETING',
      replySent: true,
      replyMessage: greetingReply,
      recipientPhone: replyDestination,
    };
  }

  // =========================================================================
  // KASUS E: INTENT UCAPAN TERIMA KASIH / JAZAKALLAH
  // =========================================================================
  if (isThanks) {
    const thanksReply =
      `Alhamdulillah Jazakumullahu Khairan atas perhatian dan kerja sama Bapak/Ibu/Saudara sekalian.\n\n` +
      `Semoga Allah SWT senantiasa memberikan kemudahan, keberkahan, dan kelancaran dalam setiap aktivitas bimbingan generasi penerus.\n\n` +
      `— *Pengurus Pengajian*`;

    await sendReplyWithTyping(replyDestination, {
      messageType: 'CUSTOM_DIRECT',
      message: thanksReply,
    });

    return {
      handled: true,
      intent: 'THANKS',
      replySent: true,
      replyMessage: thanksReply,
      recipientPhone: replyDestination,
    };
  }

  // =========================================================================
  // KASUS F: PESAN TANPA KATA KUNCI TERTENTU
  // =========================================================================
  // Jika pengirim adalah user terdaftar, beri jawaban default panduan MAKSIMAL 1X PER HARI WIB
  if (resolvedUser) {
    const identityKey = `u:${resolvedUser.id}`;
    const phoneVariants = normalizedPhone
      ? getCanonicalPhoneVariants(normalizedPhone)
      : resolvedUser.phoneNumber
      ? getCanonicalPhoneVariants(resolvedUser.phoneNumber)
      : [replyDestination];

    const dailySlot = await acquireDailyDefaultReplySlot({
      scope: 'direct',
      identityKey,
      recipientUserId: resolvedUser.id,
      recipientPhoneVariants: phoneVariants,
    });

    if (!dailySlot.allowed) {
      console.log(
        `[Inbound WhatsApp] Pesan di luar kata kunci dari ${replyDestination} ("${rawText}") diabaikan (silent): jawaban default sudah dikirim hari ini (${dailySlot.dateKey}).`
      );
      return {
        handled: true,
        intent: 'OTHER',
        replySent: false,
        recipientPhone: replyDestination,
      };
    }

    const resolvedDisplayName = getBaseDisplayName(resolvedUser);
    const sapaan = `*Kak ${resolvedDisplayName}*`;
    const orgName = resolvedUser.organization?.name || 'Sistem Pengajian';
    const fallbackReply =
      `Assalamu'alaikum Warahmatullahi Wabarakatuh, ${sapaan}! 👋\n\n` +
      `Pesan Anda telah kami terima di Layanan Otomatis ${orgName}.\n\n` +
      `Silakan gunakan kata kunci perintah berikut agar sistem dapat memproses otomatis:\n` +
      `• Ketik *'materi'* / *'target'* → Cek materi & capaian sesi terdekat\n` +
      `• Ketik *'izin'* atau *'sakit'* → Formulir konfirmasi izin santri & pengajar instan\n` +
      `• Ketik *'siap'* → Konfirmasi kesiapan hadir pada pengajian\n` +
      `• Ketik *'menu'* → Panduan layanan & tautan portal web pengajian\n\n` +
      `Alhamdulillah Jazakumullahu Khairan.\n` +
      `— *Pengurus Pengajian*`;

    const sendResult = await sendReplyWithTyping(replyDestination, {
      recipientName: resolvedDisplayName,
      recipientUserId: resolvedUser.id,
      messageType: 'CUSTOM_DIRECT',
      templateCode: dailySlot.templateCode,
      magicToken: dailySlot.magicToken,
      message: fallbackReply,
    });

    if (!sendResult.success) {
      await releaseDailyDefaultReplySlot({
        scope: 'direct',
        identityKey,
      });
      return {
        handled: true,
        intent: 'OTHER',
        replySent: false,
        error: sendResult.error,
        recipientPhone: replyDestination,
      };
    }

    return {
      handled: true,
      intent: 'OTHER',
      replySent: true,
      replyMessage: fallbackReply,
      recipientPhone: replyDestination,
    };
  }

  // Jika pengirim sama sekali belum terdaftar dan pesannya acak, bot tetap diam (silent) demi mencegah spam
  console.log(
    `[Inbound WhatsApp] Pesan dari ${replyDestination} tidak memuat kata kunci ("${rawText}") dan belum terdaftar. Bot tetap diam (silent / no-reply).`
  );

  return {
    handled: false,
    intent: 'OTHER',
    replySent: false,
    recipientPhone: replyDestination,
  };
}
