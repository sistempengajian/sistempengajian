import type { ScheduleItem } from '@/components/jadwal/ScheduleCard';
import {
  formatWibDateInput,
  getDaysInCalendarMonth,
  parseWibDateTime,
} from '@/lib/schedule-wib';

export interface ParsedYearMonth {
  year: number;
  month: number; // 1 - 12
  key: string; // YYYY-MM
}

/**
 * Mengurai string `YYYY-MM` menjadi komponen tahun & bulan (1-12).
 */
export function parseYearMonth(raw?: string | null): ParsedYearMonth | null {
  if (!raw || typeof raw !== 'string') return null;
  const match = /^(\d{4})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (
    !Number.isInteger(year) ||
    year < 2020 ||
    year > 2040 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    return null;
  }

  return {
    year,
    month,
    key: `${year}-${String(month).padStart(2, '0')}`,
  };
}

/**
 * Mengembalikan `YYYY-MM` bulan berjalan pada zona waktu WIB (`Asia/Jakarta`).
 */
export function getCurrentWibYearMonth(nowMs = Date.now()): string {
  return formatWibDateInput(new Date(nowMs)).slice(0, 7);
}

/**
 * Menggeser `YYYY-MM` sebanyak `deltaMonths` bulan dengan aman lintas tahun.
 */
export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const parsed = parseYearMonth(ym);
  if (!parsed) return getCurrentWibYearMonth();
  const totalMonths = parsed.year * 12 + (parsed.month - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12 + 12) % 12 + 1;
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
}

/**
 * Mengembalikan daftar bulan di sekitar `centerYm` dengan radius `radius` bulan.
 * Default radius = 1 menghasilkan 3 bulan: `[M-1, M, M+1]`.
 */
export function getSurroundingYearMonths(
  centerYm: string,
  radius = 1
): string[] {
  const safeCenter = parseYearMonth(centerYm)?.key || getCurrentWibYearMonth();
  const safeRadius = Math.max(0, Math.min(6, Math.trunc(radius)));
  const months: string[] = [];
  for (let delta = -safeRadius; delta <= safeRadius; delta++) {
    months.push(shiftYearMonth(safeCenter, delta));
  }
  return months;
}

/**
 * Menghitung batas UTC tepat awal hingga akhir bulan kalender pada zona WIB (`+07:00`).
 */
export function getWibMonthDateRange(ym: string): {
  startUtc: Date;
  endUtc: Date;
} {
  const parsed = parseYearMonth(ym) || parseYearMonth(getCurrentWibYearMonth())!;
  const lastDay = getDaysInCalendarMonth(parsed.year, parsed.month);
  const startUtc = parseWibDateTime(`${parsed.key}-01`, '00:00:00');
  const endUtc = new Date(
    `${parsed.key}-${String(lastDay).padStart(2, '0')}T23:59:59.999+07:00`
  );
  return { startUtc, endUtc };
}

/**
 * Menggabungkan daftar jadwal baru ke cache client secara terurut & bebas duplikat (`by id`),
 * selalu menimpa record lama dengan versi terbaru jika ID sama.
 */
export function mergeScheduleItemsById(
  existing: ScheduleItem[],
  incoming: ScheduleItem[]
): ScheduleItem[] {
  const map = new Map<string, ScheduleItem>();
  for (const item of existing) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of incoming) {
    if (item?.id) map.set(item.id, item);
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
  );
}
