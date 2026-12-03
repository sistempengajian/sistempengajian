import assert from 'node:assert/strict';
import { ScheduleStatus, ScheduleType, TierLevel } from '@prisma/client';
import type { ScheduleItem } from '@/components/jadwal/ScheduleCard';
import {
  applyScheduleFilters,
  EMPTY_JADWAL_FILTERS,
  filterAndSortAgendaSchedules,
  getStartOfTodayWibMs,
  ROLE_SCOPE_FILTER_OPTIONS,
} from '@/components/jadwal/jadwalFilterUtils';

function makeSchedule(overrides: Partial<ScheduleItem>): ScheduleItem {
  return {
    id: overrides.id || 'sch-1',
    title: overrides.title || 'Pengajian Rutin',
    scheduleType: overrides.scheduleType || ScheduleType.REGULAR_ROUTINE,
    tierLevel: overrides.tierLevel || TierLevel.KELOMPOK,
    venuePlaceName: overrides.venuePlaceName || 'Masjid Al-Ikhlas',
    startTime: overrides.startTime || '2026-12-03T12:00:00.000Z',
    endTime: overrides.endTime || '2026-12-03T13:30:00.000Z',
    status: overrides.status || ScheduleStatus.SCHEDULED,
    teachers: overrides.teachers || [],
    ...overrides,
  };
}

function runTests() {
  // 1. Role scope options contain all 3 options
  assert.deepEqual(
    ROLE_SCOPE_FILTER_OPTIONS.map((o) => o.value),
    ['TEACHING', 'HOMEROOM', 'SUBSTITUTE']
  );

  const userId = 'guru-1';
  const regularTeaching = makeSchedule({
    id: 'sch-teach',
    teachers: [
      {
        teacher: { id: userId, fullName: 'Ustadz A' },
        isPrimary: true,
        isSubstitute: false,
      },
    ],
  });
  const badalTeaching = makeSchedule({
    id: 'sch-badal',
    teachers: [
      {
        teacher: { id: 'guru-lain', fullName: 'Ustadz B' },
        isPrimary: true,
        isSubstitute: false,
      },
      {
        teacher: { id: userId, fullName: 'Ustadz A' },
        isPrimary: false,
        isSubstitute: true,
      },
    ],
  });
  const homeroomAlsoTeaching = makeSchedule({
    id: 'sch-homeroom-and-teach',
    class: {
      id: 'cls-1',
      name: 'Remaja Putra',
      tierLevel: 'KELOMPOK',
      homeroomTeacherId: userId,
    },
    teachers: [
      {
        teacher: { id: userId, fullName: 'Ustadz A' },
        isPrimary: true,
        isSubstitute: false,
      },
    ],
  });
  const homeroomOnly = makeSchedule({
    id: 'sch-homeroom-only',
    class: {
      id: 'cls-2',
      name: 'Pra-Remaja',
      tierLevel: 'KELOMPOK',
      homeroomTeacherId: userId,
    },
    teachers: [
      {
        teacher: { id: 'guru-lain', fullName: 'Ustadz B' },
        isPrimary: true,
        isSubstitute: false,
      },
    ],
  });

  const allRoleSchedules = [
    regularTeaching,
    badalTeaching,
    homeroomAlsoTeaching,
    homeroomOnly,
  ];

  // TEACHING matches regular teachers (!isSubstitute), excludes SUBSTITUTE
  const teachingOnly = applyScheduleFilters(
    allRoleSchedules,
    '',
    { ...EMPTY_JADWAL_FILTERS, roleScopes: ['TEACHING'] },
    userId,
    true
  );
  assert.deepEqual(
    teachingOnly.map((s) => s.id),
    ['sch-teach', 'sch-homeroom-and-teach']
  );

  // SUBSTITUTE matches isSubstitute === true
  const substituteOnly = applyScheduleFilters(
    allRoleSchedules,
    '',
    { ...EMPTY_JADWAL_FILTERS, roleScopes: ['SUBSTITUTE'] },
    userId,
    true
  );
  assert.deepEqual(
    substituteOnly.map((s) => s.id),
    ['sch-badal']
  );

  // HOMEROOM includes homeroom class even when user also teaches in that session
  const homeroomFiltered = applyScheduleFilters(
    allRoleSchedules,
    '',
    { ...EMPTY_JADWAL_FILTERS, roleScopes: ['HOMEROOM'] },
    userId,
    true
  );
  assert.deepEqual(
    homeroomFiltered.map((s) => s.id),
    ['sch-homeroom-and-teach', 'sch-homeroom-only']
  );

  // 2. Agenda time filter with WIB day boundary
  // Reference time: 2026-12-03 18:00 UTC = 2026-12-04 01:00 WIB (start of today WIB = 2026-12-03T17:00:00.000Z)
  const refNowMs = new Date('2026-12-03T18:00:00.000Z').getTime();
  assert.equal(
    getStartOfTodayWibMs(refNowMs),
    new Date('2026-12-03T17:00:00.000Z').getTime()
  );

  const pastOlder = makeSchedule({
    id: 'past-older',
    startTime: '2026-12-01T12:00:00.000Z',
    endTime: '2026-12-01T13:30:00.000Z',
  });
  const pastYesterday = makeSchedule({
    id: 'past-yesterday',
    startTime: '2026-12-03T12:00:00.000Z', // 19:00 WIB Dec 3 -> ended before Dec 4 00:00 WIB!
    endTime: '2026-12-03T13:30:00.000Z',
  });
  const todayMorningWib = makeSchedule({
    id: 'today-morning',
    startTime: '2026-12-04T01:00:00.000Z', // 08:00 WIB Dec 4
    endTime: '2026-12-04T02:30:00.000Z',
  });
  const futureNextWeek = makeSchedule({
    id: 'future-next-week',
    startTime: '2026-12-10T12:00:00.000Z',
    endTime: '2026-12-10T13:30:00.000Z',
  });

  const agendaInput = [futureNextWeek, pastOlder, todayMorningWib, pastYesterday];

  // UPCOMING: ascending starting from start of today WIB
  const upcoming = filterAndSortAgendaSchedules(agendaInput, 'UPCOMING', refNowMs);
  assert.deepEqual(
    upcoming.map((s) => s.id),
    ['today-morning', 'future-next-week']
  );

  // PAST: descending (most recent past first)
  const past = filterAndSortAgendaSchedules(agendaInput, 'PAST', refNowMs);
  assert.deepEqual(
    past.map((s) => s.id),
    ['past-yesterday', 'past-older']
  );

  // ALL: ascending chronological order
  const all = filterAndSortAgendaSchedules(agendaInput, 'ALL', refNowMs);
  assert.deepEqual(
    all.map((s) => s.id),
    ['past-older', 'past-yesterday', 'today-morning', 'future-next-week']
  );

  console.log('✅ All jadwal role scope & agenda time filter tests passed.');
}

runTests();
