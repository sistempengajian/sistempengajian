'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import prisma from '@/lib/prisma';
import { revalidatePath, revalidateTag } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache';
import { ScheduleType, TierLevel, ScheduleStatus, RollingTargetScope, UserRole, ApprovalStatus } from '@prisma/client';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { getEffectiveAuthUser } from '@/lib/auth';
import { formatZodError } from '@/lib/security-utils';
import {
  formatWibTimeInput,
  formatWibConflictWindow,
  formatWibDateInput,
  parseWibDateTimeToUtcIso,
  expandManualRecurrenceDatesWib,
  formatRecurringRuleString,
  type MonthlyWeekOrdinal,
} from '@/lib/schedule-wib';
import {
  notifyScheduleChangeIfHariH,
  broadcastScheduleReminder,
  checkScheduleChangeNotificationEligibility,
  getScheduleChangeNotificationPreview,
  dispatchConfirmedScheduleChangeNotification,
} from '@/lib/whatsapp/scheduleNotificationService';
import {
  authorizeScheduleViewer,
  normalizeChecklistProgressStatus,
  resolveMaterialTargetStudentIds,
  resolveScheduleCohortStudents,
  resolveScheduleMaterialsForSession,
  resolveStudentSessionAttendanceStatus,
} from './lib/jadwal-detail-helpers';
import type {
  MaterialStudentItemStatus,
  MaterialStudentTargetSummary,
  ScheduleClassStudentRow,
  ScheduleClassStudentsResult,
  ScheduleMaterialStudentTargetsResult,
} from '@/components/jadwal/detail/scheduleDetailTypes';

const scheduleIdSchema = z.string().uuid('ID jadwal tidak valid.');
const substituteTeacherIdSchema = z.string().uuid('ID ustadz badal tidak valid.');
const rejectionReasonSchema = z.string().min(1, 'Alasan penolakan pengajuan jadwal wajib diisi.').max(500);
const notesSchema = z.string().max(1000).optional().nullable();
const updateStatusSchema = z.nativeEnum(ScheduleStatus, {
  errorMap: () => ({ message: 'Status jadwal tidak valid.' }),
});
const confirmNotificationSchema = z.object({
  scheduleId: z.string().uuid('ID jadwal tidak valid.'),
  changeDescription: z.string().min(1, 'Deskripsi perubahan wajib diisi.'),
});

const monthlyOrdinalSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal('LAST'),
]);

const repeatModeSchema = z.enum(['NONE', 'WEEKLY', 'MONTHLY']);

const MAX_MANUAL_RECURRING_SESSIONS = 48;

const createScheduleSchema = z.object({
  title: z.string({ required_error: 'Judul wajib diisi.' }).min(1, 'Judul wajib diisi.').max(150),
  scheduleType: z.nativeEnum(ScheduleType).default(ScheduleType.REGULAR_ROUTINE),
  venuePlaceName: z.string({ required_error: 'Tempat wajib diisi.' }).min(1, 'Tempat wajib diisi.').max(150),
  venueType: z.string().default('MASJID'),
  startTime: z.string({ required_error: 'Waktu mulai wajib diisi.' }),
  endTime: z.string({ required_error: 'Waktu selesai wajib diisi.' }),
  primaryTeacherId: z.string({ required_error: 'Ustadz utama wajib diisi.' }).uuid('ID Ustadz utama tidak valid.'),
  substituteTeacherId: z.string().uuid().optional().nullable().or(z.literal('')),
  targetScope: z.nativeEnum(RollingTargetScope).default(RollingTargetScope.WILAYAH_UMUM),
  organizationId: z.string().uuid().optional().nullable().or(z.literal('')),
  notes: z.string().max(1000).optional().nullable(),
  isRecurringWeekly: z.boolean().default(false),
  recurringWeeks: z.number().int().min(1).max(12).default(4),
  repeatMode: repeatModeSchema.optional(),
  repeatDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  monthlyWeeks: z.array(monthlyOrdinalSchema).max(5).optional(),
  recurringMonths: z.number().int().min(1).max(12).default(6),
});

const updateScheduleSchema = z.object({
  scheduleId: z.string().uuid('ID jadwal tidak valid.'),
  title: z.string({ required_error: 'Judul wajib diisi.' }).min(1, 'Judul wajib diisi.').max(150),
  scheduleType: z.nativeEnum(ScheduleType).default(ScheduleType.REGULAR_ROUTINE),
  venuePlaceName: z.string({ required_error: 'Tempat wajib diisi.' }).min(1, 'Tempat wajib diisi.').max(150),
  venueType: z.string().default('MASJID'),
  startTime: z.string({ required_error: 'Waktu mulai wajib diisi.' }),
  endTime: z.string({ required_error: 'Waktu selesai wajib diisi.' }),
  primaryTeacherId: z.string({ required_error: 'Ustadz utama wajib diisi.' }).uuid('ID Ustadz utama tidak valid.'),
  substituteTeacherId: z.string().uuid().optional().nullable().or(z.literal('')),
  targetScope: z.nativeEnum(RollingTargetScope).default(RollingTargetScope.WILAYAH_UMUM),
  status: z.nativeEnum(ScheduleStatus).default(ScheduleStatus.SCHEDULED),
  notes: z.string().max(1000).optional().nullable(),
});

const checkConflictSchema = z.object({
  excludeScheduleId: z.string().uuid().optional().nullable().or(z.literal('')),
  organizationId: z.string().uuid().optional().nullable().or(z.literal('')),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  primaryTeacherId: z.string().uuid().optional().nullable().or(z.literal('')),
  selectedClassIds: z.array(z.string().uuid()).default([]),
  venuePlaceName: z.string().optional().nullable(),
  isRecurringWeekly: z.boolean().default(false),
  recurringWeeks: z.number().int().min(1).max(12).default(1),
  repeatMode: repeatModeSchema.optional(),
  repeatDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  monthlyWeeks: z.array(monthlyOrdinalSchema).max(5).optional(),
  recurringMonths: z.number().int().min(1).max(12).default(6),
});

function resolveManualRecurrenceInput(params: {
  startDate: Date;
  isRecurringWeekly?: boolean;
  recurringWeeks?: number;
  repeatMode?: 'NONE' | 'WEEKLY' | 'MONTHLY';
  repeatDays?: number[];
  monthlyWeeks?: MonthlyWeekOrdinal[];
  recurringMonths?: number;
}) {
  const mode = params.repeatMode ?? (params.isRecurringWeekly ? 'WEEKLY' : 'NONE');
  return {
    repeatMode: mode,
    startDateStr: formatWibDateInput(params.startDate),
    repeatDays: params.repeatDays,
    recurringWeeks: params.recurringWeeks,
    monthlyWeeks: params.monthlyWeeks,
    recurringMonths: params.recurringMonths,
  };
}

function buildManualRecurrenceWindows(params: {
  startDate: Date;
  endDate: Date;
  recurrence: ReturnType<typeof resolveManualRecurrenceInput>;
}): Array<{ start: Date; end: Date }> {
  const { startDate, endDate, recurrence } = params;
  const startTimeWib = formatWibTimeInput(startDate);
  const durationMs = endDate.getTime() - startDate.getTime();
  const dates = expandManualRecurrenceDatesWib(recurrence, MAX_MANUAL_RECURRING_SESSIONS);

  return dates.map((cal) => {
    const s = new Date(parseWibDateTimeToUtcIso(cal.dateString, startTimeWib));
    return {
      start: s,
      end: new Date(s.getTime() + durationMs),
    };
  });
}

export type ScheduleConflictItem = {
  scheduleId: string;
  title: string;
  timeLabel: string;
  reasons: string[];
};

function parseArrayField(formData: FormData, fieldName: string): string[] {
  const val = formData.get(fieldName) as string;
  if (!val) return [];
  try {
    const parsed = JSON.parse(val);
    if (Array.isArray(parsed)) {
      return Array.from(new Set(parsed.filter((x): x is string => typeof x === 'string' && x.trim() !== '')));
    }
  } catch {
    // fallback comma separated
  }
  return Array.from(new Set(val.split(',').map((s) => s.trim()).filter(Boolean)));
}

const MANAGER_ROLE_CODES: UserRole[] = [
  'PJ_DAERAH',
  'ADMIN_MASTER',
  'PJ_DESA',
  'PJ_KELOMPOK',
];

function hasManagerRole(roleCodes: UserRole[]): boolean {
  return roleCodes.some((r) => MANAGER_ROLE_CODES.includes(r));
}

async function isScheduleOrgInScope(
  roleCodes: UserRole[],
  userOrgId: string | null | undefined,
  scheduleOrgId: string
): Promise<boolean> {
  const scopedOrgIds = await getScopedOrganizationIds(roleCodes, userOrgId || null);
  return scopedOrgIds === null || scopedOrgIds.includes(scheduleOrgId);
}

/**
 * Validasi relasi target sasaran, guru pengampu, dan materi jadwal secara konsisten
 * pada proses Create maupun Update, sekaligus membersihkan relasi residu lintas scope.
 */
async function validateAndNormalizeScheduleRelations({
  isManager,
  scheduleType,
  targetScope,
  targetOrganizationId,
  scopedOrgIds,
  primaryTeacherId,
  substituteTeacherId,
  selectedClassIds,
  selectedGenerationIds,
  selectedMaterialIds,
}: {
  isManager: boolean;
  scheduleType: ScheduleType;
  targetScope: RollingTargetScope;
  targetOrganizationId: string;
  scopedOrgIds: string[] | null;
  primaryTeacherId: string;
  substituteTeacherId?: string | null;
  selectedClassIds: string[];
  selectedGenerationIds: string[];
  selectedMaterialIds: string[];
}): Promise<
  | { error: string }
  | {
      finalClassIds: string[];
      finalGenerationIds: string[];
      finalMaterialIds: string[];
      resolvedScheduleType: ScheduleType;
    }
> {
  if (!isManager && scheduleType === ScheduleType.EVENT_AKBAR) {
    return {
      error:
        'Pengajuan jadwal oleh Pengajar hanya mendukung jenis Pengajian Rutin atau Private / Remedial.',
    };
  }

  // Validasi keberadaan Ustadz utama & Badal (bila diisi)
  const teacherIdsToVerify = substituteTeacherId
    ? Array.from(new Set([primaryTeacherId, substituteTeacherId]))
    : [primaryTeacherId];
  const activeTeachersCount = await prisma.user.count({
    where: { id: { in: teacherIdsToVerify }, status: 'ACTIVE' },
  });
  if (activeTeachersCount !== teacherIdsToVerify.length) {
    return { error: 'Ustadz utama atau Ustadz Badal yang dipilih sudah tidak aktif / tidak ditemukan.' };
  }

  let finalClassIds: string[] = [];
  let finalGenerationIds: string[] = [];

  if (targetScope === RollingTargetScope.KELAS) {
    if (selectedClassIds.length === 0) {
      return { error: 'Pilih minimal satu kelas sasaran.' };
    }

    const [targetOrgTree, classes] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: targetOrganizationId },
        select: {
          id: true,
          children: {
            select: {
              id: true,
              children: { select: { id: true } },
            },
          },
        },
      }),
      prisma.class.findMany({
        where: { id: { in: selectedClassIds } },
        select: { id: true, organizationId: true },
      }),
    ]);

    if (classes.length !== selectedClassIds.length) {
      return { error: 'Sebagian kelas sasaran tidak ditemukan di sistem.' };
    }

    const allowedTargetOrgIds = new Set<string>([targetOrganizationId]);
    if (targetOrgTree) {
      for (const child of targetOrgTree.children) {
        allowedTargetOrgIds.add(child.id);
        for (const grandchild of child.children) {
          allowedTargetOrgIds.add(grandchild.id);
        }
      }
    }

    const hasOutOfScopeClass = classes.some(
      (c) =>
        (scopedOrgIds !== null && !scopedOrgIds.includes(c.organizationId)) ||
        !allowedTargetOrgIds.has(c.organizationId)
    );
    if (hasOutOfScopeClass) {
      return {
        error:
          'Ada kelas sasaran yang tidak berada di bawah unit wilayah terpilih.',
      };
    }

    finalClassIds = selectedClassIds;
  } else if (targetScope === RollingTargetScope.GENERASI) {
    if (selectedGenerationIds.length === 0) {
      return { error: 'Pilih minimal satu jenjang santri sasaran.' };
    }
    const existingGenCount = await prisma.generation.count({
      where: { id: { in: selectedGenerationIds } },
    });
    if (existingGenCount !== selectedGenerationIds.length) {
      return { error: 'Sebagian jenjang santri yang dipilih tidak ditemukan.' };
    }
    finalGenerationIds = selectedGenerationIds;
  }

  if (selectedMaterialIds.length > 0) {
    const validMaterialsCount = await prisma.material.count({
      where: { id: { in: selectedMaterialIds } },
    });
    if (validMaterialsCount !== selectedMaterialIds.length) {
      return { error: 'Sebagian materi yang dipilih tidak valid atau sudah dihapus.' };
    }
  }

  return {
    finalClassIds,
    finalGenerationIds,
    finalMaterialIds: selectedMaterialIds,
    resolvedScheduleType: scheduleType,
  };
}

/**
 * Memeriksa potensi bentrok jadwal (Ustadz utama, kelas sasaran, dan lokasi tempat dalam organisasi yang sama).
 * Bersifat informatif (non-blokir) agar pengguna tetap bisa mengonfirmasi bila sesi memang dijalankan paralel.
 */
export async function checkScheduleConflictsAction(input: z.input<typeof checkConflictSchema>): Promise<{
  error?: string;
  conflicts: ScheduleConflictItem[];
}> {
  const { authUser: user, dbUser: userProfile } = await getEffectiveAuthUser();
  if (!user || !userProfile) {
    return { error: 'Sesi pengguna tidak valid.', conflicts: [] };
  }

  const parsed = checkConflictSchema.safeParse(input);
  if (!parsed.success) {
    return { conflicts: [] };
  }

  const {
    excludeScheduleId,
    organizationId,
    startTime,
    endTime,
    primaryTeacherId,
    selectedClassIds,
    venuePlaceName,
    isRecurringWeekly,
    recurringWeeks,
    repeatMode,
    repeatDays,
    monthlyWeeks,
    recurringMonths,
  } = parsed.data;

  const startDate = new Date(startTime);
  const endDate = new Date(endTime);
  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime()) || endDate <= startDate) {
    return { conflicts: [] };
  }

  const recurrence = resolveManualRecurrenceInput({
    startDate,
    isRecurringWeekly,
    recurringWeeks,
    repeatMode,
    repeatDays,
    monthlyWeeks,
    recurringMonths,
  });
  const windows = buildManualRecurrenceWindows({
    startDate,
    endDate,
    recurrence,
  });
  if (windows.length === 0) {
    return { conflicts: [] };
  }

  const dimensionFilters: any[] = [];
  const cleanTeacherId = primaryTeacherId || null;
  if (cleanTeacherId) {
    dimensionFilters.push({
      teachers: {
        some: {
          teacherId: cleanTeacherId,
          isSubstitute: false,
        },
      },
    });
  }
  if (selectedClassIds.length > 0) {
    dimensionFilters.push({
      OR: [
        { classId: { in: selectedClassIds } },
        { targetClasses: { some: { classId: { in: selectedClassIds } } } },
      ],
    });
  }
  const cleanVenue = venuePlaceName?.trim() || '';
  const cleanOrgId = organizationId || userProfile.organizationId || null;
  if (cleanVenue.length >= 3 && cleanOrgId) {
    dimensionFilters.push({
      organizationId: cleanOrgId,
      venuePlaceName: { equals: cleanVenue, mode: 'insensitive' },
    });
  }

  if (dimensionFilters.length === 0) {
    return { conflicts: [] };
  }

  const candidates = await prisma.schedule.findMany({
    where: {
      ...(excludeScheduleId ? { id: { not: excludeScheduleId } } : {}),
      status: { in: [ScheduleStatus.SCHEDULED, ScheduleStatus.ACTIVE] },
      OR: [
        { approvalStatus: null },
        { approvalStatus: { not: ApprovalStatus.REJECTED } },
      ],
      AND: [
        {
          OR: windows.map((w) => ({
            startTime: { lt: w.end },
            endTime: { gt: w.start },
          })),
        },
        { OR: dimensionFilters },
      ],
    },
    take: 8,
    orderBy: { startTime: 'asc' },
    select: {
      id: true,
      title: true,
      startTime: true,
      endTime: true,
      organizationId: true,
      venuePlaceName: true,
      classId: true,
      teachers: {
        select: { teacherId: true, isSubstitute: true },
      },
      targetClasses: {
        select: { classId: true },
      },
    },
  });

  const conflicts: ScheduleConflictItem[] = candidates.map((row) => {
    const reasons: string[] = [];
    if (
      cleanTeacherId &&
      row.teachers.some((t) => t.teacherId === cleanTeacherId && !t.isSubstitute)
    ) {
      reasons.push('Ustadz pengampu bentrok');
    }
    const rowClassSet = new Set<string>([
      ...(row.classId ? [row.classId] : []),
      ...row.targetClasses.map((tc) => tc.classId),
    ]);
    if (selectedClassIds.some((cId) => rowClassSet.has(cId))) {
      reasons.push('Kelas sasaran sama');
    }
    if (
      cleanVenue.length >= 3 &&
      cleanOrgId &&
      row.organizationId === cleanOrgId &&
      row.venuePlaceName.trim().toLowerCase() === cleanVenue.toLowerCase()
    ) {
      reasons.push('Lokasi sama');
    }

    return {
      scheduleId: row.id,
      title: row.title,
      timeLabel: formatWibConflictWindow(row.startTime, row.endTime),
      reasons: reasons.length > 0 ? reasons : ['Waktu beririsan'],
    };
  });

  return { conflicts };
}

export async function createSchedule(formData: FormData) {
  const { authUser: user, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk membuat jadwal.' };
  }

  const actorUserId = effectiveUserId || userProfile.id;

  let selectedTeacherIds = parseArrayField(formData, 'selectedTeacherIds');
  let primaryTeacherId = (formData.get('primaryTeacherId') as string)?.trim();

  if (!primaryTeacherId && selectedTeacherIds.length > 0) {
    primaryTeacherId = selectedTeacherIds[0];
  } else if (primaryTeacherId && !selectedTeacherIds.includes(primaryTeacherId)) {
    selectedTeacherIds.unshift(primaryTeacherId);
  }

  const rawInput = {
    title: (formData.get('title') as string)?.trim(),
    scheduleType: ((formData.get('scheduleType') as string)?.trim() ||
      ScheduleType.REGULAR_ROUTINE) as ScheduleType,
    venuePlaceName: (formData.get('venuePlaceName') as string)?.trim(),
    venueType: (formData.get('venueType') as string) || 'MASJID',
    startTime: formData.get('startTime') as string,
    endTime: formData.get('endTime') as string,
    primaryTeacherId,
    substituteTeacherId: (formData.get('substituteTeacherId') as string)?.trim() || null,
    targetScope: ((formData.get('targetScope') as string) || 'WILAYAH_UMUM') as RollingTargetScope,
    organizationId: (formData.get('organizationId') as string)?.trim() || null,
    notes: (formData.get('notes') as string)?.trim() || null,
    isRecurringWeekly: formData.get('isRecurringWeekly') === 'true',
    recurringWeeks: parseInt((formData.get('recurringWeeks') as string) || '4', 10),
    repeatMode: (formData.get('repeatMode') as 'NONE' | 'WEEKLY' | 'MONTHLY' | null) || undefined,
    repeatDays: (() => {
      const raw = formData.get('repeatDays') as string | null;
      if (!raw) return undefined;
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map(Number) : undefined;
      } catch {
        return undefined;
      }
    })(),
    monthlyWeeks: (() => {
      const raw = formData.get('monthlyWeeks') as string | null;
      if (!raw) return undefined;
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : undefined;
      } catch {
        return undefined;
      }
    })(),
    recurringMonths: parseInt((formData.get('recurringMonths') as string) || '6', 10),
  };

  const validation = createScheduleSchema.safeParse(rawInput);
  if (!validation.success) {
    return { error: formatZodError(validation.error) };
  }

  const {
    title,
    scheduleType: requestedScheduleType,
    venuePlaceName,
    venueType,
    startTime: startTimeStr,
    endTime: endTimeStr,
    substituteTeacherId,
    targetScope,
    notes,
    isRecurringWeekly,
    recurringWeeks,
    repeatMode,
    repeatDays,
    monthlyWeeks,
    recurringMonths,
  } = validation.data;

  // Target Scope & Target Items
  const selectedClassIds = parseArrayField(formData, 'selectedClassIds');
  const selectedGenerationIds = parseArrayField(formData, 'selectedGenerationIds');
  const selectedMaterialIds = parseArrayField(formData, 'selectedMaterialIds').slice(0, 3); // Maks. 3 materi

  const startDate = new Date(startTimeStr);
  const endDate = new Date(endTimeStr);

  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
    return { error: 'Format tanggal dan waktu tidak valid.' };
  }

  if (endDate <= startDate) {
    return { error: 'Waktu selesai harus lebih lambat dari waktu mulai.' };
  }

  if (!userProfile?.organizationId) {
    return { error: 'Anda belum terdaftar dalam organisasi wilayah.' };
  }

  // Validasi wewenang organisasi target
  const roleCodes = userProfile.roles.map((r) => r.role) as UserRole[];
  const isManager = roleCodes.some((r) => ['PJ_DAERAH', 'ADMIN_MASTER', 'PJ_DESA', 'PJ_KELOMPOK'].includes(r));
  const isTeacher = roleCodes.includes('PENGAJAR');
  const isWaliKelas = roleCodes.includes('WALI_KELAS');

  if (!isManager && !isTeacher && !isWaliKelas) {
    return { error: 'Hanya pengurus wilayah, pengajar, atau wali kelas yang dapat membuat/mengajukan jadwal pengajian.' };
  }

  const scopedOrgIds = await getScopedOrganizationIds(roleCodes, userProfile.organizationId);

  let targetOrganizationId = (formData.get('organizationId') as string)?.trim();
  if (!targetOrganizationId) {
    targetOrganizationId = userProfile.organizationId;
  }

  if (scopedOrgIds !== null && !scopedOrgIds.includes(targetOrganizationId)) {
    return { error: 'Anda tidak memiliki hak akses untuk membuat jadwal pada unit wilayah tersebut.' };
  }

  const targetOrg = await prisma.organization.findUnique({
    where: { id: targetOrganizationId },
    select: { id: true, type: true, name: true },
  });

  if (!targetOrg) {
    return { error: 'Organisasi wilayah sasaran tidak ditemukan.' };
  }

  const tierLevel = (targetOrg.type as TierLevel) || TierLevel.KELOMPOK;

  const relationCheck = await validateAndNormalizeScheduleRelations({
    isManager,
    scheduleType: requestedScheduleType,
    targetScope,
    targetOrganizationId,
    scopedOrgIds,
    primaryTeacherId,
    substituteTeacherId,
    selectedClassIds,
    selectedGenerationIds,
    selectedMaterialIds,
  });
  if ('error' in relationCheck) {
    return { error: relationCheck.error };
  }
  const {
    finalClassIds,
    finalGenerationIds,
    finalMaterialIds,
    resolvedScheduleType,
  } = relationCheck;

  // Konfigurasi status persetujuan berdasarkan peran pembuat:
  // - PJ Wilayah: langsung APPROVED
  // - Pengajar / Wali Kelas: status PENDING untuk diverifikasi oleh PJ Wilayah
  const approvalStatus = isManager ? ApprovalStatus.APPROVED : ApprovalStatus.PENDING;
  const requestedByUserId = isManager ? null : actorUserId;
  const requesterType = isManager ? null : isWaliKelas ? 'WALI_KELAS' : 'PENGAJAR';
  const approvedByPjId = isManager ? actorUserId : null;

  try {
    const recurrenceInput = resolveManualRecurrenceInput({
      startDate,
      isRecurringWeekly,
      recurringWeeks,
      repeatMode,
      repeatDays,
      monthlyWeeks,
      recurringMonths,
    });
    const sessionWindows = buildManualRecurrenceWindows({
      startDate,
      endDate,
      recurrence: recurrenceInput,
    });
    if (sessionWindows.length === 0) {
      return {
        error:
          'Tidak ada tanggal yang cocok dengan kombinasi hari dan pola pekan yang dipilih.',
      };
    }

    const recurringRuleStr = formatRecurringRuleString(
      recurrenceInput,
      sessionWindows.length
    );

    const createdIds: string[] = [];

    await prisma.$transaction(
      async (tx) => {
        for (const window of sessionWindows) {
          const sessionStart = window.start;
          const sessionEnd = window.end;

        // Susun daftar guru pengampu
        const teacherCreations: { teacherId: string; isPrimary: boolean; isSubstitute: boolean }[] = [];
        for (const tId of selectedTeacherIds) {
          teacherCreations.push({
            teacherId: tId,
            isPrimary: tId === primaryTeacherId,
            isSubstitute: false,
          });
        }

        // Tambahkan badal jika ada (hanya Manager yang boleh delegasikan Badal langsung)
        if (isManager && substituteTeacherId && !selectedTeacherIds.includes(substituteTeacherId)) {
          teacherCreations.push({
            teacherId: substituteTeacherId,
            isPrimary: false,
            isSubstitute: true,
          });
        }

        const sch = await tx.schedule.create({
          data: {
            title,
            scheduleType: resolvedScheduleType,
            tierLevel,
            targetScope,
            organizationId: targetOrganizationId,
            classId: finalClassIds[0] || undefined,
            venuePlaceName,
            venueType,
            startTime: sessionStart,
            endTime: sessionEnd,
            recurringRule: recurringRuleStr,
            status: ScheduleStatus.SCHEDULED,
            notes,
            approvalStatus,
            requestedByUserId,
            requesterType,
            approvedByPjId,
            teachers: {
              create: teacherCreations,
            },
          },
        });

        // Simpan relasi multi-kelas jika target scope KELAS
        if (finalClassIds.length > 0) {
          await tx.scheduleClass.createMany({
            data: finalClassIds.map((cId) => ({
              scheduleId: sch.id,
              classId: cId,
            })),
            skipDuplicates: true,
          });
        }

        // Simpan relasi multi-jenjang jika target scope GENERASI
        if (finalGenerationIds.length > 0) {
          await tx.scheduleGeneration.createMany({
            data: finalGenerationIds.map((gId) => ({
              scheduleId: sch.id,
              generationId: gId,
            })),
            skipDuplicates: true,
          });
        }

        // Simpan relasi materi pengajian (maks 3)
        if (finalMaterialIds.length > 0) {
          await tx.scheduleMaterial.createMany({
            data: finalMaterialIds.map((mId, idx) => ({
              scheduleId: sch.id,
              materialId: mId,
              slotIndex: idx,
            })),
            skipDuplicates: true,
          });
        }

        createdIds.push(sch.id);
      }
    },
    { maxWait: 15000, timeout: 45000 });

    revalidatePath('/jadwal');
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');
    return {
      success: true,
      count: createdIds.length,
      message: !isManager
        ? 'Pengajuan jadwal pengajian berhasil dikirim. Menunggu peninjauan dan persetujuan PJ Wilayah.'
        : createdIds.length > 1
          ? `Berhasil membuat ${createdIds.length} sesi jadwal pengajian.`
          : 'Berhasil membuat jadwal pengajian baru.',
    };
  } catch (err: any) {
    console.error('Error in createSchedule:', err);
    return { error: err.message || 'Gagal menyimpan jadwal pengajian.' };
  }
}

export async function updateSchedule(formData: FormData) {
  const { authUser: user, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk mengedit jadwal.' };
  }

  const actorUserId = effectiveUserId || userProfile.id;

  let selectedTeacherIds = parseArrayField(formData, 'selectedTeacherIds');
  let primaryTeacherId = (formData.get('primaryTeacherId') as string)?.trim();

  if (!primaryTeacherId && selectedTeacherIds.length > 0) {
    primaryTeacherId = selectedTeacherIds[0];
  } else if (primaryTeacherId && !selectedTeacherIds.includes(primaryTeacherId)) {
    selectedTeacherIds.unshift(primaryTeacherId);
  }

  const rawInput = {
    scheduleId: (formData.get('scheduleId') as string)?.trim(),
    title: (formData.get('title') as string)?.trim(),
    scheduleType: ((formData.get('scheduleType') as string)?.trim() ||
      ScheduleType.REGULAR_ROUTINE) as ScheduleType,
    venuePlaceName: (formData.get('venuePlaceName') as string)?.trim(),
    venueType: (formData.get('venueType') as string) || 'MASJID',
    startTime: formData.get('startTime') as string,
    endTime: formData.get('endTime') as string,
    primaryTeacherId,
    substituteTeacherId: (formData.get('substituteTeacherId') as string)?.trim() || null,
    targetScope: ((formData.get('targetScope') as string) || 'WILAYAH_UMUM') as RollingTargetScope,
    status: (formData.get('status') as ScheduleStatus) || ScheduleStatus.SCHEDULED,
    notes: (formData.get('notes') as string)?.trim() || null,
  };

  const validation = updateScheduleSchema.safeParse(rawInput);
  if (!validation.success) {
    return { error: formatZodError(validation.error) };
  }

  const {
    scheduleId,
    title,
    scheduleType: requestedScheduleType,
    venuePlaceName,
    venueType,
    startTime: startTimeStr,
    endTime: endTimeStr,
    substituteTeacherId,
    targetScope,
    status,
    notes,
  } = validation.data;

  // Target Scope & Target Items
  const selectedClassIds = parseArrayField(formData, 'selectedClassIds');
  const selectedGenerationIds = parseArrayField(formData, 'selectedGenerationIds');
  const selectedMaterialIds = parseArrayField(formData, 'selectedMaterialIds').slice(0, 3); // Maks. 3 materi

  const startDate = new Date(startTimeStr);
  const endDate = new Date(endTimeStr);

  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
    return { error: 'Format tanggal dan waktu tidak valid.' };
  }

  if (endDate <= startDate) {
    return { error: 'Waktu selesai harus lebih lambat dari waktu mulai.' };
  }

  const existingSchedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    select: {
      id: true,
      organizationId: true,
      approvalStatus: true,
      requestedByUserId: true,
      startTime: true,
    },
  });

  if (!existingSchedule) {
    return { error: 'Jadwal pengajian tidak ditemukan.' };
  }

  const roleCodes = (userProfile?.roles.map((r) => r.role) || []) as UserRole[];
  const isManager = hasManagerRole(roleCodes);

  // Validasi pembatasan akses Pengajar / Wali Kelas & scope organisasi PJ
  if (!isManager) {
    const isOwner = existingSchedule.requestedByUserId === actorUserId;
    const isPending = existingSchedule.approvalStatus === ApprovalStatus.PENDING;
    if (!isOwner || !isPending) {
      return {
        error:
          'Anda tidak memiliki izin untuk mengedit jadwal resmi wilayah. Pengajar hanya dapat memperbarui pengajuan jadwal miliknya yang masih berstatus menunggu persetujuan.',
      };
    }
  }

  const scopedOrgIds = await getScopedOrganizationIds(roleCodes, userProfile?.organizationId || null);

  if (isManager && scopedOrgIds !== null && !scopedOrgIds.includes(existingSchedule.organizationId)) {
    return { error: 'Anda tidak memiliki hak akses untuk mengedit jadwal pada unit wilayah ini.' };
  }

  let targetOrganizationId = (formData.get('organizationId') as string)?.trim();
  if (targetOrganizationId && scopedOrgIds !== null && !scopedOrgIds.includes(targetOrganizationId)) {
    return { error: 'Anda tidak memiliki hak akses untuk memindahkan jadwal ke unit wilayah tersebut.' };
  }

  const effectiveOrgId = targetOrganizationId || existingSchedule.organizationId;

  const relationCheck = await validateAndNormalizeScheduleRelations({
    isManager,
    scheduleType: requestedScheduleType,
    targetScope,
    targetOrganizationId: effectiveOrgId,
    scopedOrgIds,
    primaryTeacherId,
    substituteTeacherId,
    selectedClassIds,
    selectedGenerationIds,
    selectedMaterialIds,
  });
  if ('error' in relationCheck) {
    return { error: relationCheck.error };
  }
  const {
    finalClassIds,
    finalGenerationIds,
    finalMaterialIds,
    resolvedScheduleType,
  } = relationCheck;

  try {
    await prisma.$transaction(async (tx) => {
      // 1. Cek organisasi & tier level
      let updateOrgData: { organizationId?: string; tierLevel?: TierLevel } = {};
      if (targetOrganizationId) {
        const targetOrg = await tx.organization.findUnique({
          where: { id: targetOrganizationId },
          select: { id: true, type: true },
        });
        if (targetOrg) {
          updateOrgData = {
            organizationId: targetOrg.id,
            tierLevel: targetOrg.type as TierLevel,
          };
        }
      }

      // 2. Update master data schedule
      await tx.schedule.update({
        where: { id: scheduleId },
        data: {
          title,
          scheduleType: resolvedScheduleType,
          ...updateOrgData,
          targetScope,
          classId: finalClassIds[0] || null,
          venuePlaceName,
          venueType,
          startTime: startDate,
          endTime: endDate,
          status: isManager ? status : ScheduleStatus.SCHEDULED,
          notes,
        },
      });

      // 3. Sync Target Classes
      await tx.scheduleClass.deleteMany({
        where: { scheduleId },
      });
      if (finalClassIds.length > 0) {
        await tx.scheduleClass.createMany({
          data: finalClassIds.map((cId) => ({
            scheduleId,
            classId: cId,
          })),
          skipDuplicates: true,
        });
      }

      // 4. Sync Target Generations
      await tx.scheduleGeneration.deleteMany({
        where: { scheduleId },
      });
      if (finalGenerationIds.length > 0) {
        await tx.scheduleGeneration.createMany({
          data: finalGenerationIds.map((gId) => ({
            scheduleId,
            generationId: gId,
          })),
          skipDuplicates: true,
        });
      }

      // 5. Sync Schedule Materials (maks 3)
      await tx.scheduleMaterial.deleteMany({
        where: { scheduleId },
      });
      if (finalMaterialIds.length > 0) {
        await tx.scheduleMaterial.createMany({
          data: finalMaterialIds.map((mId, idx) => ({
            scheduleId,
            materialId: mId,
            slotIndex: idx,
          })),
          skipDuplicates: true,
        });
      }

      // 6. Sync Teachers
      await tx.scheduleTeacher.deleteMany({
        where: { scheduleId },
      });

      const teacherCreations: { scheduleId: string; teacherId: string; isPrimary: boolean; isSubstitute: boolean }[] = [];
      for (const tId of selectedTeacherIds) {
        teacherCreations.push({
          scheduleId,
          teacherId: tId,
          isPrimary: tId === primaryTeacherId,
          isSubstitute: false,
        });
      }

      if (isManager && substituteTeacherId && !selectedTeacherIds.includes(substituteTeacherId)) {
        teacherCreations.push({
          scheduleId,
          teacherId: substituteTeacherId,
          isPrimary: false,
          isSubstitute: true,
        });
      }

      if (teacherCreations.length > 0) {
        await tx.scheduleTeacher.createMany({
          data: teacherCreations,
          skipDuplicates: true,
        });
      }
    });

    revalidatePath('/jadwal');
    revalidatePath(`/jadwal/${scheduleId}`);
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');

    // Evaluasi Aturan 5 Jam untuk Notifikasi Perubahan Jadwal:
    // 1. Jadwal lama belum terlewat lebih dari 5 jam (now - oldStartTime <= 5 jam)
    // 2. Perubahan terjadi minimal 5 jam sebelum waktu jadwal baru (newStartTime - now >= 5 jam)
    const eligibility = checkScheduleChangeNotificationEligibility(
      existingSchedule.startTime,
      startDate
    );

    if (eligibility.isEligible) {
      const changeDesc = `Pembaruan jadwal: Waktu ${formatWibTimeInput(startDate)} - ${formatWibTimeInput(endDate)} WIB di ${venuePlaceName}.${notes ? ` Catatan: ${notes}` : ''}`;

      const notificationData = await getScheduleChangeNotificationPreview({
        scheduleId,
        changeDescription: changeDesc,
        isUrgentShortNotice: eligibility.isUrgentShortNotice,
        warningMessage: eligibility.warningMessage,
      });

      if (notificationData) {
        return {
          success: true,
          needsConfirmation: true,
          notificationData,
          message: 'Jadwal pengajian berhasil diperbarui.',
        };
      }
    }

    return {
      success: true,
      needsConfirmation: false,
      message: 'Jadwal pengajian berhasil diperbarui.',
    };
  } catch (err: any) {
    console.error('Error in updateSchedule:', err);
    return { error: err.message || 'Gagal memperbarui jadwal pengajian.' };
  }
}

export async function deleteSchedule(scheduleId: string) {
  const { authUser: user, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk menghapus jadwal.' };
  }

  const actorUserId = effectiveUserId || userProfile.id;

  const parsedScheduleId = scheduleIdSchema.safeParse(scheduleId);
  if (!parsedScheduleId.success) {
    return { error: 'ID jadwal tidak valid.' };
  }

  const validatedScheduleId = parsedScheduleId.data;

  const existingSchedule = await prisma.schedule.findUnique({
    where: { id: validatedScheduleId },
    select: {
      id: true,
      organizationId: true,
      approvalStatus: true,
      requestedByUserId: true,
    },
  });

  if (!existingSchedule) {
    return { error: 'Jadwal pengajian tidak ditemukan.' };
  }

  const roleCodes = (userProfile?.roles.map((r) => r.role) || []) as UserRole[];
  const isManager = hasManagerRole(roleCodes);

  // Validasi pembatasan akses Pengajar / Wali Kelas & scope wilayah PJ:
  if (!isManager) {
    const isOwner = existingSchedule.requestedByUserId === actorUserId;
    const isPending = existingSchedule.approvalStatus === ApprovalStatus.PENDING;
    if (!isOwner || !isPending) {
      return {
        error:
          'Anda tidak memiliki izin untuk menghapus jadwal pengajian resmi wilayah. Pengajar hanya dapat membatalkan pengajuan jadwal miliknya yang masih berstatus menunggu persetujuan.',
      };
    }
  } else {
    const inScope = await isScheduleOrgInScope(
      roleCodes,
      userProfile.organizationId,
      existingSchedule.organizationId
    );
    if (!inScope) {
      return {
        error: 'Anda tidak memiliki hak akses untuk menghapus jadwal di unit wilayah ini.',
      };
    }
  }

  try {
    // Periksa apakah jadwal ini memiliki catatan presensi santri
    const attendanceCount = await prisma.attendanceRecord.count({
      where: {
        session: {
          scheduleId,
        },
      },
    });

    if (attendanceCount > 0) {
      return {
        code: 'HAS_ATTENDANCE' as const,
        attendanceCount,
        error:
          'Jadwal ini sudah memiliki riwayat presensi santri. Untuk menjaga integritas data absensi, silakan ubah status sesi menjadi Diliburkan alih-alih menghapusnya.',
      };
    }

    await prisma.schedule.delete({
      where: { id: scheduleId },
    });

    revalidatePath('/jadwal');
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');
    return { success: true, message: 'Jadwal pengajian berhasil dihapus.' };
  } catch (err: any) {
    console.error('Error in deleteSchedule:', err);
    return { error: err.message || 'Gagal menghapus jadwal pengajian.' };
  }
}

export async function updateScheduleStatus(scheduleId: string, status: ScheduleStatus) {
  const { authUser: user, dbUser: userProfile } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk mengubah status jadwal.' };
  }

  const parsedScheduleId = scheduleIdSchema.safeParse(scheduleId);
  if (!parsedScheduleId.success) {
    return { error: 'ID jadwal tidak valid.' };
  }

  const parsedStatus = updateStatusSchema.safeParse(status);
  if (!parsedStatus.success) {
    return { error: 'Status baru wajib ditentukan dan harus valid.' };
  }

  const validatedScheduleId = parsedScheduleId.data;
  const validatedStatus = parsedStatus.data;

  const roleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const isManager = hasManagerRole(roleCodes);

  // Hanya PJ Wilayah dalam scope organisasi terkait yang boleh mengubah status sesi
  if (!isManager) {
    return { error: 'Hanya PJ Wilayah yang berwenang mengubah status sesi pengajian.' };
  }

  try {
    const existing = await prisma.schedule.findUnique({
      where: { id: validatedScheduleId },
      select: { id: true, organizationId: true, startTime: true, status: true, title: true },
    });

    if (!existing) {
      return { error: 'Jadwal tidak ditemukan.' };
    }

    const inScope = await isScheduleOrgInScope(
      roleCodes,
      userProfile.organizationId,
      existing.organizationId
    );
    if (!inScope) {
      return { error: 'Anda tidak memiliki wewenang untuk mengubah status jadwal di unit wilayah ini.' };
    }

    await prisma.schedule.update({
      where: { id: validatedScheduleId },
      data: { status: validatedStatus },
    });

    // Jika sesi pengajian ditandai selesai atau dibatalkan, nonaktifkan seluruh sesi presensi terkait
    if (status === 'COMPLETED' || status === 'CANCELLED') {
      await prisma.attendanceSession.updateMany({
        where: { scheduleId, isActive: true },
        data: { isActive: false, closedAt: new Date() },
      });
    }

    revalidatePath('/jadwal');
    revalidatePath(`/jadwal/${scheduleId}`);
    revalidatePath('/presensi');
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');

    // Evaluasi aturan 5 jam untuk notifikasi perubahan status:
    // 1. Jadwal belum terlewat lebih dari 5 jam
    // 2. Perubahan terjadi minimal 5 jam sebelum waktu jadwal baru
    const eligibility = checkScheduleChangeNotificationEligibility(
      existing.startTime,
      existing.startTime
    );

    if (eligibility.isEligible && (status === 'CANCELLED' || status === 'SCHEDULED' || status === 'ACTIVE')) {
      const changeDesc =
        status === 'CANCELLED'
          ? 'PENGUMUMAN: Sesi pengajian pada hari ini DILIBURKAN / DIBATALKAN.'
          : `Pembaruan status sesi pengajian menjadi: ${status === 'ACTIVE' ? 'Sedang Berlangsung' : 'Terjadwal'}.`;

      const notificationData = await getScheduleChangeNotificationPreview({
        scheduleId,
        changeDescription: changeDesc,
        isUrgentShortNotice: eligibility.isUrgentShortNotice,
        warningMessage: eligibility.warningMessage,
      });

      if (notificationData) {
        return {
          success: true,
          status,
          needsConfirmation: true,
          notificationData,
        };
      }
    }

    return { success: true, status, needsConfirmation: false };
  } catch (err: any) {
    console.error('Error in updateScheduleStatus:', err);
    return { error: err.message || 'Gagal mengubah status jadwal.' };
  }
}

/**
 * Server action untuk mengeksekusi pengiriman notifikasi perubahan jadwal
 * setelah dikonfirmasi oleh Admin melalui modal konfirmasi
 */
export async function confirmAndDispatchScheduleChangeNotification(params: {
  scheduleId: string;
  changeDescription: string;
}) {
  const { authUser: user, dbUser: userProfile } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk mengirimkan notifikasi.' };
  }

  const validation = confirmNotificationSchema.safeParse(params);
  if (!validation.success) {
    return { error: formatZodError(validation.error) };
  }

  const { scheduleId, changeDescription } = validation.data;

  const roleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const isManager = hasManagerRole(roleCodes);

  if (!isManager) {
    return {
      error:
        'Hanya Pengurus Wilayah yang berwenang mengirimkan notifikasi siaran pembaruan jadwal.',
    };
  }

  const targetSchedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    select: { id: true, organizationId: true },
  });
  if (!targetSchedule) {
    return { error: 'Jadwal tidak ditemukan.' };
  }

  const inScope = await isScheduleOrgInScope(
    roleCodes,
    userProfile.organizationId,
    targetSchedule.organizationId
  );
  if (!inScope) {
    return { error: 'Anda tidak memiliki wewenang mengirim siaran untuk jadwal di unit wilayah ini.' };
  }

  try {
    const result = await dispatchConfirmedScheduleChangeNotification({
      scheduleId,
      changeDescription,
    });

    revalidatePath('/jadwal');
    revalidatePath(`/jadwal/${scheduleId}`);
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');

    return result;
  } catch (err: any) {
    console.error('Error in confirmAndDispatchScheduleChangeNotification:', err);
    return { error: err.message || 'Gagal mengirim notifikasi perubahan jadwal.' };
  }
}

// Delegasi Badal Pengajar (Substitute Teacher)
// Hanya boleh dilakukan oleh PJ Wilayah terkait ATAU Ustadz yang merangkap sebagai Wali Kelas pada sesi terkait
async function canDelegateBadalForSchedule(
  roleCodes: UserRole[],
  userOrgId: string | null | undefined,
  actorUserId: string,
  schedule: {
    organizationId: string;
    teachers: { teacherId: string }[];
    class: { homeroomTeacherId: string | null } | null;
    targetClasses: { class: { homeroomTeacherId: string | null } | null }[];
  }
): Promise<boolean> {
  const isManager = hasManagerRole(roleCodes);
  const managerInScope = isManager
    ? await isScheduleOrgInScope(roleCodes, userOrgId, schedule.organizationId)
    : false;
  if (managerInScope) return true;

  const isHomeroomTeacher =
    schedule.class?.homeroomTeacherId === actorUserId ||
    schedule.targetClasses.some((tc) => tc.class?.homeroomTeacherId === actorUserId);
  if (isHomeroomTeacher) return true;

  const isAssignedTeacher = schedule.teachers.some((t) => t.teacherId === actorUserId);
  const isWaliKelasRole = roleCodes.includes('WALI_KELAS');
  return isAssignedTeacher && isWaliKelasRole;
}

export async function assignSubstituteTeacher(scheduleId: string, substituteTeacherId: string) {
  const { authUser: user, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk mendelegasikan badal.' };
  }

  const actorUserId = effectiveUserId || userProfile.id;

  const parsedScheduleId = scheduleIdSchema.safeParse(scheduleId);
  if (!parsedScheduleId.success) {
    return { error: 'ID jadwal tidak valid.' };
  }

  const parsedSubstituteId = substituteTeacherIdSchema.safeParse(substituteTeacherId);
  if (!parsedSubstituteId.success) {
    return { error: 'ID ustadz badal tidak valid.' };
  }

  const validatedScheduleId = parsedScheduleId.data;
  const validatedSubstituteId = parsedSubstituteId.data;

  const schedule = await prisma.schedule.findUnique({
    where: { id: validatedScheduleId },
    include: {
      teachers: true,
      class: true,
      targetClasses: { include: { class: true } },
    },
  });

  if (!schedule) {
    return { error: 'Jadwal pengajian tidak ditemukan.' };
  }

  const roleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const canDelegate = await canDelegateBadalForSchedule(
    roleCodes,
    userProfile.organizationId,
    actorUserId,
    schedule
  );

  if (!canDelegate) {
    return {
      error:
        'Pengajar non-wali kelas hanya dapat melakukan pengajuan badal melalui halaman Ajukan Badal. Delegasi badal langsung khusus untuk Wali Kelas atau Pengurus Wilayah terkait.',
    };
  }

  // Validasi: Pengajar utama tidak boleh ditugaskan sebagai badal untuk jadwalnya sendiri
  if (schedule.teachers.some((t) => t.isPrimary && t.teacherId === substituteTeacherId)) {
    return { error: 'Pengajar utama tidak dapat ditugaskan sebagai guru badal pada sesi jadwalnya sendiri.' };
  }

  try {
    // Hapus badal lain jika ada (selain guru yang baru ditugaskan)
    await prisma.scheduleTeacher.deleteMany({
      where: {
        scheduleId,
        isSubstitute: true,
        teacherId: { not: substituteTeacherId },
      },
    });

    // Gunakan upsert agar tidak melanggar unique constraint jika guru sebelumnya terdaftar sebagai pendamping
    await prisma.scheduleTeacher.upsert({
      where: {
        scheduleId_teacherId: {
          scheduleId,
          teacherId: substituteTeacherId,
        },
      },
      update: {
        isPrimary: false,
        isSubstitute: true,
      },
      create: {
        scheduleId,
        teacherId: substituteTeacherId,
        isPrimary: false,
        isSubstitute: true,
      },
    });

    revalidatePath('/jadwal');
    revalidatePath(`/jadwal/${scheduleId}`);
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');
    return { success: true, message: 'Ustadz badal berhasil didelegasikan.' };
  } catch (err: any) {
    return { error: err.message || 'Gagal mendelegasikan ustadz badal.' };
  }
}

// Batalkan atau Cabut Badal Pengajar
// Hanya boleh dilakukan oleh PJ Wilayah terkait ATAU Ustadz yang merangkap sebagai Wali Kelas pada sesi terkait
export async function removeSubstituteTeacher(scheduleId: string) {
  const { authUser: user, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk mencabut badal.' };
  }

  const actorUserId = effectiveUserId || userProfile.id;

  const parsedScheduleId = scheduleIdSchema.safeParse(scheduleId);
  if (!parsedScheduleId.success) {
    return { error: 'ID jadwal tidak valid.' };
  }

  const validatedScheduleId = parsedScheduleId.data;

  const schedule = await prisma.schedule.findUnique({
    where: { id: validatedScheduleId },
    include: {
      teachers: true,
      class: true,
      targetClasses: { include: { class: true } },
    },
  });

  if (!schedule) {
    return { error: 'Jadwal pengajian tidak ditemukan.' };
  }

  const roleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const canDelegate = await canDelegateBadalForSchedule(
    roleCodes,
    userProfile.organizationId,
    actorUserId,
    schedule
  );

  if (!canDelegate) {
    return {
      error:
        'Anda tidak memiliki wewenang untuk mencabut delegasi badal pada sesi ini. Fitur ini hanya untuk Wali Kelas atau Pengurus Wilayah terkait.',
    };
  }

  try {
    await prisma.scheduleTeacher.deleteMany({
      where: {
        scheduleId,
        isSubstitute: true,
      },
    });

    revalidatePath('/jadwal');
    revalidatePath(`/jadwal/${scheduleId}`);
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');
    return { success: true, message: 'Delegasi badal berhasil dicabut.' };
  } catch (err: any) {
    return { error: err.message || 'Gagal mencabut badal pengajar.' };
  }
}

// Persetujuan Pengajuan Jadwal oleh PJ Wilayah
export async function approveScheduleProposal(scheduleId: string, notes?: string) {
  const { authUser: user, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk menyetujui pengajuan jadwal.' };
  }

  const actorUserId = effectiveUserId || userProfile.id;

  const parsedScheduleId = scheduleIdSchema.safeParse(scheduleId);
  if (!parsedScheduleId.success) {
    return { error: 'ID jadwal tidak valid.' };
  }

  const parsedNotes = notesSchema.safeParse(notes);
  if (!parsedNotes.success) {
    return { error: 'Catatan persetujuan tidak valid.' };
  }

  const validatedScheduleId = parsedScheduleId.data;
  const validatedNotes = parsedNotes.data;

  const roleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const isManager = hasManagerRole(roleCodes);

  if (!isManager) {
    return { error: 'Hanya PJ Wilayah yang berwenang menyetujui pengajuan jadwal.' };
  }

  const scopedOrgIds = await getScopedOrganizationIds(roleCodes, userProfile.organizationId || null);

  const schedule = await prisma.schedule.findUnique({
    where: { id: validatedScheduleId },
    select: { id: true, organizationId: true, approvalStatus: true, notes: true },
  });

  if (!schedule) {
    return { error: 'Jadwal pengajian tidak ditemukan.' };
  }

  if (scopedOrgIds !== null && !scopedOrgIds.includes(schedule.organizationId)) {
    return { error: 'Anda tidak memiliki wewenang untuk menyetujui jadwal di unit wilayah ini.' };
  }

  try {
    const updatedNotes = validatedNotes?.trim()
      ? schedule.notes
        ? `${schedule.notes}\n[Catatan Persetujuan PJ]: ${validatedNotes.trim()}`
        : `[Catatan Persetujuan PJ]: ${validatedNotes.trim()}`
      : undefined;

    await prisma.schedule.update({
      where: { id: validatedScheduleId },
      data: {
        approvalStatus: ApprovalStatus.APPROVED,
        approvedByPjId: actorUserId,
        notes: updatedNotes,
      },
    });

    revalidatePath('/jadwal');
    revalidatePath(`/jadwal/${validatedScheduleId}`);
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');
    return { success: true, message: 'Pengajuan jadwal pengajian berhasil disetujui dan kini aktif.' };
  } catch (err: any) {
    console.error('Error in approveScheduleProposal:', err);
    return { error: err.message || 'Gagal menyetujui pengajuan jadwal.' };
  }
}

// Penolakan Pengajuan Jadwal oleh PJ Wilayah
export async function rejectScheduleProposal(scheduleId: string, rejectionReason: string) {
  const { authUser: user, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk menolak pengajuan jadwal.' };
  }

  const actorUserId = effectiveUserId || userProfile.id;

  const parsedScheduleId = scheduleIdSchema.safeParse(scheduleId);
  if (!parsedScheduleId.success) {
    return { error: 'ID jadwal tidak valid.' };
  }

  const parsedReason = rejectionReasonSchema.safeParse(rejectionReason);
  if (!parsedReason.success) {
    return { error: formatZodError(parsedReason.error) };
  }

  const validatedScheduleId = parsedScheduleId.data;
  const validatedReason = parsedReason.data;

  const roleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const isManager = hasManagerRole(roleCodes);

  if (!isManager) {
    return { error: 'Hanya PJ Wilayah yang berwenang menolak pengajuan jadwal.' };
  }

  const scopedOrgIds = await getScopedOrganizationIds(roleCodes, userProfile.organizationId || null);

  const schedule = await prisma.schedule.findUnique({
    where: { id: validatedScheduleId },
    select: { id: true, organizationId: true, notes: true },
  });

  if (!schedule) {
    return { error: 'Jadwal pengajian tidak ditemukan.' };
  }

  if (scopedOrgIds !== null && !scopedOrgIds.includes(schedule.organizationId)) {
    return { error: 'Anda tidak memiliki wewenang untuk menolak jadwal di unit wilayah ini.' };
  }

  try {
    const trimmedReason = validatedReason.trim();
    const updatedNotes = schedule.notes
      ? `${schedule.notes}\n[Alasan Penolakan PJ]: ${trimmedReason}`
      : `[Alasan Penolakan PJ]: ${trimmedReason}`;

    await prisma.schedule.update({
      where: { id: validatedScheduleId },
      data: {
        approvalStatus: ApprovalStatus.REJECTED,
        approvedByPjId: actorUserId,
        notes: updatedNotes,
      },
    });

    revalidatePath('/jadwal');
    revalidatePath(`/jadwal/${validatedScheduleId}`);
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');
    return { success: true, message: 'Pengajuan jadwal berhasil ditolak.' };
  } catch (err: any) {
    console.error('Error in rejectScheduleProposal:', err);
    return { error: err.message || 'Gagal menolak pengajuan jadwal.' };
  }
}

/**
 * Server Action: Siaran / Broadcast Pengingat WhatsApp On-Demand oleh PJ Wilayah atau Pengampu Sesi
 */
export async function broadcastScheduleReminderAction(scheduleId: string) {
  const { authUser: user, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!user || !userProfile) {
    return { error: 'Anda harus masuk untuk mengirimkan siaran pengingat.' };
  }

  const actorUserId = effectiveUserId || userProfile.id;

  const parsedScheduleId = scheduleIdSchema.safeParse(scheduleId);
  if (!parsedScheduleId.success) {
    return { error: 'ID jadwal tidak valid.' };
  }

  const validatedScheduleId = parsedScheduleId.data;

  const schedule = await prisma.schedule.findUnique({
    where: { id: validatedScheduleId },
    select: {
      id: true,
      organizationId: true,
      approvalStatus: true,
      teachers: { select: { teacherId: true } },
      class: { select: { homeroomTeacherId: true } },
      targetClasses: {
        select: {
          class: { select: { homeroomTeacherId: true } },
        },
      },
    },
  });

  if (!schedule) {
    return { error: 'Jadwal pengajian tidak ditemukan.' };
  }

  const roleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const isManager = hasManagerRole(roleCodes);
  const managerInScope = isManager
    ? await isScheduleOrgInScope(roleCodes, userProfile.organizationId, schedule.organizationId)
    : false;
  const isTeacher = roleCodes.includes('PENGAJAR') || roleCodes.includes('WALI_KELAS');
  const isAssignedTeacher = schedule.teachers.some((t) => t.teacherId === actorUserId);
  const isHomeroomTeacher =
    schedule.class?.homeroomTeacherId === actorUserId ||
    schedule.targetClasses.some((tc) => tc.class?.homeroomTeacherId === actorUserId);
  const isApprovedOrDefault = !schedule.approvalStatus || schedule.approvalStatus === 'APPROVED';

  const canBroadcastAsTeacher =
    isTeacher && isApprovedOrDefault && (isAssignedTeacher || isHomeroomTeacher);

  if (!managerInScope && !canBroadcastAsTeacher) {
    return {
      error:
        'Hanya PJ wilayah yang mencakup sesi ini atau Ustadz pengampu/wali kelas sesi terkait yang berwenang mengirim siaran pengingat WhatsApp.',
    };
  }

  try {
    const result = await broadcastScheduleReminder(validatedScheduleId);
    return result;
  } catch (err: any) {
    console.error('Error in broadcastScheduleReminderAction:', err);
    return { error: err.message || 'Gagal mengirimkan siaran pengingat WhatsApp.' };
  }
}

const getScheduleClassStudentsSchema = z.object({
  scheduleId: z.string().uuid('ID jadwal tidak valid.'),
  classId: z.string().uuid().optional().nullable(),
  generationId: z.string().uuid().optional().nullable(),
  viewRole: z.string().optional().nullable(),
});

/**
 * Lazy-load daftar santri dalam sebuah kelas (atau jenjang pada sesi non-kelas)
 * di tab Tim & Kelas. Orang Tua & Santri dapat melihat daftar teman sekelas,
 * sementara status presensi rinci hanya dikirimkan ke peran kolektif (Pengajar/PJ/Wali Kelas).
 */
export async function getScheduleClassStudentsAction(
  input: z.input<typeof getScheduleClassStudentsSchema>
): Promise<{ error?: string; data?: ScheduleClassStudentsResult }> {
  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !userProfile) {
    return { error: 'Sesi login telah berakhir. Silakan masuk kembali.' };
  }

  const parsed = getScheduleClassStudentsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: formatZodError(parsed.error) };
  }

  const { scheduleId, classId, generationId, viewRole } = parsed.data;
  const actorUserId = effectiveUserId || userProfile.id;

  const schedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    select: {
      id: true,
      organizationId: true,
      tierLevel: true,
      targetScope: true,
      approvalStatus: true,
      requestedByUserId: true,
      status: true,
      endTime: true,
      organization: { select: { type: true } },
      teachers: { select: { teacherId: true } },
      class: {
        select: {
          id: true,
          name: true,
          tierLevel: true,
          organizationId: true,
          generationId: true,
          homeroomTeacherId: true,
          generation: { select: { name: true } },
        },
      },
      targetClasses: {
        include: {
          class: {
            select: {
              id: true,
              name: true,
              tierLevel: true,
              organizationId: true,
              generationId: true,
              homeroomTeacherId: true,
              generation: { select: { name: true } },
            },
          },
        },
      },
      targetGenerations: { select: { generationId: true } },
      attendanceSessions: {
        select: { id: true, isActive: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });

  if (!schedule) {
    return { error: 'Jadwal pengajian tidak ditemukan.' };
  }

  const allRoleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const access = await authorizeScheduleViewer({
    schedule,
    actorUserId,
    allRoleCodes,
    userProfile,
  });

  if (!access.isCollectiveAuthorized && !access.isParticipantOrParent) {
    return { error: 'Anda tidak memiliki akses untuk melihat daftar santri sesi ini.' };
  }

  const canSeeAttendance =
    access.isCollectiveAuthorized && viewRole !== 'student' && viewRole !== 'parent';

  const { students, displayNameMap } = await resolveScheduleCohortStudents(schedule, {
    classFilterId: classId || null,
    generationFilterId: generationId || null,
  });

  const studentIds = students.map((s) => s.id);
  const latestSession = schedule.attendanceSessions[0];
  const hasActiveSession =
    schedule.status !== 'COMPLETED' &&
    schedule.status !== 'CANCELLED' &&
    Boolean(latestSession?.isActive);
  const isScheduleEnded = Date.now() >= new Date(schedule.endTime).getTime();

  const recordMap = new Map<string, any>();
  const pendingAbsenceMap = new Map<string, 'SAKIT' | 'IZIN'>();

  if (canSeeAttendance && studentIds.length > 0) {
    const [records, pendingReqs] = await Promise.all([
      latestSession?.id
        ? prisma.attendanceRecord.findMany({
            where: {
              sessionId: latestSession.id,
              studentId: { in: studentIds },
            },
            select: { studentId: true, status: true },
          })
        : Promise.resolve([]),
      prisma.studentAbsenceRequest.findMany({
        where: {
          scheduleId: schedule.id,
          studentId: { in: studentIds },
          status: 'PENDING',
        },
        select: { studentId: true, absenceType: true },
      }),
    ]);

    for (const r of records) recordMap.set(r.studentId, r.status);
    for (const req of pendingReqs) pendingAbsenceMap.set(req.studentId, req.absenceType);
  }

  const rows: ScheduleClassStudentRow[] = students
    .map((s) => {
      const base: ScheduleClassStudentRow = {
        studentId: s.id,
        fullName: s.fullName,
        displayName: displayNameMap.get(s.id) || s.fullName,
        nickname: s.nickname,
        gender: s.gender,
        generationName: s.generationName,
        isSelfOrChild: access.ownOrChildStudentIds.has(s.id),
      };

      if (canSeeAttendance) {
        base.attendanceStatus = resolveStudentSessionAttendanceStatus({
          recordStatus: recordMap.get(s.id) || null,
          hasActiveSession,
          isScheduleEnded,
          scheduleStatus: schedule.status,
        });
        base.pendingAbsenceType = pendingAbsenceMap.get(s.id) || null;
      }

      return base;
    })
    .sort((a, b) => {
      if (Boolean(a.isSelfOrChild) !== Boolean(b.isSelfOrChild)) {
        return a.isSelfOrChild ? -1 : 1;
      }
      return a.fullName.localeCompare(b.fullName, 'id');
    });

  return {
    data: {
      targetKey: classId || generationId || 'ALL',
      students: rows,
      canSeeAttendance,
    },
  };
}

const getScheduleMaterialTargetsSchema = z.object({
  scheduleId: z.string().uuid('ID jadwal tidak valid.'),
  materialId: z.string().uuid('ID materi tidak valid.'),
  classFilterId: z.string().optional().nullable(),
});

/**
 * Lazy-load detail target santri per materi dan per butir sub-capaian pada tab Materi Pengajian.
 * Hanya dapat diakses oleh peran kolektif (Pengajar, Wali Kelas, PJ, Admin).
 */
export async function getScheduleMaterialStudentTargetsAction(
  input: z.input<typeof getScheduleMaterialTargetsSchema>
): Promise<{ error?: string; data?: ScheduleMaterialStudentTargetsResult }> {
  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !userProfile) {
    return { error: 'Sesi login telah berakhir. Silakan masuk kembali.' };
  }

  const parsed = getScheduleMaterialTargetsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: formatZodError(parsed.error) };
  }

  const { scheduleId, materialId, classFilterId } = parsed.data;
  const actorUserId = effectiveUserId || userProfile.id;

  const schedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    select: {
      id: true,
      startTime: true,
      endTime: true,
      status: true,
      organizationId: true,
      tierLevel: true,
      targetScope: true,
      approvalStatus: true,
      requestedByUserId: true,
      organization: { select: { type: true } },
      teachers: { select: { teacherId: true } },
      class: {
        select: {
          id: true,
          name: true,
          tierLevel: true,
          organizationId: true,
          generationId: true,
          homeroomTeacherId: true,
          generation: { select: { name: true } },
        },
      },
      targetClasses: {
        include: {
          class: {
            select: {
              id: true,
              name: true,
              tierLevel: true,
              organizationId: true,
              generationId: true,
              homeroomTeacherId: true,
              generation: { select: { name: true } },
            },
          },
        },
      },
      targetGenerations: { select: { generationId: true } },
      scheduleMaterials: {
        include: {
          material: {
            include: {
              targetGeneration: { select: { id: true, name: true, code: true } },
              checklistItems: {
                select: {
                  id: true,
                  itemTitle: true,
                  description: true,
                  completionTierLevel: true,
                  pointsWeight: true,
                  orderIndex: true,
                },
                orderBy: { orderIndex: 'asc' },
              },
            },
          },
        },
        orderBy: { slotIndex: 'asc' },
      },
      attendanceSessions: {
        select: { id: true, isActive: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });

  if (!schedule) {
    return { error: 'Jadwal pengajian tidak ditemukan.' };
  }

  const allRoleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
  const access = await authorizeScheduleViewer({
    schedule,
    actorUserId,
    allRoleCodes,
    userProfile,
  });

  if (!access.isCollectiveAuthorized) {
    return {
      error: 'Detail status capaian seluruh santri hanya tersedia untuk Pengajar, Wali Kelas, atau PJ.',
    };
  }

  const {
    activeTargetClasses,
    isCombinedClassSchedule,
    classStudentsMap,
    students,
    displayNameMap,
  } = await resolveScheduleCohortStudents(schedule);

  const displayMaterials = await resolveScheduleMaterialsForSession({
    schedule,
    activeTargetClasses,
    isCombinedClassSchedule,
  });

  const matchedMatEntry = displayMaterials.find((sm: any) => sm.material?.id === materialId);
  const material = matchedMatEntry?.material;
  if (!material) {
    return { error: 'Materi tidak ditemukan dalam sesi pengajian ini.' };
  }

  const candidateStudents =
    classFilterId && classFilterId !== 'ALL'
      ? (() => {
          const classIdSet = new Set(classStudentsMap.get(classFilterId) || []);
          return students.filter((s) => classIdSet.has(s.id));
        })()
      : students;

  const studentMap = new Map(students.map((s) => [s.id, s]));
  const studentGenMap = new Map(students.map((s) => [s.id, s.generationId]));
  const distinctGenCount = new Set(students.map((s) => s.generationId).filter(Boolean)).size;
  const isCombinedMultiGeneration =
    !classFilterId || classFilterId === 'ALL'
      ? isCombinedClassSchedule || distinctGenCount > 1
      : false;

  const targetStudentIds = resolveMaterialTargetStudentIds({
    materialGenerationId: material.targetGeneration?.id || material.targetGenerationId || null,
    candidateStudentIds: candidateStudents.map((s) => s.id),
    studentGenerationMap: studentGenMap,
    isCombinedMultiGeneration,
  });

  const checklistItems = (material.checklistItems || []) as Array<{
    id: string;
    itemTitle: string;
  }>;
  const checklistItemIds = checklistItems.map((c) => c.id);
  const latestSession = schedule.attendanceSessions[0];
  const hasActiveSession =
    schedule.status !== 'COMPLETED' &&
    schedule.status !== 'CANCELLED' &&
    Boolean(latestSession?.isActive);
  const isScheduleEnded = Date.now() >= new Date(schedule.endTime).getTime();

  const [progressRecords, attendanceRecords] = await Promise.all([
    checklistItemIds.length > 0 && targetStudentIds.length > 0
      ? prisma.materialChecklistProgress.findMany({
          where: {
            checklistItemId: { in: checklistItemIds },
            studentId: { in: targetStudentIds },
          },
          select: {
            checklistItemId: true,
            studentId: true,
            isCompleted: true,
            status: true,
            score: true,
            feedbackTags: true,
            teacherFeedback: true,
          },
        })
      : Promise.resolve([]),
    latestSession?.id && targetStudentIds.length > 0
      ? prisma.attendanceRecord.findMany({
          where: {
            sessionId: latestSession.id,
            studentId: { in: targetStudentIds },
          },
          select: { studentId: true, status: true },
        })
      : Promise.resolve([]),
  ]);

  const progressLookup = new Map<string, (typeof progressRecords)[number]>();
  for (const prog of progressRecords) {
    progressLookup.set(`${prog.checklistItemId}__${prog.studentId}`, prog);
  }
  const attendanceLookup = new Map(attendanceRecords.map((r) => [r.studentId, r.status]));

  const statusRank: Record<'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED', number> = {
    NOT_STARTED: 0,
    IN_PROGRESS: 1,
    COMPLETED: 2,
  };

  const checklistStudentTargets: Record<string, MaterialStudentItemStatus[]> = {};
  for (const item of checklistItems) {
    const rows: MaterialStudentItemStatus[] = targetStudentIds
      .map((sId) => {
        const st = studentMap.get(sId)!;
        const prog = progressLookup.get(`${item.id}__${sId}`);
        const normStatus = normalizeChecklistProgressStatus({
          isCompleted: prog?.isCompleted,
          status: prog?.status,
        });

        return {
          studentId: sId,
          fullName: st.fullName,
          displayName: displayNameMap.get(sId) || st.fullName,
          nickname: st.nickname,
          className: st.className,
          generationId: st.generationId,
          generationName: st.generationName,
          attendanceStatus: resolveStudentSessionAttendanceStatus({
            recordStatus: attendanceLookup.get(sId) || null,
            hasActiveSession,
            isScheduleEnded,
            scheduleStatus: schedule.status,
          }),
          isCompleted: normStatus === 'COMPLETED',
          status: normStatus,
          score: prog?.score ?? null,
          feedbackTags: prog?.feedbackTags || [],
          teacherFeedback: prog?.teacherFeedback || null,
        };
      })
      .sort((a, b) => {
        const diff = statusRank[a.status] - statusRank[b.status];
        if (diff !== 0) return diff;
        return a.fullName.localeCompare(b.fullName, 'id');
      });

    checklistStudentTargets[item.id] = rows;
  }

  const totalItemsCount = checklistItems.length;
  const studentsSummary: MaterialStudentTargetSummary[] = targetStudentIds
    .map((sId) => {
      const st = studentMap.get(sId)!;
      let completedCount = 0;
      let inProgressCount = 0;
      const validScores: number[] = [];

      for (const item of checklistItems) {
        const prog = progressLookup.get(`${item.id}__${sId}`);
        const normStatus = normalizeChecklistProgressStatus({
          isCompleted: prog?.isCompleted,
          status: prog?.status,
        });
        if (normStatus === 'COMPLETED') {
          completedCount++;
          if (typeof prog?.score === 'number' && prog.score > 0) {
            validScores.push(prog.score);
          }
        } else if (normStatus === 'IN_PROGRESS') {
          inProgressCount++;
        }
      }

      const percentage =
        totalItemsCount > 0 ? Math.round((completedCount / totalItemsCount) * 100) : 0;
      const averageScore =
        validScores.length > 0
          ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length)
          : 0;

      const summaryStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' =
        totalItemsCount > 0 && completedCount >= totalItemsCount
          ? 'COMPLETED'
          : completedCount > 0 || inProgressCount > 0
            ? 'IN_PROGRESS'
            : 'NOT_STARTED';

      return {
        studentId: sId,
        fullName: st.fullName,
        displayName: displayNameMap.get(sId) || st.fullName,
        nickname: st.nickname,
        className: st.className,
        generationId: st.generationId,
        generationName: st.generationName,
        attendanceStatus: resolveStudentSessionAttendanceStatus({
          recordStatus: attendanceLookup.get(sId) || null,
          hasActiveSession,
          isScheduleEnded,
          scheduleStatus: schedule.status,
        }),
        completedCount,
        inProgressCount,
        totalCount: totalItemsCount,
        percentage,
        averageScore,
        status: summaryStatus,
      };
    })
    .sort((a, b) => {
      const diff = statusRank[a.status] - statusRank[b.status];
      if (diff !== 0) return diff;
      return a.fullName.localeCompare(b.fullName, 'id');
    });

  return {
    data: {
      materialId: material.id,
      materialTitle: material.title,
      totalTargetStudents: targetStudentIds.length,
      studentsSummary,
      checklistStudentTargets,
    },
  };
}

