'use server';

import prisma from '@/lib/prisma';
import { revalidatePath, revalidateTag } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache';
import {
  ApprovalStatus,
  ScheduleStatus,
  ScheduleType,
  TierLevel,
  UserRole,
} from '@prisma/client';
import {
  generateRollingScheduleSessions,
  type GeneratorInput,
  type GeneratorResult,
} from '@/lib/rollingScheduleGenerator';
import {
  addDaysToWibDateStr,
  formatWibConflictWindow,
  formatWibDateInput,
  formatWibTimeInput,
  type MonthlyWeekOrdinal,
} from '@/lib/schedule-wib';
import {
  requireRollingActionContext,
  buildOrgWhereFilter,
  isOrgAllowed,
} from '../lib/rolling-auth';
import { getBaseDisplayName } from '@/lib/student-name';

export interface RollingBatchConflictItem {
  generatedDate: string;
  existingScheduleId: string;
  existingTitle: string;
  existingTimeLabel: string;
  reasons: string[];
}

export interface ProgramResumeCursor {
  hasPrevious: boolean;
  suggestedStartDate: string;
  suggestedStartTime: string;
  suggestedEndTime: string;
  nextTeacherStep: number;
  nextMaterialStep: number;
  lastTeacherStepOrder: number | null;
  lastMaterialStepOrder: number | null;
  lastTeacherName: string | null;
  lastSessionDateLabel: string | null;
}

export interface PreviewInput {
  rollingPengajianId: string;
  selectedDays: number[];
  monthlyWeeks?: MonthlyWeekOrdinal[];
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
  startMaterialStep?: number;
  startTeacherStep?: number;
  shuffleTeachers?: boolean;
  shuffleSeed?: number;
  timeZone?: string;
}

const BLUEPRINT_SELECT = {
  id: true,
  name: true,
  description: true,
  targetScope: true,
  tierLevel: true,
  organizationId: true,
  venuePlaceName: true,
  venueType: true,
  materialRolling: {
    select: {
      id: true,
      name: true,
      rollingType: true,
      itemsPerSession: true,
      queues: {
        orderBy: { stepOrder: 'asc' as const },
        select: {
          id: true,
          stepOrder: true,
          title: true,
          items: {
            orderBy: { slotIndex: 'asc' as const },
            select: {
              slotIndex: true,
              materialId: true,
              material: { select: { title: true } },
            },
          },
        },
      },
    },
  },
  teacherRolling: {
    select: {
      id: true,
      name: true,
      rollingType: true,
      teachersPerSession: true,
      queues: {
        orderBy: { stepOrder: 'asc' as const },
        select: {
          id: true,
          stepOrder: true,
          title: true,
          items: {
            orderBy: { slotIndex: 'asc' as const },
            select: {
              slotIndex: true,
              teacherId: true,
              substituteTeacherId: true,
              teacher: { select: { fullName: true, nickname: true } },
              substituteTeacher: { select: { fullName: true, nickname: true } },
            },
          },
        },
      },
    },
  },
  targetClasses: {
    select: {
      classId: true,
      class: { select: { name: true, generation: { select: { name: true } } } },
    },
  },
  targetGenerations: {
    select: {
      generationId: true,
      generation: { select: { name: true } },
    },
  },
} as const;

function mapBlueprintToGeneratorInput(
  bp: any,
  input: PreviewInput
): GeneratorInput {
  return {
    blueprint: {
      id: bp.id,
      name: bp.name,
      targetScope: bp.targetScope,
      organizationId: bp.organizationId,
      tierLevel: bp.tierLevel,
      venuePlaceName: bp.venuePlaceName,
      venueType: bp.venueType,
      materialRolling: bp.materialRolling
        ? {
            id: bp.materialRolling.id,
            rollingType: bp.materialRolling.rollingType,
            itemsPerSession: bp.materialRolling.itemsPerSession,
            queues: bp.materialRolling.queues.map((q: any) => ({
              stepOrder: q.stepOrder,
              title: q.title,
              items: q.items.map((i: any) => ({
                slotIndex: i.slotIndex,
                materialId: i.materialId,
                materialTitle: i.material.title,
              })),
            })),
          }
        : null,
      teacherRolling: {
        id: bp.teacherRolling.id,
        rollingType: bp.teacherRolling.rollingType,
        teachersPerSession: bp.teacherRolling.teachersPerSession,
        queues: bp.teacherRolling.queues.map((q: any) => ({
          stepOrder: q.stepOrder,
          title: q.title,
          items: q.items.map((i: any) => ({
            slotIndex: i.slotIndex,
            teacherId: i.teacherId,
            teacherName: getBaseDisplayName(i.teacher),
            substituteTeacherId: i.substituteTeacherId,
            substituteTeacherName: i.substituteTeacher
              ? getBaseDisplayName(i.substituteTeacher)
              : null,
          })),
        })),
      },
      targetClasses: bp.targetClasses.map((tc: any) => ({
        classId: tc.classId,
        className: tc.class.name,
      })),
      targetGenerations: bp.targetGenerations.map((tg: any) => ({
        generationId: tg.generationId,
        generationName: tg.generation.name,
      })),
    },
    selectedDays: input.selectedDays,
    monthlyWeeks:
      Array.isArray(input.monthlyWeeks) && input.monthlyWeeks.length > 0
        ? Array.from(
            new Set(
              input.monthlyWeeks.filter(
                (w): w is MonthlyWeekOrdinal =>
                  w === 1 || w === 2 || w === 3 || w === 4 || w === 'LAST'
              )
            )
          )
        : undefined,
    startTime: input.startTime,
    endTime: input.endTime,
    startDate: input.startDate,
    endDate: input.endDate,
    startMaterialStep: input.startMaterialStep ?? 0,
    startTeacherStep: input.startTeacherStep ?? 0,
    shuffleTeachers: input.shuffleTeachers ?? false,
    shuffleSeed: input.shuffleSeed,
    timeZone: input.timeZone ?? 'Asia/Jakarta',
  };
}

/**
 * Mengambil daftar Program Pengajian Rolling beserta cursor Auto-Resume terakhirnya.
 */
export async function getRollingPengajianForSchedule() {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { success: false, error: ctx.error, data: [] };
  }

  const orgWhere = buildOrgWhereFilter(ctx.scopedOrgIds);

  try {
    const blueprints = await prisma.rollingPengajian.findMany({
      where: {
        ...(orgWhere ? { organizationId: orgWhere } : {}),
        isActive: true,
      },
      select: BLUEPRINT_SELECT,
      orderBy: { createdAt: 'desc' },
    });

    const bpIds = blueprints.map((b) => b.id);
    const latestMap = new Map<
      string,
      {
        startTime: Date;
        endTime: Date;
        rollingTeacherStepOrder: number | null;
        rollingMaterialStepOrder: number | null;
        teachers: {
          isPrimary: boolean;
          teacher: { fullName: string; nickname?: string | null };
        }[];
      }
    >();

    if (bpIds.length > 0) {
      const latestRows = await prisma.schedule.findMany({
        where: { rollingPengajianId: { in: bpIds } },
        select: {
          rollingPengajianId: true,
          startTime: true,
          endTime: true,
          rollingTeacherStepOrder: true,
          rollingMaterialStepOrder: true,
          teachers: {
            select: {
              isPrimary: true,
              teacher: { select: { fullName: true, nickname: true } },
            },
          },
        },
        orderBy: { startTime: 'desc' },
      });

      for (const row of latestRows) {
        if (row.rollingPengajianId && !latestMap.has(row.rollingPengajianId)) {
          latestMap.set(row.rollingPengajianId, row);
        }
      }
    }

    const enriched = blueprints.map((bp) => {
      const latest = latestMap.get(bp.id);
      const tchLen = bp.teacherRolling.queues.length || 1;
      const matLen = bp.materialRolling?.queues.length || 0;

      const resumeCursor: ProgramResumeCursor = latest
        ? {
            hasPrevious: true,
            suggestedStartDate: addDaysToWibDateStr(
              formatWibDateInput(latest.startTime),
              1
            ),
            suggestedStartTime: formatWibTimeInput(latest.startTime),
            suggestedEndTime: formatWibTimeInput(latest.endTime),
            nextTeacherStep: latest.rollingTeacherStepOrder
              ? latest.rollingTeacherStepOrder % tchLen
              : 0,
            nextMaterialStep:
              matLen > 0 && latest.rollingMaterialStepOrder
                ? latest.rollingMaterialStepOrder % matLen
                : 0,
            lastTeacherStepOrder: latest.rollingTeacherStepOrder,
            lastMaterialStepOrder: latest.rollingMaterialStepOrder,
            lastTeacherName: (() => {
              const target =
                latest.teachers.find((t) => t.isPrimary)?.teacher ||
                latest.teachers[0]?.teacher;
              return target ? getBaseDisplayName(target) : null;
            })(),
            lastSessionDateLabel: formatWibConflictWindow(
              latest.startTime,
              latest.endTime
            ),
          }
        : {
            hasPrevious: false,
            suggestedStartDate: formatWibDateInput(new Date()),
            suggestedStartTime: '19:30',
            suggestedEndTime: '21:00',
            nextTeacherStep: 0,
            nextMaterialStep: 0,
            lastTeacherStepOrder: null,
            lastMaterialStepOrder: null,
            lastTeacherName: null,
            lastSessionDateLabel: null,
          };

      return {
        ...bp,
        resumeCursor,
      };
    });

    return { success: true, data: enriched };
  } catch (error) {
    console.error('[getRollingPengajianForSchedule]', error);
    return { success: false, error: (error as Error).message, data: [] };
  }
}

async function detectBatchConflicts(
  result: GeneratorResult
): Promise<RollingBatchConflictItem[]> {
  if (result.sessions.length === 0) return [];

  const minStart = result.sessions.reduce(
    (min, s) => (s.startTime < min ? s.startTime : min),
    result.sessions[0].startTime
  );
  const maxEnd = result.sessions.reduce(
    (max, s) => (s.endTime > max ? s.endTime : max),
    result.sessions[0].endTime
  );

  const candidates = await prisma.schedule.findMany({
    where: {
      status: { in: [ScheduleStatus.SCHEDULED, ScheduleStatus.ACTIVE] },
      OR: [
        { approvalStatus: null },
        { approvalStatus: { not: ApprovalStatus.REJECTED } },
      ],
      startTime: { lt: maxEnd },
      endTime: { gt: minStart },
    },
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

  if (candidates.length === 0) return [];

  const conflicts: RollingBatchConflictItem[] = [];

  for (const session of result.sessions) {
    const genTeacherIds = new Set(session.teachers.map((t) => t.teacherId));
    const genClassIds = new Set(session.targetClassIds);
    const genVenue = session.venuePlaceName.trim().toLowerCase();

    for (const existing of candidates) {
      if (
        !(
          existing.startTime < session.endTime &&
          existing.endTime > session.startTime
        )
      ) {
        continue;
      }

      const reasons: string[] = [];
      const hasTeacherOverlap = existing.teachers.some(
        (t) => !t.isSubstitute && genTeacherIds.has(t.teacherId)
      );
      if (hasTeacherOverlap) {
        reasons.push('Ustadz bentrok');
      }

      const existingClassIds = new Set<string>([
        ...(existing.classId ? [existing.classId] : []),
        ...existing.targetClasses.map((tc) => tc.classId),
      ]);
      if (Array.from(genClassIds).some((cId) => existingClassIds.has(cId))) {
        reasons.push('Kelas sama');
      }

      if (
        genVenue.length >= 3 &&
        existing.organizationId === session.organizationId &&
        existing.venuePlaceName.trim().toLowerCase() === genVenue
      ) {
        reasons.push('Lokasi sama');
      }

      if (reasons.length > 0) {
        conflicts.push({
          generatedDate: formatWibDateInput(session.startTime),
          existingScheduleId: existing.id,
          existingTitle: existing.title,
          existingTimeLabel: formatWibConflictWindow(
            existing.startTime,
            existing.endTime
          ),
          reasons,
        });
      }
    }
  }

  return conflicts.slice(0, 15);
}

/**
 * Dry-run: menghitung sesi yang akan dibuat + memeriksa bentrok jadwal (non-blokir).
 */
export async function previewRollingScheduleSessions(
  input: PreviewInput
): Promise<{
  success: boolean;
  data?: GeneratorResult;
  conflicts?: RollingBatchConflictItem[];
  error?: string;
}> {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { success: false, error: ctx.error };
  }

  const orgWhere = buildOrgWhereFilter(ctx.scopedOrgIds);

  try {
    const bp = await prisma.rollingPengajian.findFirst({
      where: {
        id: input.rollingPengajianId,
        ...(orgWhere ? { organizationId: orgWhere } : {}),
      },
      select: BLUEPRINT_SELECT,
    });

    if (!bp) {
      return { success: false, error: 'Program pengajian tidak ditemukan atau di luar wilayah Anda.' };
    }

    const generatorInput = mapBlueprintToGeneratorInput(bp, input);
    const result = generateRollingScheduleSessions(generatorInput);
    const conflicts = await detectBatchConflicts(result);

    return { success: true, data: result, conflicts };
  } catch (error) {
    console.error('[previewRollingScheduleSessions]', error);
    return { success: false, error: (error as Error).message };
  }
}

/**
 * Generate sesi dan simpan ke DB dalam satu transaksi Prisma (beserta APPROVED status oleh PJ/Admin).
 */
export async function generateAndSaveRollingSchedule(
  input: PreviewInput & {
    overrideVenuePlaceName?: string;
    overrideVenueType?: string;
  }
): Promise<{
  success: boolean;
  batchId?: string;
  totalCreated?: number;
  error?: string;
}> {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { success: false, error: ctx.error };
  }

  const orgWhere = buildOrgWhereFilter(ctx.scopedOrgIds);

  try {
    const bp = await prisma.rollingPengajian.findFirst({
      where: {
        id: input.rollingPengajianId,
        ...(orgWhere ? { organizationId: orgWhere } : {}),
      },
      select: BLUEPRINT_SELECT,
    });

    if (!bp) {
      return { success: false, error: 'Program pengajian tidak ditemukan.' };
    }

    const generatorInput = mapBlueprintToGeneratorInput(bp, input);
    const result = generateRollingScheduleSessions(generatorInput);
    const { batchId, sessions } = result;

    if (sessions.length === 0) {
      return {
        success: false,
        error:
          'Tidak ada sesi yang dapat dibuat. Periksa rentang tanggal dan hari yang dipilih.',
      };
    }

    await prisma.$transaction(
      async (tx) => {
        for (const session of sessions) {
          const created = await tx.schedule.create({
            data: {
              title: session.title,
              scheduleType: ScheduleType.REGULAR_ROUTINE,
              tierLevel: session.tierLevel as TierLevel,
              organizationId: session.organizationId,
              classId: session.classId,
              targetScope: session.targetScope,
              venuePlaceName:
                input.overrideVenuePlaceName?.trim() || session.venuePlaceName,
              venueType: input.overrideVenueType || session.venueType,
              startTime: session.startTime,
              endTime: session.endTime,
              status: ScheduleStatus.SCHEDULED,
              approvalStatus: ApprovalStatus.APPROVED,
              approvedByPjId: ctx.actorUserId,
              rollingPengajianId: session.rollingPengajianId,
              rollingBatchId: batchId,
              rollingMaterialStepOrder: session.rollingMaterialStepOrder || null,
              rollingTeacherStepOrder: session.rollingTeacherStepOrder,
            },
          });

          if (session.targetClassIds && session.targetClassIds.length > 0) {
            await tx.scheduleClass.createMany({
              data: session.targetClassIds.map((cid) => ({
                scheduleId: created.id,
                classId: cid,
              })),
              skipDuplicates: true,
            });
          }

          if (
            session.targetGenerationIds &&
            session.targetGenerationIds.length > 0
          ) {
            await tx.scheduleGeneration.createMany({
              data: session.targetGenerationIds.map((gid) => ({
                scheduleId: created.id,
                generationId: gid,
              })),
              skipDuplicates: true,
            });
          }

          const teachersData: {
            scheduleId: string;
            teacherId: string;
            isPrimary: boolean;
            isSubstitute: boolean;
          }[] = [];

          if (session.teachers && session.teachers.length > 0) {
            for (const t of session.teachers) {
              teachersData.push({
                scheduleId: created.id,
                teacherId: t.teacherId,
                isPrimary: t.isPrimary,
                isSubstitute: false,
              });
              if (t.substituteTeacherId) {
                teachersData.push({
                  scheduleId: created.id,
                  teacherId: t.substituteTeacherId,
                  isPrimary: false,
                  isSubstitute: true,
                });
              }
            }
          }

          const uniqueTeachersMap = new Map<
            string,
            (typeof teachersData)[0]
          >();
          for (const item of teachersData) {
            if (!uniqueTeachersMap.has(item.teacherId)) {
              uniqueTeachersMap.set(item.teacherId, item);
            }
          }

          if (uniqueTeachersMap.size > 0) {
            await tx.scheduleTeacher.createMany({
              data: Array.from(uniqueTeachersMap.values()),
              skipDuplicates: true,
            });
          }

          if (session.scheduleMaterials.length > 0) {
            await tx.scheduleMaterial.createMany({
              data: session.scheduleMaterials.map((mat) => ({
                scheduleId: created.id,
                materialId: mat.materialId,
                slotIndex: mat.slotIndex,
              })),
              skipDuplicates: true,
            });
          }
        }
      },
      { maxWait: 20000, timeout: 60000 }
    );

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-jadwal');
    revalidatePath('/jadwal/rolling-pengajian');
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');
    return { success: true, batchId, totalCreated: sessions.length };
  } catch (error) {
    console.error('[generateAndSaveRollingSchedule]', error);
    return { success: false, error: (error as Error).message };
  }
}

export interface RollingBatchItem {
  batchId: string;
  blueprintName: string;
  rollingPengajianId: string | null;
  organizationName: string | null;
  totalSessions: number;
  protectedSessionsCount: number;
  deletableSessionsCount: number;
  firstSession: Date;
  lastSession: Date;
  createdAt: Date;
}

/**
 * Mengambil daftar batch yang sudah dibuat beserta jumlah sesi ber-presensi (dilindungi) vs sesi aman dihapus.
 */
export async function getRollingJadwalBatches(_userCtx?: {
  userId: string;
  organizationId?: string | null;
  roleCodes: UserRole[];
}) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { success: false, error: ctx.error, data: [] as RollingBatchItem[] };
  }

  const orgWhere = buildOrgWhereFilter(ctx.scopedOrgIds);

  try {
    const schedules = await prisma.schedule.findMany({
      where: {
        ...(orgWhere ? { organizationId: orgWhere } : {}),
        rollingBatchId: { not: null },
      },
      select: {
        id: true,
        rollingBatchId: true,
        rollingPengajianId: true,
        status: true,
        startTime: true,
        createdAt: true,
        organization: { select: { name: true } },
        attendanceSessions: {
          select: {
            _count: { select: { records: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const blueprintIds = [
      ...new Set(
        schedules.map((s) => s.rollingPengajianId).filter(Boolean) as string[]
      ),
    ];
    const blueprintNames =
      blueprintIds.length > 0
        ? await prisma.rollingPengajian.findMany({
            where: { id: { in: blueprintIds } },
            select: { id: true, name: true },
          })
        : [];
    const blueprintNameMap = new Map(blueprintNames.map((b) => [b.id, b.name]));

    const batches = new Map<string, RollingBatchItem>();

    for (const s of schedules) {
      const bId = s.rollingBatchId!;
      const hasAttendance = s.attendanceSessions.some(
        (as) => as._count.records > 0
      );
      const isProtected =
        hasAttendance ||
        s.status === ScheduleStatus.ACTIVE ||
        s.status === ScheduleStatus.COMPLETED;

      if (!batches.has(bId)) {
        batches.set(bId, {
          batchId: bId,
          blueprintName:
            blueprintNameMap.get(s.rollingPengajianId ?? '') ??
            'Program / Blueprint Terhapus',
          rollingPengajianId: s.rollingPengajianId,
          organizationName: s.organization?.name ?? null,
          totalSessions: 0,
          protectedSessionsCount: 0,
          deletableSessionsCount: 0,
          firstSession: s.startTime,
          lastSession: s.startTime,
          createdAt: s.createdAt,
        });
      }

      const b = batches.get(bId)!;
      b.totalSessions++;
      if (isProtected) {
        b.protectedSessionsCount++;
      } else {
        b.deletableSessionsCount++;
      }
      if (s.startTime < b.firstSession) b.firstSession = s.startTime;
      if (s.startTime > b.lastSession) b.lastSession = s.startTime;
    }

    return { success: true, data: Array.from(batches.values()) };
  } catch (error) {
    console.error('[getRollingJadwalBatches]', error);
    return {
      success: false,
      error: (error as Error).message,
      data: [] as RollingBatchItem[],
    };
  }
}

/**
 * Menghapus sesi Schedule dalam satu batch secara aman:
 * - Memblokir dan memberi opsi jika ada sesi dengan riwayat presensi / status ACTIVE/COMPLETED.
 * - Mode `FUTURE_ONLY` hanya menghapus sesi SCHEDULED tanpa presensi sehingga data absensi utuh.
 */
export async function deleteRollingJadwalBatch(
  batchId: string,
  mode: 'SAFE_ALL' | 'FUTURE_ONLY' = 'SAFE_ALL'
): Promise<{
  success: boolean;
  code?: 'HAS_PROTECTED_SESSIONS';
  protectedCount?: number;
  deletableCount?: number;
  deletedCount?: number;
  error?: string;
}> {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { success: false, error: ctx.error };
  }

  const orgWhere = buildOrgWhereFilter(ctx.scopedOrgIds);

  try {
    const batchSchedules = await prisma.schedule.findMany({
      where: {
        rollingBatchId: batchId,
        ...(orgWhere ? { organizationId: orgWhere } : {}),
      },
      select: {
        id: true,
        organizationId: true,
        status: true,
        attendanceSessions: {
          select: {
            _count: { select: { records: true } },
          },
        },
      },
    });

    if (batchSchedules.length === 0) {
      return {
        success: false,
        error: 'Batch jadwal tidak ditemukan atau berada di luar cakupan wilayah Anda.',
      };
    }

    if (
      batchSchedules.some(
        (s) => !isOrgAllowed(s.organizationId, ctx.scopedOrgIds)
      )
    ) {
      return {
        success: false,
        error: 'Anda tidak memiliki hak akses untuk menghapus sesi dalam batch ini.',
      };
    }

    const protectedIds: string[] = [];
    const deletableIds: string[] = [];

    for (const s of batchSchedules) {
      const hasAttendance = s.attendanceSessions.some(
        (as) => as._count.records > 0
      );
      const isProtected =
        hasAttendance ||
        s.status === ScheduleStatus.ACTIVE ||
        s.status === ScheduleStatus.COMPLETED;

      if (isProtected) {
        protectedIds.push(s.id);
      } else {
        deletableIds.push(s.id);
      }
    }

    if (mode === 'SAFE_ALL' && protectedIds.length > 0) {
      return {
        success: false,
        code: 'HAS_PROTECTED_SESSIONS',
        protectedCount: protectedIds.length,
        deletableCount: deletableIds.length,
        error:
          deletableIds.length > 0
            ? `${protectedIds.length} sesi dalam batch ini sudah memiliki riwayat presensi/berjalan. Hanya ${deletableIds.length} sesi terjadwal lainnya yang dapat dihapus aman.`
            : 'Seluruh sesi dalam batch ini sudah berjalan atau memiliki catatan presensi sehingga dilindungi dari penghapusan permanen.',
      };
    }

    if (deletableIds.length === 0) {
      return {
        success: false,
        error:
          'Tidak ada sesi terjadwal tanpa presensi yang dapat dihapus pada batch ini.',
      };
    }

    const deleted = await prisma.schedule.deleteMany({
      where: {
        id: { in: deletableIds },
        rollingBatchId: batchId,
      },
    });

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-jadwal');
    revalidatePath('/jadwal/rolling-pengajian');
    revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
    revalidatePath('/dashboard');

    return {
      success: true,
      deletedCount: deleted.count,
      protectedCount: protectedIds.length,
    };
  } catch (error) {
    console.error('[deleteRollingJadwalBatch]', error);
    return { success: false, error: (error as Error).message };
  }
}
