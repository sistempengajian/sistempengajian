import prisma from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { ScheduleStatus, UserRole } from '@prisma/client';
import {
  getOrganizationAncestorIds,
  pickNearestMatchingScheduleForStudent,
  type OrganizationHierarchyLike,
} from '@/lib/schedule-scope';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import {
  loadPlannedChecklistItemsById,
  getTeacherMaterialDisplayList,
  getStudentPlannedChecklistTitles,
  resolveGroupSessionMaterialDisplayList,
  hasScheduleSelectedMaterials,
  UNSELECTED_MATERIAL_LABEL,
  type PlannedChecklistItemMeta,
} from './scheduleMaterialFormatter';
import {
  sendTeacherMaterialSelectionReminder,
  sendMaterialInquiryFollowup,
} from './triggers';
import {
  formatIndonesianDate,
  formatTime,
  formatScheduleMaterialsBlock,
  formatParentSalutation,
  formatStudentSalutation,
  resolveParentSalutationRelation,
  getBaseAppUrl,
} from './utils';
import {
  buildDisambiguatedDisplayNameMap,
  getBaseDisplayName,
} from '@/lib/student-name';
import { generateTeacherLessonPlanToken } from '@/lib/studentAbsenceToken';
import { isScheduleCombined } from './groupScheduleNotificationService';

const MATERIAL_PING_TTL_SECONDS = 7 * 24 * 60 * 60;
const pingedScheduleTeacherSet = new Set<string>();

export function resetMaterialPingCache(): void {
  pingedScheduleTeacherSet.clear();
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function sanitizeUuidOrNull(val?: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

export interface MaterialPingTeacherCandidate {
  teacherId: string;
  fullName: string;
  phoneNumber: string;
  gender?: string | null;
  isSubstitute: boolean;
  isPrimary: boolean;
}

export interface WaiterPayload {
  replyDestination: string;
  scope: 'direct' | 'group';
  salutation: string;
  userId?: string | null;
  generationIds: string[];
  childNames: string[];
}

export interface ScheduleForMaterialInquiry {
  id: string;
  title: string;
  startTime: Date;
  endTime: Date;
  venuePlaceName: string;
  organizationId: string;
  classId: string | null;
  targetScope: string;
  plannedChecklistItemIds: string[];
  teacherBroadcastNote: string | null;
  organization: { id: string; name: string };
  class?: {
    id: string;
    name: string;
    generationId: string | null;
    generation?: { id: string; name: string } | null;
  } | null;
  targetGenerations: Array<{
    generationId: string;
    generation: { id: string; name: string };
  }>;
  targetClasses: Array<{
    classId: string;
    class: {
      id: string;
      name: string;
      generationId: string | null;
      generation?: { id: string; name: string } | null;
    };
  }>;
  scheduleMaterials: Array<{
    slotIndex: number;
    materialId: string;
    material: {
      id: string;
      title: string;
      targetGenerationId: string | null;
    };
  }>;
  teachers: Array<{
    teacherId: string;
    isPrimary: boolean;
    isSubstitute: boolean;
    teacher: {
      id: string;
      fullName: string;
      nickname?: string | null;
      gender: string | null;
      phoneNumber: string | null;
      status: string;
    };
  }>;
  substituteRequests: Array<{
    substituteTeacherId: string;
    substituteTeacher: {
      id: string;
      fullName: string;
      nickname?: string | null;
      gender: string | null;
      phoneNumber: string | null;
      status: string;
    };
  }>;
}

const SCHEDULE_MATERIAL_INQUIRY_INCLUDE = {
  organization: { select: { id: true, name: true } },
  class: {
    select: {
      id: true,
      name: true,
      generationId: true,
      generation: { select: { id: true, name: true } },
    },
  },
  targetGenerations: {
    include: {
      generation: { select: { id: true, name: true } },
    },
  },
  targetClasses: {
    include: {
      class: {
        select: {
          id: true,
          name: true,
          generationId: true,
          generation: { select: { id: true, name: true } },
        },
      },
    },
  },
  scheduleMaterials: {
    include: {
      material: {
        select: { id: true, title: true, targetGenerationId: true },
      },
    },
    orderBy: { slotIndex: 'asc' as const },
  },
  teachers: {
    where: { teacher: { status: 'ACTIVE' as const } },
    include: {
      teacher: {
        select: {
          id: true,
          fullName: true,
          nickname: true,
          gender: true,
          phoneNumber: true,
          status: true,
        },
      },
    },
    orderBy: [{ isPrimary: 'desc' as const }, { isSubstitute: 'asc' as const }, { createdAt: 'asc' as const }],
  },
  substituteRequests: {
    where: { status: 'APPROVED' as const },
    include: {
      substituteTeacher: {
        select: {
          id: true,
          fullName: true,
          nickname: true,
          gender: true,
          phoneNumber: true,
          status: true,
        },
      },
    },
    orderBy: { actionAt: 'desc' as const },
  },
};

/**
 * Memilih pengajar target yang dihubungi saat pengajar belum memilih materi:
 * 1. Jika ada Guru Badal yang disetujui / isSubstitute aktif -> hubungi Guru Badal aktif tsb saja.
 * 2. Jika sesi normal dengan >1 pengajar -> hubungi hanya pengajar utama (isPrimary) saja.
 */
export function resolveTargetTeacherForMaterialPing(
  schedule: Pick<ScheduleForMaterialInquiry, 'teachers' | 'substituteRequests'>
): MaterialPingTeacherCandidate | null {
  // Prioritas 1a: Guru Badal dari SubstituteRequest yang disetujui (APPROVED)
  const approvedBadal = (schedule.substituteRequests || []).find(
    (req) =>
      req.substituteTeacher &&
      req.substituteTeacher.status === 'ACTIVE' &&
      Boolean(req.substituteTeacher.phoneNumber?.trim())
  );
  if (approvedBadal) {
    const t = approvedBadal.substituteTeacher;
    return {
      teacherId: t.id,
      fullName: getBaseDisplayName(t),
      phoneNumber: t.phoneNumber!.trim(),
      gender: t.gender,
      isSubstitute: true,
      isPrimary: false,
    };
  }

  // Prioritas 1b: Pengajar di ScheduleTeacher yang bertanda isSubstitute aktif
  const activeSubstituteSt = (schedule.teachers || []).find(
    (st) =>
      st.isSubstitute &&
      st.teacher?.status === 'ACTIVE' &&
      Boolean(st.teacher.phoneNumber?.trim())
  );
  if (activeSubstituteSt) {
    const t = activeSubstituteSt.teacher;
    return {
      teacherId: t.id,
      fullName: getBaseDisplayName(t),
      phoneNumber: t.phoneNumber!.trim(),
      gender: t.gender,
      isSubstitute: true,
      isPrimary: false,
    };
  }

  // Prioritas 2: Pengajar utama (isPrimary = true & bukan badal)
  const primarySt = (schedule.teachers || []).find(
    (st) =>
      !st.isSubstitute &&
      st.isPrimary &&
      st.teacher?.status === 'ACTIVE' &&
      Boolean(st.teacher.phoneNumber?.trim())
  );
  if (primarySt) {
    const t = primarySt.teacher;
    return {
      teacherId: t.id,
      fullName: getBaseDisplayName(t),
      phoneNumber: t.phoneNumber!.trim(),
      gender: t.gender,
      isSubstitute: false,
      isPrimary: true,
    };
  }

  // Fallback jika sesi tidak memiliki flag isPrimary yang ber-HP
  const firstActiveSt = (schedule.teachers || []).find(
    (st) => st.teacher?.status === 'ACTIVE' && Boolean(st.teacher.phoneNumber?.trim())
  );
  if (firstActiveSt) {
    const t = firstActiveSt.teacher;
    return {
      teacherId: t.id,
      fullName: getBaseDisplayName(t),
      phoneNumber: t.phoneNumber!.trim(),
      gender: t.gender,
      isSubstitute: firstActiveSt.isSubstitute,
      isPrimary: firstActiveSt.isPrimary,
    };
  }

  return null;
}

function getScheduleAudienceLabels(schedule: ScheduleForMaterialInquiry): string[] {
  const genNames = new Set<string>();
  if (schedule.class?.generation?.name) genNames.add(schedule.class.generation.name);
  schedule.targetGenerations?.forEach((tg) => {
    if (tg.generation?.name) genNames.add(tg.generation.name);
  });
  schedule.targetClasses?.forEach((tc) => {
    if (tc.class?.generation?.name) genNames.add(tc.class.generation.name);
  });
  if (genNames.size > 0) return Array.from(genNames);

  const classNames = new Set<string>();
  if (schedule.class?.name) classNames.add(schedule.class.name);
  schedule.targetClasses?.forEach((tc) => {
    if (tc.class?.name) classNames.add(tc.class.name);
  });
  if (classNames.size > 0) return Array.from(classNames);

  return ['Umum'];
}

function getFormattedScheduleTitle(schedule: ScheduleForMaterialInquiry): string {
  const isCombined =
    isScheduleCombined(schedule) ||
    (schedule.targetGenerations?.length || 0) > 1 ||
    (schedule.targetClasses?.length || 0) > 1;
  const cleanTitle = schedule.title.replace(/^\[GABUNGAN\]\s*/i, '').trim() || 'Pengajian Rutin';
  return isCombined ? `[GABUNGAN] ${cleanTitle}` : cleanTitle;
}

/**
 * Mencari sesi terdekat untuk santri (jendela -2 jam s/d +7 hari WIB)
 * pada hierarki organisasi santri (Kelompok, Desa, Daerah) dan jenjangnya.
 */
export async function findNearestScheduleForStudent(
  params: OrganizationHierarchyLike & {
    organizationId?: string | null;
    organizationHierarchyIds?: string[];
    generationId?: string | null;
    now?: Date;
  }
): Promise<ScheduleForMaterialInquiry | null> {
  const orgHierarchyIds =
    params.organizationHierarchyIds && params.organizationHierarchyIds.length > 0
      ? params.organizationHierarchyIds
      : getOrganizationAncestorIds(params);

  if (orgHierarchyIds.length === 0) return null;

  const now = params.now ?? new Date();
  const windowStart = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const schedules = (await prisma.schedule.findMany({
    where: {
      organizationId: { in: orgHierarchyIds },
      status: { in: [ScheduleStatus.SCHEDULED, ScheduleStatus.ACTIVE] },
      startTime: { gte: windowStart, lte: windowEnd },
      AND: [{ OR: [{ approvalStatus: 'APPROVED' }, { approvalStatus: null }] }],
    },
    include: SCHEDULE_MATERIAL_INQUIRY_INCLUDE,
    orderBy: { startTime: 'asc' },
  })) as unknown as ScheduleForMaterialInquiry[];

  return pickNearestMatchingScheduleForStudent(schedules, orgHierarchyIds, params.generationId);
}

/**
 * Mengirim ping ke pengajar sesi terdekat MAKSIMAL 1 KALI per (scheduleId, teacherId)
 * jika materi belum dipilih. Menggunakan proteksi In-Memory + Redis + PostgreSQL.
 */
export async function pingTeacherOnceForScheduleMaterial(params: {
  schedule: ScheduleForMaterialInquiry;
  inquiryAudience: 'parent' | 'student' | 'group' | 'manager';
}): Promise<{ pingSent: boolean; alreadyPinged: boolean; teacherName?: string }> {
  const targetTeacher = resolveTargetTeacherForMaterialPing(params.schedule);
  if (!targetTeacher) {
    return { pingSent: false, alreadyPinged: false };
  }

  const lockKey = `${params.schedule.id}:${targetTeacher.teacherId}`;
  const redisKey = `wa:material-ping:${params.schedule.id}:${targetTeacher.teacherId}`;

  // Lapis 1: In-Memory Set
  if (pingedScheduleTeacherSet.has(lockKey)) {
    return { pingSent: false, alreadyPinged: true, teacherName: targetTeacher.fullName };
  }
  if (pingedScheduleTeacherSet.size > 500) {
    pingedScheduleTeacherSet.clear();
  }
  pingedScheduleTeacherSet.add(lockKey);

  // Lapis 2: Upstash Redis atomic NX
  if (redis) {
    try {
      const setRes = await redis.set(redisKey, '1', {
        ex: MATERIAL_PING_TTL_SECONDS,
        nx: true,
      });
      if (setRes === null) {
        return { pingSent: false, alreadyPinged: true, teacherName: targetTeacher.fullName };
      }
    } catch (redisErr) {
      console.warn('[MaterialInquiry] Peringatan saat cek Redis ping pengajar:', redisErr);
    }
  }

  // Lapis 3: Verifikasi persisten PostgreSQL (lintas cold-start, tanpa batas 36 jam)
  try {
    const existingPing = await prisma.whatsAppMessageLog.findFirst({
      where: {
        templateCode: 'TEACHER_MATERIAL_REQUEST_PING',
        referenceId: params.schedule.id,
        recipientUserId: targetTeacher.teacherId,
        status: { in: ['SENT', 'DELIVERED', 'READ', 'SENDING', 'QUEUED'] },
      },
      select: { id: true },
    });

    if (existingPing) {
      return { pingSent: false, alreadyPinged: true, teacherName: targetTeacher.fullName };
    }
  } catch (dbErr) {
    console.warn('[MaterialInquiry] Peringatan saat cek log DB ping pengajar:', dbErr);
  }

  const infoPenanyaTeks =
    params.inquiryAudience === 'group'
      ? 'ada anggota grup pengajian yang menanyakan materi'
      : params.inquiryAudience === 'parent'
      ? 'ada wali santri yang menanyakan materi'
      : params.inquiryAudience === 'manager'
      ? 'ada pengurus pengajian yang menanyakan materi'
      : 'ada santri yang menanyakan materi';

  const sendResult = await sendTeacherMaterialSelectionReminder({
    teacherPhone: targetTeacher.phoneNumber,
    teacherName: targetTeacher.fullName,
    teacherGender: targetTeacher.gender,
    teacherUserId: targetTeacher.teacherId,
    infoPenanyaTeks,
    scheduleId: params.schedule.id,
    scheduleTitle: getFormattedScheduleTitle(params.schedule),
    dayDate: formatIndonesianDate(params.schedule.startTime),
    startTime: formatTime(params.schedule.startTime),
    endTime: formatTime(params.schedule.endTime),
    venueName: params.schedule.venuePlaceName || 'Masjid Kelompok',
    organizationName: params.schedule.organization?.name || 'Pengajian',
    classOrGenList: getScheduleAudienceLabels(params.schedule),
  });

  if (!sendResult.success) {
    pingedScheduleTeacherSet.delete(lockKey);
    if (redis) {
      await redis.del(redisKey).catch(() => {});
    }
    return { pingSent: false, alreadyPinged: false, teacherName: targetTeacher.fullName };
  }

  return { pingSent: true, alreadyPinged: false, teacherName: targetTeacher.fullName };
}

/**
 * Mendaftarkan penanya (pribadi atau grup) ke daftar tunggu sesi,
 * agar setelah pengajar memilih capaian di portal, bot dapat meneruskan materi terpilihnya.
 */
export async function registerMaterialInquiryWaiter(
  waiter: WaiterPayload & { scheduleId: string }
): Promise<void> {
  const scheduleId = waiter.scheduleId;

  const cleanPhone = waiter.replyDestination.trim().slice(0, 50);
  const magicToken = `MATERIAL_INQUIRY_WAIT:${scheduleId}:${cleanPhone}`.slice(0, 250);

  try {
    const existing = await prisma.whatsAppMessageLog.findFirst({
      where: {
        templateCode: 'MATERIAL_INQUIRY_WAIT',
        referenceId: scheduleId,
        status: 'QUEUED',
        recipientPhone: cleanPhone,
      },
      select: { id: true, messageBody: true },
    });

    if (existing) {
      let mergedGenIds = waiter.generationIds;
      let mergedChildren = waiter.childNames;
      try {
        const parsed = JSON.parse(existing.messageBody) as Partial<WaiterPayload>;
        mergedGenIds = Array.from(new Set([...(parsed.generationIds || []), ...waiter.generationIds]));
        mergedChildren = Array.from(new Set([...(parsed.childNames || []), ...waiter.childNames]));
      } catch {
        // Abaikan jika JSON lama tidak valid
      }

      const updatedPayload: WaiterPayload = {
        ...waiter,
        generationIds: mergedGenIds,
        childNames: mergedChildren,
      };
      await prisma.whatsAppMessageLog.update({
        where: { id: existing.id },
        data: {
          recipientName: waiter.salutation.slice(0, 250),
          messageBody: JSON.stringify(updatedPayload),
        },
      });
      return;
    }

    const payload: WaiterPayload = {
      replyDestination: waiter.replyDestination,
      scope: waiter.scope,
      salutation: waiter.salutation,
      userId: waiter.userId || null,
      generationIds: Array.from(new Set(waiter.generationIds.filter(Boolean))),
      childNames: Array.from(new Set(waiter.childNames.filter(Boolean))),
    };

    await prisma.whatsAppMessageLog.create({
      data: {
        recipientPhone: cleanPhone,
        recipientName: waiter.salutation.slice(0, 250),
        recipientUserId: sanitizeUuidOrNull(waiter.userId),
        messageType: 'CUSTOM_DIRECT',
        templateCode: 'MATERIAL_INQUIRY_WAIT',
        messageBody: JSON.stringify(payload),
        status: 'QUEUED',
        magicToken,
        referenceId: scheduleId,
      },
    });
  } catch (err) {
    console.warn('[MaterialInquiry] Gagal mencatat daftar tunggu penanya:', err);
  }
}

/**
 * Menghitung jumlah penanya yang sedang menunggu materi untuk sesi tertentu (untuk banner Portal).
 */
export async function countPendingMaterialInquiryWaiters(scheduleId: string): Promise<number> {
  try {
    return await prisma.whatsAppMessageLog.count({
      where: {
        templateCode: 'MATERIAL_INQUIRY_WAIT',
        referenceId: scheduleId,
        status: 'QUEUED',
      },
    });
  } catch {
    return 0;
  }
}

function getScheduleYearMonthWib(date: Date): { year: number; month: number; key: string } {
  const sessionWib = new Date(date.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const year = sessionWib.getFullYear();
  const month = sessionWib.getMonth() + 1;
  return { year, month, key: `${year}-${month}` };
}

async function loadMonthlyTargetsBatch(schedules: ScheduleForMaterialInquiry[]) {
  const uniqueSchedules = Array.from(new Map(schedules.map((s) => [s.id, s])).values());
  if (uniqueSchedules.length === 0) {
    return () => [];
  }

  const ymMap = new Map<string, { year: number; month: number }>();
  const allGenIds = new Set<string>();

  for (const sch of uniqueSchedules) {
    const ym = getScheduleYearMonthWib(sch.startTime);
    ymMap.set(ym.key, { year: ym.year, month: ym.month });
    if (sch.class?.generationId) allGenIds.add(sch.class.generationId);
    sch.targetGenerations?.forEach((tg) => allGenIds.add(tg.generationId));
    sch.targetClasses?.forEach((tc) => {
      if (tc.class?.generationId) allGenIds.add(tc.class.generationId);
    });
  }

  const rows = await prisma.materialMonthlyTarget.findMany({
    where: {
      isActive: true,
      OR: Array.from(ymMap.values()).map(({ year, month }) => ({ year, month })),
      ...(allGenIds.size > 0 ? { generationId: { in: Array.from(allGenIds) } } : {}),
    },
    include: { material: true },
    orderBy: { orderIndex: 'asc' },
  });

  return (sch: ScheduleForMaterialInquiry) => {
    const ym = getScheduleYearMonthWib(sch.startTime);
    return rows.filter((r) => r.year === ym.year && r.month === ym.month);
  };
}

async function loadMonthlyTargetsForSchedule(schedule: ScheduleForMaterialInquiry) {
  const getTargets = await loadMonthlyTargetsBatch([schedule]);
  return getTargets(schedule);
}

function resolveTitlesForGenerationIds(params: {
  schedule: ScheduleForMaterialInquiry;
  plannedItemsById: Map<string, PlannedChecklistItemMeta>;
  monthlyTargets: Array<{ generationId: string; orderIndex: number; material: { id: string; title: string } }>;
  generationIds: string[];
}): string[] {
  const uniqueGens = Array.from(new Set(params.generationIds.filter(Boolean)));
  if (uniqueGens.length === 0) {
    const teacherList = getTeacherMaterialDisplayList(params.schedule, params.plannedItemsById);
    return teacherList[0] === UNSELECTED_MATERIAL_LABEL ? [] : teacherList;
  }

  const combinedTitles: string[] = [];
  const seen = new Set<string>();
  for (const genId of uniqueGens) {
    const titles = getStudentPlannedChecklistTitles({
      schedule: params.schedule,
      plannedItemsById: params.plannedItemsById,
      studentGenerationId: genId,
      monthlyTargets: params.monthlyTargets,
    });
    for (const t of titles) {
      if (!seen.has(t)) {
        seen.add(t);
        combinedTitles.push(t);
      }
    }
  }
  return combinedTitles;
}

/**
 * Mengirimkan materi terpilih ke seluruh penanya/grup yang menunggu untuk sesi tertentu
 * saat pengajar menekan tombol konfirmasi di Portal Persiapan Ajar.
 */
export async function dispatchPendingMaterialWaitersForSchedule(scheduleId: string): Promise<{
  success: boolean;
  sentCount: number;
  stillWaitingCount: number;
  failedCount: number;
  error?: string;
}> {
  const schedule = (await prisma.schedule.findUnique({
    where: { id: scheduleId },
    include: SCHEDULE_MATERIAL_INQUIRY_INCLUDE,
  })) as unknown as ScheduleForMaterialInquiry | null;

  if (!schedule) {
    return { success: false, sentCount: 0, stillWaitingCount: 0, failedCount: 0, error: 'Jadwal tidak ditemukan.' };
  }

  const plannedItemsById = await loadPlannedChecklistItemsById(
    schedule.plannedChecklistItemIds || []
  );

  if (!hasScheduleSelectedMaterials(schedule, plannedItemsById)) {
    return {
      success: false,
      sentCount: 0,
      stillWaitingCount: 0,
      failedCount: 0,
      error: 'Pilih minimal 1 butir capaian terlebih dahulu sebelum mengirim ke penanya.',
    };
  }

  const waiters = await prisma.whatsAppMessageLog.findMany({
    where: {
      templateCode: 'MATERIAL_INQUIRY_WAIT',
      referenceId: scheduleId,
      status: 'QUEUED',
    },
    orderBy: { createdAt: 'asc' },
  });

  if (waiters.length === 0) {
    return { success: true, sentCount: 0, stillWaitingCount: 0, failedCount: 0 };
  }

  const monthlyTargets = await loadMonthlyTargetsForSchedule(schedule);
  const displayTitle = getFormattedScheduleTitle(schedule);
  const dayDate = formatIndonesianDate(schedule.startTime);
  const startTime = formatTime(schedule.startTime);
  const endTime = formatTime(schedule.endTime);
  const venueName = schedule.venuePlaceName || 'Masjid Kelompok';
  const orgName = schedule.organization?.name || 'Pengajian';

  let sentCount = 0;
  let stillWaitingCount = 0;
  let failedCount = 0;

  for (let i = 0; i < waiters.length; i++) {
    const waiter = waiters[i];

    const claimed = await prisma.whatsAppMessageLog.updateMany({
      where: { id: waiter.id, status: 'QUEUED' },
      data: { status: 'SENDING' },
    });
    if (claimed.count === 0) continue;

    let payload: WaiterPayload = {
      replyDestination: waiter.recipientPhone,
      scope: 'direct',
      salutation: waiter.recipientName || 'Bapak/Ibu/Saudara',
      userId: waiter.recipientUserId,
      generationIds: [],
      childNames: [],
    };
    try {
      const parsed = JSON.parse(waiter.messageBody) as Partial<WaiterPayload>;
      payload = {
        replyDestination: parsed.replyDestination || waiter.recipientPhone,
        scope: parsed.scope === 'group' ? 'group' : 'direct',
        salutation: parsed.salutation || waiter.recipientName || 'Bapak/Ibu/Saudara',
        userId: parsed.userId ?? waiter.recipientUserId,
        generationIds: Array.isArray(parsed.generationIds) ? parsed.generationIds : [],
        childNames: Array.isArray(parsed.childNames) ? parsed.childNames : [],
      };
    } catch {
      // Fallback pakai kolom tabel
    }

    const materialList =
      payload.scope === 'group'
        ? resolveGroupSessionMaterialDisplayList({
            schedule,
            plannedItemsById,
            generationIds: payload.generationIds,
            monthlyTargets,
          }).filter((m) => m !== UNSELECTED_MATERIAL_LABEL)
        : resolveTitlesForGenerationIds({
            schedule,
            plannedItemsById,
            monthlyTargets,
            generationIds: payload.generationIds,
          });

    if (materialList.length === 0) {
      await prisma.whatsAppMessageLog.update({
        where: { id: waiter.id },
        data: { status: 'QUEUED' },
      });
      stillWaitingCount++;
      continue;
    }

    const sapaanPenanya =
      payload.scope === 'group'
        ? `Rekan-rekan & Bapak/Ibu *${payload.salutation}*`
        : `*${payload.salutation}*${
            payload.childNames.length > 0
              ? ` (Wali dari *${payload.childNames.join(', ')}*)`
              : ''
          }`;

    const sendRes = await sendMaterialInquiryFollowup({
      recipientPhone: payload.replyDestination,
      recipientName: payload.salutation,
      recipientUserId: payload.userId,
      sapaanPenanya,
      scheduleId: schedule.id,
      scheduleTitle: displayTitle,
      dayDate,
      startTime,
      endTime,
      venueName,
      organizationName: orgName,
      materialTitle: materialList,
      teacherBroadcastNote: schedule.teacherBroadcastNote,
      magicToken: `MATERIAL_FOLLOWUP_${waiter.id}_${Date.now()}`,
    });

    if (sendRes.success) {
      sentCount++;
      await prisma.whatsAppMessageLog.update({
        where: { id: waiter.id },
        data: {
          status: 'SENT',
          sentAt: new Date(),
          gatewayMessageId: sendRes.gatewayMessageId || 'followup-dispatched',
          errorMessage: null,
        },
      });
    } else {
      failedCount++;
      await prisma.whatsAppMessageLog.update({
        where: { id: waiter.id },
        data: {
          status: 'QUEUED',
          errorMessage: sendRes.error || 'Gagal mengirim info materi ke penanya.',
        },
      });
    }

    if (i < waiters.length - 1) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  return {
    success: sentCount > 0 || stillWaitingCount > 0,
    sentCount,
    stillWaitingCount,
    failedCount,
  };
}

/**
 * Handler pertanyaan materi/target sesi di CHAT PRIBADI (Japri).
 * Mendukung multi-role simultan (Pengajar, Orang Tua, Santri, & Pengurus Wilayah),
 * hierarki organisasi penuh [Kelompok, Desa, Daerah], serta batch loading Zero N+1.
 */
export async function handleDirectMaterialInquiry(params: {
  resolvedUser: any;
  replyDestination: string;
}): Promise<{
  handled: boolean;
  replyMessage: string;
  pingedTeachersCount: number;
  hasSchedule: boolean;
}> {
  const { resolvedUser, replyDestination } = params;
  const baseUrl = getBaseAppUrl();

  if (!resolvedUser) {
    const unregisteredMsg =
      `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n\n` +
      `Untuk mengecek materi pengajian terdekat sesuai kelas/jenjang santri, nomor WhatsApp Anda perlu tertaut terlebih dahulu di sistem.\n\n` +
      `Silakan kirimkan balasan berisi *nomor HP* yang terdaftar pada sistem (contoh: *081234567890*) agar dapat kami tautkan secara otomatis.\n\n` +
      `Alhamdulillah Jazakumullahu Khairan.\n` +
      `— *Pengurus Pengajian*`;
    return { handled: true, replyMessage: unregisteredMsg, pingedTeachersCount: 0, hasSchedule: false };
  }

  const roleCodes: UserRole[] = (resolvedUser.roles || []).map((r: any) => r.role as UserRole);
  const isTeacher =
    roleCodes.includes('PENGAJAR') || roleCodes.includes('WALI_KELAS');
  const isParent = Boolean(resolvedUser.children && resolvedUser.children.length > 0);
  const isManager = roleCodes.some((r) =>
    ['ADMIN_MASTER', 'PJ_DAERAH', 'PJ_DESA', 'PJ_KELOMPOK'].includes(r)
  );
  const isSantri =
    roleCodes.includes('SANTRI') ||
    (!isParent && !isManager && Boolean(resolvedUser.generationId));

  const orgName = resolvedUser.organization?.name || 'Sistem Pengajian';
  const now = new Date();
  const windowStart = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  // Kumpulkan seluruh ID organisasi anak & user (termasuk Desa & Daerah induk) untuk 1 batch query
  const studentOrgIdsUnion = new Set<string>();
  const childOrgHierarchyMap = new Map<string, string[]>();
  if (isParent) {
    for (const rel of resolvedUser.children) {
      const childIds = getOrganizationAncestorIds(rel.student);
      childOrgHierarchyMap.set(rel.student.id, childIds);
      childIds.forEach((id) => studentOrgIdsUnion.add(id));
    }
  }
  const userOrgHierarchyIds = getOrganizationAncestorIds(resolvedUser);
  if (isSantri) {
    userOrgHierarchyIds.forEach((id) => studentOrgIdsUnion.add(id));
  }

  const scheduleWindowWhere = {
    status: { in: [ScheduleStatus.SCHEDULED, ScheduleStatus.ACTIVE] },
    startTime: { gte: windowStart, lte: windowEnd },
    AND: [{ OR: [{ approvalStatus: 'APPROVED' as const }, { approvalStatus: null }] }],
  };

  // Query paralel untuk jadwal mengajar & kandidat jadwal santri/anak (Zero N+1)
  const [teacherLink, studentCandidateSchedules] = await Promise.all([
    isTeacher
      ? prisma.scheduleTeacher.findFirst({
          where: {
            teacherId: resolvedUser.id,
            schedule: scheduleWindowWhere,
          },
          include: {
            schedule: {
              include: SCHEDULE_MATERIAL_INQUIRY_INCLUDE,
            },
          },
          orderBy: { schedule: { startTime: 'asc' } },
        })
      : Promise.resolve(null),
    studentOrgIdsUnion.size > 0
      ? (prisma.schedule.findMany({
          where: {
            ...scheduleWindowWhere,
            organizationId: { in: Array.from(studentOrgIdsUnion) },
          },
          include: SCHEDULE_MATERIAL_INQUIRY_INCLUDE,
          orderBy: { startTime: 'asc' },
        }) as unknown as Promise<ScheduleForMaterialInquiry[]>)
      : Promise.resolve([] as ScheduleForMaterialInquiry[]),
  ]);

  const teacherNearest = (teacherLink?.schedule ||
    null) as unknown as ScheduleForMaterialInquiry | null;

  // Cocokkan jadwal terdekat setiap anak dan user santri secara in-memory
  const childMatches: Array<{
    student: any;
    schedule: ScheduleForMaterialInquiry;
  }> = [];
  if (isParent) {
    for (const rel of resolvedUser.children) {
      const orgIds = childOrgHierarchyMap.get(rel.student.id) || [];
      const nearest = pickNearestMatchingScheduleForStudent(
        studentCandidateSchedules,
        orgIds,
        rel.student.generationId
      );
      if (nearest) {
        childMatches.push({ student: rel.student, schedule: nearest });
      }
    }
  }

  const santriNearest = isSantri
    ? pickNearestMatchingScheduleForStudent(
        studentCandidateSchedules,
        userOrgHierarchyIds,
        resolvedUser.generationId
      )
    : null;

  // Fallback Pengurus Wilayah jika belum ada jadwal dari peran Pengajar/Ortu/Santri
  let managerNearest: ScheduleForMaterialInquiry | null = null;
  if (!teacherNearest && childMatches.length === 0 && !santriNearest && isManager) {
    const scopedOrgIds = await getScopedOrganizationIds(
      roleCodes,
      resolvedUser.organizationId || null
    );
    if (scopedOrgIds === null || scopedOrgIds.length > 0) {
      managerNearest = (await prisma.schedule.findFirst({
        where: {
          ...scheduleWindowWhere,
          ...(scopedOrgIds ? { organizationId: { in: scopedOrgIds } } : {}),
        },
        include: SCHEDULE_MATERIAL_INQUIRY_INCLUDE,
        orderBy: { startTime: 'asc' },
      })) as unknown as ScheduleForMaterialInquiry | null;
    }
  }

  // Tidak ada jadwal sama sekali di seluruh peran user
  if (!teacherNearest && childMatches.length === 0 && !santriNearest && !managerNearest) {
    const emptyRoleHeader = isParent
      ? `*${formatParentSalutation(
          getBaseDisplayName(resolvedUser),
          resolvedUser.gender,
          resolveParentSalutationRelation(resolvedUser.children)
        )}* *- Wali Santri.*`
      : `*${getBaseDisplayName(resolvedUser)}*,`;

    const noScheduleMsg =
      `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
      `${emptyRoleHeader}\n\n` +
      `Saat ini belum ada sesi pengajian terdekat yang terjadwal dalam 7 hari ke depan.\n\n` +
      `Alhamdulillah Jazakumullahu Khairan.\n` +
      `— *${orgName}*`;
    return { handled: true, replyMessage: noScheduleMsg, pingedTeachersCount: 0, hasSchedule: false };
  }

  // Batch loading tunggal untuk semua checklist item & target bulanan jadwal terpilih
  const selectedSchedulesList: ScheduleForMaterialInquiry[] = [
    ...(teacherNearest ? [teacherNearest] : []),
    ...childMatches.map((m) => m.schedule),
    ...(santriNearest ? [santriNearest] : []),
    ...(managerNearest ? [managerNearest] : []),
  ];
  const uniqueChecklistIds = Array.from(
    new Set(selectedSchedulesList.flatMap((s) => s.plannedChecklistItemIds || []))
  );

  const [plannedMap, getMonthlyTargetsForSchedule] = await Promise.all([
    loadPlannedChecklistItemsById(uniqueChecklistIds),
    loadMonthlyTargetsBatch(selectedSchedulesList),
  ]);

  const userDisplayName = getBaseDisplayName(resolvedUser);
  const sections: Array<{ title: string; body: string }> = [];
  const pendingWaitersQueue: Array<{
    schedule: ScheduleForMaterialInquiry;
    audience: 'parent' | 'student' | 'manager';
    salutation: string;
    generationIds: Set<string>;
    childNames: string[];
  }> = [];

  const queuePendingWaiter = (entry: {
    schedule: ScheduleForMaterialInquiry;
    audience: 'parent' | 'student' | 'manager';
    salutation: string;
    generationId?: string | null;
    childName?: string;
  }) => {
    const existing = pendingWaitersQueue.find(
      (q) => q.schedule.id === entry.schedule.id && q.audience === entry.audience
    );
    if (existing) {
      if (entry.generationId) existing.generationIds.add(entry.generationId);
      if (entry.childName) existing.childNames.push(entry.childName);
      return;
    }
    const genSet = new Set<string>();
    if (entry.generationId) genSet.add(entry.generationId);
    pendingWaitersQueue.push({
      schedule: entry.schedule,
      audience: entry.audience,
      salutation: entry.salutation,
      generationIds: genSet,
      childNames: entry.childName ? [entry.childName] : [],
    });
  };

  // Helper lokal mengecek apakah user sendiri adalah pengajar target pada jadwal tsb (anti self-ping)
  const isSelfTargetTeacherOnSchedule = (sch: ScheduleForMaterialInquiry) => {
    if (teacherNearest && teacherNearest.id === sch.id) return true;
    return resolveTargetTeacherForMaterialPing(sch)?.teacherId === resolvedUser.id;
  };

  // --- SEKSI 1: AMANAH MENGAJAR PENGAJAR ---
  if (teacherNearest) {
    const teacherList = getTeacherMaterialDisplayList(teacherNearest, plannedMap);
    const isSelected = hasScheduleSelectedMaterials(teacherNearest, plannedMap);
    const dayDate = formatIndonesianDate(teacherNearest.startTime);
    const timeRange = `${formatTime(teacherNearest.startTime)} - ${formatTime(teacherNearest.endTime)} WIB`;
    const lessonPlanToken = generateTeacherLessonPlanToken(teacherNearest.id, resolvedUser.id);
    const lessonPlanUrl = `${baseUrl}/pengajar/sesi/${lessonPlanToken}`;

    const body = isSelected
      ? `Berikut capaian materi yang sudah Anda pilih untuk sesi mengajar terdekat:\n` +
        `*${getFormattedScheduleTitle(teacherNearest)}*\n` +
        `*${dayDate}*\n` +
        `*• Waktu* \`\`\`${timeRange}\`\`\`\n` +
        `*• Tempat* _${teacherNearest.venuePlaceName || 'Masjid'}_\n` +
        `*• Materi*${formatScheduleMaterialsBlock(teacherList)}\n\n` +
        `*Ubah / Lengkapi Capaian di Portal:*\n${lessonPlanUrl}`
      : `Untuk sesi mengajar terdekat:\n` +
        `*${getFormattedScheduleTitle(teacherNearest)}*\n` +
        `*${dayDate}*\n` +
        `*• Waktu* \`\`\`${timeRange}\`\`\`\n` +
        `*• Status Materi* _${UNSELECTED_MATERIAL_LABEL}_\n\n` +
        `Silakan pilih capaian yang akan diajarkan langsung di Portal Persiapan Ajar:\n${lessonPlanUrl}`;

    sections.push({ title: 'Amanah Mengajar Terdekat', body });
  }

  // --- SEKSI 2: PENGAJIAN ANANDA (ORANG TUA / WALI) ---
  if (childMatches.length > 0) {
    const relationType = resolveParentSalutationRelation(resolvedUser.children);
    const parentSalutation = formatParentSalutation(
      userDisplayName,
      resolvedUser.gender,
      relationType
    );
    const childDisplayMap = buildDisambiguatedDisplayNameMap(
      resolvedUser.children.map((r: any) => r.student)
    );

    const readyBlocks: string[] = [];
    const pendingBlocks: string[] = [];

    for (const { student, schedule } of childMatches) {
      const childName = childDisplayMap.get(student.id) || getBaseDisplayName(student);
      const genName = student.generation?.name || 'Santri';
      const monthlyTargets = getMonthlyTargetsForSchedule(schedule);

      const childTitles = student.generationId
        ? getStudentPlannedChecklistTitles({
            schedule,
            plannedItemsById: plannedMap,
            studentGenerationId: student.generationId,
            monthlyTargets,
          })
        : getTeacherMaterialDisplayList(schedule, plannedMap).filter(
            (t) => t !== UNSELECTED_MATERIAL_LABEL
          );

      const dayDate = formatIndonesianDate(schedule.startTime);
      const timeRange = `${formatTime(schedule.startTime)} - ${formatTime(schedule.endTime)} WIB`;

      if (childTitles.length > 0) {
        const noteBlock = schedule.teacherBroadcastNote?.trim()
          ? `\n*• Catatan Pengajar* _${schedule.teacherBroadcastNote.trim()}_`
          : '';
        readyBlocks.push(
          `*${childName}* _(${genName})_\n` +
            `• Sesi: *${getFormattedScheduleTitle(schedule)}*\n` +
            `• Jadwal: _${dayDate}_ (\`\`\`${timeRange}\`\`\`)\n` +
            `• Materi:${formatScheduleMaterialsBlock(childTitles)}${noteBlock}`
        );
      } else {
        pendingBlocks.push(
          `*${childName}* _(${genName})_\n` +
            `• Sesi: *${getFormattedScheduleTitle(schedule)}*\n` +
            `• Jadwal: _${dayDate}_ (\`\`\`${timeRange}\`\`\`)\n` +
            `• Materi: _${UNSELECTED_MATERIAL_LABEL}_`
        );

        if (!isSelfTargetTeacherOnSchedule(schedule)) {
          queuePendingWaiter({
            schedule,
            audience: 'parent',
            salutation: parentSalutation,
            generationId: student.generationId,
            childName,
          });
        }
      }
    }

    const parentParts: string[] = [];
    if (readyBlocks.length > 0) {
      parentParts.push(
        `Berikut rincian materi pengajian terdekat yang telah disiapkan pengajar:\n\n${readyBlocks.join('\n\n')}`
      );
    }
    if (pendingBlocks.length > 0) {
      parentParts.push(
        `Untuk sesi berikut:\n\n${pendingBlocks.join('\n\n')}\n\n` +
          `Saat ini *pengajar belum memilih materi* di Portal Persiapan Ajar. Kami sedang menghubungi pengajar terkait agar segera memilih capaian yang akan diajarkan — *mohon tunggu sejenak* 🙏`
      );
    }

    sections.push({ title: 'Pengajian Ananda', body: parentParts.join('\n\n') });
  }

  // --- SEKSI 3: PENGAJIAN SANTRI PENANYA ---
  if (santriNearest) {
    const monthlyTargets = getMonthlyTargetsForSchedule(santriNearest);
    const studentTitles = resolvedUser.generationId
      ? getStudentPlannedChecklistTitles({
          schedule: santriNearest,
          plannedItemsById: plannedMap,
          studentGenerationId: resolvedUser.generationId,
          monthlyTargets,
        })
      : getTeacherMaterialDisplayList(santriNearest, plannedMap).filter(
          (t) => t !== UNSELECTED_MATERIAL_LABEL
        );

    const dayDate = formatIndonesianDate(santriNearest.startTime);
    const timeRange = `${formatTime(santriNearest.startTime)} - ${formatTime(santriNearest.endTime)} WIB`;
    const scheduleTitle = getFormattedScheduleTitle(santriNearest);
    const sapaanSantri = formatStudentSalutation(userDisplayName);

    if (studentTitles.length > 0) {
      const noteBlock = santriNearest.teacherBroadcastNote?.trim()
        ? `\n*• Catatan Pengajar* _${santriNearest.teacherBroadcastNote.trim()}_`
        : '';
      sections.push({
        title: 'Pengajian Santri Anda',
        body:
          `Berikut materi yang akan diajarkan pada sesi terdekat:\n` +
          `*${scheduleTitle}*\n` +
          `*${dayDate}*\n\n` +
          `*• Waktu* \`\`\`${timeRange}\`\`\`\n` +
          `*• Tempat* _${santriNearest.venuePlaceName || 'Masjid'}_\n` +
          `*• Materi*${formatScheduleMaterialsBlock(studentTitles)}${noteBlock}`,
      });
    } else if (isSelfTargetTeacherOnSchedule(santriNearest)) {
      const lessonPlanToken = generateTeacherLessonPlanToken(santriNearest.id, resolvedUser.id);
      const lessonPlanUrl = `${baseUrl}/pengajar/sesi/${lessonPlanToken}`;
      sections.push({
        title: 'Pengajian Santri Anda',
        body:
          `Untuk sesi terdekat *${scheduleTitle}* (${dayDate}, \`\`\`${timeRange}\`\`\`), materi masih kosong karena Anda tercatat sebagai pengajar pada sesi tersebut.\n\n` +
          `Silakan pilih capaian ajar langsung di Portal Persiapan Ajar:\n${lessonPlanUrl}`,
      });
    } else {
      queuePendingWaiter({
        schedule: santriNearest,
        audience: 'student',
        salutation: sapaanSantri,
        generationId: resolvedUser.generationId,
      });
      sections.push({
        title: 'Pengajian Santri Anda',
        body:
          `Untuk sesi terdekat *${scheduleTitle}* (${dayDate}, \`\`\`${timeRange}\`\`\`), *pengajar belum memilih materi* yang akan diajarkan.\n\n` +
          `Kami akan menghubungi pengajar terkait untuk segera memilih capaian di portal persiapan ajar. *Mohon tunggu sejenak* 🙏`,
      });
    }
  }

  // --- SEKSI 4: PENGURUS WILAYAH ---
  if (managerNearest) {
    const teacherList = getTeacherMaterialDisplayList(managerNearest, plannedMap);
    const isSelected = hasScheduleSelectedMaterials(managerNearest, plannedMap);
    const dayDate = formatIndonesianDate(managerNearest.startTime);
    const timeRange = `${formatTime(managerNearest.startTime)} - ${formatTime(managerNearest.endTime)} WIB`;
    const scheduleTitle = getFormattedScheduleTitle(managerNearest);

    if (isSelected) {
      const noteBlock = managerNearest.teacherBroadcastNote?.trim()
        ? `\n*• Catatan Pengajar* _${managerNearest.teacherBroadcastNote.trim()}_`
        : '';
      sections.push({
        title: 'Agenda Wilayah Terdekat',
        body:
          `Berikut informasi materi sesi terdekat di wilayah binaan Anda:\n` +
          `*${scheduleTitle}*\n` +
          `*${dayDate}*\n\n` +
          `*• Waktu* \`\`\`${timeRange}\`\`\`\n` +
          `*• Tempat* _${managerNearest.venuePlaceName || 'Masjid'}_\n` +
          `*• Materi*${formatScheduleMaterialsBlock(teacherList)}${noteBlock}`,
      });
    } else {
      queuePendingWaiter({
        schedule: managerNearest,
        audience: 'manager',
        salutation: `*Bp./Ibu ${userDisplayName}*`,
      });
      sections.push({
        title: 'Agenda Wilayah Terdekat',
        body:
          `Untuk sesi terdekat wilayah Anda (*${scheduleTitle}*, ${dayDate}, \`\`\`${timeRange}\`\`\`), *pengajar belum memilih materi* yang akan diajarkan.\n\n` +
          `Kami akan menghubungi pengajar terkait untuk segera memilih capaian di portal persiapan ajar. *Mohon tunggu sejenak* 🙏`,
      });
    }
  }

  // Eksekusi pendaftaran waiter & ping 1x ke pengajar untuk sesi yang belum memilih materi
  let pingedTeachersCount = 0;
  for (const item of pendingWaitersQueue) {
    await registerMaterialInquiryWaiter({
      scheduleId: item.schedule.id,
      replyDestination,
      scope: 'direct',
      salutation: item.salutation,
      userId: resolvedUser.id,
      generationIds: Array.from(item.generationIds),
      childNames: item.childNames,
    });

    const pingRes = await pingTeacherOnceForScheduleMaterial({
      schedule: item.schedule,
      inquiryAudience: item.audience,
    });
    if (pingRes.pingSent) pingedTeachersCount++;
  }

  // Header sapaan & rakit balasan akhir
  let greetingHeader = `*${formatStudentSalutation(userDisplayName)}*,`;
  if (isParent && !isTeacher && !isManager) {
    const relationType = resolveParentSalutationRelation(resolvedUser.children);
    greetingHeader = `*${formatParentSalutation(userDisplayName, resolvedUser.gender, relationType)}* *- Wali Santri.*`;
  } else if (isTeacher) {
    const titlePrefix = resolvedUser.gender === 'FEMALE' ? 'Ustadzah' : 'Ustadz';
    greetingHeader = `*${titlePrefix} ${userDisplayName}*${
      isParent ? ' *- Pengajar & Wali Santri.*' : isSantri ? ' *- Pengajar & Santri.*' : ' *- Pengajar.*'
    }`;
  } else if (isManager && !isParent && !isSantri) {
    greetingHeader = `*Bp./Ibu ${userDisplayName}* *- Pengurus Pengajian.*`;
  }

  const bodyJoined =
    sections.length === 1
      ? sections[0].body
      : sections.map((sec, idx) => `*${idx + 1}. ${sec.title}:*\n${sec.body}`).join('\n\n');

  const finalReply =
    `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
    `${greetingHeader}\n\n` +
    `${bodyJoined}\n\n` +
    `Alhamdulillah Jazakumullahu Khairan.\n` +
    `— *${orgName}*`;

  return {
    handled: true,
    replyMessage: finalReply,
    pingedTeachersCount,
    hasSchedule: true,
  };
}

/**
 * Handler pertanyaan materi/target sesi terdekat di GRUP WhatsApp.
 * Mengembalikan `null` jika tidak ada sesi terdekat dalam 7 hari ke depan
 * agar grup bot bisa fallback ke Target Kurikulum Bulan Ini.
 */
export async function handleGroupMaterialInquiry(params: {
  groupId: string;
  groupTargetName: string;
  generationIds: string[];
  classId: string | null;
  validOrgIds: Set<string>;
  orgSignature: string;
}): Promise<{
  replyMessage: string;
  pinged: boolean;
  scheduleId: string;
} | null> {
  const now = new Date();
  const windowStart = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const audienceConditions: any[] = [];
  if (params.generationIds.length > 0) {
    audienceConditions.push(
      { targetGenerations: { some: { generationId: { in: params.generationIds } } } },
      { class: { generationId: { in: params.generationIds } } },
      { targetClasses: { some: { class: { generationId: { in: params.generationIds } } } } }
    );
  }
  if (params.classId) {
    audienceConditions.push(
      { classId: params.classId },
      { targetClasses: { some: { classId: params.classId } } }
    );
  }
  audienceConditions.push({ targetScope: 'WILAYAH_UMUM' });

  const nearestSchedule = (await prisma.schedule.findFirst({
    where: {
      organizationId: { in: Array.from(params.validOrgIds) },
      status: { in: [ScheduleStatus.SCHEDULED, ScheduleStatus.ACTIVE] },
      startTime: { gte: windowStart, lte: windowEnd },
      AND: [
        { OR: [{ approvalStatus: 'APPROVED' }, { approvalStatus: null }] },
        { OR: audienceConditions },
      ],
    },
    include: SCHEDULE_MATERIAL_INQUIRY_INCLUDE,
    orderBy: { startTime: 'asc' },
  })) as unknown as ScheduleForMaterialInquiry | null;

  if (!nearestSchedule) {
    return null;
  }

  const [plannedMap, monthlyTargets] = await Promise.all([
    loadPlannedChecklistItemsById(nearestSchedule.plannedChecklistItemIds || []),
    loadMonthlyTargetsForSchedule(nearestSchedule),
  ]);

  const resolvedMaterials = resolveGroupSessionMaterialDisplayList({
    schedule: nearestSchedule,
    plannedItemsById: plannedMap,
    generationIds: params.generationIds,
    monthlyTargets,
  }).filter((m) => m !== UNSELECTED_MATERIAL_LABEL);

  const dayDate = formatIndonesianDate(nearestSchedule.startTime);
  const timeRange = `${formatTime(nearestSchedule.startTime)} - ${formatTime(nearestSchedule.endTime)} WIB`;
  const titleFormatted = getFormattedScheduleTitle(nearestSchedule);

  if (resolvedMaterials.length > 0) {
    const noteBlock = nearestSchedule.teacherBroadcastNote?.trim()
      ? `\n*• Catatan Pengajar:* _${nearestSchedule.teacherBroadcastNote.trim()}_`
      : '';
    const replyMessage =
      `*MATERI SESI PENGAJIAN TERDEKAT*\n` +
      `*Jenjang:* _${params.groupTargetName}_\n\n` +
      `*--- ${titleFormatted}*\n` +
      `*${dayDate}*\n` +
      ` *• Waktu :* \`\`\`${timeRange}\`\`\`\n` +
      ` *• Tempat :* _${nearestSchedule.venuePlaceName || 'Masjid'}_\n` +
      ` *• Materi :*${formatScheduleMaterialsBlock(resolvedMaterials)}${noteBlock}\n\n` +
      `Semoga dilancarkan dan dimudahkan dalam menuntut ilmu! 🌟\n` +
      `${params.orgSignature}`;

    return {
      replyMessage,
      pinged: false,
      scheduleId: nearestSchedule.id,
    };
  }

  // Pengajar belum memilih materi -> daftarkan grup sebagai waiter & hubungi pengajar 1x
  await registerMaterialInquiryWaiter({
    scheduleId: nearestSchedule.id,
    replyDestination: params.groupId,
    scope: 'group',
    salutation: params.groupTargetName,
    userId: null,
    generationIds: params.generationIds,
    childNames: [],
  });

  const pingRes = await pingTeacherOnceForScheduleMaterial({
    schedule: nearestSchedule,
    inquiryAudience: 'group',
  });

  const pendingMessage =
    `*MATERI SESI PENGAJIAN TERDEKAT*\n` +
    `*Jenjang:* _${params.groupTargetName}_\n\n` +
    `*--- ${titleFormatted}*\n` +
    `*${dayDate}*\n` +
    ` *• Waktu :* \`\`\`${timeRange}\`\`\`\n\n` +
    `Saat ini *pengajar belum memilih materi* yang akan diajarkan di portal persiapan ajar. ` +
    `Kami akan menghubungi pengajar terkait agar segera memilih capaian ajar — *mohon tunggu sejenak* 🙏\n\n` +
    `${params.orgSignature}`;

  return {
    replyMessage: pendingMessage,
    pinged: pingRes.pingSent,
    scheduleId: nearestSchedule.id,
  };
}
