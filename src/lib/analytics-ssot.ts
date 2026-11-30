import { parseAssignmentConfig } from './assignmentConfig';

export type UnifiedAnalyticsPeriod =
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'LAST_3_MONTHS'
  | 'THIS_SEMESTER'
  | 'ALL';

export const JAKARTA_TIMEZONE = 'Asia/Jakarta';

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

/**
 * Mengambil komponen tanggal & waktu saat ini menurut zona waktu Asia/Jakarta (WIB, UTC+7)
 * agar perhitungan batas hari/bulan konsisten di server UTC maupun lokal.
 */
export function getJakartaDateParts(date: Date | string = new Date()): {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
} {
  const d = typeof date === 'string' ? new Date(date) : date;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: JAKARTA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(d);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parseInt(parts.find((p) => p.type === type)?.value || '0', 10);

  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: pick('hour') % 24,
    minute: pick('minute'),
  };
}

/**
 * Jumlah hari dalam bulan tertentu (1-12) menurut kalender Masehi.
 */
export function getMonthDaysCount(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

/**
 * Awal hari 00:00:00.000 WIB sebagai Date UTC instant.
 */
export function makeJakartaDayStart(year: number, month1To12: number, day: number): Date {
  return new Date(Date.UTC(year, month1To12 - 1, day, -7, 0, 0, 0));
}

/**
 * Akhir hari 23:59:59.999 WIB sebagai Date UTC instant.
 */
export function makeJakartaDayEnd(year: number, month1To12: number, day: number): Date {
  return new Date(Date.UTC(year, month1To12 - 1, day, 16, 59, 59, 999));
}

/**
 * Kunci tanggal YYYY-MM-DD berdasarkan Asia/Jakarta.
 */
export function getJakartaDateKey(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-CA', { timeZone: JAKARTA_TIMEZONE }).format(d);
}

/**
 * Format tanggal lokal Indonesia dengan paksaan timezone Asia/Jakarta.
 */
export function formatJakartaDate(
  date: Date | string,
  options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }
): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('id-ID', {
    ...options,
    timeZone: JAKARTA_TIMEZONE,
  });
}

/**
 * Format jam lokal Indonesia dalam Asia/Jakarta (misal "18:30 WIB").
 */
export function formatJakartaTime(date: Date | string, includeWibSuffix = true): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const formatted = d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: JAKARTA_TIMEZONE,
  });
  return includeWibSuffix ? `${formatted} WIB` : formatted;
}

/**
 * Total menit sejak tengah malam menurut Asia/Jakarta (untuk rata-rata jam hadir akurat di UTC server).
 */
export function getJakartaMinutesOfDay(date: Date | string): number {
  const { hour, minute } = getJakartaDateParts(date);
  return hour * 60 + minute;
}

/**
 * Normalisasi rentang periode waktu dalam WIB (Asia/Jakarta).
 * - mode `'ROLLING_YEAR_FOR_ALL'`: digunakan oleh `/analisis` (ALL = 1 tahun terakhir)
 * - mode `'UNBOUNDED_FOR_ALL'`: digunakan oleh `/laporan` (ALL = null / seluruh riwayat)
 */
export function getJakartaPeriodRange(
  period: string,
  options: { allMode?: 'ROLLING_YEAR_FOR_ALL' | 'UNBOUNDED_FOR_ALL'; now?: Date } = {}
): {
  startDate: Date | null;
  endDate: Date | null;
  periodLabel: string;
  dateRangeLabel: string;
  targetMonths: Array<{ year: number; month: number }>;
  jakartaNow: { year: number; month: number; day: number };
} {
  const nowParts = getJakartaDateParts(options.now || new Date());
  const { year, month } = nowParts; // month: 1-12

  const shiftMonth = (baseYear: number, baseMonth: number, deltaMonths: number) => {
    const dt = new Date(Date.UTC(baseYear, baseMonth - 1 + deltaMonths, 1));
    return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1 };
  };

  if (period === 'THIS_MONTH') {
    const lastDay = getMonthDaysCount(year, month);
    return {
      startDate: makeJakartaDayStart(year, month, 1),
      endDate: makeJakartaDayEnd(year, month, lastDay),
      periodLabel: 'Bulan Ini',
      dateRangeLabel: `${MONTH_NAMES_ID[month - 1]} ${year}`,
      targetMonths: [{ year, month }],
      jakartaNow: nowParts,
    };
  }

  if (period === 'LAST_MONTH') {
    const prev = shiftMonth(year, month, -1);
    const lastDay = getMonthDaysCount(prev.year, prev.month);
    return {
      startDate: makeJakartaDayStart(prev.year, prev.month, 1),
      endDate: makeJakartaDayEnd(prev.year, prev.month, lastDay),
      periodLabel: 'Bulan Lalu',
      dateRangeLabel: `${MONTH_NAMES_ID[prev.month - 1]} ${prev.year}`,
      targetMonths: [prev],
      jakartaNow: nowParts,
    };
  }

  if (period === 'LAST_3_MONTHS') {
    const startP = shiftMonth(year, month, -2);
    const midP = shiftMonth(year, month, -1);
    const lastDay = getMonthDaysCount(year, month);
    return {
      startDate: makeJakartaDayStart(startP.year, startP.month, 1),
      endDate: makeJakartaDayEnd(year, month, lastDay),
      periodLabel: '3 Bulan Terakhir',
      dateRangeLabel: `${MONTH_NAMES_ID[startP.month - 1].slice(0, 3)}–${MONTH_NAMES_ID[month - 1].slice(0, 3)} ${year}`,
      targetMonths: [startP, midP, { year, month }],
      jakartaNow: nowParts,
    };
  }

  if (period === 'THIS_SEMESTER') {
    const isGenap = month <= 6;
    const startM = isGenap ? 1 : 7;
    const endM = isGenap ? 6 : 12;
    const lastDay = getMonthDaysCount(year, endM);
    const targetMonths: Array<{ year: number; month: number }> = [];
    for (let m = startM; m <= endM; m++) {
      targetMonths.push({ year, month: m });
    }
    return {
      startDate: makeJakartaDayStart(year, startM, 1),
      endDate: makeJakartaDayEnd(year, endM, lastDay),
      periodLabel: 'Semester Ini',
      dateRangeLabel: isGenap ? `Semester Genap ${year}` : `Semester Ganjil ${year}/${year + 1}`,
      targetMonths,
      jakartaNow: nowParts,
    };
  }

  // ALL
  const ytdMonths: Array<{ year: number; month: number }> = [];
  for (let m = 1; m <= month; m++) {
    ytdMonths.push({ year, month: m });
  }

  if (options.allMode === 'ROLLING_YEAR_FOR_ALL') {
    const startP = { year: year - 1, month };
    const lastDay = getMonthDaysCount(year, month);
    return {
      startDate: makeJakartaDayStart(startP.year, startP.month, 1),
      endDate: makeJakartaDayEnd(year, month, lastDay),
      periodLabel: 'Semua Periode',
      dateRangeLabel: '1 Tahun Terakhir',
      targetMonths: ytdMonths,
      jakartaNow: nowParts,
    };
  }

  return {
    startDate: null,
    endDate: null,
    periodLabel: 'Semua Periode',
    dateRangeLabel: `Tahun ${year}`,
    targetMonths: ytdMonths,
    jakartaNow: nowParts,
  };
}

/**
 * Kunci normalisasi nama materi agar target bulanan & materi jadwal yang sama tidak terhitung ganda.
 */
export function getMaterialBaseKey(title: string): string {
  return title
    .replace(/\s+(OKT|SEP|NOV|DES|JAN|FEB|MAR|APR|MEI|JUN|JUL|AGU).*$/i, '')
    .trim()
    .toUpperCase();
}

/**
 * Menghitung total presensi yang dihitung setara hadir (HADIR + TERLAMBAT + IZIN + SAKIT),
 * sehingga hanya ALPA yang mengurangi tingkat kehadiran.
 */
export function countEquivalentPresent(counts: {
  hadir?: number;
  terlambat?: number;
  izin?: number;
  sakit?: number;
}): number {
  return (
    (counts.hadir || 0) +
    (counts.terlambat || 0) +
    (counts.izin || 0) +
    (counts.sakit || 0)
  );
}

/**
 * Rumus SSOT Karakter & Adab dengan Penalti Alpa (disetujui pada audit):
 * - Jika ada evaluasi guru (`evaluatedCount > 0`), rata-rata Adab & Keaktifan dikurangi penalti Alpa (`absent * 10`, maks 100).
 * - Jika belum ada evaluasi guru namun santri memiliki catatan hadir/izin/sakit (`attendedCount > 0`),
 *   estimasi dihitung dari kedisiplinan (`onTimeCount + excusedCount`) & keikutsertaan (`attendedCount`) dikurangi penalti Alpa.
 * - Jika belum ada sesi atau hanya Alpa (`attendedCount === 0`), skor = 0 (Belum Dinilai / Tidak Hadir).
 */
export function calculateCharacterScoresWithPenalty(params: {
  totalAdab: number;
  totalKeaktifan: number;
  evaluatedCount: number;
  totalSessions: number;
  onTimeCount: number;
  attendedCount: number;
  excusedCount?: number;
  absentCount: number;
}): {
  averageAdab: number;
  averageKeaktifan: number;
  averageCombined: number;
  alpaPenalty: number;
  source: 'TEACHER_EVAL' | 'ATTENDANCE_FALLBACK' | 'NONE';
} {
  const {
    totalAdab,
    totalKeaktifan,
    evaluatedCount,
    totalSessions,
    onTimeCount,
    attendedCount,
    excusedCount = 0,
    absentCount,
  } = params;

  const alpaPenalty = Math.min(100, Math.max(0, absentCount) * 10);

  if (evaluatedCount > 0) {
    const rawAvgAdab = Math.round(totalAdab / evaluatedCount);
    const rawAvgKeaktifan = Math.round(totalKeaktifan / evaluatedCount);
    const averageAdab = Math.max(0, rawAvgAdab - alpaPenalty);
    const averageKeaktifan = Math.max(0, rawAvgKeaktifan - alpaPenalty);
    return {
      averageAdab,
      averageKeaktifan,
      averageCombined: Math.round((averageAdab + averageKeaktifan) / 2),
      alpaPenalty,
      source: 'TEACHER_EVAL',
    };
  }

  if (totalSessions > 0 && attendedCount > 0) {
    const effectiveDisciplineCount = Math.min(totalSessions, onTimeCount + excusedCount);
    const disciplineBase = Math.round((effectiveDisciplineCount / totalSessions) * 100);
    const participationBase = Math.round((attendedCount / totalSessions) * 100);
    const averageAdab = Math.max(0, disciplineBase - alpaPenalty);
    const averageKeaktifan = Math.max(0, participationBase - alpaPenalty);
    return {
      averageAdab,
      averageKeaktifan,
      averageCombined: Math.round((averageAdab + averageKeaktifan) / 2),
      alpaPenalty,
      source: 'ATTENDANCE_FALLBACK',
    };
  }

  return {
    averageAdab: 0,
    averageKeaktifan: 0,
    averageCombined: 0,
    alpaPenalty,
    source: 'NONE',
  };
}

/**
 * Penentuan apakah suatu jadwal sesi pengajian berlaku untuk santri tertentu
 * (termasuk event `WILAYAH_UMUM` tanpa target kelas/jenjang dan batas organisasi untuk target jenjang).
 */
export function doesScheduleApplyToStudent(
  sched: {
    classId: string | null;
    organizationId: string;
    targetClasses: Array<{ classId: string }>;
    targetGenerations: Array<{ generationId: string }>;
    attendanceSessions: Array<{ records: Array<{ studentId: string }> }>;
  },
  student: {
    id: string;
    generationId?: string | null;
    classIds: string[];
    orgAncestors: string[];
  }
): boolean {
  if (sched.classId && student.classIds.includes(sched.classId)) {
    return true;
  }
  if (sched.targetClasses.some((tc) => student.classIds.includes(tc.classId))) {
    return true;
  }
  if (
    student.generationId &&
    sched.targetGenerations.some((tg) => tg.generationId === student.generationId) &&
    (student.orgAncestors.length === 0 || student.orgAncestors.includes(sched.organizationId))
  ) {
    return true;
  }
  if (
    !sched.classId &&
    sched.targetClasses.length === 0 &&
    sched.targetGenerations.length === 0 &&
    student.orgAncestors.includes(sched.organizationId)
  ) {
    return true;
  }
  if (sched.attendanceSessions.some((ses) => ses.records.some((r) => r.studentId === student.id))) {
    return true;
  }
  return false;
}

/**
 * Menentukan apakah sebuah penugasan (`Assignment`) benar-benar ditujukan untuk santri tertentu
 * (dipakai seragam oleh `/analisis` maupun `/laporan`).
 */
export function isAssignmentForStudent(
  assignment: {
    id: string;
    organizationId: string;
    classId?: string | null;
    materialId?: string | null;
    attachmentUrl?: string | null;
    class?: { id: string; generationId?: string | null } | null;
    material?: { id: string; targetGenerationId?: string | null } | null;
    submissions?: Array<{ studentId: string }>;
  },
  student: {
    id: string;
    organizationId?: string | null;
    generationId?: string | null;
    orgAncestors?: string[];
  }
): boolean {
  if (assignment.submissions?.some((sub) => sub.studentId === student.id)) {
    return true;
  }

  const orgScopeSet = new Set(
    [student.organizationId, ...(student.orgAncestors || [])].filter(Boolean) as string[]
  );
  if (orgScopeSet.size > 0 && assignment.organizationId && !orgScopeSet.has(assignment.organizationId)) {
    return false;
  }

  const config = parseAssignmentConfig(assignment.attachmentUrl);

  if (config.targetStudentIds && config.targetStudentIds.length > 0) {
    return config.targetStudentIds.includes(student.id);
  }

  if (config.targetGenerationIds && config.targetGenerationIds.length > 0) {
    if (!student.generationId) return false;
    return config.targetGenerationIds.includes(student.generationId);
  }

  if (assignment.class?.generationId) {
    if (!student.generationId) return false;
    return assignment.class.generationId === student.generationId;
  }

  if (assignment.material?.targetGenerationId) {
    if (!student.generationId) return false;
    return assignment.material.targetGenerationId === student.generationId;
  }

  if (
    !assignment.classId &&
    !assignment.materialId &&
    !config.targetGenerationIds?.length &&
    !config.targetStudentIds?.length
  ) {
    return true;
  }

  return false;
}

/**
 * Mengamankan sel CSV terhadap Formula Injection (=, +, -, @, tab, CR) & RFC4180 quotes.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export interface StudentPerformanceCategorizationInput {
  attendanceTotal: number;
  attendanceRate: number;
  attendedCount: number;
  alpaCount: number;
  curriculumRate: number;
  curriculumTargetCount: number;
  curriculumCompletedCount: number;
  characterScore: number;
  characterSource: 'TEACHER_EVAL' | 'ATTENDANCE_FALLBACK' | 'NONE';
  evaluatedCount: number;
  unitConductedSessionsCount: number;
}

export interface StudentPerformanceCategorizationResult {
  compositeScore: number;
  status: 'TOP' | 'STABLE' | 'AT_RISK';
  reasons: string[];
}

/**
 * Menghitung skor komposit (dengan re-normalisasi bobot dinamis jika target kurikulum/karakter belum tersedia)
 * serta menentukan kategori performa santri (`TOP` / `STABLE` / `AT_RISK`) dan alasan spesifiknya.
 */
export function categorizeStudentPerformance(
  input: StudentPerformanceCategorizationInput
): StudentPerformanceCategorizationResult {
  const {
    attendanceTotal,
    attendanceRate,
    attendedCount,
    alpaCount,
    curriculumRate,
    curriculumTargetCount,
    curriculumCompletedCount,
    characterScore,
    characterSource,
    evaluatedCount,
    unitConductedSessionsCount,
  } = input;

  const clampedAtt = Math.min(100, Math.max(0, attendanceRate));
  const clampedCurr = Math.min(100, Math.max(0, curriculumRate));
  const clampedChar = Math.min(100, Math.max(0, characterScore));

  const hasCurriculumTarget = curriculumTargetCount > 0;
  const hasAttendanceComponent = attendanceTotal > 0;
  const hasCurriculumComponent = curriculumTargetCount > 0 || curriculumCompletedCount > 0;
  const hasCharacterComponent = characterSource !== 'NONE';
  const hasActivity = attendanceTotal > 0 || curriculumCompletedCount > 0 || evaluatedCount > 0;

  if (!hasActivity) {
    if (unitConductedSessionsCount >= 2) {
      return {
        compositeScore: 0,
        status: 'AT_RISK',
        reasons: [`Belum ada catatan aktivitas setelah ${unitConductedSessionsCount} sesi berjalan`],
      };
    }
    if (unitConductedSessionsCount === 1) {
      return {
        compositeScore: 0,
        status: 'STABLE',
        reasons: ['Baru 1 sesi berjalan, menunggu catatan evaluasi berikutnya'],
      };
    }
    return {
      compositeScore: 0,
      status: 'STABLE',
      reasons: ['Belum ada jadwal sesi pengajian pada periode ini'],
    };
  }

  // Re-normalisasi bobot dinamis (40% Presensi, 35% Kurikulum, 25% Karakter) untuk komponen aktif
  let weightedSum = 0;
  let activeWeight = 0;
  if (hasAttendanceComponent) {
    weightedSum += clampedAtt * 0.40;
    activeWeight += 0.40;
  }
  if (hasCurriculumComponent) {
    weightedSum += clampedCurr * 0.35;
    activeWeight += 0.35;
  }
  if (hasCharacterComponent) {
    weightedSum += clampedChar * 0.25;
    activeWeight += 0.25;
  }
  const compositeScore =
    activeWeight > 0 ? Math.min(100, Math.round(weightedSum / activeWeight)) : 0;

  // 1. Kategori Unggul (TOP)
  const meetsCurriculumForTop = !hasCurriculumTarget || clampedCurr >= 70;
  if (
    compositeScore >= 85 &&
    clampedAtt >= 88 &&
    alpaCount === 0 &&
    clampedChar >= 80 &&
    meetsCurriculumForTop
  ) {
    const reasons: string[] = [];
    if (clampedAtt === 100) reasons.push('Presensi Sempurna (100%)');
    else reasons.push(`Presensi sangat baik (${clampedAtt}%)`);

    if (hasCurriculumTarget) {
      reasons.push(
        clampedCurr >= 85
          ? `Capaian kurikulum sangat tinggi (${clampedCurr}%)`
          : `Target kurikulum tercapai (${clampedCurr}%)`
      );
    }
    if (clampedChar >= 90) reasons.push('Adab & akhlak istimewa');
    else reasons.push(`Indeks karakter baik (${clampedChar})`);

    return { compositeScore, status: 'TOP', reasons };
  }

  // 2. Kategori Perlu Bina (AT_RISK)
  const hasRepeatedAlpa = alpaCount >= 2;
  const singleAlpaUntolerated = alpaCount === 1 && !(clampedAtt >= 80 && compositeScore >= 70);
  const zeroAttendance = attendanceTotal > 0 && attendedCount === 0;
  const lowAttendance = attendanceTotal > 0 && clampedAtt < 75;
  const lowCurriculum = hasCurriculumTarget && clampedCurr < 40;
  const lowCharacter = hasCharacterComponent && clampedChar < 70;

  if (
    hasRepeatedAlpa ||
    singleAlpaUntolerated ||
    zeroAttendance ||
    lowAttendance ||
    lowCurriculum ||
    lowCharacter
  ) {
    const reasons: string[] = [];
    if (hasRepeatedAlpa) {
      reasons.push(`Alpa ${alpaCount}x dalam periode ini`);
    } else if (singleAlpaUntolerated) {
      reasons.push(`Alpa 1x di luar batas toleransi (Presensi ${clampedAtt}%, Komposit ${compositeScore})`);
    }
    if (zeroAttendance) {
      reasons.push('Tidak pernah hadir pada sesi yang tercatat');
    } else if (lowAttendance) {
      reasons.push(`Tingkat kehadiran rendah (${clampedAtt}%)`);
    }
    if (lowCurriculum) {
      reasons.push(`Capaian kurikulum terhambat (${clampedCurr}%)`);
    }
    if (lowCharacter) {
      reasons.push(`Perlu bimbingan adab & keaktifan (${clampedChar})`);
    }
    return { compositeScore, status: 'AT_RISK', reasons };
  }

  // 3. Kategori Stabil (STABLE) dengan alasan spesifik & area penguatan
  const stableReasons: string[] = [];
  if (alpaCount === 1) {
    stableReasons.push('Alpa 1x (masih dalam batas toleransi stabil)');
  }
  if (attendanceTotal === 0) {
    stableReasons.push('Menunggu rekaman presensi sesi santri');
  } else if (clampedAtt < 88) {
    stableReasons.push(`Tingkatkan kehadiran (${clampedAtt}% → target ≥88%)`);
  }
  if (hasCurriculumTarget && clampedCurr < 70) {
    stableReasons.push(`Penguatan kurikulum (${clampedCurr}% → target ≥70%)`);
  }
  if (hasCharacterComponent && clampedChar < 80) {
    stableReasons.push(`Tingkatkan adab & keaktifan (${clampedChar} → target ≥80)`);
  }
  if (stableReasons.length === 0 && compositeScore < 85) {
    stableReasons.push(`Konsisten; dorong skor komposit (${compositeScore} → ≥85) untuk Unggul`);
  }
  if (stableReasons.length === 0) {
    stableReasons.push('Progres belajar stabil & konsisten');
  }

  return { compositeScore, status: 'STABLE', reasons: stableReasons };
}
