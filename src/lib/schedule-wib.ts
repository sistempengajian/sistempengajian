/**
 * Utilitas Standarisasi Waktu WIB (Asia/Jakarta, UTC+7) untuk Modul Jadwal.
 * Memastikan input/edit tanggal & jam konsisten di perangkat mana pun tanpa bias timezone browser atau server.
 */

export const WIB_TIMEZONE = 'Asia/Jakarta';

const WIB_DATE_PARTS_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: WIB_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const WIB_TIME_PARTS_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: WIB_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const WIB_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: WIB_TIMEZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

function toValidDate(dateInput: Date | string): Date {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/**
 * Mengubah Date / ISO string menjadi format input tanggal HTML `YYYY-MM-DD` pada zona WIB.
 */
export function formatWibDateInput(dateInput: Date | string): string {
  const parts = WIB_DATE_PARTS_FORMATTER.formatToParts(toValidDate(dateInput));
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Mengubah Date / ISO string menjadi format input jam HTML `HH:mm` pada zona WIB.
 */
export function formatWibTimeInput(dateInput: Date | string): string {
  const parts = WIB_TIME_PARTS_FORMATTER.formatToParts(toValidDate(dateInput));
  let hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  if (hour === '24') hour = '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

/**
 * Mem-parse pasangan `YYYY-MM-DD` dan `HH:mm` secara eksplisit sebagai waktu WIB (`+07:00`).
 */
export function parseWibDateTime(dateStr: string, timeStr: string): Date {
  const cleanDate = dateStr.trim();
  const rawTime = timeStr.trim();
  const normalizedTime = /^\d{2}:\d{2}$/.test(rawTime)
    ? `${rawTime}:00`
    : /^\d{2}:\d{2}:\d{2}$/.test(rawTime)
      ? rawTime
      : '00:00:00';
  return new Date(`${cleanDate}T${normalizedTime}+07:00`);
}

/**
 * Mengonversi pasangan tanggal & jam WIB menjadi string ISO UTC yang aman dikirim ke server/database.
 */
export function parseWibDateTimeToUtcIso(dateStr: string, timeStr: string): string {
  const parsed = parseWibDateTime(dateStr, timeStr);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Format tanggal atau jam tidak valid.');
  }
  return parsed.toISOString();
}

/**
 * Menambahkan sejumlah hari pada tanggal `YYYY-MM-DD` berbasis kalender WIB.
 */
export function addDaysToWibDateStr(dateStr: string, days: number): string {
  const anchor = parseWibDateTime(dateStr, '12:00');
  if (Number.isNaN(anchor.getTime())) return dateStr;
  return formatWibDateInput(new Date(anchor.getTime() + days * 24 * 60 * 60 * 1000));
}

/**
 * Menambahkan durasi menit dari waktu mulai WIB, mengembalikan tanggal & jam selesai WIB.
 */
export function addMinutesToWibTime(
  dateStr: string,
  timeStr: string,
  minutesToAdd: number
): { dateStr: string; timeStr: string } {
  const start = parseWibDateTime(dateStr, timeStr);
  if (Number.isNaN(start.getTime())) {
    return { dateStr, timeStr };
  }
  const end = new Date(start.getTime() + minutesToAdd * 60 * 1000);
  return {
    dateStr: formatWibDateInput(end),
    timeStr: formatWibTimeInput(end),
  };
}

/**
 * Menghitung durasi dalam menit antara dua waktu; mengembalikan `0` bila belum valid.
 */
export function getWibDurationMinutes(startInput: Date | string, endInput: Date | string): number {
  const start = new Date(startInput);
  const end = new Date(endInput);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
}

/**
 * Memformat rentang jadwal singkat dalam WIB untuk ringkasan atau pesan bentrok.
 */
export function formatWibConflictWindow(startInput: Date | string, endInput: Date | string): string {
  const start = toValidDate(startInput);
  const end = toValidDate(endInput);
  const datePart = WIB_SHORT_DATE_FORMATTER.format(start);
  const startTime = formatWibTimeInput(start);
  const endTime = formatWibTimeInput(end);
  return `${datePart} · ${startTime}–${endTime} WIB`;
}

export type MonthlyWeekOrdinal = 1 | 2 | 3 | 4 | 'LAST';

export interface CalendarDateWib {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dayOfWeek: number; // 0=Ahad, 1=Sen, ..., 6=Sab
  dateString: string; // "YYYY-MM-DD"
}

export interface ManualRecurrenceInput {
  repeatMode: 'NONE' | 'WEEKLY' | 'MONTHLY';
  startDateStr: string;
  repeatDays?: number[];
  recurringWeeks?: number;
  monthlyWeeks?: MonthlyWeekOrdinal[];
  recurringMonths?: number;
}

const ICAL_DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

/**
 * Mengembalikan jumlah hari pada bulan kalender tertentu (month: 1-12).
 */
export function getDaysInCalendarMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Parsing tanggal (YYYY-MM-DD, ISO string, atau Date) menjadi komponen kalender murni pada timezone tertentu.
 */
export function parseCalendarDateInTz(
  input: string | Date,
  timeZone: string = WIB_TIMEZONE
): CalendarDateWib {
  let year: number;
  let month: number;
  let day: number;

  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    const parts = input.trim().split('-').map(Number);
    year = parts[0];
    month = parts[1];
    day = parts[2];
  } else {
    const dateObj = toValidDate(input);
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const [y, m, d] = formatter.format(dateObj).split('-').map(Number);
    year = y;
    month = m;
    day = d;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = utcDate.getUTCDay();
  const dateString = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, dayOfWeek, dateString };
}

/**
 * Memeriksa apakah suatu tanggal cocok dengan filter urutan pekan hari dalam bulan (Ke-1..Ke-4 atau Terakhir).
 */
export function matchesMonthlyWeekOrdinals(
  year: number,
  month: number,
  day: number,
  monthlyWeeks?: MonthlyWeekOrdinal[] | null
): boolean {
  if (!monthlyWeeks || monthlyWeeks.length === 0) return true;
  const occurrence = Math.ceil(day / 7);
  if (
    occurrence >= 1 &&
    occurrence <= 4 &&
    monthlyWeeks.includes(occurrence as 1 | 2 | 3 | 4)
  ) {
    return true;
  }
  const isLast = day + 7 > getDaysInCalendarMonth(year, month);
  return isLast && monthlyWeeks.includes('LAST');
}

/**
 * Menentukan urutan pekan default yang paling sesuai untuk suatu tanggal `YYYY-MM-DD` (1..4 atau 'LAST').
 */
export function getDefaultMonthlyOrdinalForDateStr(dateStr: string): MonthlyWeekOrdinal {
  const { day } = parseCalendarDateInTz(dateStr, WIB_TIMEZONE);
  const occurrence = Math.ceil(day / 7);
  return occurrence > 4 ? 'LAST' : (occurrence as 1 | 2 | 3 | 4);
}

/**
 * Mengumpulkan seluruh tanggal kalender dalam rentang [startDate, endDate] yang memenuhi
 * filter hari (`selectedDays`) dan opsional urutan pekan dalam bulan (`monthlyWeeks`).
 */
export function collectCalendarDatesInRange(params: {
  startDate: string | Date;
  endDate: string | Date;
  selectedDays: number[];
  monthlyWeeks?: MonthlyWeekOrdinal[] | null;
  maxDates?: number;
  timeZone?: string;
}): CalendarDateWib[] {
  const {
    startDate: startInput,
    endDate: endInput,
    selectedDays,
    monthlyWeeks,
    maxDates = 500,
    timeZone = WIB_TIMEZONE,
  } = params;

  if (!selectedDays || selectedDays.length === 0) return [];

  const start = parseCalendarDateInTz(startInput, timeZone);
  const end = parseCalendarDateInTz(endInput, timeZone);

  const curUtc = new Date(Date.UTC(start.year, start.month - 1, start.day));
  const endUtc = new Date(Date.UTC(end.year, end.month - 1, end.day));
  const results: CalendarDateWib[] = [];

  while (curUtc <= endUtc && results.length < maxDates) {
    const dow = curUtc.getUTCDay();
    if (selectedDays.includes(dow)) {
      const year = curUtc.getUTCFullYear();
      const month = curUtc.getUTCMonth() + 1;
      const day = curUtc.getUTCDate();
      if (matchesMonthlyWeekOrdinals(year, month, day, monthlyWeeks)) {
        const dateString = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        results.push({ year, month, day, dayOfWeek: dow, dateString });
      }
    }
    curUtc.setUTCDate(curUtc.getUTCDate() + 1);
  }

  return results;
}

/**
 * Menghitung tanggal akhir bulan ke-`monthsCount` (inklusif) mulai dari `startDateStr` (`YYYY-MM-DD`).
 */
export function computeEndDateForMonthsWib(startDateStr: string, monthsCount: number): string {
  const cleanMonths = Math.min(Math.max(monthsCount, 1), 12);
  const { year, month } = parseCalendarDateInTz(startDateStr, WIB_TIMEZONE);
  const totalZeroMonth = (year * 12 + (month - 1)) + (cleanMonths - 1);
  const endYear = Math.floor(totalZeroMonth / 12);
  const endMonth = (totalZeroMonth % 12) + 1;
  const endDay = getDaysInCalendarMonth(endYear, endMonth);
  return `${endYear}-${String(endMonth).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`;
}

/**
 * Mengekspansi tanggal jadwal manual WIB sesuai pola perulangan NONE, WEEKLY (multi-hari), atau MONTHLY (pekan ke-N).
 */
export function expandManualRecurrenceDatesWib(
  input: ManualRecurrenceInput,
  maxSessions: number = 48
): CalendarDateWib[] {
  const startCal = parseCalendarDateInTz(input.startDateStr, WIB_TIMEZONE);
  if (input.repeatMode === 'NONE') {
    return [startCal];
  }

  const activeDays =
    input.repeatDays && input.repeatDays.length > 0
      ? Array.from(new Set(input.repeatDays.filter((d) => d >= 0 && d <= 6))).sort()
      : [startCal.dayOfWeek];

  if (input.repeatMode === 'WEEKLY') {
    const weeks = Math.min(Math.max(input.recurringWeeks ?? 4, 1), 12);
    const endDateStr = addDaysToWibDateStr(startCal.dateString, weeks * 7 - 1);
    return collectCalendarDatesInRange({
      startDate: startCal.dateString,
      endDate: endDateStr,
      selectedDays: activeDays,
      maxDates: maxSessions,
      timeZone: WIB_TIMEZONE,
    });
  }

  const months = Math.min(Math.max(input.recurringMonths ?? 6, 1), 12);
  const ordinals: MonthlyWeekOrdinal[] =
    input.monthlyWeeks && input.monthlyWeeks.length > 0
      ? input.monthlyWeeks
      : [getDefaultMonthlyOrdinalForDateStr(startCal.dateString)];
  const endDateStr = computeEndDateForMonthsWib(startCal.dateString, months);

  return collectCalendarDatesInRange({
    startDate: startCal.dateString,
    endDate: endDateStr,
    selectedDays: activeDays,
    monthlyWeeks: ordinals,
    maxDates: maxSessions,
    timeZone: WIB_TIMEZONE,
  });
}

/**
 * Menghasilkan string ringkas RFC-5545-like `recurringRule` untuk disimpan di kolom `Schedule.recurringRule`.
 */
export function formatRecurringRuleString(
  input: ManualRecurrenceInput,
  totalCount: number
): string | undefined {
  if (input.repeatMode === 'NONE') return undefined;

  const startCal = parseCalendarDateInTz(input.startDateStr, WIB_TIMEZONE);
  const activeDays =
    input.repeatDays && input.repeatDays.length > 0
      ? Array.from(new Set(input.repeatDays.filter((d) => d >= 0 && d <= 6))).sort()
      : [startCal.dayOfWeek];

  if (input.repeatMode === 'WEEKLY') {
    const byDay = activeDays.map((d) => ICAL_DAY_CODES[d]).join(',');
    return `FREQ=WEEKLY;BYDAY=${byDay};COUNT=${totalCount}`;
  }

  const ordinals: MonthlyWeekOrdinal[] =
    input.monthlyWeeks && input.monthlyWeeks.length > 0
      ? input.monthlyWeeks
      : [getDefaultMonthlyOrdinalForDateStr(startCal.dateString)];
  const tokens: string[] = [];
  for (const ord of ordinals) {
    const prefix = ord === 'LAST' ? '-1' : String(ord);
    for (const d of activeDays) {
      tokens.push(`${prefix}${ICAL_DAY_CODES[d]}`);
    }
  }
  return `FREQ=MONTHLY;BYDAY=${tokens.join(',')};COUNT=${totalCount}`;
}
