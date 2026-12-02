/**
 * Memeriksa apakah tujuan merupakan ID / JID Grup WhatsApp
 * Mendukung:
 * - Akhiran @g.us atau @temp
 * - Format numerik modern grup WA tanpa domain: diawali '120363' (panjang >= 15 digit)
 * - Format legacy grup WA: menggunakan hyphen pemisah (contoh: '628123456789-1612345678')
 */
export function isWhatsAppGroupJid(target: string | null | undefined): boolean {
  if (!target) return false;
  const trimmed = target.trim();
  if (trimmed.endsWith('@g.us') || trimmed.endsWith('@temp')) {
    return true;
  }
  // Format numerik modern WhatsApp Group tanpa suffix: diawali '120363' (panjang >= 15 digit)
  if (/^120363\d{9,}$/.test(trimmed)) {
    return true;
  }
  // Format legacy WhatsApp Group: <nomor>-<timestamp> tanpa suffix (contoh: 628xxx-1234567890)
  if (/^\d{8,18}-\d{8,18}$/.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Memastikan ID grup WhatsApp memiliki akhiran '@g.us' (standar WAHA, Baileys, dll.)
 */
export function ensureWhatsAppGroupJid(target: string | null | undefined): string {
  if (!target) return '';
  const trimmed = target.trim();
  if (trimmed.endsWith('@g.us')) return trimmed;
  if (trimmed.endsWith('@temp')) return trimmed;
  if (trimmed.includes('@')) return trimmed;
  return `${trimmed}@g.us`;
}

/**
 * Memeriksa apakah tujuan merupakan ID / JID WhatsApp bertipe LID (akhiran @lid atau mengandung @lid)
 */
export function isWhatsAppLidJid(target: string | null | undefined): boolean {
  if (!target) return false;
  const trimmed = target.trim();
  return trimmed.endsWith('@lid') || trimmed.includes('@lid');
}

/**
 * Membersihkan format WhatsApp LID dari suffix multi-device (contoh: 222788627513504:1@lid -> 222788627513504@lid)
 */
export function cleanLidJid(rawLid: string | null | undefined): string | null {
  if (!rawLid) return null;
  const trimmed = rawLid.trim();
  if (!trimmed.includes('@lid')) return null;

  const userPart = trimmed.split('@')[0].split(':')[0];
  if (!userPart) return null;
  return `${userPart}@lid`;
}

/**
 * Menormalisasi target tujuan pesan WhatsApp, mendukung nomor HP personal (628xxx), JID Grup (@g.us), maupun LID (@lid)
 */
export function normalizeRecipientDestination(rawTarget: string | null | undefined): string | null {
  if (!rawTarget) return null;
  const trimmed = rawTarget.trim();
  if (isWhatsAppGroupJid(trimmed)) {
    return ensureWhatsAppGroupJid(trimmed);
  }
  if (isWhatsAppLidJid(trimmed) || trimmed.endsWith('@c.us') || trimmed.endsWith('@s.whatsapp.net')) {
    return trimmed;
  }
  return normalizePhoneNumber(trimmed);
}

/**
 * Mengekstrak dan membersihkan nomor telepon dari berbagai format JID WhatsApp
 * (termasuk multi-device suffix seperti 628xxx:1@c.us atau 628xxx:2@s.whatsapp.net).
 * Mengabaikan JID Grup (@g.us) dan LID (@lid).
 */
export function extractCleanPhoneFromJid(rawJid: string | null | undefined): string | null {
  if (!rawJid) return null;
  const trimmed = rawJid.trim();
  if (trimmed.includes('@lid') || trimmed.includes('@g.us')) return null;

  // Pisahkan bagian domain (@c.us, @s.whatsapp.net, dll)
  const withoutDomain = trimmed.split('@')[0];
  // Pisahkan multi-device index suffix (:0, :1, :2, dll)
  const withoutDevice = withoutDomain.split(':')[0];

  return normalizePhoneNumber(withoutDevice);
}

export function normalizePhoneNumber(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;

  // Hapus semua karakter selain angka
  let cleaned = rawPhone.replace(/\D/g, '');

  if (!cleaned) return null;

  // Jika diawali dengan '0', ganti menjadi kode negara '62'
  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.slice(1);
  } else if (cleaned.startsWith('8')) {
    cleaned = '62' + cleaned;
  }

  return cleaned;
}

export function displayPhoneNumber(phone: string | null | undefined): string {
  if (!phone) return '-';
  const cleaned = phone.replace(/\D/g, '');
  if (cleaned.length >= 10 && cleaned.length <= 13) {
    if (cleaned.startsWith('0')) {
      return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}-${cleaned.slice(8)}`;
    }
    if (cleaned.startsWith('62')) {
      return `+62 ${cleaned.slice(2, 5)}-${cleaned.slice(5, 9)}-${cleaned.slice(9)}`;
    }
  }
  return phone;
}

export function formatWhatsAppDirectUrl(
  phone: string | null | undefined,
  message: string
): string | null {
  const normalized = normalizePhoneNumber(phone);
  if (!normalized) return null;

  const encodedMessage = encodeURIComponent(message);
  return `https://wa.me/${normalized}?text=${encodedMessage}`;
}

export function formatWhatsAppUrl(
  phone: string | null | undefined,
  message: string
): string | null {
  return formatWhatsAppDirectUrl(phone, message);
}

export function isValidUuid(id: string | null | undefined): boolean {
  if (!id) return false;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(id);
}

export function sanitizeUuid(id: string | null | undefined): string | null {
  return isValidUuid(id) ? (id as string) : null;
}

/**
 * Menghasilkan variasi format nomor telepon yang sah secara kanonikal
 * (lokal 08x, internasional 62x, +62x, format strip, dan format spasi)
 * untuk pencarian eksak tanpa risiko salah akun (false-positive).
 */
export function getCanonicalPhoneVariants(rawPhone: string | null | undefined): string[] {
  if (!rawPhone) return [];
  const normalized = normalizePhoneNumber(rawPhone);
  if (!normalized) return [];

  const localFormat = normalized.startsWith('62') ? '0' + normalized.slice(2) : normalized;
  const variants = new Set<string>();

  variants.add(normalized); // '6281234567890'
  variants.add(localFormat); // '081234567890'
  variants.add(`+${normalized}`); // '+6281234567890'

  if (localFormat.length >= 10 && localFormat.length <= 13) {
    // 0812-3456-7890
    variants.add(`${localFormat.slice(0, 4)}-${localFormat.slice(4, 8)}-${localFormat.slice(8)}`);
    // 0812 3456 7890
    variants.add(`${localFormat.slice(0, 4)} ${localFormat.slice(4, 8)} ${localFormat.slice(8)}`);
  }

  if (normalized.length >= 11 && normalized.length <= 14) {
    // +62 812-3456-7890
    variants.add(`+62 ${normalized.slice(2, 5)}-${normalized.slice(5, 9)}-${normalized.slice(9)}`);
    // +62 812 3456 7890
    variants.add(`+62 ${normalized.slice(2, 5)} ${normalized.slice(5, 9)} ${normalized.slice(9)}`);
  }

  const rawTrimmed = rawPhone.trim();
  if (rawTrimmed) {
    variants.add(rawTrimmed);
  }

  return Array.from(variants);
}

/**
 * Helper untuk memformat title sapaan orang tua secara dinamis (Bapak / Ibu / Bp./Ibu).
 * Relasi WALI atau gabungan keduanya menggunakan `Bp./Ibu` agar tidak salah default menjadi `Bapak`
 * ketika gender akun WALI belum diisi spesifik.
 */
export function formatParentSalutation(
  parentName: string,
  gender?: string | null,
  relationshipType?: string | null
): string {
  const cleanName = parentName.trim();
  const normalizedRel = relationshipType?.trim().toUpperCase();

  // Hindari penulisan gelar ganda jika nama sudah diawali sapaan atau berbentuk "Wali ..."
  if (/^(bp\.?\s*\/\s*ibu|bapak\s*\/\s*ibu|pak\s*\/\s*ibu|bapak|ibu)\b/i.test(cleanName)) {
    return cleanName;
  }

  if (normalizedRel === 'AYAH') {
    return `Bapak ${cleanName}`;
  }
  if (normalizedRel === 'IBU') {
    return `Ibu ${cleanName}`;
  }
  if (normalizedRel === 'WALI') {
    return `Bp./Ibu ${cleanName}`;
  }
  if (gender === 'MALE') {
    return `Bapak ${cleanName}`;
  }
  if (gender === 'FEMALE') {
    return `Ibu ${cleanName}`;
  }
  return `Bp./Ibu ${cleanName}`;
}

/**
 * Menentukan relasi sapaan efektif untuk orang tua/wali yang memiliki satu atau lebih anak.
 * Jika relasi berisi WALI atau gabungan AYAH + IBU pada kontak yang sama, mengembalikan 'WALI' sehingga disapa `Bp./Ibu`.
 */
export function resolveParentSalutationRelation(
  relations?: Array<{ relationshipType?: string | null }> | null
): 'AYAH' | 'IBU' | 'WALI' | null {
  if (!relations || relations.length === 0) return null;
  const types = new Set(
    relations
      .map((r) => r.relationshipType?.trim().toUpperCase())
      .filter((t): t is string => Boolean(t))
  );
  if (types.size === 1) {
    const [only] = Array.from(types);
    if (only === 'AYAH' || only === 'IBU' || only === 'WALI') {
      return only;
    }
  }
  if (types.has('AYAH') && types.has('IBU')) return 'WALI';
  if (types.has('AYAH') && !types.has('IBU')) return 'AYAH';
  if (types.has('IBU') && !types.has('AYAH')) return 'IBU';
  if (types.has('WALI') && !types.has('AYAH') && !types.has('IBU')) return 'WALI';
  return 'WALI';
}

/**
 * Helper untuk memformat title sapaan pengajar (Ustadz / Ustadzah)
 */
export function formatTeacherSalutation(
  teacherName: string,
  gender?: string | null
): string {
  const cleanName = teacherName.trim();
  if (gender === 'FEMALE') {
    return `Ustadzah ${cleanName}`;
  }
  return `Ustadz ${cleanName}`;
}

/**
 * Helper untuk memformat title sapaan santri (Kak [Nama Santri] tanpa kata Yth.)
 */
export function formatStudentSalutation(studentName: string): string {
  return `Kak ${studentName.trim()}`;
}

/**
 * Helper untuk memformat blok catatan tambahan jadwal (jika ada) dan pesan khusus pengajar
 */
export function formatScheduleNotesBlock(
  notes?: string | null,
  teacherBroadcastNote?: string | null
): string {
  const parts: string[] = [];
  if (notes && notes.trim()) {
    parts.push(`*• Catatan* _${notes.trim()}_`);
  }
  if (teacherBroadcastNote && teacherBroadcastNote.trim()) {
    parts.push(`*• Pesan Pengajar* _${teacherBroadcastNote.trim()}_`);
  }
  if (parts.length === 0) return '';
  return `\n${parts.join('\n')}\n`;
}

/**
 * Helper untuk memformat blok kelas / jenjang jadwal:
 * - Jika 1 kelas: ` _Remaja (Kelas A)_`
 * - Jika >1 kelas:
 *   \n`- Remaja 1`
 *   \n`- Remaja 2`
 *   \n`- Remaja 3`
 */
export function formatScheduleClassBlock(classes: string | string[] | null | undefined): string {
  if (!classes) return ' _Semua Kelas_';

  let list: string[] = [];
  if (Array.isArray(classes)) {
    list = classes.map((c) => c.trim()).filter(Boolean);
  } else if (typeof classes === 'string') {
    if (classes.includes('\n')) {
      list = classes
        .split('\n')
        .map((c) => c.replace(/^[-*•`\s]+/, '').replace(/`+$/, '').trim())
        .filter(Boolean);
    } else if (classes.includes(',')) {
      list = classes.split(',').map((c) => c.trim()).filter(Boolean);
    } else {
      list = [classes.trim()];
    }
  }

  if (list.length === 0) {
    return ' _Semua Kelas_';
  }

  if (list.length === 1) {
    return ` _${list[0]}_`;
  }

  const formattedItems = list.map((item) => `_${item}_`).join(' *-* ');
  return `\n   ${formattedItems}`;
}

export const UNSELECTED_MATERIAL_LABEL = 'Pengajar belum memilih materi';

/**
 * Helper untuk memformat blok materi ajar jadwal:
 * - Jika 1 materi: ` _Tafsir Surat Al-Hujurat_`
 * - Jika >1 materi:
 *   \n`- Alim-Faqih Okt`
 *   \n`- Akhlakul Karimah Okt`
 *   \n`- Kemandirian Okt`
 */
export function formatScheduleMaterialsBlock(materials: string | string[] | null | undefined): string {
  if (!materials) return ` _${UNSELECTED_MATERIAL_LABEL}_`;

  let list: string[] = [];
  if (Array.isArray(materials)) {
    list = materials.map((m) => m.trim()).filter(Boolean);
  } else if (typeof materials === 'string') {
    if (materials.includes('\n')) {
      list = materials
        .split('\n')
        .map((m) => m.replace(/^[-*•`\s]+/, '').replace(/`+$/, '').trim())
        .filter(Boolean);
    } else if (materials.includes(',')) {
      list = materials.split(',').map((m) => m.trim()).filter(Boolean);
    } else {
      list = [materials.trim()];
    }
  }

  if (list.length === 0) {
    return ` _${UNSELECTED_MATERIAL_LABEL}_`;
  }

  if (list.length === 1) {
    return ` _${list[0]}_`;
  }

  const formattedItems = list.map((item) => `\`- ${item}\``).join('\n');
  return `\n${formattedItems}`;
}

/**
 * Helper untuk memformat materi pada ringkasan santri keluarga (Family Digest):
 * - Jika 1 materi: ` _Judul Materi_` (inline)
 * - Jika >1 materi:
 *   \n   `- Materi 1`
 *   \n   `- Materi 2`
 */
export function formatFamilyStudentMaterialsBlock(
  materials: string | string[] | null | undefined,
  indent = '   '
): string {
  if (!materials) return ` _${UNSELECTED_MATERIAL_LABEL}_`;

  let list: string[] = [];
  if (Array.isArray(materials)) {
    list = materials.map((m) => m.trim()).filter(Boolean);
  } else if (typeof materials === 'string') {
    if (materials.includes('\n')) {
      list = materials
        .split('\n')
        .map((m) => m.replace(/^[-*•`\s]+/, '').replace(/`+$/, '').trim())
        .filter(Boolean);
    } else if (materials.includes(',')) {
      list = materials.split(',').map((m) => m.trim()).filter(Boolean);
    } else {
      list = [materials.trim()];
    }
  }

  if (list.length === 0) {
    return ` _${UNSELECTED_MATERIAL_LABEL}_`;
  }

  if (list.length === 1) {
    return ` _${list[0]}_`;
  }

  const formattedItems = list.map((item) => `${indent}\`- ${item}\``).join('\n');
  return `\n${formattedItems}`;
}

export function getBaseAppUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return 'http://localhost:3000';
}

export function formatTime(date: Date): string {
  const formatted = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(date);
  return formatted.replace('.', ':');
}

export function formatIndonesianDate(date: Date): string {
  const formatted = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(date);
  return formatted.replace(/^Minggu,/i, 'Ahad,');
}
