import { parseCalendarDateInTz, WIB_TIMEZONE } from '@/lib/schedule-wib';

export interface KurikulumMonthOption {
  num: number;
  name: string;
  short: string;
}

export const KURIKULUM_MONTHS: readonly KurikulumMonthOption[] = [
  { num: 1, name: 'Januari', short: 'Jan' },
  { num: 2, name: 'Februari', short: 'Feb' },
  { num: 3, name: 'Maret', short: 'Mar' },
  { num: 4, name: 'April', short: 'Apr' },
  { num: 5, name: 'Mei', short: 'Mei' },
  { num: 6, name: 'Juni', short: 'Jun' },
  { num: 7, name: 'Juli', short: 'Jul' },
  { num: 8, name: 'Agustus', short: 'Ags' },
  { num: 9, name: 'September', short: 'Sep' },
  { num: 10, name: 'Oktober', short: 'Okt' },
  { num: 11, name: 'November', short: 'Nov' },
  { num: 12, name: 'Desember', short: 'Des' },
] as const;

export type KurikulumMonthFilterMode = 'MONTH' | 'ALL';

export interface ResolvedKurikulumMonthFilter {
  mode: KurikulumMonthFilterMode;
  month: number;
  year: number;
  isDefaultCurrentMonth: boolean;
}

/**
 * Mengambil tahun dan bulan kalender berjalan di zona waktu WIB (Asia/Jakarta).
 */
export function getCurrentWibMonthYear(now: Date = new Date()): {
  year: number;
  month: number;
} {
  const cal = parseCalendarDateInTz(now, WIB_TIMEZONE);
  return {
    year: cal.year,
    month: cal.month,
  };
}

/**
 * Menyusun opsi tahun secara dinamis berbasis tahun berjalan agar tidak pernah
 * terkunci pada daftar tahun statis.
 */
export function buildYearSelectOptions(
  centerYear: number,
  extraYears: readonly number[] = []
): number[] {
  const years = new Set<number>([
    centerYear - 1,
    centerYear,
    centerYear + 1,
    centerYear + 2,
  ]);

  for (const extra of extraYears) {
    if (Number.isInteger(extra) && extra >= 2020 && extra <= 2100) {
      years.add(extra);
    }
  }

  return Array.from(years).sort((a, b) => a - b);
}

/**
 * Mem-parsing query string `month` dan `year` menjadi filter bulan yang tervalidasi.
 * Secara default (tanpa param atau param tidak valid) menampilkan Target Bulan Ini.
 */
export function resolveKurikulumMonthParam(params: {
  rawMonth?: string | null;
  rawYear?: string | null;
  currentYear: number;
  currentMonth: number;
}): ResolvedKurikulumMonthFilter {
  const { rawMonth, rawYear, currentYear, currentMonth } = params;
  const trimmedMonth = (rawMonth || '').trim().toLowerCase();

  if (trimmedMonth === 'all') {
    return {
      mode: 'ALL',
      month: currentMonth,
      year: currentYear,
      isDefaultCurrentMonth: false,
    };
  }

  if (/^\d+$/.test(trimmedMonth)) {
    const parsedMonth = Number.parseInt(trimmedMonth, 10);
    if (parsedMonth >= 1 && parsedMonth <= 12) {
      const trimmedYear = (rawYear || '').trim();
      let resolvedYear = currentYear;
      if (/^\d{4}$/.test(trimmedYear)) {
        const parsedYear = Number.parseInt(trimmedYear, 10);
        if (parsedYear >= 2020 && parsedYear <= 2100) {
          resolvedYear = parsedYear;
        }
      }
      return {
        mode: 'MONTH',
        month: parsedMonth,
        year: resolvedYear,
        isDefaultCurrentMonth:
          parsedMonth === currentMonth && resolvedYear === currentYear,
      };
    }
  }

  return {
    mode: 'MONTH',
    month: currentMonth,
    year: currentYear,
    isDefaultCurrentMonth: true,
  };
}

/**
 * Menyusun key cache unik per peran aktif, santri, kelas, sub-organisasi, jenjang, dan periode bulan.
 */
export function buildKurikulumCacheKey(params: {
  activeRole?: string | null;
  studentId?: string | null;
  classId?: string | null;
  filterOrgId?: string | null;
  genCode: string;
  monthKey: string;
}): string {
  const {
    activeRole,
    studentId,
    classId,
    filterOrgId,
    genCode,
    monthKey,
  } = params;
  return `${activeRole || 'default'}_${studentId || 'all'}_${classId || 'all'}_${filterOrgId || 'all'}_${genCode}_${monthKey}`;
}

export function formatShortMonthYearLabel(month: number, year: number): string {
  const entry = KURIKULUM_MONTHS.find((m) => m.num === month);
  return entry ? `${entry.short} ${year}` : `${month}/${year}`;
}

export function formatFullMonthYearLabel(month: number, year: number): string {
  const entry = KURIKULUM_MONTHS.find((m) => m.num === month);
  return entry ? `${entry.name} ${year}` : `${month}/${year}`;
}
