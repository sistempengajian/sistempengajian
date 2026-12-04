'use server';

import { z } from 'zod';
import { revalidatePath, revalidateTag } from 'next/cache';
import prisma from '@/lib/prisma';
import { getEffectiveAuthUser } from '@/lib/auth';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { CACHE_TAGS, invalidateUserProfileCache } from '@/lib/cache';
import {
  revalidateJadwalAttendanceCaches,
  revalidateJadwalScheduleCaches,
} from '@/lib/jadwal-cache-revalidation';
import { formatZodError } from '@/lib/security-utils';
import {
  generateSessionSecret,
  generateQrPayload,
  verifyQrPayload,
  TOTP_STEP_SECONDS,
} from '@/lib/totp';
import {
  AttendanceStatus,
  AttendanceMethod,
  AbsenceReasonType,
  AbsenceConfirmationStatus,
  ChecklistProgressStatus,
  UserRole,
} from '@prisma/client';
import { calculateLevelInfo } from '@/app/(protected)/gamifikasi/types';
import crypto from 'crypto';
import { uploadTaskImage } from '@/lib/storage/mediaUploader';
import { formatWibTime, getWibTodayRange } from '@/lib/utils';
import { recordUiTelemetryServer } from '@/lib/telemetry';
import { getBaseDisplayName } from '@/lib/student-name';
import {
  applyBulkGenerationFilter,
  computeNetPointsDelta,
  isChecklistTierRestrictedForActor,
  ModuleProgressStatus,
  resolveChecklistProgressPayload,
} from '@/lib/modul-grading-helpers';

const sessionIdSchema = z.string().uuid('ID sesi presensi tidak valid.');
const scheduleIdSchema = z.string().uuid('ID jadwal tidak valid.');
const studentIdSchema = z.string().uuid('ID santri tidak valid.');
const confirmationIdSchema = z.string().uuid('ID surat izin tidak valid.');

const targetCapaianInputSchema = z.object({
  checklistItemId: z.string().uuid('ID capaian tidak valid.'),
  score: z.number().min(0).max(100).nullable().optional(),
  isCompleted: z.boolean(),
  status: z.enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED']).optional(),
  teacherFeedback: z.string().max(1000).optional(),
  pointsWeight: z.number().min(0).max(500).optional(),
});

const saveComprehensiveEvaluationSchema = z.object({
  scheduleId: z.string().uuid('ID jadwal tidak valid.'),
  studentId: z.string().uuid('ID santri tidak valid.'),
  adabScore: z.number().min(0).max(100),
  keaktifanScore: z.number().min(0).max(100),
  teacherPrivateNote: z.string().max(2000).optional().nullable(),
  targetCapaianUpdates: z.array(targetCapaianInputSchema).optional(),
});

const saveBulkComprehensiveEvaluationSchema = z.object({
  scheduleId: z.string().uuid('ID jadwal tidak valid.'),
  studentIds: z.array(z.string().uuid('ID santri tidak valid.')).min(1, 'Pilih minimal satu santri.'),
  adabScore: z.number().min(0).max(100),
  keaktifanScore: z.number().min(0).max(100),
  teacherPrivateNote: z.string().max(2000).optional().nullable(),
  targetCapaianUpdates: z.array(targetCapaianInputSchema).optional(),
  applyToAllGenerations: z.boolean().optional(),
});

const moduleStudentEvaluationPatchSchema = z.object({
  adabScore: z.number().min(50).max(100),
  keaktifanScore: z.number().min(50).max(100),
  teacherPrivateNote: z.string().max(2000).optional().nullable(),
});

const saveModuleSingleEvaluationSchema = z
  .object({
    scheduleId: z.string().uuid('ID jadwal tidak valid.'),
    studentId: z.string().uuid('ID santri tidak valid.'),
    targetCapaianUpdate: targetCapaianInputSchema.optional(),
    studentEvaluationUpdate: moduleStudentEvaluationPatchSchema.optional(),
  })
  .refine((val) => Boolean(val.targetCapaianUpdate || val.studentEvaluationUpdate), {
    message: 'Pilih minimal satu penilaian capaian atau evaluasi adab sesi untuk disimpan.',
  });

const saveModuleBulkEvaluationSchema = z
  .object({
    scheduleId: z.string().uuid('ID jadwal tidak valid.'),
    studentIds: z.array(z.string().uuid('ID santri tidak valid.')).min(1, 'Pilih minimal satu santri.'),
    targetCapaianUpdate: targetCapaianInputSchema.optional(),
    studentEvaluationUpdate: moduleStudentEvaluationPatchSchema.optional(),
    applyToAllGenerations: z.boolean().optional(),
  })
  .refine((val) => Boolean(val.targetCapaianUpdate || val.studentEvaluationUpdate), {
    message: 'Pilih minimal satu penilaian capaian atau evaluasi adab sesi untuk disimpan.',
  });

const recordManualAttendanceSchema = z.object({
  sessionId: z.string().uuid('ID sesi presensi tidak valid.'),
  studentId: z.string().uuid('ID santri tidak valid.'),
  status: z.nativeEnum(AttendanceStatus),
  notes: z.string().max(500).optional().nullable(),
});

const markAllPresentSchema = z.object({
  sessionId: z.string().uuid('ID sesi presensi tidak valid.'),
  studentIds: z.array(z.string().uuid('ID santri tidak valid.')),
});

const parentAbsenceRequestSchema = z.object({
  studentId: z.string().uuid('ID santri tidak valid.'),
  scheduleId: z.string().uuid('ID jadwal tidak valid.'),
  status: z.enum(['IZIN', 'SAKIT']),
  notes: z.string().max(1000).optional().nullable(),
  attachmentData: z.string().optional().nullable(),
  removeAttachment: z.boolean().optional(),
});

const verifyAbsenceConfirmationSchema = z.object({
  confirmationId: z.string().uuid('ID surat izin tidak valid.'),
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNotes: z.string().max(500).optional().nullable(),
});

const updateTeachingSummaryNotesSchema = z.object({
  scheduleId: z.string().uuid('ID jadwal tidak valid.'),
  teachingSummaryNotes: z.string().max(2000),
});

/**
 * Memeriksa apakah seorang santri terdaftar / berhak mengikuti jadwal pengajian tertentu
 */
export async function checkStudentScheduleEligibility(
  studentId: string,
  scheduleId: string,
  sessionId?: string
): Promise<{ isEligible: boolean; studentName?: string; reason?: string }> {
  // 1. Cek cepat: Jika sessionId diberikan, periksa apakah santri sudah ada di daftar record sesi
  // 1. Ambil data santri
  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      fullName: true,
      nickname: true,
      status: true,
      organizationId: true,
      generationId: true,
      roles: { select: { role: true } },
    },
  });

  if (!student) {
    return { isEligible: false, reason: 'Santri tidak ditemukan dalam sistem.' };
  }

  const studentDisplayName = getBaseDisplayName(student);

  if (student.status !== 'ACTIVE') {
    return {
      isEligible: false,
      studentName: studentDisplayName,
      reason: 'Akun santri sedang dinonaktifkan atau ditangguhkan.',
    };
  }

  if (!student.roles.some((r) => r.role === 'SANTRI')) {
    return { isEligible: false, studentName: studentDisplayName, reason: 'Pengguna bukan berstatus santri.' };
  }

  // 2. Jika sudah ada attendanceRecord di sesi ini dan santri aktif, langsung lolos
  if (sessionId) {
    const existingRecord = await prisma.attendanceRecord.findUnique({
      where: {
        sessionId_studentId: {
          sessionId,
          studentId,
        },
      },
      select: { id: true, student: { select: { fullName: true, nickname: true } } },
    });
    if (existingRecord) {
      return { isEligible: true, studentName: getBaseDisplayName(existingRecord.student) };
    }
  }

  // 3. Ambil data jadwal beserta target kelas, generasi, dan wilayah
  const schedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    include: {
      class: {
        select: {
          id: true,
          organizationId: true,
          generationId: true,
        },
      },
      targetClasses: {
        include: {
          class: {
            select: {
              id: true,
              organizationId: true,
              generationId: true,
            },
          },
        },
      },
      targetGenerations: {
        select: { generationId: true },
      },
      organization: {
        select: { id: true, parentId: true },
      },
    },
  });

  if (!schedule) {
    return { isEligible: false, reason: 'Jadwal pengajian tidak ditemukan.' };
  }

  // 4. Periksa kecocokan kelas target
  const targetClassesList: Array<{ organizationId: string; generationId: string }> = [];
  if (schedule.class) {
    targetClassesList.push({
      organizationId: schedule.class.organizationId,
      generationId: schedule.class.generationId,
    });
  }
  if (schedule.targetClasses && schedule.targetClasses.length > 0) {
    for (const tc of schedule.targetClasses) {
      if (tc.class) {
        targetClassesList.push({
          organizationId: tc.class.organizationId,
          generationId: tc.class.generationId,
        });
      }
    }
  }

  if (targetClassesList.length > 0) {
    const matchesClass = targetClassesList.some(
      (c) => c.organizationId === student.organizationId && c.generationId === student.generationId
    );
    if (!matchesClass) {
      return {
        isEligible: false,
        studentName: studentDisplayName,
        reason: `Santri tidak terdaftar di kelas yang dijadwalkan pada sesi ini (${schedule.title}).`,
      };
    }
    return { isEligible: true, studentName: studentDisplayName };
  }

  // 5. Periksa kecocokan teritorial (Jadwal tingkat Kelompok, Desa, atau Daerah tanpa kelas khusus)
  if (schedule.targetGenerations && schedule.targetGenerations.length > 0) {
    const matchesGen = schedule.targetGenerations.some(
      (g) => g.generationId === student.generationId
    );
    if (!matchesGen) {
      return {
        isEligible: false,
        studentName: studentDisplayName,
        reason: `Jenjang generasi santri tidak sesuai dengan target jadwal ini (${schedule.title}).`,
      };
    }
  }

  // Cek cakupan organisasi
  const validOrgIds: string[] = [schedule.organizationId];
  if (schedule.tierLevel === 'DESA') {
    const subOrgs = await prisma.organization.findMany({
      where: { parentId: schedule.organizationId },
      select: { id: true },
    });
    validOrgIds.push(...subOrgs.map((o) => o.id));
  } else if (schedule.tierLevel === 'DAERAH') {
    const desaOrgs = await prisma.organization.findMany({
      where: { parentId: schedule.organizationId },
      select: { id: true },
    });
    const desaIds = desaOrgs.map((o) => o.id);
    validOrgIds.push(...desaIds);
    if (desaIds.length > 0) {
      const kelompokOrgs = await prisma.organization.findMany({
        where: { parentId: { in: desaIds } },
        select: { id: true },
      });
      validOrgIds.push(...kelompokOrgs.map((o) => o.id));
    }
  }

  const matchesOrg = Boolean(student.organizationId && validOrgIds.includes(student.organizationId));
  if (!matchesOrg) {
    return {
      isEligible: false,
      studentName: studentDisplayName,
      reason: `Kelompok santri berada di luar cakupan wilayah jadwal ini (${schedule.title}).`,
    };
  }

  return { isEligible: true, studentName: studentDisplayName };
}

/**
 * Memeriksa hak otorisasi pengajar pada jadwal tertentu
 * Mendukung: Pengajar Utama, Pengajar Pendamping, Pengajar Badal, Wali Kelas, dan Pengurus/Admin
 */
export async function checkTeacherScheduleAuthorization(
  userId: string,
  scheduleId: string
): Promise<{ isAuthorized: boolean; roleDescription?: string }> {
  const [user, schedule] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        status: true,
        organizationId: true,
        roles: { select: { role: true } },
      },
    }),
    prisma.schedule.findUnique({
      where: { id: scheduleId },
      include: {
        teachers: { where: { teacherId: userId } },
        class: { select: { homeroomTeacherId: true } },
        targetClasses: { include: { class: { select: { homeroomTeacherId: true } } } },
      },
    }),
  ]);

  if (!user || user.status !== 'ACTIVE' || !schedule) return { isAuthorized: false };

  const roleCodes = user.roles.map((r) => r.role as UserRole);
  const isManager = roleCodes.some((rc) =>
    ['PJ_KELOMPOK', 'PJ_DESA', 'PJ_DAERAH', 'ADMIN_MASTER'].includes(rc)
  );

  if (isManager) {
    const scopedOrgIds = await getScopedOrganizationIds(roleCodes, user.organizationId);
    if (scopedOrgIds === null || scopedOrgIds.includes(schedule.organizationId)) {
      return {
        isAuthorized: true,
        roleDescription: roleCodes.includes('ADMIN_MASTER')
          ? 'Admin Master'
          : 'Pengurus Wilayah',
      };
    }
  }

  // Periksa apakah terdaftar di schedule_teachers (Utama, Pendamping, atau Badal)
  const scheduleTeacher = schedule.teachers[0];
  if (scheduleTeacher) {
    const desc = scheduleTeacher.isSubstitute
      ? 'Pengajar Badal'
      : scheduleTeacher.isPrimary
      ? 'Pengajar Utama'
      : 'Pengajar Pendamping';
    return { isAuthorized: true, roleDescription: desc };
  }

  // Periksa apakah merupakan Wali Kelas dari kelas yang dijadwalkan
  const isHomeroom =
    schedule.class?.homeroomTeacherId === userId ||
    schedule.targetClasses.some((tc) => tc.class?.homeroomTeacherId === userId);

  if (isHomeroom) {
    return { isAuthorized: true, roleDescription: 'Wali Kelas' };
  }

  return { isAuthorized: false };
}

/**
 * Menentukan status hadir tepat waktu (HADIR) atau terlambat (TERLAMBAT) berdasar startTime + cutoffMinutes.
 */
function computeArrivalStatus(
  scheduleStartTime: Date,
  cutoffMinutes: number | null | undefined,
  now: Date
): AttendanceStatus {
  const safeCutoff = Math.max(0, cutoffMinutes ?? 15);
  const deadlineMs = scheduleStartTime.getTime() + safeCutoff * 60_000;
  return now.getTime() > deadlineMs ? AttendanceStatus.TERLAMBAT : AttendanceStatus.HADIR;
}

/**
 * Memberikan poin gamifikasi dan pembaruan streak harian (berbasis batas hari WIB) maksimal 1x per sesi scan.
 */
async function awardScanGamificationOnce(params: {
  studentId: string;
  attendanceId: string;
  sessionId: string;
  status: AttendanceStatus;
  now: Date;
}): Promise<number> {
  const { studentId, attendanceId, sessionId, status, now } = params;
  const pointsToAward = status === AttendanceStatus.TERLAMBAT ? 5 : 10;

  try {
    const { startOfToday } = getWibTodayRange(now);
    const earlierAttendanceToday = await prisma.attendanceRecord.findFirst({
      where: {
        studentId,
        status: { in: [AttendanceStatus.HADIR, AttendanceStatus.TERLAMBAT] },
        id: { not: attendanceId },
        sessionId: { not: sessionId },
        createdAt: { gte: startOfToday },
      },
      select: { id: true },
    });

    const currentGamification = await prisma.userGamification.findUnique({
      where: { userId: studentId },
    });

    const currentStreak = currentGamification?.currentStreakDays || 0;
    const newStreak = earlierAttendanceToday ? currentStreak : currentStreak + 1;
    const newHighest = Math.max(currentGamification?.highestStreakDays || 0, newStreak);

    await prisma.userGamification.upsert({
      where: { userId: studentId },
      update: {
        totalPoints: { increment: pointsToAward },
        currentStreakDays: newStreak,
        highestStreakDays: newHighest,
        updatedAt: now,
      },
      create: {
        userId: studentId,
        totalPoints: pointsToAward,
        currentStreakDays: 1,
        highestStreakDays: 1,
        level: 1,
      },
    });
    return pointsToAward;
  } catch (error) {
    console.error('Gamification update warning:', error);
    return 0;
  }
}

/**
 * Mengisi status awal ALPA di database untuk seluruh santri target jadwal yang belum memiliki catatan presensi
 * Memastikan data di server sinkron dengan tampilan default Alpa sejak sesi dibuka maupun saat ditutup.
 */
export async function populateDefaultAbsenceForSession(sessionId: string) {
  const parsedSessionId = sessionIdSchema.safeParse(sessionId);
  if (!parsedSessionId.success) {
    return { success: false, message: 'ID sesi presensi tidak valid.' };
  }

  const session = await prisma.attendanceSession.findUnique({
    where: { id: parsedSessionId.data },
    include: {
      schedule: {
        include: {
          class: true,
          targetClasses: { include: { class: true } },
          targetGenerations: true,
        },
      },
      records: { select: { studentId: true } },
    },
  });

  if (!session || !session.schedule) return { count: 0 };

  const schedule = session.schedule;

  // Kumpulkan daftar kelas target jadwal (baik kelas utama maupun multi-kelas gabungan)
  const targetClassesMap = new Map<
    string,
    { id: string; name: string; organizationId: string; generationId: string }
  >();

  if (schedule.class) {
    targetClassesMap.set(schedule.class.id, {
      id: schedule.class.id,
      name: schedule.class.name,
      organizationId: schedule.class.organizationId,
      generationId: schedule.class.generationId,
    });
  }

  if (schedule.targetClasses && schedule.targetClasses.length > 0) {
    for (const tc of schedule.targetClasses) {
      if (tc.class) {
        targetClassesMap.set(tc.class.id, {
          id: tc.class.id,
          name: tc.class.name,
          organizationId: tc.class.organizationId,
          generationId: tc.class.generationId,
        });
      }
    }
  }

  const targetClassesList = Array.from(targetClassesMap.values());

  // Filter santri aktif
  const studentWhere: any = {
    status: 'ACTIVE',
    roles: {
      some: { role: 'SANTRI' },
    },
  };

  if (targetClassesList.length > 0) {
    studentWhere.OR = targetClassesList.map((c) => ({
      organizationId: c.organizationId,
      generationId: c.generationId,
    }));
  } else {
    const orgIds: string[] = [schedule.organizationId];
    if (schedule.tierLevel === 'DESA') {
      const subOrgs = await prisma.organization.findMany({
        where: { parentId: schedule.organizationId },
        select: { id: true },
      });
      orgIds.push(...subOrgs.map((o) => o.id));
    } else if (schedule.tierLevel === 'DAERAH') {
      const desaOrgs = await prisma.organization.findMany({
        where: { parentId: schedule.organizationId },
        select: { id: true },
      });
      const desaIds = desaOrgs.map((o) => o.id);
      orgIds.push(...desaIds);
      if (desaIds.length > 0) {
        const kelompokOrgs = await prisma.organization.findMany({
          where: { parentId: { in: desaIds } },
          select: { id: true },
        });
        orgIds.push(...kelompokOrgs.map((o) => o.id));
      }
    }

    studentWhere.organizationId = { in: orgIds };

    if (schedule.targetGenerations && schedule.targetGenerations.length > 0) {
      studentWhere.generationId = {
        in: schedule.targetGenerations.map((g) => g.generationId),
      };
    }
  }

  const targetStudents = await prisma.user.findMany({
    where: studentWhere,
    select: { id: true },
  });

  const existingStudentIds = new Set(session.records.map((r) => r.studentId));
  const missingStudentIds = targetStudents
    .map((s) => s.id)
    .filter((sId) => !existingStudentIds.has(sId));

  if (missingStudentIds.length > 0) {
    await prisma.attendanceRecord.createMany({
      data: missingStudentIds.map((sId) => ({
        sessionId: session.id,
        studentId: sId,
        method: AttendanceMethod.MANUAL_TEACHER,
        status: AttendanceStatus.ALPA,
        notes: 'Status awal presensi sesi (Belum hadir)',
      })),
      skipDuplicates: true,
    });
  }

  return { count: missingStudentIds.length };
}

/**
 * Mendapatkan atau membuka sesi presensi aktif untuk jadwal tertentu
 * Mengisi status awal ALPA untuk seluruh santri terdaftar (Opsi B)
 */
export async function getOrOpenSession(scheduleId: string, cutoffMinutes?: number) {
  const parsedScheduleId = scheduleIdSchema.safeParse(scheduleId);
  if (!parsedScheduleId.success) {
    throw new Error('ID jadwal tidak valid.');
  }

  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !userProfile || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  const targetSchedule = await prisma.schedule.findUnique({
    where: { id: parsedScheduleId.data },
    select: { id: true, status: true },
  });

  if (!targetSchedule) {
    throw new Error('Jadwal pengajian tidak ditemukan.');
  }
  if (targetSchedule.status === 'CANCELLED') {
    throw new Error('Jadwal yang telah dibatalkan tidak dapat dibuka untuk presensi.');
  }

  // Teacher authorization check (Utama, Pendamping, Badal, Wali Kelas, atau Pengurus/Admin):
  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, parsedScheduleId.data);
  if (!authCheck.isAuthorized) {
    throw new Error('Anda tidak memiliki otorisasi pengajar pada sesi jadwal ini.');
  }

  // Cek apakah sudah ada sesi untuk jadwal ini (utamakan yang aktif, atau buka kembali jika sebelumnya ditutup? Hanya buat baru jika belum ada sesi aktif)
  let session = await prisma.attendanceSession.findFirst({
    where: {
      scheduleId: parsedScheduleId.data,
      isActive: true,
    },
    include: {
      records: {
        include: {
          student: {
            select: {
              id: true,
              fullName: true,
              generation: { select: { name: true } },
            },
          },
        },
      },
    },
  });

  if (!session) {
    const safeCutoff =
      typeof cutoffMinutes === 'number' && Number.isFinite(cutoffMinutes)
        ? Math.max(0, Math.min(180, Math.round(cutoffMinutes)))
        : 15;
    const dynamicQrSecret = generateSessionSecret();
    session = await prisma.attendanceSession.create({
      data: {
        scheduleId: parsedScheduleId.data,
        dynamicQrSecret,
        isActive: true,
        qrRefreshSeconds: TOTP_STEP_SECONDS,
        cutoffMinutes: safeCutoff,
        openedAt: new Date(),
      },
      include: {
        records: {
          include: {
            student: {
              select: {
                id: true,
                fullName: true,
                generation: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    await prisma.schedule.update({
      where: { id: parsedScheduleId.data },
      data: { status: 'ACTIVE' },
    });
  }

  // Inisialisasi awal seluruh santri target jadwal menjadi ALPA di database jika belum memiliki record
  await populateDefaultAbsenceForSession(session.id);

  // Ambil data records terkini yang sudah lengkap terisi
  const updatedRecords = await prisma.attendanceRecord.findMany({
    where: { sessionId: session.id },
    include: {
      student: {
        select: {
          id: true,
          fullName: true,
          generation: { select: { name: true } },
        },
      },
    },
  });

  revalidateJadwalScheduleCaches({ scheduleId: parsedScheduleId.data });
  revalidatePath('/presensi');
  return {
    success: true,
    sessionId: session.id,
    scheduleId: session.scheduleId,
    isActive: session.isActive,
    cutoffMinutes: session.cutoffMinutes,
    qrRefreshSeconds: session.qrRefreshSeconds,
    records: updatedRecords,
  };
}

/**
 * Menghasilkan token TOTP live terkini untuk sesi presensi (dipanggil secara periodik oleh layar ustadz)
 */
export async function getLiveSessionToken(sessionId: string) {
  const parsedSession = sessionIdSchema.safeParse(sessionId);
  if (!parsedSession.success) {
    return { success: false as const, message: 'ID sesi presensi tidak valid.' };
  }

  const { authUser, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !effectiveUserId) {
    return { success: false as const, message: 'Tidak terautentikasi.' };
  }

  const session = await prisma.attendanceSession.findUnique({
    where: { id: parsedSession.data },
    select: {
      id: true,
      scheduleId: true,
      dynamicQrSecret: true,
      qrRefreshSeconds: true,
      isActive: true,
    },
  });

  if (!session || !session.isActive) {
    return {
      success: false as const,
      message: 'Sesi presensi telah ditutup atau tidak ditemukan.',
    };
  }

  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, session.scheduleId);
  if (!authCheck.isAuthorized) {
    return {
      success: false as const,
      message: 'Anda tidak memiliki akses ke token QR sesi ini.',
    };
  }

  const payload = generateQrPayload(session.id, session.dynamicQrSecret, session.qrRefreshSeconds);

  return {
    success: true as const,
    sessionId: session.id,
    ...payload,
  };
}

/**
 * Menutup sesi presensi aktif
 * Memastikan seluruh santri yang belum tercatat presensinya otomatis terisi ALPA di database
 */
export async function closeAttendanceSession(sessionId: string) {
  const parsedSessionId = sessionIdSchema.safeParse(sessionId);
  if (!parsedSessionId.success) {
    throw new Error('ID sesi presensi tidak valid.');
  }

  const { authUser, dbUser: userProfile } = await getEffectiveAuthUser();

  if (!authUser || !userProfile) {
    throw new Error('Tidak terautentikasi');
  }

  const roleCodes = userProfile.roles.map((r: any) => r.role);
  const isPjOrAdmin = roleCodes.some((rc: string) =>
    ['PJ_KELOMPOK', 'PJ_DESA', 'PJ_DAERAH', 'ADMIN_MASTER'].includes(rc)
  );

  const existingSession = await prisma.attendanceSession.findUnique({
    where: { id: parsedSessionId.data },
    select: { scheduleId: true },
  });

  if (!existingSession) {
    throw new Error('Sesi presensi tidak ditemukan');
  }

  const authCheck = await checkTeacherScheduleAuthorization(userProfile.id, existingSession.scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error('Anda tidak memiliki otorisasi pengajar untuk menutup sesi ini.');
  }

  // Pastikan santri yang belum tercatat otomatis tersimpan sebagai ALPA di database
  await populateDefaultAbsenceForSession(sessionId);

  const session = await prisma.attendanceSession.update({
    where: { id: sessionId },
    data: {
      isActive: false,
      closedAt: new Date(),
    },
  });

  // Tandai jadwal sebagai COMPLETED
  await prisma.schedule.update({
    where: { id: session.scheduleId },
    data: { status: 'COMPLETED' },
  });

  revalidateJadwalScheduleCaches({ scheduleId: session.scheduleId });
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/kelas');
  revalidatePath('/analisis');
  return { success: true, message: 'Sesi presensi berhasil ditutup.' };
}

/**
 * Membuka kembali sesi presensi yang telah ditutup
 */
export async function reopenAttendanceSession(sessionId: string) {
  const parsedSessionId = sessionIdSchema.safeParse(sessionId);
  if (!parsedSessionId.success) {
    throw new Error('ID sesi presensi tidak valid.');
  }

  const { authUser, dbUser: userProfile } = await getEffectiveAuthUser();

  if (!authUser || !userProfile) {
    throw new Error('Tidak terautentikasi');
  }

  const existingSession = await prisma.attendanceSession.findUnique({
    where: { id: parsedSessionId.data },
    select: { scheduleId: true },
  });

  if (!existingSession) {
    throw new Error('Sesi presensi tidak ditemukan');
  }

  const authCheck = await checkTeacherScheduleAuthorization(userProfile.id, existingSession.scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error('Anda tidak memiliki otorisasi pengajar untuk membuka kembali sesi ini.');
  }

  const session = await prisma.attendanceSession.update({
    where: { id: sessionId },
    data: {
      isActive: true,
      closedAt: null,
    },
  });

  // Tandai jadwal kembali ACTIVE
  await prisma.schedule.update({
    where: { id: session.scheduleId },
    data: { status: 'ACTIVE' },
  });

  revalidateJadwalScheduleCaches({ scheduleId: session.scheduleId });
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/kelas');
  revalidatePath('/analisis');
  revalidatePath(`/jadwal/${session.scheduleId}`);
  return { success: true, message: 'Sesi presensi berhasil dibuka kembali.' };
}

/**
 * Memproses scan QR oleh Santri via pemindai kamera
 */
export async function submitStudentQrScan(rawContent: string, scheduleId: string) {
  const parsedSchedule = scheduleIdSchema.safeParse(scheduleId);
  if (!parsedSchedule.success) {
    return { success: false, message: 'ID jadwal tidak valid.' };
  }
  if (!rawContent || typeof rawContent !== 'string') {
    return { success: false, message: 'Kode QR tidak valid.' };
  }

  const { authUser, dbUser, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !effectiveUserId) {
    return { success: false, message: 'Sesi login Anda telah berakhir. Silakan login kembali.' };
  }

  // Cari sesi aktif untuk schedule ini beserta startTime jadwal
  const session = await prisma.attendanceSession.findFirst({
    where: {
      scheduleId,
      isActive: true,
    },
    include: {
      schedule: { select: { startTime: true } },
    },
  });

  if (!session) {
    void recordUiTelemetryServer(
      { type: 'QR_SCAN_OUTCOME', outcome: 'FAILED', context: 'STUDENT', reasonBucket: 'SESSION_CLOSED', deviceFamily: 'Unknown', route: '/presensi' },
      effectiveUserId
    );
    return { success: false, message: 'Sesi presensi pengajian belum dibuka oleh pengajar.' };
  }

  // Verifikasi keaslian dan masa berlaku token TOTP (15 detik + window toleransi)
  const verification = verifyQrPayload(
    rawContent,
    session.id,
    session.dynamicQrSecret,
    session.qrRefreshSeconds
  );

  if (!verification.isValid) {
    void recordUiTelemetryServer(
      { type: 'QR_SCAN_OUTCOME', outcome: 'FAILED', context: 'STUDENT', reasonBucket: 'INVALID_OR_EXPIRED_QR', deviceFamily: 'Unknown', route: '/presensi' },
      effectiveUserId
    );
    return { success: false, message: verification.message };
  }

  // Verifikasi kelayakan santri: Pastikan santri terdaftar di jadwal/kelas ini!
  const eligibility = await checkStudentScheduleEligibility(effectiveUserId, scheduleId, session.id);
  if (!eligibility.isEligible) {
    void recordUiTelemetryServer(
      { type: 'QR_SCAN_OUTCOME', outcome: 'FAILED', context: 'STUDENT', reasonBucket: 'NOT_ELIGIBLE', deviceFamily: 'Unknown', route: '/presensi' },
      effectiveUserId
    );
    return {
      success: false,
      message:
        eligibility.reason ||
        'Anda tidak terdaftar sebagai santri pada sesi jadwal pengajian ini.',
    };
  }

  // Idempotensi & anti-eksploitasi poin: cek apakah santri sudah pernah hadir / terlambat di sesi ini
  const prevRecord = await prisma.attendanceRecord.findUnique({
    where: {
      sessionId_studentId: {
        sessionId: session.id,
        studentId: effectiveUserId,
      },
    },
    select: { id: true, status: true, checkInTime: true },
  });

  if (
    prevRecord &&
    (prevRecord.status === AttendanceStatus.HADIR ||
      prevRecord.status === AttendanceStatus.TERLAMBAT)
  ) {
    return {
      success: true,
      alreadyCheckedIn: true,
      status: prevRecord.status,
      checkInTime: formatWibTime(prevRecord.checkInTime),
      pointsEarned: 0,
      message: `Kehadiran Anda pada sesi ini sudah tercatat (${
        prevRecord.status === AttendanceStatus.TERLAMBAT ? 'Terlambat' : 'Hadir'
      }) pukul ${formatWibTime(prevRecord.checkInTime)} WIB.`,
    };
  }

  // Hitung status tepat waktu (HADIR) vs TERLAMBAT berdasarkan cutoffMinutes
  const now = new Date();
  const arrivalStatus = computeArrivalStatus(
    session.schedule.startTime,
    session.cutoffMinutes,
    now
  );
  const noteText =
    arrivalStatus === AttendanceStatus.TERLAMBAT
      ? 'Presensi mandiri via scan Dynamic QR TOTP (Melewati batas toleransi)'
      : 'Presensi mandiri via scan Dynamic QR TOTP';

  const attendance = await prisma.attendanceRecord.upsert({
    where: {
      sessionId_studentId: {
        sessionId: session.id,
        studentId: effectiveUserId,
      },
    },
    update: {
      method: AttendanceMethod.QR_SCAN_STUDENT,
      status: arrivalStatus,
      checkInTime: now,
      notes: noteText,
    },
    create: {
      sessionId: session.id,
      studentId: effectiveUserId,
      method: AttendanceMethod.QR_SCAN_STUDENT,
      status: arrivalStatus,
      checkInTime: now,
      notes: noteText,
    },
  });

  // Tambah Poin Gamifikasi Santri (+10 Hadir Tepat Waktu / +5 Terlambat) & Update Streak (WIB)
  const pointsEarned = await awardScanGamificationOnce({
    studentId: effectiveUserId,
    attendanceId: attendance.id,
    sessionId: session.id,
    status: arrivalStatus,
    now,
  });

  await invalidateUserProfileCache(effectiveUserId, authUser.id);
  revalidateJadwalAttendanceCaches([effectiveUserId], scheduleId);
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/dashboard');
  revalidatePath('/kelas');
  revalidatePath('/analisis');

  void recordUiTelemetryServer(
    { type: 'QR_SCAN_OUTCOME', outcome: 'SUCCESS', context: 'STUDENT', deviceFamily: 'Unknown', route: '/presensi' },
    effectiveUserId
  );

  return {
    success: true,
    alreadyCheckedIn: false,
    status: arrivalStatus,
    message:
      arrivalStatus === AttendanceStatus.TERLAMBAT
        ? `Presensi Anda tercatat Terlambat (+${pointsEarned} poin).`
        : `Alhamdulillah! Presensi Anda berhasil tercatat tepat waktu (+${pointsEarned} poin).`,
    checkInTime: formatWibTime(now),
    pointsEarned,
  };
}

/**
 * Memproses scan Dynamic QR oleh Orang Tua atas nama Ananda/Santri
 */
export async function submitParentQrScan(rawContent: string, scheduleId: string, studentId: string) {
  const parsedSchedule = scheduleIdSchema.safeParse(scheduleId);
  const parsedStudent = studentIdSchema.safeParse(studentId);
  if (!parsedSchedule.success || !parsedStudent.success) {
    return { success: false, message: 'ID jadwal atau santri tidak valid.' };
  }
  if (!rawContent || typeof rawContent !== 'string') {
    return { success: false, message: 'Kode QR tidak valid.' };
  }

  const { authUser, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !effectiveUserId) {
    return { success: false, message: 'Sesi login Anda telah berakhir. Silakan login kembali.' };
  }

  // 1. Verifikasi relasi: pastikan authUser adalah orang tua dari studentId
  const relation = await prisma.studentParentRelation.findUnique({
    where: {
      studentUserId_parentUserId: {
        studentUserId: studentId,
        parentUserId: effectiveUserId,
      },
    },
  });

  if (!relation) {
    return {
      success: false,
      message: 'Akses ditolak: Anda tidak terdaftar sebagai orang tua dari santri ini.',
    };
  }

  // 2. Ambil data santri untuk pesan notifikasi & validasi status aktif
  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: { fullName: true, nickname: true, status: true },
  });

  if (!student) {
    return { success: false, message: 'Data santri tidak ditemukan.' };
  }

  const studentDisplayName = getBaseDisplayName(student);

  if (student.status !== 'ACTIVE') {
    return {
      success: false,
      message: `Akun santri ${studentDisplayName} sedang dinonaktifkan atau ditangguhkan.`,
    };
  }

  // 3. Cari sesi aktif untuk schedule ini beserta startTime jadwal
  const session = await prisma.attendanceSession.findFirst({
    where: {
      scheduleId,
      isActive: true,
    },
    include: {
      schedule: { select: { startTime: true } },
    },
  });

  if (!session) {
    void recordUiTelemetryServer(
      { type: 'QR_SCAN_OUTCOME', outcome: 'FAILED', context: 'PARENT', reasonBucket: 'SESSION_CLOSED', deviceFamily: 'Unknown', route: '/presensi' },
      effectiveUserId
    );
    return { success: false, message: 'Sesi presensi pengajian belum dibuka oleh pengajar.' };
  }

  // 4. Verifikasi keaslian dan masa berlaku token TOTP
  const verification = verifyQrPayload(
    rawContent,
    session.id,
    session.dynamicQrSecret,
    session.qrRefreshSeconds
  );

  if (!verification.isValid) {
    void recordUiTelemetryServer(
      { type: 'QR_SCAN_OUTCOME', outcome: 'FAILED', context: 'PARENT', reasonBucket: 'INVALID_OR_EXPIRED_QR', deviceFamily: 'Unknown', route: '/presensi' },
      effectiveUserId
    );
    return { success: false, message: verification.message };
  }

  // 5. Verifikasi kelayakan ananda: Pastikan santri terdaftar di jadwal/kelas ini!
  const eligibility = await checkStudentScheduleEligibility(studentId, scheduleId, session.id);
  if (!eligibility.isEligible) {
    void recordUiTelemetryServer(
      { type: 'QR_SCAN_OUTCOME', outcome: 'FAILED', context: 'PARENT', reasonBucket: 'NOT_ELIGIBLE', deviceFamily: 'Unknown', route: '/presensi' },
      effectiveUserId
    );
    return {
      success: false,
      message:
        eligibility.reason ||
        `Ananda ${studentDisplayName} tidak terdaftar sebagai santri pada sesi jadwal pengajian ini.`,
    };
  }

  // 6. Cek idempotensi presensi agar tidak memberi poin ganda
  const prevRecord = await prisma.attendanceRecord.findUnique({
    where: {
      sessionId_studentId: {
        sessionId: session.id,
        studentId,
      },
    },
    select: { id: true, status: true, checkInTime: true },
  });

  if (
    prevRecord &&
    (prevRecord.status === AttendanceStatus.HADIR ||
      prevRecord.status === AttendanceStatus.TERLAMBAT)
  ) {
    return {
      success: true,
      alreadyCheckedIn: true,
      status: prevRecord.status,
      checkInTime: formatWibTime(prevRecord.checkInTime),
      pointsEarned: 0,
      message: `Presensi untuk ${studentDisplayName} pada sesi ini sudah tercatat (${
        prevRecord.status === AttendanceStatus.TERLAMBAT ? 'Terlambat' : 'Hadir'
      }) pukul ${formatWibTime(prevRecord.checkInTime)} WIB.`,
    };
  }

  // 7. Catat kehadiran santri (HADIR atau TERLAMBAT berdasarkan cutoffMinutes)
  const now = new Date();
  const arrivalStatus = computeArrivalStatus(
    session.schedule.startTime,
    session.cutoffMinutes,
    now
  );
  const noteText =
    arrivalStatus === AttendanceStatus.TERLAMBAT
      ? 'Presensi dicatat via scan Dynamic QR oleh orang tua (Terlambat)'
      : 'Presensi dicatat via scan Dynamic QR oleh orang tua';

  const attendance = await prisma.attendanceRecord.upsert({
    where: {
      sessionId_studentId: {
        sessionId: session.id,
        studentId,
      },
    },
    update: {
      method: AttendanceMethod.QR_SCAN_STUDENT,
      status: arrivalStatus,
      checkInTime: now,
      markedByUserId: effectiveUserId,
      notes: noteText,
    },
    create: {
      sessionId: session.id,
      studentId,
      method: AttendanceMethod.QR_SCAN_STUDENT,
      status: arrivalStatus,
      checkInTime: now,
      markedByUserId: effectiveUserId,
      notes: noteText,
    },
  });

  // 8. Tambah Poin Gamifikasi Santri (+10 Tepat Waktu / +5 Terlambat) & Update Streak (WIB)
  const pointsEarned = await awardScanGamificationOnce({
    studentId,
    attendanceId: attendance.id,
    sessionId: session.id,
    status: arrivalStatus,
    now,
  });

  await invalidateUserProfileCache(studentId, effectiveUserId, authUser.id);
  revalidateJadwalAttendanceCaches([studentId], scheduleId);
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/dashboard');
  revalidatePath('/kelas');
  revalidatePath('/analisis');

  void recordUiTelemetryServer(
    { type: 'QR_SCAN_OUTCOME', outcome: 'SUCCESS', context: 'PARENT', deviceFamily: 'Unknown', route: '/presensi' },
    effectiveUserId
  );

  return {
    success: true,
    alreadyCheckedIn: false,
    status: arrivalStatus,
    message:
      arrivalStatus === AttendanceStatus.TERLAMBAT
        ? `Presensi untuk ${studentDisplayName} tercatat Terlambat (+${pointsEarned} poin).`
        : `Alhamdulillah! Presensi untuk ${studentDisplayName} berhasil tercatat tepat waktu (+${pointsEarned} poin).`,
    checkInTime: formatWibTime(now),
    pointsEarned,
  };
}

/**
 * Mencatat absensi secara manual oleh Ustadz / Pengajar (1-Tap button)
 */
export async function recordManualAttendance(
  sessionId: string,
  studentId: string,
  status: AttendanceStatus,
  notes?: string
) {
  const validation = recordManualAttendanceSchema.safeParse({
    sessionId,
    studentId,
    status,
    notes,
  });
  if (!validation.success) {
    throw new Error(formatZodError(validation.error));
  }

  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !userProfile || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    select: { scheduleId: true, isActive: true },
  });

  if (!session) {
    throw new Error('Sesi presensi tidak ditemukan');
  }

  // Verifikasi otorisasi pengajar (Utama, Pendamping, Badal, Wali Kelas, atau Pengurus/Admin terscope)
  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, session.scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error('Anda tidak memiliki otorisasi pengajar untuk mengubah presensi pada sesi ini.');
  }

  // Verifikasi kelayakan santri pada jadwal ini
  const eligibility = await checkStudentScheduleEligibility(studentId, session.scheduleId, sessionId);
  if (!eligibility.isEligible) {
    throw new Error(eligibility.reason || 'Santri tidak terdaftar pada sesi jadwal ini.');
  }

  const now = new Date();
  const isPresentStatus =
    status === AttendanceStatus.HADIR || status === AttendanceStatus.TERLAMBAT;
  const record = await prisma.attendanceRecord.upsert({
    where: {
      sessionId_studentId: {
        sessionId,
        studentId,
      },
    },
    update: {
      method: AttendanceMethod.MANUAL_TEACHER,
      status,
      checkInTime: isPresentStatus ? now : null,
      markedByUserId: effectiveUserId,
      notes: notes || `Diperbarui manual oleh ${authCheck.roleDescription || 'pengajar'} menjadi ${status}`,
    },
    create: {
      sessionId,
      studentId,
      method: AttendanceMethod.MANUAL_TEACHER,
      status,
      checkInTime: isPresentStatus ? now : null,
      markedByUserId: effectiveUserId,
      notes: notes || `Dicatat manual oleh ${authCheck.roleDescription || 'pengajar'}`,
    },
  });

  revalidateJadwalAttendanceCaches([studentId], session.scheduleId);
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/dashboard');
  revalidatePath('/kelas');
  revalidatePath('/analisis');
  return { success: true, record };
}

/**
 * Menandai semua santri yang belum diabsen menjadi HADIR
 */
export async function markAllPresent(sessionId: string, studentIds: string[]) {
  const validation = markAllPresentSchema.safeParse({
    sessionId,
    studentIds,
  });
  if (!validation.success) {
    throw new Error(formatZodError(validation.error));
  }

  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !userProfile || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    select: { scheduleId: true, isActive: true },
  });

  if (!session) {
    throw new Error('Sesi presensi tidak ditemukan');
  }

  // Verifikasi otorisasi pengajar (Utama, Pendamping, Badal, Wali Kelas, atau Pengurus/Admin terscope)
  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, session.scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error('Anda tidak memiliki otorisasi pengajar untuk menandai kehadiran pada sesi ini.');
  }

  // Filter hanya santri yang sah / berhak pada sesi jadwal ini secara paralel
  const eligibilityResults = await Promise.all(
    studentIds.map(async (sId) => ({
      sId,
      el: await checkStudentScheduleEligibility(sId, session.scheduleId, sessionId),
    }))
  );
  const validStudentIds = eligibilityResults
    .filter((item) => item.el.isEligible)
    .map((item) => item.sId);

  const now = new Date();
  if (validStudentIds.length > 0) {
    await prisma.$transaction(
      validStudentIds.map((studentId) =>
        prisma.attendanceRecord.upsert({
          where: {
            sessionId_studentId: {
              sessionId,
              studentId,
            },
          },
          update: {
            method: AttendanceMethod.MANUAL_TEACHER,
            status: AttendanceStatus.HADIR,
            checkInTime: now,
            markedByUserId: effectiveUserId,
            notes: `Diset Hadir massal oleh ${authCheck.roleDescription || 'pengajar'}`,
          },
          create: {
            sessionId,
            studentId,
            method: AttendanceMethod.MANUAL_TEACHER,
            status: AttendanceStatus.HADIR,
            checkInTime: now,
            markedByUserId: effectiveUserId,
            notes: `Diset Hadir massal oleh ${authCheck.roleDescription || 'pengajar'}`,
          },
        })
      )
    );
  }

  revalidateJadwalAttendanceCaches(validStudentIds, session.scheduleId);
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/dashboard');
  revalidatePath('/kelas');
  revalidatePath('/analisis');
  return { success: true, count: validStudentIds.length };
}

/**
 * Memproses scan kartu fisik QR santri (Caberawit) oleh pengajar
 */
export async function recordBatchCardScan(sessionId: string, cardQrContent: string) {
  const parsedSession = sessionIdSchema.safeParse(sessionId);
  if (!parsedSession.success) {
    return { success: false, message: 'ID sesi presensi tidak valid.' };
  }
  if (!cardQrContent || typeof cardQrContent !== 'string') {
    return { success: false, message: 'Kode QR kartu tidak valid.' };
  }

  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !userProfile || !effectiveUserId) {
    return { success: false, message: 'Tidak terautentikasi' };
  }

  if (!sessionId) {
    return { success: false, message: 'ID Sesi presensi wajib disertakan.' };
  }

  // Validasi format ID santri: santri:<uuid> atau raw uuid
  let studentId = (cardQrContent || '').trim();
  if (studentId.startsWith('santri:')) {
    studentId = studentId.replace('santri:', '').trim();
  }

  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_REGEX.test(studentId)) {
    return {
      success: false,
      message: 'Format kode QR bukan kartu identitas santri yang valid.',
    };
  }

  // 1. Ambil data sesi presensi aktif beserta jadwalnya
  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    include: {
      schedule: {
        include: {
          teachers: true,
          class: true,
          targetClasses: { include: { class: true } },
        },
      },
    },
  });

  if (!session) {
    return { success: false, message: 'Sesi presensi tidak ditemukan.' };
  }

  if (!session.isActive) {
    return { success: false, message: 'Sesi presensi pengajian telah ditutup.' };
  }

  // 2. Validasi otorisasi pengajar (Utama, Pendamping, Badal, Wali Kelas, atau Pengurus/Admin terscope)
  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, session.scheduleId);
  if (!authCheck.isAuthorized) {
    return {
      success: false,
      message: 'Anda tidak memiliki hak otorisasi pengajar pada sesi jadwal ini.',
    };
  }

  // 3. Validasi kelayakan santri: Pastikan santri benar-benar terdaftar di jadwal/kelas ini!
  const eligibility = await checkStudentScheduleEligibility(
    studentId,
    session.scheduleId,
    session.id
  );

  if (!eligibility.isEligible) {
    return {
      success: false,
      message:
        eligibility.reason ||
        `Santri ${eligibility.studentName || ''} tidak terdaftar pada sesi jadwal ini (${session.schedule.title}).`,
    };
  }

  // 4. Verifikasi data santri terkini
  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      fullName: true,
      nickname: true,
      status: true,
      generation: { select: { name: true } },
    },
  });

  if (!student) {
    return { success: false, message: 'Data santri tidak ditemukan dalam sistem.' };
  }

  const studentDisplayName = getBaseDisplayName(student);

  if (student.status !== 'ACTIVE') {
    return {
      success: false,
      message: `Santri ${studentDisplayName} berstatus tidak aktif (${student.status}).`,
    };
  }

  // 5. Idempotensi: cegah pemberian poin ganda jika kartu santri dipindai ulang di sesi sama
  const prevRecord = await prisma.attendanceRecord.findUnique({
    where: {
      sessionId_studentId: {
        sessionId: session.id,
        studentId: student.id,
      },
    },
    select: { id: true, status: true, checkInTime: true },
  });

  if (
    prevRecord &&
    (prevRecord.status === AttendanceStatus.HADIR ||
      prevRecord.status === AttendanceStatus.TERLAMBAT)
  ) {
    return {
      success: true,
      alreadyCheckedIn: true,
      status: prevRecord.status,
      pointsEarned: 0,
      message: `${studentDisplayName} sudah tercatat ${
        prevRecord.status === AttendanceStatus.TERLAMBAT ? 'TERLAMBAT' : 'HADIR'
      } sebelumnya (${formatWibTime(prevRecord.checkInTime)} WIB).`,
      studentName: studentDisplayName,
    };
  }

  const now = new Date();
  const arrivalStatus = computeArrivalStatus(
    session.schedule.startTime,
    session.cutoffMinutes,
    now
  );
  const noteText =
    arrivalStatus === AttendanceStatus.TERLAMBAT
      ? `Scan kartu fisik ber-QR oleh ${authCheck.roleDescription || 'pengajar'} (Terlambat)`
      : `Scan cepat kartu fisik ber-QR oleh ${authCheck.roleDescription || 'pengajar'}`;

  const attendance = await prisma.attendanceRecord.upsert({
    where: {
      sessionId_studentId: {
        sessionId: session.id,
        studentId: student.id,
      },
    },
    update: {
      method: AttendanceMethod.CARD_SCAN_TEACHER,
      status: arrivalStatus,
      checkInTime: now,
      markedByUserId: effectiveUserId,
      notes: noteText,
    },
    create: {
      sessionId: session.id,
      studentId: student.id,
      method: AttendanceMethod.CARD_SCAN_TEACHER,
      status: arrivalStatus,
      checkInTime: now,
      markedByUserId: effectiveUserId,
      notes: noteText,
    },
  });

  // 6. Tambah Poin Gamifikasi Santri (+10 Tepat Waktu / +5 Terlambat) & Update Streak (WIB)
  const pointsEarned = await awardScanGamificationOnce({
    studentId: student.id,
    attendanceId: attendance.id,
    sessionId: session.id,
    status: arrivalStatus,
    now,
  });

  await invalidateUserProfileCache(student.id);
  revalidateJadwalAttendanceCaches([student.id], session.scheduleId);
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/dashboard');
  revalidatePath('/kelas');
  revalidatePath('/analisis');
  return {
    success: true,
    alreadyCheckedIn: false,
    status: arrivalStatus,
    pointsEarned,
    message: `${studentDisplayName} (${student.generation?.name || 'Santri'}) tercatat ${
      arrivalStatus === AttendanceStatus.TERLAMBAT ? 'TERLAMBAT (+5 poin)' : 'HADIR (+10 poin)'
    }.`,
    studentName: studentDisplayName,
  };
}

export interface TargetCapaianInput {
  checklistItemId: string;
  score?: number | null;
  isCompleted: boolean;
  status?: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  teacherFeedback?: string;
  pointsWeight?: number;
}

function revalidateEvaluationPaths(scheduleId: string) {
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/dashboard');
  revalidatePath('/kurikulum');
  revalidatePath('/kelas');
  revalidatePath('/analisis');
  revalidatePath(`/jadwal/${scheduleId}`);
  revalidatePath(`/jadwal/${scheduleId}/modul`);
}

async function resolveScheduleEligibleStudentIds(
  studentIds: string[],
  scheduleId: string
): Promise<{ valid: boolean; invalidStudentIds: string[]; studentGenMap: Map<string, string | null> }> {
  const uniqueStudentIds = Array.from(new Set(studentIds));
  const [schedule, latestSession, activeStudents] = await Promise.all([
    prisma.schedule.findUnique({
      where: { id: scheduleId },
      select: {
        id: true,
        tierLevel: true,
        organizationId: true,
        class: { select: { organizationId: true, generationId: true } },
        targetClasses: {
          select: { class: { select: { organizationId: true, generationId: true } } },
        },
        targetGenerations: { select: { generationId: true } },
      },
    }),
    prisma.attendanceSession.findFirst({
      where: { scheduleId },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    }),
    prisma.user.findMany({
      where: {
        id: { in: uniqueStudentIds },
        status: 'ACTIVE',
        roles: { some: { role: 'SANTRI' } },
      },
      select: { id: true, organizationId: true, generationId: true },
    }),
  ]);

  if (!schedule) {
    return { valid: false, invalidStudentIds: uniqueStudentIds, studentGenMap: new Map() };
  }

  const studentMap = new Map(activeStudents.map((s) => [s.id, s]));
  const studentGenMap = new Map(activeStudents.map((s) => [s.id, s.generationId]));

  // Santri yang sudah memiliki AttendanceRecord aktif di sesi ini langsung memenuhi syarat
  const attendedSet = new Set<string>();
  if (latestSession) {
    const records = await prisma.attendanceRecord.findMany({
      where: { sessionId: latestSession.id, studentId: { in: uniqueStudentIds } },
      select: { studentId: true },
    });
    records.forEach((r) => attendedSet.add(r.studentId));
  }

  const targetClassesList: Array<{ organizationId: string; generationId: string }> = [];
  if (schedule.class) targetClassesList.push(schedule.class);
  schedule.targetClasses?.forEach((tc) => {
    if (tc.class) targetClassesList.push(tc.class);
  });

  const targetGenSet = new Set(schedule.targetGenerations?.map((g) => g.generationId) || []);

  const validOrgIds = new Set<string>([schedule.organizationId]);
  if (schedule.tierLevel === 'DESA') {
    const subOrgs = await prisma.organization.findMany({
      where: { parentId: schedule.organizationId },
      select: { id: true },
    });
    subOrgs.forEach((o) => validOrgIds.add(o.id));
  } else if (schedule.tierLevel === 'DAERAH') {
    const desaOrgs = await prisma.organization.findMany({
      where: { parentId: schedule.organizationId },
      select: { id: true },
    });
    const desaIds = desaOrgs.map((o) => o.id);
    desaIds.forEach((id) => validOrgIds.add(id));
    if (desaIds.length > 0) {
      const kelompokOrgs = await prisma.organization.findMany({
        where: { parentId: { in: desaIds } },
        select: { id: true },
      });
      kelompokOrgs.forEach((o) => validOrgIds.add(o.id));
    }
  }

  const invalidStudentIds: string[] = [];
  for (const sId of uniqueStudentIds) {
    const student = studentMap.get(sId);
    if (!student) {
      invalidStudentIds.push(sId);
      continue;
    }
    if (attendedSet.has(sId)) continue;

    if (targetClassesList.length > 0) {
      const matchesClass = targetClassesList.some(
        (c) => c.organizationId === student.organizationId && c.generationId === student.generationId
      );
      if (!matchesClass) {
        invalidStudentIds.push(sId);
      }
      continue;
    }

    if (targetGenSet.size > 0 && (!student.generationId || !targetGenSet.has(student.generationId))) {
      invalidStudentIds.push(sId);
      continue;
    }

    if (!student.organizationId || !validOrgIds.has(student.organizationId)) {
      invalidStudentIds.push(sId);
    }
  }

  return {
    valid: invalidStudentIds.length === 0,
    invalidStudentIds,
    studentGenMap,
  };
}

interface AuthorizedItemMeta {
  id: string;
  materialId: string;
  completionTierLevel: string;
  itemTitle: string;
  pointsWeight: number;
  targetGenerationId: string | null;
}

async function resolveChecklistItemMetaMap(
  itemIds: string[],
  scheduleId: string
): Promise<Map<string, AuthorizedItemMeta>> {
  const itemMetaMap = new Map<string, AuthorizedItemMeta>();
  if (itemIds.length === 0) {
    return itemMetaMap;
  }

  const scheduleCtx = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    select: {
      tierLevel: true,
      organizationId: true,
      organization: { select: { parentId: true } },
    },
  });

  const relevantOrgIds: string[] = [];
  if (scheduleCtx?.organizationId) relevantOrgIds.push(scheduleCtx.organizationId);
  if (scheduleCtx?.organization?.parentId) relevantOrgIds.push(scheduleCtx.organization.parentId);

  const itemsMeta = await prisma.materialChecklistItem.findMany({
    where: { id: { in: itemIds } },
    select: {
      id: true,
      materialId: true,
      organizationId: true,
      tierLevel: true,
      completionTierLevel: true,
      itemTitle: true,
      pointsWeight: true,
      material: {
        select: {
          organizationId: true,
          targetGenerationId: true,
          customizations:
            relevantOrgIds.length > 0
              ? {
                  where: { organizationId: { in: relevantOrgIds } },
                  select: {
                    tierLevel: true,
                    organizationId: true,
                    excludedItemIds: true,
                    itemOverrides: true,
                  },
                }
              : false,
        },
      },
    },
  });

  for (const item of itemsMeta) {
    const isItemInOrgScope =
      !item.organizationId ||
      item.tierLevel === 'DAERAH' ||
      (item.material?.organizationId && item.organizationId === item.material.organizationId) ||
      relevantOrgIds.includes(item.organizationId);
    if (!isItemInOrgScope) continue;

    const custs = Array.isArray(item.material?.customizations) ? item.material.customizations : [];
    const kelompokCust =
      scheduleCtx?.tierLevel === 'KELOMPOK'
        ? custs.find((c) => c.tierLevel === 'KELOMPOK' && c.organizationId === scheduleCtx.organizationId)
        : undefined;
    const desaCust =
      scheduleCtx?.tierLevel === 'KELOMPOK' || scheduleCtx?.tierLevel === 'DESA'
        ? custs.find(
            (c) =>
              c.tierLevel === 'DESA' &&
              (scheduleCtx.tierLevel === 'DESA'
                ? c.organizationId === scheduleCtx.organizationId
                : c.organizationId === scheduleCtx.organization?.parentId)
          )
        : undefined;

    const isExcluded =
      Boolean(kelompokCust?.excludedItemIds?.includes(item.id)) ||
      Boolean(desaCust?.excludedItemIds?.includes(item.id));
    if (isExcluded) continue;

    const desaOverride = (desaCust?.itemOverrides as Record<string, any>)?.[item.id];
    const kelompokOverride = (kelompokCust?.itemOverrides as Record<string, any>)?.[item.id];
    const effectiveWeight =
      typeof kelompokOverride?.pointsWeight === 'number'
        ? kelompokOverride.pointsWeight
        : typeof desaOverride?.pointsWeight === 'number'
        ? desaOverride.pointsWeight
        : item.pointsWeight;
    const effectiveTier =
      kelompokOverride?.completionTierLevel || desaOverride?.completionTierLevel || item.completionTierLevel;

    itemMetaMap.set(item.id, {
      id: item.id,
      materialId: item.materialId,
      completionTierLevel: effectiveTier,
      itemTitle: kelompokOverride?.itemTitle || desaOverride?.itemTitle || item.itemTitle,
      pointsWeight: effectiveWeight ?? 10,
      targetGenerationId: item.material?.targetGenerationId || null,
    });
  }

  return itemMetaMap;
}

async function assertChecklistItemBelongsToScheduleScope(
  itemMeta: AuthorizedItemMeta,
  scheduleId: string
): Promise<void> {
  const schedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    select: {
      startTime: true,
      organizationId: true,
      plannedChecklistItemIds: true,
      scheduleMaterials: { select: { materialId: true } },
    },
  });
  if (!schedule) {
    throw new Error('Jadwal tidak ditemukan.');
  }

  if (
    schedule.plannedChecklistItemIds.includes(itemMeta.id) ||
    schedule.scheduleMaterials.some((sm) => sm.materialId === itemMeta.materialId)
  ) {
    return;
  }

  const sessionWibDate = new Date(
    schedule.startTime.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' })
  );
  const activeMonthlyTarget = await prisma.materialMonthlyTarget.findFirst({
    where: {
      materialId: itemMeta.materialId,
      year: sessionWibDate.getFullYear(),
      month: sessionWibDate.getMonth() + 1,
      isActive: true,
      OR: [
        { organizationId: null },
        { tierLevel: 'DAERAH' },
        ...(schedule.organizationId ? [{ organizationId: schedule.organizationId }] : []),
      ],
    },
    select: { id: true },
  });

  if (!activeMonthlyTarget) {
    throw new Error('Target capaian ini tidak termasuk dalam cakupan materi jadwal pengajian ini.');
  }
}

async function prepareAuthorizedEvaluationUpdates({
  updates,
  scheduleId,
  canCompleteDaerah,
  canCompleteDesa,
  effectiveUserId,
  authUserId,
}: {
  updates?: TargetCapaianInput[];
  scheduleId: string;
  canCompleteDaerah: boolean;
  canCompleteDesa: boolean;
  effectiveUserId: string;
  authUserId: string;
}): Promise<{
  allowedUpdates: TargetCapaianInput[];
  itemMetaMap: Map<string, AuthorizedItemMeta>;
}> {
  const allowedUpdates: TargetCapaianInput[] = [];
  if (!updates || updates.length === 0) {
    return { allowedUpdates, itemMetaMap: new Map<string, AuthorizedItemMeta>() };
  }

  const itemMetaMap = await resolveChecklistItemMetaMap(
    updates.map((u) => u.checklistItemId),
    scheduleId
  );

  const actorTag =
    authUserId !== effectiveUserId ? `${effectiveUserId} (actor ${authUserId})` : effectiveUserId;

  for (const update of updates) {
    const itemMeta = itemMetaMap.get(update.checklistItemId);
    if (!itemMeta) continue;

    // Validasi wajib isi catatan untuk status Dalam Proses (tanpa isian default)
    if (!update.isCompleted && update.status === 'IN_PROGRESS') {
      if (!update.teacherFeedback || update.teacherFeedback.trim() === '') {
        throw new Error(
          `Catatan kemajuan wajib diisi untuk target capaian berstatus Dalam Proses ("${itemMeta.itemTitle}").`
        );
      }
    }

    if (update.isCompleted) {
      if (itemMeta.completionTierLevel === 'DAERAH_ONLY' && !canCompleteDaerah) {
        console.warn(
          `Pencegahan Keamanan: User ${actorTag} tidak memiliki hak mengesahkan capaian Daerah: ${itemMeta.itemTitle}`
        );
        continue;
      }

      if (itemMeta.completionTierLevel === 'DESA_AND_ABOVE' && !canCompleteDesa) {
        console.warn(
          `Pencegahan Keamanan: User ${actorTag} tidak memiliki hak mengesahkan capaian Desa: ${itemMeta.itemTitle}`
        );
        continue;
      }
    }

    allowedUpdates.push(update);
  }

  return { allowedUpdates, itemMetaMap };
}

function resolveChecklistProgressStatus(update: TargetCapaianInput): ChecklistProgressStatus {
  if (update.isCompleted || update.status === 'COMPLETED') {
    return ChecklistProgressStatus.COMPLETED;
  }
  if (update.status === 'IN_PROGRESS' || Boolean(update.teacherFeedback && update.teacherFeedback.trim() !== '')) {
    return ChecklistProgressStatus.IN_PROGRESS;
  }
  return ChecklistProgressStatus.NOT_STARTED;
}

/**
 * Menyimpan evaluasi menyeluruh: Skor Adab, Keaktifan, Catatan, dan Penilaian Target Capaian Materi (Dioptimalkan)
 */
export async function saveComprehensiveEvaluation({
  scheduleId,
  studentId,
  adabScore,
  keaktifanScore,
  teacherPrivateNote,
  targetCapaianUpdates,
}: {
  scheduleId: string;
  studentId: string;
  adabScore: number;
  keaktifanScore: number;
  teacherPrivateNote?: string;
  targetCapaianUpdates?: TargetCapaianInput[];
}) {
  const validation = saveComprehensiveEvaluationSchema.safeParse({
    scheduleId,
    studentId,
    adabScore,
    keaktifanScore,
    teacherPrivateNote,
    targetCapaianUpdates,
  });
  if (!validation.success) {
    throw new Error(formatZodError(validation.error));
  }

  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !userProfile || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error('Anda tidak memiliki otorisasi pengajar untuk menilai sesi jadwal ini.');
  }

  const studentEligibility = await resolveScheduleEligibleStudentIds([studentId], scheduleId);
  if (!studentEligibility.valid) {
    throw new Error('Santri tidak valid atau tidak termasuk cakupan jadwal pengajian ini.');
  }

  const roleCodes = userProfile.roles.map((r) => r.role) || [];
  const canCompleteDaerah = roleCodes.includes('PJ_DAERAH') || roleCodes.includes('ADMIN_MASTER');
  const canCompleteDesa = roleCodes.includes('PJ_DESA') || canCompleteDaerah;

  const { allowedUpdates, itemMetaMap } = await prepareAuthorizedEvaluationUpdates({
    updates: targetCapaianUpdates,
    scheduleId,
    canCompleteDaerah,
    canCompleteDesa,
    effectiveUserId,
    authUserId: authUser.id,
  });

  // Eksekusi seluruh persistensi & kalkulasi selisih poin dalam satu transaksi atomik
  const { evaluation, netPointsDelta } = await prisma.$transaction(
    async (tx) => {
      const now = new Date();
      let pointsDelta = 0;

      // A. Simpan atau perbarui catatan adab & keaktifan (ambil record terbaru)
      const existingEval = await tx.studentEvaluation.findFirst({
        where: { scheduleId, studentId },
        orderBy: { createdAt: 'desc' },
      });

      const cleanNote = teacherPrivateNote?.trim() || null;

      const evalRecord = existingEval
        ? await tx.studentEvaluation.update({
            where: { id: existingEval.id },
            data: {
              adabScore,
              keaktifanScore,
              teacherPrivateNote: cleanNote,
            },
          })
        : await tx.studentEvaluation.create({
            data: {
              scheduleId,
              studentId,
              adabScore,
              keaktifanScore,
              teacherPrivateNote: cleanNote,
            },
          });

      // B. Hitung selisih poin berdasarkan status sebelum vs sesudah transaksi
      if (allowedUpdates.length > 0) {
        const prevCompletedList = await tx.materialChecklistProgress.findMany({
          where: {
            studentId,
            checklistItemId: { in: allowedUpdates.map((u) => u.checklistItemId) },
            isCompleted: true,
          },
          select: { checklistItemId: true },
        });
        const prevCompletedSet = new Set(prevCompletedList.map((p) => p.checklistItemId));

        for (const update of allowedUpdates) {
          const itemWeight = itemMetaMap.get(update.checklistItemId)?.pointsWeight ?? 10;
          const wasCompleted = prevCompletedSet.has(update.checklistItemId);
          if (update.isCompleted && !wasCompleted) {
            pointsDelta += itemWeight;
          } else if (!update.isCompleted && wasCompleted) {
            pointsDelta -= itemWeight;
          }
        }
      }

      // C. Batch upsert progres checklist target capaian
      for (const update of allowedUpdates) {
        const progressStatus = resolveChecklistProgressStatus(update);
        const isComp = progressStatus === ChecklistProgressStatus.COMPLETED;
        const cleanFeedback =
          progressStatus === ChecklistProgressStatus.NOT_STARTED
            ? null
            : update.teacherFeedback?.trim() || null;

        await tx.materialChecklistProgress.upsert({
          where: {
            checklistItemId_studentId: {
              checklistItemId: update.checklistItemId,
              studentId,
            },
          },
          update: {
            scheduleId,
            score: isComp ? (typeof update.score === 'number' ? update.score : 85) : null,
            isCompleted: isComp,
            status: progressStatus,
            teacherFeedback: cleanFeedback,
            evaluatedAt: now,
          },
          create: {
            checklistItemId: update.checklistItemId,
            studentId,
            scheduleId,
            score: isComp ? (typeof update.score === 'number' ? update.score : 85) : null,
            isCompleted: isComp,
            status: progressStatus,
            teacherFeedback: cleanFeedback,
            evaluatedAt: now,
          },
        });
      }

      // D. Update poin gamifikasi santri (mendukung increment & decrement aman >= 0)
      if (pointsDelta !== 0) {
        const currentGam = await tx.userGamification.findUnique({
          where: { userId: studentId },
          select: { totalPoints: true },
        });
        const nextTotalPoints = Math.max(0, (currentGam?.totalPoints ?? 0) + pointsDelta);
        const { level: nextLevel } = calculateLevelInfo(nextTotalPoints);

        if (currentGam) {
          await tx.userGamification.update({
            where: { userId: studentId },
            data: {
              totalPoints: nextTotalPoints,
              level: nextLevel,
              updatedAt: now,
            },
          });
        } else if (nextTotalPoints > 0) {
          await tx.userGamification.create({
            data: {
              userId: studentId,
              totalPoints: nextTotalPoints,
              currentStreakDays: 1,
              highestStreakDays: 1,
              level: nextLevel,
            },
          });
        }
      }

      return { evaluation: evalRecord, netPointsDelta: pointsDelta };
    },
    { timeout: 10000 }
  );

  await invalidateUserProfileCache(studentId);
  revalidateEvaluationPaths(scheduleId);

  return {
    success: true,
    evaluation,
    pointsGained: netPointsDelta,
  };
}

/**
 * Menyimpan evaluasi menyeluruh secara massal untuk beberapa atau seluruh santri yang hadir (Dioptimalkan)
 * Menerapkan Batch Pre-fetching dan Pipelined Chunked Transaction untuk performa ultra-cepat
 */
export async function saveBulkComprehensiveEvaluation({
  scheduleId,
  studentIds,
  adabScore,
  keaktifanScore,
  teacherPrivateNote,
  targetCapaianUpdates,
  applyToAllGenerations = false,
}: {
  scheduleId: string;
  studentIds: string[];
  adabScore: number;
  keaktifanScore: number;
  teacherPrivateNote?: string;
  targetCapaianUpdates?: TargetCapaianInput[];
  applyToAllGenerations?: boolean;
}) {
  const validation = saveBulkComprehensiveEvaluationSchema.safeParse({
    scheduleId,
    studentIds,
    adabScore,
    keaktifanScore,
    teacherPrivateNote,
    targetCapaianUpdates,
    applyToAllGenerations,
  });
  if (!validation.success) {
    throw new Error(formatZodError(validation.error));
  }

  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !userProfile || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  if (!studentIds || studentIds.length === 0) {
    throw new Error('Tidak ada santri yang dipilih untuk penilaian massal');
  }

  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error('Anda tidak memiliki otorisasi pengajar untuk menilai sesi jadwal ini.');
  }

  const uniqueStudentIds = Array.from(new Set(studentIds));
  const bulkEligibility = await resolveScheduleEligibleStudentIds(uniqueStudentIds, scheduleId);
  if (!bulkEligibility.valid) {
    throw new Error('Akses ditolak: Terdapat santri tidak aktif atau berada di luar cakupan jadwal ini.');
  }
  const studentGenMap = bulkEligibility.studentGenMap;

  const roleCodes = userProfile.roles.map((r) => r.role) || [];
  const canCompleteDaerah = roleCodes.includes('PJ_DAERAH') || roleCodes.includes('ADMIN_MASTER');
  const canCompleteDesa = roleCodes.includes('PJ_DESA') || canCompleteDaerah;

  const { allowedUpdates, itemMetaMap } = await prepareAuthorizedEvaluationUpdates({
    updates: targetCapaianUpdates,
    scheduleId,
    canCompleteDaerah,
    canCompleteDesa,
    effectiveUserId,
    authUserId: authUser.id,
  });

  // 3. Pre-fetch seluruh evaluasi santri yang sudah ada pada sesi jadwal ini (ambil paling baru per santri)
  const existingEvals = await prisma.studentEvaluation.findMany({
    where: {
      scheduleId,
      studentId: { in: uniqueStudentIds },
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, studentId: true },
  });
  const existingEvalMap = new Map(existingEvals.map((e) => [e.studentId, e.id]));

  // 4. Pre-fetch status checklist tuntas sebelumnya untuk seluruh santri target (1 Query O(1))
  const prevCompletedList =
    allowedUpdates.length > 0
      ? await prisma.materialChecklistProgress.findMany({
          where: {
            studentId: { in: uniqueStudentIds },
            checklistItemId: { in: allowedUpdates.map((u) => u.checklistItemId) },
            isCompleted: true,
          },
          select: { studentId: true, checklistItemId: true },
        })
      : [];

  const prevCompletedSet = new Set(
    prevCompletedList.map((p) => `${p.studentId}_${p.checklistItemId}`)
  );

  // 5. Hitung poin reward gamifikasi otoritatif per santri di memori (In-memory calculation)
  const pointsPerStudentMap = new Map<string, number>();
  let totalPointsDistributed = 0;

  for (const sId of uniqueStudentIds) {
    let studentPoints = 0;
    const studentGenId = studentGenMap.get(sId);

    for (const update of allowedUpdates) {
      const itemMeta = itemMetaMap.get(update.checklistItemId);
      const targetGenId = itemMeta?.targetGenerationId;

      if (!applyToAllGenerations && targetGenId && targetGenId !== studentGenId) {
        continue;
      }

      const key = `${sId}_${update.checklistItemId}`;
      if (prevCompletedSet.has(key)) {
        continue;
      }

      if (update.isCompleted) {
        studentPoints += itemMeta?.pointsWeight ?? 10;
      }
    }

    if (studentPoints > 0) {
      pointsPerStudentMap.set(sId, studentPoints);
      totalPointsDistributed += studentPoints;
    }
  }

  const cleanNote = teacherPrivateNote?.trim() || null;

  // 6. Eksekusi Batch Transaksi per Kelompok Santri (Batch Chunking: 25 santri per chunk)
  const CHUNK_SIZE = 25;
  for (let i = 0; i < uniqueStudentIds.length; i += CHUNK_SIZE) {
    const chunkStudentIds = uniqueStudentIds.slice(i, i + CHUNK_SIZE);

    await prisma.$transaction(
      async (tx) => {
        const now = new Date();

        // A. Batch Update/Create Student Evaluation
        for (const sId of chunkStudentIds) {
          const existingEvalId = existingEvalMap.get(sId);
          if (existingEvalId) {
            await tx.studentEvaluation.update({
              where: { id: existingEvalId },
              data: {
                adabScore,
                keaktifanScore,
                teacherPrivateNote: cleanNote,
              },
            });
          } else {
            await tx.studentEvaluation.create({
              data: {
                scheduleId,
                studentId: sId,
                adabScore,
                keaktifanScore,
                teacherPrivateNote: cleanNote,
              },
            });
          }
        }

        // B. Batch Upsert Material Checklist Progress
        if (allowedUpdates.length > 0) {
          for (const sId of chunkStudentIds) {
            const studentGenId = studentGenMap.get(sId);

            for (const update of allowedUpdates) {
              const itemMeta = itemMetaMap.get(update.checklistItemId);
              const targetGenId = itemMeta?.targetGenerationId;

              if (!applyToAllGenerations && targetGenId && targetGenId !== studentGenId) {
                continue;
              }

              const key = `${sId}_${update.checklistItemId}`;
              if (prevCompletedSet.has(key)) {
                continue;
              }

              const progressStatus = resolveChecklistProgressStatus(update);
              const isComp = progressStatus === ChecklistProgressStatus.COMPLETED;
              const cleanFeedback =
                progressStatus === ChecklistProgressStatus.NOT_STARTED
                  ? null
                  : update.teacherFeedback?.trim() || null;

              await tx.materialChecklistProgress.upsert({
                where: {
                  checklistItemId_studentId: {
                    checklistItemId: update.checklistItemId,
                    studentId: sId,
                  },
                },
                update: {
                  scheduleId,
                  score: isComp ? (typeof update.score === 'number' ? update.score : 85) : null,
                  isCompleted: isComp,
                  status: progressStatus,
                  teacherFeedback: cleanFeedback,
                  evaluatedAt: now,
                },
                create: {
                  checklistItemId: update.checklistItemId,
                  studentId: sId,
                  scheduleId,
                  score: isComp ? (typeof update.score === 'number' ? update.score : 85) : null,
                  isCompleted: isComp,
                  status: progressStatus,
                  teacherFeedback: cleanFeedback,
                  evaluatedAt: now,
                },
              });
            }
          }
        }

        // C. Batch Update Gamifikasi Santri beserta sinkronisasi level
        const existingGams = await tx.userGamification.findMany({
          where: { userId: { in: chunkStudentIds } },
          select: { userId: true, totalPoints: true },
        });
        const gamMap = new Map(existingGams.map((g) => [g.userId, g.totalPoints]));

        for (const sId of chunkStudentIds) {
          const points = pointsPerStudentMap.get(sId);
          if (points && points > 0) {
            const existingTotal = gamMap.get(sId);
            const nextTotal = (existingTotal ?? 0) + points;
            const { level: nextLevel } = calculateLevelInfo(nextTotal);

            if (existingTotal !== undefined) {
              await tx.userGamification.update({
                where: { userId: sId },
                data: {
                  totalPoints: nextTotal,
                  level: nextLevel,
                  updatedAt: now,
                },
              });
            } else {
              await tx.userGamification.create({
                data: {
                  userId: sId,
                  totalPoints: nextTotal,
                  currentStreakDays: 1,
                  highestStreakDays: 1,
                  level: nextLevel,
                },
              });
            }
          }
        }
      },
      { timeout: 15000 }
    );
  }

  await invalidateUserProfileCache(...uniqueStudentIds);
  revalidateEvaluationPaths(scheduleId);

  return {
    success: true,
    count: uniqueStudentIds.length,
    totalPointsDistributed,
  };
}

function resolveRequestedCapaianStatus(update: TargetCapaianInput): ModuleProgressStatus {
  if (update.status) {
    return update.status;
  }
  if (update.isCompleted) {
    return 'COMPLETED';
  }
  if (Boolean(update.teacherFeedback && update.teacherFeedback.trim() !== '')) {
    return 'IN_PROGRESS';
  }
  return 'NOT_STARTED';
}

function toPrismaProgressStatus(status: ModuleProgressStatus): ChecklistProgressStatus {
  if (status === 'COMPLETED') return ChecklistProgressStatus.COMPLETED;
  if (status === 'IN_PROGRESS') return ChecklistProgressStatus.IN_PROGRESS;
  return ChecklistProgressStatus.NOT_STARTED;
}

/**
 * Menyimpan penilaian instan 1 santri × 1 capaian (dan/atau Adab & Catatan Sesi)
 * dari Halaman Full-Screen Modul Ajar.
 */
export async function saveModuleSingleEvaluation(input: {
  scheduleId: string;
  studentId: string;
  targetCapaianUpdate?: TargetCapaianInput;
  studentEvaluationUpdate?: {
    adabScore: number;
    keaktifanScore: number;
    teacherPrivateNote?: string | null;
  };
}) {
  const validation = saveModuleSingleEvaluationSchema.safeParse(input);
  if (!validation.success) {
    throw new Error(formatZodError(validation.error));
  }

  const { scheduleId, studentId, targetCapaianUpdate, studentEvaluationUpdate } = validation.data;
  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !userProfile || !effectiveUserId || userProfile.status !== 'ACTIVE') {
    throw new Error('Tidak terautentikasi atau akun tidak aktif.');
  }

  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error('Anda tidak memiliki otorisasi pengajar untuk menilai sesi jadwal ini.');
  }

  const eligibility = await resolveScheduleEligibleStudentIds([studentId], scheduleId);
  if (!eligibility.valid) {
    throw new Error('Santri tidak valid atau tidak termasuk cakupan jadwal pengajian ini.');
  }

  const roleCodes = userProfile.roles.map((r) => r.role) || [];
  const canCompleteDaerah = roleCodes.includes('PJ_DAERAH') || roleCodes.includes('ADMIN_MASTER');
  const canCompleteDesa = roleCodes.includes('PJ_DESA') || canCompleteDaerah;

  let itemMeta: AuthorizedItemMeta | undefined;
  if (targetCapaianUpdate) {
    const itemMetaMap = await resolveChecklistItemMetaMap(
      [targetCapaianUpdate.checklistItemId],
      scheduleId
    );
    itemMeta = itemMetaMap.get(targetCapaianUpdate.checklistItemId);
    if (!itemMeta) {
      throw new Error('Target capaian tidak ditemukan atau tidak tersedia untuk kelas ini.');
    }
    await assertChecklistItemBelongsToScheduleScope(itemMeta, scheduleId);
  }

  const { netPointsDelta, updatedProgress, updatedStudentEvaluation } = await prisma.$transaction(
    async (tx) => {
      const now = new Date();
      let evalSnapshot:
        | {
            studentId: string;
            adabScore: number;
            keaktifanScore: number;
            teacherPrivateNote: string | null;
          }
        | undefined;

      if (studentEvaluationUpdate) {
        const cleanNote = studentEvaluationUpdate.teacherPrivateNote?.trim() || null;
        const existingEval = await tx.studentEvaluation.findFirst({
          where: { scheduleId, studentId },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });

        const savedEval = existingEval
          ? await tx.studentEvaluation.update({
              where: { id: existingEval.id },
              data: {
                adabScore: studentEvaluationUpdate.adabScore,
                keaktifanScore: studentEvaluationUpdate.keaktifanScore,
                teacherPrivateNote: cleanNote,
              },
              select: {
                studentId: true,
                adabScore: true,
                keaktifanScore: true,
                teacherPrivateNote: true,
              },
            })
          : await tx.studentEvaluation.create({
              data: {
                scheduleId,
                studentId,
                adabScore: studentEvaluationUpdate.adabScore,
                keaktifanScore: studentEvaluationUpdate.keaktifanScore,
                teacherPrivateNote: cleanNote,
              },
              select: {
                studentId: true,
                adabScore: true,
                keaktifanScore: true,
                teacherPrivateNote: true,
              },
            });
        evalSnapshot = savedEval;
      }

      let pointsDelta = 0;
      let progressSnapshot:
        | {
            checklistItemId: string;
            status: ModuleProgressStatus;
            isCompleted: boolean;
            score: number | null;
            teacherFeedback: string | null;
          }
        | undefined;

      if (itemMeta && targetCapaianUpdate) {
        const prevProgress = await tx.materialChecklistProgress.findUnique({
          where: {
            checklistItemId_studentId: {
              checklistItemId: itemMeta.id,
              studentId,
            },
          },
          select: { isCompleted: true },
        });

        const normalized = resolveChecklistProgressPayload({
          status: resolveRequestedCapaianStatus(targetCapaianUpdate),
          score: targetCapaianUpdate.score,
          teacherFeedback: targetCapaianUpdate.teacherFeedback,
          itemTitle: itemMeta.itemTitle,
          completionTierLevel: itemMeta.completionTierLevel,
          canCompleteDaerah,
          canCompleteDesa,
          wasAlreadyCompleted: Boolean(prevProgress?.isCompleted),
        });

        pointsDelta = computeNetPointsDelta({
          wasCompleted: Boolean(prevProgress?.isCompleted),
          nextCompleted: normalized.isCompleted,
          pointsWeight: itemMeta.pointsWeight,
        });

        const prismaStatus = toPrismaProgressStatus(normalized.progressStatus);
        await tx.materialChecklistProgress.upsert({
          where: {
            checklistItemId_studentId: {
              checklistItemId: itemMeta.id,
              studentId,
            },
          },
          update: {
            scheduleId,
            score: normalized.score,
            isCompleted: normalized.isCompleted,
            status: prismaStatus,
            teacherFeedback: normalized.teacherFeedback,
            evaluatedAt: now,
          },
          create: {
            checklistItemId: itemMeta.id,
            studentId,
            scheduleId,
            score: normalized.score,
            isCompleted: normalized.isCompleted,
            status: prismaStatus,
            teacherFeedback: normalized.teacherFeedback,
            evaluatedAt: now,
          },
        });

        if (pointsDelta !== 0) {
          const currentGam = await tx.userGamification.findUnique({
            where: { userId: studentId },
            select: { totalPoints: true },
          });
          const nextTotalPoints = Math.max(0, (currentGam?.totalPoints ?? 0) + pointsDelta);
          const { level: nextLevel } = calculateLevelInfo(nextTotalPoints);

          if (currentGam) {
            await tx.userGamification.update({
              where: { userId: studentId },
              data: { totalPoints: nextTotalPoints, level: nextLevel, updatedAt: now },
            });
          } else if (nextTotalPoints > 0) {
            await tx.userGamification.create({
              data: {
                userId: studentId,
                totalPoints: nextTotalPoints,
                currentStreakDays: 1,
                highestStreakDays: 1,
                level: nextLevel,
              },
            });
          }
        }

        progressSnapshot = {
          checklistItemId: itemMeta.id,
          status: normalized.progressStatus,
          isCompleted: normalized.isCompleted,
          score: normalized.score,
          teacherFeedback: normalized.teacherFeedback,
        };
      }

      return {
        netPointsDelta: pointsDelta,
        updatedProgress: progressSnapshot,
        updatedStudentEvaluation: evalSnapshot,
      };
    },
    { timeout: 10000 }
  );

  await invalidateUserProfileCache(studentId);
  revalidateEvaluationPaths(scheduleId);

  return {
    success: true as const,
    pointsGained: netPointsDelta,
    updatedProgress,
    updatedStudentEvaluation,
  };
}

/**
 * Menyimpan penilaian bersamaan (mode `Nilai Banyak` atau `Adab Sesi`) dari Halaman Modul Ajar.
 * Memperbarui capaian (termasuk koreksi skor tanpa menggandakan poin) dan hanya menyentuh
 * `StudentEvaluation` jika `studentEvaluationUpdate` dikirim secara eksplisit.
 */
export async function saveModuleBulkEvaluation(input: {
  scheduleId: string;
  studentIds: string[];
  targetCapaianUpdate?: TargetCapaianInput;
  studentEvaluationUpdate?: {
    adabScore: number;
    keaktifanScore: number;
    teacherPrivateNote?: string | null;
  };
  applyToAllGenerations?: boolean;
}) {
  const validation = saveModuleBulkEvaluationSchema.safeParse(input);
  if (!validation.success) {
    throw new Error(formatZodError(validation.error));
  }

  const {
    scheduleId,
    studentIds,
    targetCapaianUpdate,
    studentEvaluationUpdate,
    applyToAllGenerations = false,
  } = validation.data;

  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !userProfile || !effectiveUserId || userProfile.status !== 'ACTIVE') {
    throw new Error('Tidak terautentikasi atau akun tidak aktif.');
  }

  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error('Anda tidak memiliki otorisasi pengajar untuk menilai sesi jadwal ini.');
  }

  const uniqueStudentIds = Array.from(new Set(studentIds));
  const eligibility = await resolveScheduleEligibleStudentIds(uniqueStudentIds, scheduleId);
  if (!eligibility.valid) {
    throw new Error('Akses ditolak: Terdapat santri tidak aktif atau di luar cakupan jadwal ini.');
  }

  const roleCodes = userProfile.roles.map((r) => r.role) || [];
  const canCompleteDaerah = roleCodes.includes('PJ_DAERAH') || roleCodes.includes('ADMIN_MASTER');
  const canCompleteDesa = roleCodes.includes('PJ_DESA') || canCompleteDaerah;

  let itemMeta: AuthorizedItemMeta | undefined;
  let normalizedChecklist: ReturnType<typeof resolveChecklistProgressPayload> | undefined;
  let effectiveStudentIds = uniqueStudentIds;
  let isTierRestricted = false;

  if (targetCapaianUpdate) {
    const itemMetaMap = await resolveChecklistItemMetaMap(
      [targetCapaianUpdate.checklistItemId],
      scheduleId
    );
    itemMeta = itemMetaMap.get(targetCapaianUpdate.checklistItemId);
    if (!itemMeta) {
      throw new Error('Target capaian tidak ditemukan atau tidak tersedia untuk kelas ini.');
    }
    await assertChecklistItemBelongsToScheduleScope(itemMeta, scheduleId);

    isTierRestricted = isChecklistTierRestrictedForActor({
      completionTierLevel: itemMeta.completionTierLevel,
      canCompleteDaerah,
      canCompleteDesa,
    });

    normalizedChecklist = resolveChecklistProgressPayload({
      status: resolveRequestedCapaianStatus(targetCapaianUpdate),
      score: targetCapaianUpdate.score,
      teacherFeedback: targetCapaianUpdate.teacherFeedback,
      itemTitle: itemMeta.itemTitle,
      completionTierLevel: itemMeta.completionTierLevel,
      canCompleteDaerah,
      canCompleteDesa,
    });

    effectiveStudentIds = uniqueStudentIds.filter((sId) =>
      applyBulkGenerationFilter({
        applyToAllGenerations,
        materialGenerationId: itemMeta!.targetGenerationId,
        studentGenerationId: eligibility.studentGenMap.get(sId) ?? null,
      })
    );

    if (effectiveStudentIds.length === 0) {
      throw new Error('Tidak ada santri terpilih yang termasuk sasaran jenjang capaian ini.');
    }

    if (isTierRestricted) {
      const protectedCompletedCount = await prisma.materialChecklistProgress.count({
        where: {
          studentId: { in: effectiveStudentIds },
          checklistItemId: itemMeta.id,
          isCompleted: true,
        },
      });
      if (protectedCompletedCount > 0) {
        throw new Error(
          `${protectedCompletedCount} santri sudah disahkan tuntas pada capaian berjenjang "${itemMeta.itemTitle}" dan tidak dapat diubah oleh peran Anda.`
        );
      }
    }
  }

  const existingEvalMap = new Map<string, string>();
  if (studentEvaluationUpdate) {
    const existingEvals = await prisma.studentEvaluation.findMany({
      where: { scheduleId, studentId: { in: effectiveStudentIds } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, studentId: true },
    });
    existingEvals.forEach((ev) => existingEvalMap.set(ev.studentId, ev.id));
  }

  let totalPointsDistributed = 0;
  const cleanEvalNote = studentEvaluationUpdate?.teacherPrivateNote?.trim() || null;
  const CHUNK_SIZE = 25;

  for (let i = 0; i < effectiveStudentIds.length; i += CHUNK_SIZE) {
    const chunkIds = effectiveStudentIds.slice(i, i + CHUNK_SIZE);

    const chunkPoints = await prisma.$transaction(
      async (tx) => {
        const now = new Date();
        let chunkDeltaSum = 0;

        if (studentEvaluationUpdate) {
          for (const sId of chunkIds) {
            const existingEvalId = existingEvalMap.get(sId);
            if (existingEvalId) {
              await tx.studentEvaluation.update({
                where: { id: existingEvalId },
                data: {
                  adabScore: studentEvaluationUpdate.adabScore,
                  keaktifanScore: studentEvaluationUpdate.keaktifanScore,
                  teacherPrivateNote: cleanEvalNote,
                },
              });
            } else {
              await tx.studentEvaluation.create({
                data: {
                  scheduleId,
                  studentId: sId,
                  adabScore: studentEvaluationUpdate.adabScore,
                  keaktifanScore: studentEvaluationUpdate.keaktifanScore,
                  teacherPrivateNote: cleanEvalNote,
                },
              });
            }
          }
        }

        if (itemMeta && normalizedChecklist) {
          const prevList = await tx.materialChecklistProgress.findMany({
            where: {
              studentId: { in: chunkIds },
              checklistItemId: itemMeta.id,
              isCompleted: true,
            },
            select: { studentId: true },
          });
          const prevCompletedSet = new Set(prevList.map((p) => p.studentId));
          const pointsByStudent = new Map<string, number>();

          const prismaStatus = toPrismaProgressStatus(normalizedChecklist.progressStatus);
          for (const sId of chunkIds) {
            const wasComp = prevCompletedSet.has(sId);
            if (wasComp && isTierRestricted) {
              throw new Error(
                `Capaian "${itemMeta.itemTitle}" sudah disahkan oleh tingkatan berwenang dan tidak dapat diubah.`
              );
            }

            const delta = computeNetPointsDelta({
              wasCompleted: wasComp,
              nextCompleted: normalizedChecklist.isCompleted,
              pointsWeight: itemMeta.pointsWeight,
            });
            if (delta !== 0) {
              pointsByStudent.set(sId, delta);
              chunkDeltaSum += delta;
            }

            await tx.materialChecklistProgress.upsert({
              where: {
                checklistItemId_studentId: {
                  checklistItemId: itemMeta.id,
                  studentId: sId,
                },
              },
              update: {
                scheduleId,
                score: normalizedChecklist.score,
                isCompleted: normalizedChecklist.isCompleted,
                status: prismaStatus,
                teacherFeedback: normalizedChecklist.teacherFeedback,
                evaluatedAt: now,
              },
              create: {
                checklistItemId: itemMeta.id,
                studentId: sId,
                scheduleId,
                score: normalizedChecklist.score,
                isCompleted: normalizedChecklist.isCompleted,
                status: prismaStatus,
                teacherFeedback: normalizedChecklist.teacherFeedback,
                evaluatedAt: now,
              },
            });
          }

          if (pointsByStudent.size > 0) {
            const studentsWithDelta = Array.from(pointsByStudent.keys());
            const existingGams = await tx.userGamification.findMany({
              where: { userId: { in: studentsWithDelta } },
              select: { userId: true, totalPoints: true },
            });
            const gamMap = new Map(existingGams.map((g) => [g.userId, g.totalPoints]));

            for (const sId of studentsWithDelta) {
              const delta = pointsByStudent.get(sId) ?? 0;
              const existingTotal = gamMap.get(sId);
              const nextTotal = Math.max(0, (existingTotal ?? 0) + delta);
              const { level: nextLevel } = calculateLevelInfo(nextTotal);

              if (existingTotal !== undefined) {
                await tx.userGamification.update({
                  where: { userId: sId },
                  data: { totalPoints: nextTotal, level: nextLevel, updatedAt: now },
                });
              } else if (nextTotal > 0) {
                await tx.userGamification.create({
                  data: {
                    userId: sId,
                    totalPoints: nextTotal,
                    currentStreakDays: 1,
                    highestStreakDays: 1,
                    level: nextLevel,
                  },
                });
              }
            }
          }
        }

        return chunkDeltaSum;
      },
      { timeout: 15000 }
    );

    totalPointsDistributed += chunkPoints;
  }

  await invalidateUserProfileCache(...effectiveStudentIds);
  revalidateEvaluationPaths(scheduleId);

  return {
    success: true as const,
    updatedStudentIds: effectiveStudentIds,
    skippedOutOfGenCount: uniqueStudentIds.length - effectiveStudentIds.length,
    totalPointsDistributed,
  };
}

/**
 * Menyimpan evaluasi & penilaian belajar santri per sesi (Wrapper kompatibilitas)
 */
export async function saveStudentEvaluation(
  scheduleId: string,
  studentId: string,
  adabScore: number,
  keaktifanScore: number,
  teacherPrivateNote?: string
) {
  return saveComprehensiveEvaluation({
    scheduleId,
    studentId,
    adabScore,
    keaktifanScore,
    teacherPrivateNote,
  });
}

/**
 * Mengambil rekapitulasi data presensi terkini untuk sesi tertentu (Real-time sync)
 */
export async function getSessionAttendanceRecords(sessionId: string) {
  try {
    const parsedSession = sessionIdSchema.safeParse(sessionId);
    if (!parsedSession.success) {
      return { success: false, records: [], error: 'ID sesi tidak valid' };
    }

    const { authUser, effectiveUserId } = await getEffectiveAuthUser();
    if (!authUser || !effectiveUserId) {
      return { success: false, records: [], error: 'Tidak terautentikasi' };
    }

    const sessionMeta = await prisma.attendanceSession.findUnique({
      where: { id: parsedSession.data },
      select: { scheduleId: true },
    });
    if (!sessionMeta) {
      return { success: false, records: [], error: 'Sesi presensi tidak ditemukan' };
    }

    const authCheck = await checkTeacherScheduleAuthorization(
      effectiveUserId,
      sessionMeta.scheduleId
    );
    if (!authCheck.isAuthorized) {
      return {
        success: false,
        records: [],
        error: 'Anda tidak memiliki otorisasi untuk melihat presensi sesi ini',
      };
    }

    const records = await prisma.attendanceRecord.findMany({
      where: { sessionId: parsedSession.data },
      select: {
        studentId: true,
        status: true,
        method: true,
        checkInTime: true,
        absenceConfirmation: {
          select: {
            id: true,
            status: true,
            reasonType: true,
            parentNotes: true,
            attachmentUrl: true,
            confirmedAt: true,
            parent: {
              select: {
                fullName: true,
              },
            },
          },
        },
      },
    });

    return {
      success: true,
      records: records.map((r) => ({
        studentId: r.studentId,
        status: r.status,
        method: r.method,
        checkInTime: formatWibTime(r.checkInTime) || null,
        absenceConfirmation: r.absenceConfirmation
          ? {
              id: r.absenceConfirmation.id,
              status: r.absenceConfirmation.status,
              reasonType: r.absenceConfirmation.reasonType,
              parentNotes: r.absenceConfirmation.parentNotes,
              attachmentUrl: r.absenceConfirmation.attachmentUrl,
              parentName: r.absenceConfirmation.parent?.fullName || null,
              confirmedAt: r.absenceConfirmation.confirmedAt
                ? r.absenceConfirmation.confirmedAt.toISOString()
                : null,
            }
          : null,
      })),
    };
  } catch (error) {
    console.error('Gagal mengambil data absensi sesi:', error);
    return {
      success: false,
      records: [],
      error: 'Gagal menyinkronkan data presensi',
    };
  }
}

/**
 * Mengajukan permohonan izin atau sakit santri secara mandiri oleh orang tua / wali (Surat Izin Digital)
 */
export async function submitParentAbsenceRequest({
  studentId,
  scheduleId,
  status,
  notes,
  attachmentData,
  removeAttachment = false,
}: {
  studentId: string;
  scheduleId: string;
  status: 'IZIN' | 'SAKIT';
  notes?: string;
  attachmentData?: string;
  removeAttachment?: boolean;
}) {
  const validation = parentAbsenceRequestSchema.safeParse({
    studentId,
    scheduleId,
    status,
    notes,
    attachmentData,
    removeAttachment,
  });
  if (!validation.success) {
    throw new Error(formatZodError(validation.error));
  }

  const { authUser, dbUser, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !dbUser || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  // 1. Verifikasi hubungan orang tua - santri (atau pengajar/pengurus yang berwenang pada jadwal ini)
  const isParent = await prisma.studentParentRelation.findFirst({
    where: {
      parentUserId: effectiveUserId,
      studentUserId: studentId,
    },
  });

  if (!isParent) {
    const teacherAuth = await checkTeacherScheduleAuthorization(effectiveUserId, scheduleId);
    if (!teacherAuth.isAuthorized) {
      throw new Error('Akses ditolak: Anda tidak memiliki wewenang mengajukan izin untuk santri ini.');
    }
  }

  // 1b. Verifikasi santri terdaftar pada jadwal target (cegah submit lintas tenant)
  const eligibility = await checkStudentScheduleEligibility(studentId, scheduleId);
  if (!eligibility.isEligible) {
    throw new Error(eligibility.reason || 'Santri tidak terdaftar pada jadwal pengajian ini.');
  }

  // 2. Upload lampiran jika berupa base64 gambar baru
  let uploadedAttachmentUrl: string | null = null;
  if (attachmentData && attachmentData.trim() !== '') {
    try {
      uploadedAttachmentUrl = await uploadTaskImage(attachmentData);
    } catch (uploadErr) {
      console.error('Gagal upload lampiran surat izin:', uploadErr);
    }
  }

  // 3. Dapatkan atau buat sesi kehadiran
  let session = await prisma.attendanceSession.findFirst({
    where: { scheduleId },
    orderBy: { createdAt: 'desc' },
  });

  if (!session) {
    const dynamicQrSecret = generateSessionSecret();
    session = await prisma.attendanceSession.create({
      data: {
        scheduleId,
        dynamicQrSecret,
        isActive: false,
        openedAt: new Date(),
      },
    });
  }

  // 4. Periksa apakah sudah ada record presensi & konfirmasi izin sebelumnya (Batasan: 1 permohonan per sesi)
  const existingRecord = await prisma.attendanceRecord.findFirst({
    where: {
      sessionId: session.id,
      studentId,
    },
    include: {
      absenceConfirmation: true,
    },
  });

  const isUpdate = Boolean(existingRecord?.absenceConfirmation);

  // Batasi edit/perbarui: Hanya bisa diubah jika belum disetujui ustadz (status masih PENDING)
  if (isUpdate && existingRecord?.absenceConfirmation?.status === 'CONFIRMED') {
    throw new Error('Surat izin telah disetujui oleh ustadz pengampu dan tidak dapat diubah lagi.');
  }

  // 5. Upsert record kehadiran santri dengan status IZIN atau SAKIT
  const attendanceStatus = status === 'SAKIT' ? AttendanceStatus.SAKIT : AttendanceStatus.IZIN;
  const noteContent = notes ? `[Izin Orang Tua] ${notes}` : '[Izin Orang Tua] Diajukan oleh wali santri';

  const record = await prisma.attendanceRecord.upsert({
    where: {
      sessionId_studentId: {
        sessionId: session.id,
        studentId,
      },
    },
    update: {
      status: attendanceStatus,
      notes: noteContent,
      method: AttendanceMethod.MANUAL_TEACHER,
      markedByUserId: effectiveUserId,
      updatedAt: new Date(),
    },
    create: {
      sessionId: session.id,
      studentId,
      status: attendanceStatus,
      notes: noteContent,
      method: AttendanceMethod.MANUAL_TEACHER,
      markedByUserId: effectiveUserId,
    },
  });

  // Tentukan URL lampiran final (gambar baru diutamakan, atau hapus jika removeAttachment, atau pertahankan yang lama)
  let finalAttachmentUrl: string | null = null;
  if (uploadedAttachmentUrl) {
    finalAttachmentUrl = uploadedAttachmentUrl;
  } else if (removeAttachment) {
    finalAttachmentUrl = null;
  } else if (existingRecord?.absenceConfirmation?.attachmentUrl) {
    finalAttachmentUrl = existingRecord.absenceConfirmation.attachmentUrl;
  }

  // 6. Rekam / Perbarui AbsenceConfirmation (Surat Izin Digital)
  const magicToken = crypto.randomBytes(24).toString('hex');
  const confirmation = await prisma.absenceConfirmation.upsert({
    where: {
      attendanceRecordId: record.id,
    },
    update: {
      studentId,
      parentUserId: effectiveUserId,
      status: 'PENDING', // Diperbarui oleh ortu, butuh review ulang pengajar
      reasonType: status === 'SAKIT' ? 'SAKIT' : 'IZIN',
      parentNotes: notes || null,
      attachmentUrl: finalAttachmentUrl,
      confirmedAt: null,
    },
    create: {
      attendanceRecordId: record.id,
      studentId,
      parentUserId: effectiveUserId,
      magicToken,
      tokenExpiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      status: 'PENDING',
      reasonType: status === 'SAKIT' ? 'SAKIT' : 'IZIN',
      parentNotes: notes || null,
      attachmentUrl: finalAttachmentUrl,
    },
  });

  revalidateJadwalAttendanceCaches([studentId], scheduleId);
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/dashboard');
  revalidatePath('/kelas');
  revalidatePath('/analisis');

  return {
    success: true,
    isUpdate,
    message: isUpdate
      ? 'Surat izin berhasil diperbarui. Ustadz pengampu akan meninjau perubahan ini.'
      : 'Surat izin digital berhasil dikirimkan ke ustadz pengampu.',
    recordId: record.id,
    status: record.status,
    confirmationId: confirmation.id,
    attachmentUrl: confirmation.attachmentUrl,
  };
}

/**
 * Memverifikasi permohonan surat izin digital santri oleh Pengajar / Wali Kelas
 */
export async function verifyAbsenceConfirmation({
  confirmationId,
  decision,
  reviewNotes,
}: {
  confirmationId: string;
  decision: 'APPROVE' | 'REJECT';
  reviewNotes?: string;
}) {
  const validation = verifyAbsenceConfirmationSchema.safeParse({
    confirmationId,
    decision,
    reviewNotes,
  });
  if (!validation.success) {
    throw new Error(formatZodError(validation.error));
  }

  const { authUser, dbUser: user, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !user || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  const confirmation = await prisma.absenceConfirmation.findUnique({
    where: { id: confirmationId },
    include: {
      attendanceRecord: {
        include: { session: true },
      },
    },
  });
  if (!confirmation) {
    throw new Error('Surat izin tidak ditemukan.');
  }

  const scheduleId = confirmation.attendanceRecord?.session?.scheduleId;
  if (!scheduleId) {
    throw new Error('Jadwal terkait surat izin tidak ditemukan.');
  }

  // Verifikasi otorisasi pengajar/pengurus tepat pada jadwal & organisasi surat izin ini
  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error(
      'Akses ditolak: Anda tidak memiliki wewenang memverifikasi surat izin untuk jadwal ini.'
    );
  }

  const isApproved = decision === 'APPROVE';
  const newConfirmationStatus = isApproved ? 'CONFIRMED' : 'REJECTED';
  const newAttendanceStatus = isApproved
    ? confirmation.reasonType === 'SAKIT'
      ? AttendanceStatus.SAKIT
      : AttendanceStatus.IZIN
    : AttendanceStatus.ALPA;

  const currentNotes = confirmation.parentNotes ? `[Izin Orang Tua] ${confirmation.parentNotes}` : '';
  const noteSuffix = isApproved
    ? ` [Disetujui oleh ${user.fullName}]`
    : ` [Ditolak oleh ${user.fullName}${reviewNotes ? ': ' + reviewNotes : ''}]`;

  await prisma.absenceConfirmation.update({
    where: { id: confirmationId },
    data: {
      status: newConfirmationStatus as any,
      confirmedAt: new Date(),
    },
  });

  await prisma.attendanceRecord.update({
    where: { id: confirmation.attendanceRecordId },
    data: {
      status: newAttendanceStatus,
      markedByUserId: effectiveUserId,
      notes: currentNotes + noteSuffix,
      updatedAt: new Date(),
    },
  });

  revalidateJadwalAttendanceCaches(
    [confirmation.studentId],
    confirmation.attendanceRecord?.session?.scheduleId
  );
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/dashboard');
  revalidatePath('/kelas');
  revalidatePath('/analisis');

  return {
    success: true,
    status: newConfirmationStatus,
    attendanceStatus: newAttendanceStatus,
  };
}

/**
 * Membatalkan / menghapus permohonan surat izin santri oleh orang tua (Hanya sebelum disetujui ustadz)
 */
export async function cancelParentAbsenceRequest(confirmationId: string) {
  const parsedConfirmation = confirmationIdSchema.safeParse(confirmationId);
  if (!parsedConfirmation.success) {
    throw new Error('ID surat izin tidak valid.');
  }

  const { authUser, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  const confirmation = await prisma.absenceConfirmation.findUnique({
    where: { id: confirmationId },
    include: {
      attendanceRecord: {
        include: { session: true },
      },
    },
  });

  if (!confirmation) {
    throw new Error('Surat izin tidak ditemukan.');
  }

  // Validasi kepemilikan: harus orang tua yang mengajukan
  if (confirmation.parentUserId !== effectiveUserId) {
    throw new Error('Akses ditolak: Anda tidak memiliki wewenang untuk membatalkan surat permohonan ini.');
  }

  // Batasan: Hanya surat yang belum disetujui pengajar yang bisa dibatalkan
  if (confirmation.status === 'CONFIRMED') {
    throw new Error('Surat izin telah disetujui oleh ustadz pengampu dan tidak dapat dibatalkan.');
  }

  const scheduleId = confirmation.attendanceRecord?.session?.scheduleId;
  const recordId = confirmation.attendanceRecordId;

  // Hapus attendance record (otomatis cascade menghapus absenceConfirmation)
  await prisma.attendanceRecord.delete({
    where: { id: recordId },
  });

  revalidateJadwalAttendanceCaches([confirmation.studentId], scheduleId);
  revalidatePath('/presensi');
  revalidatePath('/laporan');
  revalidatePath('/dashboard');
  revalidatePath('/kelas');
  revalidatePath('/analisis');

  return {
    success: true,
    message: 'Surat permohonan izin berhasil dibatalkan.',
  };
}

/**
 * Mengambil daftar sesi jadwal aktif dan mendatang yang relevan dengan ananda untuk pengajuan izin
 */
export async function getChildUpcomingSchedules(studentId: string) {
  const parsedStudent = studentIdSchema.safeParse(studentId);
  if (!parsedStudent.success) {
    throw new Error('ID santri tidak valid.');
  }

  const { authUser, dbUser: callerProfile, effectiveUserId } = await getEffectiveAuthUser();

  if (!authUser || !callerProfile || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  const student = await prisma.user.findUnique({
    where: { id: parsedStudent.data },
    select: {
      id: true,
      fullName: true,
      organizationId: true,
      generationId: true,
      organization: { select: { parentId: true } },
    },
  });

  if (!student) throw new Error('Santri tidak ditemukan');

  // Verifikasi otorisasi terhadap data santri (Orang tua kandung/wali, diri sendiri, atau pengurus wilayah santri)
  let hasAccess = effectiveUserId === student.id;
  if (!hasAccess) {
    const parentRel = await prisma.studentParentRelation.findUnique({
      where: {
        studentUserId_parentUserId: {
          studentUserId: student.id,
          parentUserId: effectiveUserId,
        },
      },
      select: { id: true },
    });
    hasAccess = Boolean(parentRel);
  }
  if (!hasAccess) {
    const roleCodes = callerProfile.roles.map((r) => r.role as UserRole);
    const isManager = roleCodes.some((rc) =>
      ['PJ_KELOMPOK', 'PJ_DESA', 'PJ_DAERAH', 'ADMIN_MASTER'].includes(rc)
    );
    if (isManager) {
      const scopedOrgIds = await getScopedOrganizationIds(roleCodes, callerProfile.organizationId);
      hasAccess =
        scopedOrgIds === null ||
        Boolean(student.organizationId && scopedOrgIds.includes(student.organizationId));
    }
  }
  if (!hasAccess) {
    throw new Error('Akses ditolak: Anda tidak memiliki hak melihat jadwal santri ini.');
  }

  const studentClasses = await prisma.class.findMany({
    where: {
      generationId: student.generationId || undefined,
      OR: [
        { organizationId: student.organizationId || undefined },
        { organizationId: student.organization?.parentId || undefined },
      ],
    },
    select: { id: true },
  });
  const classIds = studentClasses.map((c) => c.id);

  const { startOfToday, endOfToday } = getWibTodayRange();
  const oneWeekAgo = new Date(startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000);
  const oneWeekAhead = new Date(endOfToday.getTime() + 7 * 24 * 60 * 60 * 1000);

  const studentOrgIds = [
    student.organizationId,
    student.organization?.parentId,
  ].filter(Boolean) as string[];

  const schedules = await prisma.schedule.findMany({
    where: {
      endTime: { gte: oneWeekAgo },
      startTime: { lte: oneWeekAhead },
      organizationId: { in: studentOrgIds },
      OR: [{ approvalStatus: 'APPROVED' }, { approvalStatus: null }],
      AND: [
        {
          OR: [
            ...(classIds.length > 0
              ? [
                  { classId: { in: classIds } },
                  { targetClasses: { some: { classId: { in: classIds } } } },
                ]
              : []),
            ...(student.generationId
              ? [
                  { targetGenerations: { some: { generationId: student.generationId } } },
                  { class: { generationId: student.generationId } },
                ]
              : []),
            {
              classId: null,
              targetClasses: { none: {} },
              targetGenerations: { none: {} },
            },
          ],
        },
      ],
    },
    include: {
      teachers: {
        where: { isPrimary: true },
        include: { teacher: { select: { fullName: true, nickname: true } } },
      },
      class: { select: { name: true } },
      attendanceSessions: {
        select: {
          id: true,
          records: {
            where: { studentId },
            include: {
              absenceConfirmation: true,
            },
          },
        },
      },
    },
    orderBy: { startTime: 'asc' },
  });

  return schedules.map((s) => {
    const record = s.attendanceSessions?.flatMap((sess) => sess.records || [])?.[0];
    return {
      id: s.id,
      title: s.title,
      startTime: s.startTime.toISOString(),
      endTime: s.endTime.toISOString(),
      venuePlaceName: s.venuePlaceName,
      primaryTeacherName: s.teachers?.[0]?.teacher
        ? getBaseDisplayName(s.teachers[0].teacher)
        : 'Pengajar',
      className: s.class?.name || null,
      existingRecord: record
        ? {
            status: record.status,
            notes: record.notes,
            confirmationStatus: record.absenceConfirmation?.status || null,
            reasonType: record.absenceConfirmation?.reasonType || null,
            parentNotes: record.absenceConfirmation?.parentNotes || null,
            attachmentUrl: record.absenceConfirmation?.attachmentUrl || null,
            confirmationId: record.absenceConfirmation?.id || null,
          }
        : null,
    };
  });
}

/**
 * Mengambil riwayat pengajuan surat izin ananda oleh orang tua
 */
export async function getParentAbsenceHistory(studentId?: string, overrideParentUserId?: string) {
  const { authUser, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !effectiveUserId) {
    throw new Error('Tidak terautentikasi');
  }

  if (overrideParentUserId && overrideParentUserId !== effectiveUserId) {
    throw new Error('Akses ditolak: Tidak dapat membaca riwayat pengguna lain.');
  }

  const effectiveParentId = overrideParentUserId || effectiveUserId;

  const confirmations = await prisma.absenceConfirmation.findMany({
    where: {
      parentUserId: effectiveParentId,
      ...(studentId ? { studentId } : {}),
    },
    include: {
      attendanceRecord: {
        include: {
          student: { select: { id: true, fullName: true, nickname: true } },
          session: {
            include: {
              schedule: {
                select: {
                  id: true,
                  title: true,
                  startTime: true,
                  endTime: true,
                  venuePlaceName: true,
                },
              },
            },
          },
          markedBy: { select: { fullName: true, nickname: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 25,
  });

  return confirmations.map((c) => ({
    id: c.id,
    studentId: c.studentId,
    studentName: c.attendanceRecord?.student
      ? getBaseDisplayName(c.attendanceRecord.student)
      : 'Santri',
    scheduleId: c.attendanceRecord?.session?.schedule?.id || '',
    scheduleTitle: c.attendanceRecord?.session?.schedule?.title || 'Sesi Pengajian',
    scheduleStartTime: c.attendanceRecord?.session?.schedule?.startTime?.toISOString() || '',
    reasonType: (c.reasonType || 'IZIN') as 'SAKIT' | 'IZIN',
    status: c.status,
    parentNotes: c.parentNotes,
    attachmentUrl: c.attachmentUrl,
    confirmedAt: c.confirmedAt?.toISOString() || null,
    verifiedByTeacherName: c.attendanceRecord?.markedBy
      ? getBaseDisplayName(c.attendanceRecord.markedBy)
      : null,
    createdAt: c.createdAt.toISOString(),
  }));
}

/**
 * Update Ringkasan Mengajar / Catatan Serah Terima Sesi Pengajian (Handover Antar Pengajar)
 */
export async function updateTeachingSummaryNotes({
  scheduleId,
  teachingSummaryNotes,
}: {
  scheduleId: string;
  teachingSummaryNotes: string;
}) {
  const validation = updateTeachingSummaryNotesSchema.safeParse({
    scheduleId,
    teachingSummaryNotes,
  });
  if (!validation.success) {
    throw new Error(formatZodError(validation.error));
  }

  const { authUser, dbUser: userProfile, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !userProfile || !effectiveUserId || userProfile.status !== 'ACTIVE') {
    throw new Error('Tidak terautentikasi atau akun tidak aktif.');
  }

  const authCheck = await checkTeacherScheduleAuthorization(effectiveUserId, scheduleId);
  if (!authCheck.isAuthorized) {
    throw new Error('Akses ditolak: Anda tidak memiliki otorisasi pengajar pada jadwal ini.');
  }

  const schedule = await prisma.schedule.update({
    where: { id: scheduleId },
    data: {
      teachingSummaryNotes: teachingSummaryNotes.trim() || null,
    },
    select: {
      id: true,
      teachingSummaryNotes: true,
    },
  });

  revalidatePath('/presensi');
  revalidatePath(`/jadwal/${scheduleId}`);
  revalidatePath(`/jadwal/${scheduleId}/modul`);

  return { success: true, teachingSummaryNotes: schedule.teachingSummaryNotes };
}
