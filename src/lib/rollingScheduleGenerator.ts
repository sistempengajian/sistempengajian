/**
 * Rolling Schedule Generator Engine — Terpadu (Mendukung Berurutan, Auto-Resume, & Acak Adil)
 *
 * Mengkonversi blueprint RollingPengajian + parameter jadwal menjadi
 * array sesi konkret yang siap disimpan ke tabel Schedule.
 */

import type { RollingIntervalType } from "@prisma/client";
import {
  collectCalendarDatesInRange,
  parseCalendarDateInTz,
  type CalendarDateWib,
  type MonthlyWeekOrdinal,
} from "./schedule-wib";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface MaterialQueue {
  stepOrder: number;
  title?: string | null;
  items: { slotIndex: number; materialId: string; materialTitle: string }[];
}

export interface TeacherQueue {
  stepOrder: number;
  title?: string | null;
  items: {
    slotIndex: number;
    teacherId: string;
    teacherName: string;
    substituteTeacherId?: string | null;
    substituteTeacherName?: string | null;
  }[];
}

/** Subset dari RollingPengajian yang dibutuhkan generator. */
export interface RollingBlueprint {
  id: string;
  name: string;
  targetScope: "KELAS" | "GENERASI" | "WILAYAH_UMUM";
  organizationId: string;
  tierLevel: "KELOMPOK" | "DESA" | "DAERAH";
  venuePlaceName: string;
  venueType?: string | null;
  materialRolling?: {
    id: string;
    rollingType: RollingIntervalType;
    itemsPerSession: number;
    queues: MaterialQueue[];
  } | null;
  teacherRolling: {
    id: string;
    rollingType: RollingIntervalType;
    teachersPerSession: number;
    queues: TeacherQueue[];
  };
  targetClasses: { classId: string; className: string }[];
  targetGenerations: { generationId: string; generationName: string }[];
}

export interface GeneratorInput {
  blueprint: RollingBlueprint;
  /** 0=Ahad, 1=Sen, ..., 6=Sab */
  selectedDays: number[];
  /** Opsional filter urutan pekan dalam bulan kalender (1..4 atau 'LAST'); kosong = tiap pekan */
  monthlyWeeks?: MonthlyWeekOrdinal[];
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"
  startDate: Date | string;
  endDate: Date | string;
  /** Indeks awal antrean materi (0-based, default 0) */
  startMaterialStep?: number;
  /** Indeks awal antrean pengajar (0-based, default 0) */
  startTeacherStep?: number;
  /** Mode Acak Adil per Siklus (Fisher-Yates + anti-dobel batas siklus) */
  shuffleTeachers?: boolean;
  /** Seed deterministik agar hasil Preview identik 100% dengan hasil Simpan */
  shuffleSeed?: number;
  /** Izinkan sesi lewat tengah malam (default false agar salah ketik jam tertolak) */
  allowOvernight?: boolean;
  /** ID batch unik untuk grouping (akan di-generate jika tidak diberikan) */
  batchId?: string;
  /** Timezone name (default: "Asia/Jakarta") */
  timeZone?: string;
}

export interface GeneratedSessionTeacher {
  slotIndex: number;
  teacherId: string;
  teacherName: string;
  isPrimary: boolean;
  substituteTeacherId?: string | null;
  substituteTeacherName?: string | null;
}

/** Satu sesi yang akan disimpan ke tabel `Schedule` */
export interface GeneratedSession {
  title: string;
  organizationId: string;
  tierLevel: "KELOMPOK" | "DESA" | "DAERAH";
  classId: string | null;
  targetScope: "KELAS" | "GENERASI" | "WILAYAH_UMUM";
  targetClassIds: string[];
  targetGenerationIds: string[];
  /** Untuk target GENERASI, ini adalah ID generasi (bukan classId) */
  generationTargetId: string | null;
  venuePlaceName: string;
  venueType: string | null;
  startTime: Date;
  endTime: Date;
  rollingPengajianId: string;
  rollingBatchId: string;
  rollingMaterialStepOrder: number;
  rollingTeacherStepOrder: number;
  /** Materi yang dijadwalkan pada sesi ini */
  scheduleMaterials: { materialId: string; materialTitle: string; slotIndex: number }[];
  /** Daftar seluruh pengajar (utama & pendamping) dan badal pada sesi ini */
  teachers: GeneratedSessionTeacher[];
  /** Pengajar primary */
  primaryTeacherId: string;
  primaryTeacherName: string;
  /** Pengajar pengganti (badal), jika ada */
  substituteTeacherId: string | null;
  substituteTeacherName: string | null;
}

export interface GeneratorSummarySession {
  date: string; // "YYYY-MM-DD"
  dayName: string;
  timeRange: string;
  materialTitle: string;
  teacherName: string;
  stepOrder: number;
  teacherStepOrder: number;
}

export interface GeneratorResult {
  batchId: string;
  shuffleSeed: number;
  sessions: GeneratedSession[];
  /** Ringkasan untuk preview */
  summary: {
    totalSessions: number;
    totalMaterialRotations: number;
    totalTeacherRotations: number;
    sessionDates: Date[];
    sampleSessions: GeneratorSummarySession[];
  };
}

// ── Calendar Date Helpers ─────────────────────────────────────────────────────

export type CalendarDate = CalendarDateWib;
export type { MonthlyWeekOrdinal };

const DAY_NAMES_ID = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', "Jum'at", 'Sabtu'];

/**
 * PRNG deterministik ringan (Mulberry32) agar urutan Acak Adil dapat direproduksi persis
 * antara panggilan Dry-Run Preview dan Eksekusi Simpan ke database.
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Parsing input tanggal (string "YYYY-MM-DD", ISO string, atau objek Date)
 * menjadi representasi kalender murni pada timezone tertentu (default: Asia/Jakarta).
 */
export function parseCalendarDate(
  input: string | Date,
  timeZone: string = 'Asia/Jakarta'
): CalendarDate {
  return parseCalendarDateInTz(input, timeZone);
}

/**
 * Kumpulkan semua tanggal kalender dalam rentang [startDate, endDate]
 * yang cocok dengan hari yang dipilih (selectedDays: 0=Ahad..6=Sabtu)
 * serta opsional filter pekan dalam bulan kalender (monthlyWeeks: 1..4 | 'LAST').
 */
export function collectSessionCalendarDates(
  startDateInput: string | Date,
  endDateInput: string | Date,
  selectedDays: number[],
  timeZone: string = 'Asia/Jakarta',
  monthlyWeeks?: MonthlyWeekOrdinal[] | null
): CalendarDate[] {
  return collectCalendarDatesInRange({
    startDate: startDateInput,
    endDate: endDateInput,
    selectedDays,
    monthlyWeeks,
    timeZone,
  });
}

/**
 * Menggabungkan tanggal kalender dan string jam "HH:mm" menjadi objek Date WIB (+07:00).
 */
export function buildDateTimeWithTimezone(
  dateInfo: CalendarDate,
  timeStr: string
): Date {
  const [hoursStr, minutesStr] = timeStr.split(':');
  const hours = String(Number(hoursStr) || 0).padStart(2, '0');
  const minutes = String(Number(minutesStr) || 0).padStart(2, '0');
  return new Date(`${dateInfo.dateString}T${hours}:${minutes}:00+07:00`);
}

function parseTimeMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/**
 * Menggabungkan tanggal kalender dan jam selesai "HH:mm".
 * Menolak jam selesai <= jam mulai kecuali `allowOvernight` eksplisit true.
 */
export function buildEndDateTimeWithTimezone(
  dateInfo: CalendarDate,
  startTimeStr: string,
  endTimeStr: string,
  allowOvernight = false
): Date {
  const isNextDay = parseTimeMinutes(endTimeStr) <= parseTimeMinutes(startTimeStr);

  if (!isNextDay) {
    return buildDateTimeWithTimezone(dateInfo, endTimeStr);
  }

  if (!allowOvernight) {
    throw new Error('Jam selesai harus lebih lambat dari jam mulai.');
  }

  const nextUtc = new Date(Date.UTC(dateInfo.year, dateInfo.month - 1, dateInfo.day));
  nextUtc.setUTCDate(nextUtc.getUTCDate() + 1);
  const nextDateInfo: CalendarDate = {
    year: nextUtc.getUTCFullYear(),
    month: nextUtc.getUTCMonth() + 1,
    day: nextUtc.getUTCDate(),
    dayOfWeek: nextUtc.getUTCDay(),
    dateString: `${nextUtc.getUTCFullYear()}-${String(nextUtc.getUTCMonth() + 1).padStart(2, '0')}-${String(nextUtc.getUTCDate()).padStart(2, '0')}`,
  };

  return buildDateTimeWithTimezone(nextDateInfo, endTimeStr);
}

/** Menghitung nomor blok interval (per sesi, pekan kalender Senin, atau bulan kalender) */
function computeIntervalBlockNumber(params: {
  sessionIndex: number;
  sessionDateInfo: CalendarDate;
  startDateInfo: CalendarDate;
  rollingType: RollingIntervalType;
}): number {
  const { sessionIndex, sessionDateInfo, startDateInfo, rollingType } = params;

  switch (rollingType) {
    case 'PER_PENGAJIAN':
      return sessionIndex;

    case 'MINGGUAN': {
      const startUtc = Date.UTC(startDateInfo.year, startDateInfo.month - 1, startDateInfo.day);
      const sessionUtc = Date.UTC(sessionDateInfo.year, sessionDateInfo.month - 1, sessionDateInfo.day);
      const daysDiff = Math.round((sessionUtc - startUtc) / 86400000);
      const startDowMon = (startDateInfo.dayOfWeek + 6) % 7; // Senin = 0
      return Math.max(0, Math.floor((daysDiff + startDowMon) / 7));
    }

    case 'BULANAN': {
      const monthsDiff =
        (sessionDateInfo.year - startDateInfo.year) * 12 +
        (sessionDateInfo.month - startDateInfo.month);
      return Math.max(0, monthsDiff);
    }

    default:
      return sessionIndex;
  }
}

/** Hitung indeks antrian berurutan berdasarkan tipe rolling secara deterministik */
export function resolveQueueStepIndex(params: {
  sessionIndex: number;
  sessionDateInfo: CalendarDate;
  startDateInfo: CalendarDate;
  rollingType: RollingIntervalType;
  totalSteps: number;
  startStep: number;
}): number {
  const { totalSteps, startStep } = params;
  if (totalSteps === 0) return 0;

  const blockOffset = computeIntervalBlockNumber(params);
  const rawStep = startStep + blockOffset;
  return ((rawStep % totalSteps) + totalSteps) % totalSteps;
}

/**
 * Menghasilkan urutan indeks pengajar mode Acak Adil (Balanced Cycle Shuffle):
 * - Setiap siklus penuh N pengajar mengundi semua kandidat tepat 1x (adil merata).
 * - Elemen pertama siklus tidak pernah sama dengan elemen terakhir siklus sebelumnya
 *   (serta menghindari pengajar terakhir periode sebelumnya jika startStep > 0).
 */
function buildBalancedTeacherStepMap(params: {
  sessionCalendarDates: CalendarDate[];
  startDateInfo: CalendarDate;
  rollingType: RollingIntervalType;
  totalSteps: number;
  startTeacherStep: number;
  seed: number;
}): number[] {
  const {
    sessionCalendarDates,
    startDateInfo,
    rollingType,
    totalSteps,
    startTeacherStep,
    seed,
  } = params;

  if (totalSteps <= 1) {
    return sessionCalendarDates.map(() => 0);
  }

  // Kelompokkan sessionIndex ke blok interval unik sesuai urutan tampil
  const blockIdsPerSession = sessionCalendarDates.map((sessionDateInfo, sessionIndex) =>
    computeIntervalBlockNumber({
      sessionIndex,
      sessionDateInfo,
      startDateInfo,
      rollingType,
    })
  );

  const uniqueBlocks: number[] = [];
  const blockToOrdinal = new Map<number, number>();
  for (const b of blockIdsPerSession) {
    if (!blockToOrdinal.has(b)) {
      blockToOrdinal.set(b, uniqueBlocks.length);
      uniqueBlocks.push(b);
    }
  }

  const rng = createSeededRng(seed);
  const totalBlocks = uniqueBlocks.length;
  const blockStepAssignments: number[] = [];

  // Jika ada startTeacherStep (dari Auto-Resume), hindari mengulang step persis sebelum startTeacherStep
  let previousStep: number | null =
    startTeacherStep > 0
      ? ((startTeacherStep - 1) % totalSteps + totalSteps) % totalSteps
      : null;

  for (let offset = 0; offset < totalBlocks; offset += totalSteps) {
    const cycle = Array.from({ length: totalSteps }, (_, i) => i);
    // Fisher-Yates shuffle dengan RNG seeded
    for (let i = cycle.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [cycle[i], cycle[j]] = [cycle[j], cycle[i]];
    }

    // Cegah pengulangan berturut-turut pada perbatasan siklus
    if (previousStep !== null && cycle[0] === previousStep && cycle.length > 1) {
      const swapIdx = 1 + Math.floor(rng() * (cycle.length - 1));
      [cycle[0], cycle[swapIdx]] = [cycle[swapIdx], cycle[0]];
    }

    for (let k = 0; k < cycle.length && blockStepAssignments.length < totalBlocks; k++) {
      blockStepAssignments.push(cycle[k]);
      previousStep = cycle[k];
    }
  }

  return blockIdsPerSession.map((b) => blockStepAssignments[blockToOrdinal.get(b) ?? 0] ?? 0);
}

// ── Main Generator ────────────────────────────────────────────────────────────

export function generateRollingScheduleSessions(
  input: GeneratorInput
): GeneratorResult {
  const {
    blueprint,
    selectedDays,
    monthlyWeeks,
    startTime,
    endTime,
    startDate,
    endDate,
    startMaterialStep = 0,
    startTeacherStep = 0,
    shuffleTeachers = false,
    shuffleSeed,
    allowOvernight = false,
    timeZone = 'Asia/Jakarta',
  } = input;

  const effectiveSeed = shuffleSeed ?? 20261129;
  const batchId = input.batchId ?? crypto.randomUUID();

  // Validasi jam mulai vs selesai sebelum memproses seluruh rentang tanggal
  if (!allowOvernight && parseTimeMinutes(endTime) <= parseTimeMinutes(startTime)) {
    throw new Error('Jam selesai harus lebih lambat dari jam mulai.');
  }

  // 1. Kumpulkan semua tanggal sesi kalender
  const sessionCalendarDates = collectSessionCalendarDates(
    startDate,
    endDate,
    selectedDays,
    timeZone,
    monthlyWeeks
  );
  if (sessionCalendarDates.length === 0) {
    return {
      batchId,
      shuffleSeed: effectiveSeed,
      sessions: [],
      summary: {
        totalSessions: 0,
        totalMaterialRotations: 0,
        totalTeacherRotations: 0,
        sessionDates: [],
        sampleSessions: [],
      },
    };
  }

  const startDateInfo = parseCalendarDate(startDate, timeZone);

  const matQueues = blueprint.materialRolling?.queues
    ? [...blueprint.materialRolling.queues].sort((a, b) => a.stepOrder - b.stepOrder)
    : [];
  const tchQueues = [...blueprint.teacherRolling.queues].sort(
    (a, b) => a.stepOrder - b.stepOrder
  );

  // Hitung daftar step pengajar (Berurutan atau Acak Adil per Siklus)
  const teacherStepsPerSession = shuffleTeachers
    ? buildBalancedTeacherStepMap({
        sessionCalendarDates,
        startDateInfo,
        rollingType: blueprint.teacherRolling.rollingType,
        totalSteps: tchQueues.length,
        startTeacherStep,
        seed: effectiveSeed,
      })
    : sessionCalendarDates.map((dateInfo, sessionIndex) =>
        resolveQueueStepIndex({
          sessionIndex,
          sessionDateInfo: dateInfo,
          startDateInfo,
          rollingType: blueprint.teacherRolling.rollingType,
          totalSteps: tchQueues.length,
          startStep: startTeacherStep,
        })
      );

  // 2. Siapkan target kelas dan target generasi
  const targetClassIds =
    blueprint.targetScope === "KELAS"
      ? blueprint.targetClasses.map((tc) => tc.classId)
      : [];

  const targetGenerationIds =
    blueprint.targetScope === "GENERASI"
      ? blueprint.targetGenerations.map((tg) => tg.generationId)
      : [];

  const primaryClassId = targetClassIds.length > 0 ? targetClassIds[0] : null;
  const primaryGenerationId =
    targetGenerationIds.length > 0 ? targetGenerationIds[0] : null;

  // 3. Generate sesi gabungan per tanggal pertemuan
  const sessions: GeneratedSession[] = [];

  sessionCalendarDates.forEach((dateInfo, sessionIndex) => {
    const matStepIdx =
      blueprint.materialRolling && matQueues.length > 0
        ? resolveQueueStepIndex({
            sessionIndex,
            sessionDateInfo: dateInfo,
            startDateInfo,
            rollingType: blueprint.materialRolling.rollingType,
            totalSteps: matQueues.length,
            startStep: startMaterialStep,
          })
        : 0;

    const tchStepIdx = teacherStepsPerSession[sessionIndex] ?? 0;

    const matQueue = matQueues[matStepIdx];
    const tchQueue = tchQueues[tchStepIdx];

    const scheduleMaterials =
      matQueue && blueprint.materialRolling
        ? [...matQueue.items]
            .sort((a, b) => a.slotIndex - b.slotIndex)
            .slice(0, blueprint.materialRolling.itemsPerSession)
            .map((item) => ({
              materialId: item.materialId,
              materialTitle: item.materialTitle,
              slotIndex: item.slotIndex,
            }))
        : [];

    const sortedTchItems = [...(tchQueue?.items || [])]
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .slice(0, blueprint.teacherRolling.teachersPerSession || 1);

    if (sortedTchItems.length === 0) return;

    const sessionTeachers: GeneratedSessionTeacher[] = sortedTchItems.map((item, idx) => ({
      slotIndex: item.slotIndex,
      teacherId: item.teacherId,
      teacherName: item.teacherName,
      isPrimary: idx === 0,
      substituteTeacherId: item.substituteTeacherId ?? null,
      substituteTeacherName: item.substituteTeacherName ?? null,
    }));

    const primaryItem = sessionTeachers[0];
    const startDateTime = buildDateTimeWithTimezone(dateInfo, startTime);
    const endDateTime = buildEndDateTimeWithTimezone(
      dateInfo,
      startTime,
      endTime,
      allowOvernight
    );

    sessions.push({
      title: blueprint.name,
      organizationId: blueprint.organizationId,
      tierLevel: blueprint.tierLevel,
      classId: primaryClassId,
      targetScope: blueprint.targetScope,
      targetClassIds,
      targetGenerationIds,
      generationTargetId: primaryGenerationId,
      venuePlaceName: blueprint.venuePlaceName,
      venueType: blueprint.venueType ?? null,
      startTime: startDateTime,
      endTime: endDateTime,
      rollingPengajianId: blueprint.id,
      rollingBatchId: batchId,
      rollingMaterialStepOrder: matQueue ? matQueue.stepOrder : 0,
      rollingTeacherStepOrder: tchQueue ? tchQueue.stepOrder : tchStepIdx + 1,
      scheduleMaterials,
      teachers: sessionTeachers,
      primaryTeacherId: primaryItem.teacherId,
      primaryTeacherName: primaryItem.teacherName,
      substituteTeacherId: primaryItem.substituteTeacherId ?? null,
      substituteTeacherName: primaryItem.substituteTeacherName ?? null,
    });
  });

  // 4. Hitung statistik & sample sesi untuk preview (tampilkan seluruh jadwal hingga 24 baris awal agar hasil acak langsung terbaca jelas)
  const matStepSet = new Set(
    sessions
      .map((s) => s.rollingMaterialStepOrder)
      .filter((order) => order > 0)
  );
  const tchStepSet = new Set(sessions.map((s) => s.rollingTeacherStepOrder));

  const sampleSessions: GeneratorSummarySession[] = sessions
    .slice(0, 24)
    .map((s) => {
      const cal = parseCalendarDate(s.startTime, timeZone);
      return {
        date: cal.dateString,
        dayName: DAY_NAMES_ID[cal.dayOfWeek] || '',
        timeRange: `${startTime} - ${endTime} WIB`,
        materialTitle:
          s.scheduleMaterials.map((m) => m.materialTitle).join(', ') ||
          'Kurikulum Bulanan',
        teacherName: s.primaryTeacherName,
        stepOrder: s.rollingMaterialStepOrder || s.rollingTeacherStepOrder,
        teacherStepOrder: s.rollingTeacherStepOrder,
      };
    });

  return {
    batchId,
    shuffleSeed: effectiveSeed,
    sessions,
    summary: {
      totalSessions: sessions.length,
      totalMaterialRotations: matStepSet.size,
      totalTeacherRotations: tchStepSet.size,
      sessionDates: sessions.map((s) => s.startTime),
      sampleSessions,
    },
  };
}
