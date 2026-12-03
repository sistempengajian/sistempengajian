import assert from 'node:assert/strict';
import { ScheduleStatus, ScheduleType, TierLevel } from '@prisma/client';
import type { ScheduleItem } from '@/components/jadwal/ScheduleCard';
import {
  getCurrentWibYearMonth,
  getSurroundingYearMonths,
  getWibMonthDateRange,
  mergeScheduleItemsById,
  parseYearMonth,
  shiftYearMonth,
} from '@/app/(protected)/jadwal/lib/jadwal-window-utils';

function makeSchedule(id: string, startTime: string, title = 'Sesi'): ScheduleItem {
  return {
    id,
    title,
    scheduleType: ScheduleType.REGULAR_ROUTINE,
    tierLevel: TierLevel.KELOMPOK,
    venuePlaceName: 'Masjid',
    startTime,
    endTime: startTime,
    status: ScheduleStatus.SCHEDULED,
    teachers: [],
  };
}

function runTests() {
  // 1. Parse & validate YYYY-MM
  assert.deepEqual(parseYearMonth('2026-12'), {
    year: 2026,
    month: 12,
    key: '2026-12',
  });
  assert.equal(parseYearMonth('2026-13'), null);
  assert.equal(parseYearMonth('invalid'), null);

  // 2. Shift year-month across year boundaries
  assert.equal(shiftYearMonth('2026-12', 1), '2027-01');
  assert.equal(shiftYearMonth('2026-01', -1), '2025-12');
  assert.deepEqual(getSurroundingYearMonths('2026-12', 1), [
    '2026-11',
    '2026-12',
    '2027-01',
  ]);

  // 3. WIB Month UTC bounds (Asia/Jakarta UTC+7)
  // Dec 2026 starts 2026-12-01 00:00 WIB = 2026-11-30T17:00:00.000Z
  // Ends 2026-12-31 23:59:59.999 WIB = 2026-12-31T16:59:59.999Z
  const decRange = getWibMonthDateRange('2026-12');
  assert.equal(decRange.startUtc.toISOString(), '2026-11-30T17:00:00.000Z');
  assert.equal(decRange.endUtc.toISOString(), '2026-12-31T16:59:59.999Z');

  // Leap year Feb 2024 has 29 days
  const feb24 = getWibMonthDateRange('2024-02');
  assert.equal(feb24.startUtc.toISOString(), '2024-01-31T17:00:00.000Z');
  assert.equal(feb24.endUtc.toISOString(), '2024-02-29T16:59:59.999Z');

  // WIB current month crosses UTC midnight accurately
  // 2026-11-30T18:00:00Z = 2026-12-01 01:00 WIB -> '2026-12'
  assert.equal(
    getCurrentWibYearMonth(new Date('2026-11-30T18:00:00.000Z').getTime()),
    '2026-12'
  );

  // 4. Deduplicate & merge schedules by ID while updating modified records and keeping ascending order
  const existing = [
    makeSchedule('a', '2026-12-01T12:00:00.000Z', 'Sesi A Lama'),
    makeSchedule('c', '2026-12-10T12:00:00.000Z', 'Sesi C'),
  ];
  const incoming = [
    makeSchedule('a', '2026-12-01T12:00:00.000Z', 'Sesi A Baru'),
    makeSchedule('b', '2026-12-05T12:00:00.000Z', 'Sesi B'),
  ];
  const merged = mergeScheduleItemsById(existing, incoming);
  assert.deepEqual(
    merged.map((s) => `${s.id}:${s.title}`),
    ['a:Sesi A Baru', 'b:Sesi B', 'c:Sesi C']
  );

  console.log('✅ All jadwal window & cache helper tests passed.');
}

runTests();
