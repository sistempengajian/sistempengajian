'use server';

import { z } from 'zod';
import { revalidatePath, revalidateTag } from 'next/cache';
import {
  ScheduleIssueCategory,
  ScheduleIssueReportStatus,
  ScheduleIssueSuggestedAction,
  ScheduleStatus,
  UserRole,
} from '@prisma/client';
import prisma from '@/lib/prisma';
import { getEffectiveAuthUser } from '@/lib/auth';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { CACHE_TAGS } from '@/lib/cache';
import { formatZodError } from '@/lib/security-utils';
import { getBaseDisplayName } from '@/lib/student-name';
import {
  doesScheduleMatchStudentHierarchy,
  getOrganizationAncestorIds,
} from '@/lib/schedule-scope';
import {
  formatWibDateInput,
  parseWibDateTimeToUtcIso,
} from '@/lib/schedule-wib';
import {
  generateIssueConfirmToken,
  verifyIssueConfirmToken,
} from '@/lib/kendalaToken';
import {
  claimOncePerScheduleIssueWa,
  getIssueCategoryLabel,
  getIssueSuggestedActionLabel,
  isScheduleWithinIssueReportWindow,
} from '@/lib/kendala-utils';
import {
  sendScheduleIssueResolutionToReporterNotification,
  sendScheduleIssueToPjNotification,
} from '@/lib/whatsapp/triggers';
import { dispatchConfirmedScheduleChangeNotification } from '@/lib/whatsapp/scheduleNotificationService';

const MANAGER_ROLES: UserRole[] = [
  'ADMIN_MASTER',
  'PJ_DAERAH',
  'PJ_DESA',
  'PJ_KELOMPOK',
];

const submitIssueSchema = z.object({
  scheduleId: z.string().uuid('ID jadwal tidak valid.'),
  category: z.nativeEnum(ScheduleIssueCategory),
  suggestedAction: z.nativeEnum(ScheduleIssueSuggestedAction),
  description: z
    .string({ required_error: 'Deskripsi kendala wajib diisi.' })
    .trim()
    .min(5, 'Deskripsi kendala minimal 5 karakter.')
    .max(1000, 'Deskripsi kendala maksimal 1000 karakter.'),
  proposedVenue: z.string().trim().max(255).optional().nullable(),
  proposedDateStr: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal('')),
  proposedStartTimeStr: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal('')),
  proposedEndTimeStr: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal('')),
  activeRoleHint: z.enum(['manage', 'teacher', 'parent', 'student']).optional(),
});

export type ResolveIssueDecision =
  | 'MARK_ACKNOWLEDGED'
  | 'RESOLVE_NO_CHANGE'
  | 'APPLY_CANCEL'
  | 'APPLY_CHANGE_VENUE'
  | 'APPLY_RESCHEDULE'
  | 'REJECT';

const resolveIssueSchema = z.object({
  reportId: z.string().uuid('ID laporan tidak valid.'),
  token: z.string().optional().nullable(),
  decision: z.enum([
    'MARK_ACKNOWLEDGED',
    'RESOLVE_NO_CHANGE',
    'APPLY_CANCEL',
    'APPLY_CHANGE_VENUE',
    'APPLY_RESCHEDULE',
    'REJECT',
  ]),
  resolutionNotes: z
    .string()
    .trim()
    .max(1000, 'Catatan penanganan maksimal 1000 karakter.')
    .optional()
    .nullable(),
  newVenue: z.string().trim().max(255).optional().nullable(),
  newDateStr: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal('')),
  newStartTimeStr: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal('')),
  newEndTimeStr: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal('')),
  broadcastWhatsappToParticipants: z.boolean().default(true),
  notifyReporter: z.boolean().default(true),
});

function formatSessionWibDisplay(startDate: Date, endDate: Date) {
  const dayDate = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(startDate);

  const timeFmt = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  });

  return {
    dayDate,
    startTime: timeFmt.format(startDate),
    endTime: timeFmt.format(endDate),
  };
}

function getReporterRoleMeta(roleCode: string): { code: string; label: string } {
  switch (roleCode) {
    case 'WALI_KELAS':
      return { code: 'WALI_KELAS', label: 'Wali Kelas' };
    case 'ORANG_TUA':
      return { code: 'ORANG_TUA', label: 'Orang Tua / Wali' };
    case 'SANTRI':
      return { code: 'SANTRI', label: 'Santri' };
    case 'PJ':
      return { code: 'PJ', label: 'PJ Wilayah' };
    case 'PENGAJAR':
    default:
      return { code: 'PENGAJAR', label: 'Pengajar' };
  }
}

async function resolveTargetPjRecipients(scheduleOrgId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: scheduleOrgId },
    select: {
      id: true,
      parentId: true,
      parent: { select: { id: true, parentId: true } },
    },
  });

  const primaryPjUsers = await prisma.user.findMany({
    where: {
      status: 'ACTIVE',
      organizationId: scheduleOrgId,
      phoneNumber: { not: null },
      roles: {
        some: {
          role: { in: ['PJ_KELOMPOK', 'PJ_DESA', 'PJ_DAERAH'] },
        },
      },
    },
    select: {
      id: true,
      fullName: true,
      nickname: true,
      gender: true,
      phoneNumber: true,
    },
  });

  if (primaryPjUsers.length > 0) {
    return primaryPjUsers;
  }

  // Fallback ke PJ Desa / Daerah induk bila org sesi belum punya PJ ber-nomor WA aktif
  const parentOrgIds = [org?.parentId, org?.parent?.parentId].filter(
    (v): v is string => Boolean(v)
  );
  if (parentOrgIds.length === 0) {
    return [];
  }

  return prisma.user.findMany({
    where: {
      status: 'ACTIVE',
      organizationId: { in: parentOrgIds },
      phoneNumber: { not: null },
      roles: {
        some: {
          role: { in: ['PJ_DESA', 'PJ_DAERAH'] },
        },
      },
    },
    select: {
      id: true,
      fullName: true,
      nickname: true,
      gender: true,
      phoneNumber: true,
    },
  });
}

function revalidateScheduleAndIssueTags(scheduleId: string, dates: Date[]) {
  revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
  revalidateTag(CACHE_TAGS.JADWAL_PAGE);
  revalidateTag(CACHE_TAGS.JADWAL_ISSUES);

  const uniqueMonths = Array.from(
    new Set(dates.map((d) => formatWibDateInput(d).slice(0, 7)).filter(Boolean))
  );
  for (const ym of uniqueMonths) {
    revalidateTag(CACHE_TAGS.jadwalMonth(ym));
  }

  revalidatePath('/jadwal');
  revalidatePath(`/jadwal/${scheduleId}`);
  revalidatePath('/jadwal/kendala');
  revalidatePath('/dashboard');
}

/**
 * 1. Mengirim laporan kendala sesi pengajian oleh Pengajar, Wali Kelas, Santri, atau Orang Tua.
 * Menjamin notifikasi WA ke PJ hanya terkirim 1x per `scheduleId`.
 */
export async function submitScheduleIssueReport(
  rawInput: z.input<typeof submitIssueSchema>
): Promise<{
  success: boolean;
  reportId?: string;
  waNotified?: boolean;
  message?: string;
  error?: string;
}> {
  const { authUser, dbUser: userProfile, effectiveUserId } =
    await getEffectiveAuthUser();
  if (!authUser || !userProfile || !effectiveUserId) {
    return { success: false, error: 'Anda harus masuk untuk melaporkan kendala.' };
  }

  const parsed = submitIssueSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { success: false, error: formatZodError(parsed.error) };
  }

  const input = parsed.data;

  try {
    const schedule = await prisma.schedule.findUnique({
      where: { id: input.scheduleId },
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            parentId: true,
            parent: { select: { id: true, parentId: true } },
          },
        },
        class: {
          select: {
            id: true,
            generationId: true,
            homeroomTeacherId: true,
          },
        },
        targetClasses: {
          include: {
            class: {
              select: {
                id: true,
                generationId: true,
                homeroomTeacherId: true,
              },
            },
          },
        },
        targetGenerations: {
          select: { generationId: true },
        },
        teachers: {
          select: { teacherId: true },
        },
      },
    });

    if (!schedule) {
      return { success: false, error: 'Jadwal pengajian tidak ditemukan.' };
    }

    if (
      !isScheduleWithinIssueReportWindow(
        schedule.endTime,
        schedule.approvalStatus
      )
    ) {
      return {
        success: false,
        error:
          'Batas waktu pelaporan kendala untuk sesi ini sudah lewat (maksimal 24 jam setelah sesi selesai) atau jadwal belum disetujui.',
      };
    }

    const roleCodes = (userProfile.roles.map((r) => r.role) || []) as UserRole[];
    const isManager = roleCodes.some((r) => MANAGER_ROLES.includes(r));
    const managerScopedOrgIds = isManager
      ? await getScopedOrganizationIds(roleCodes, userProfile.organizationId || null)
      : null;
    const isManagerInScope =
      isManager &&
      (managerScopedOrgIds === null ||
        managerScopedOrgIds.includes(schedule.organizationId));

    const isAssignedTeacher = schedule.teachers.some(
      (t) => t.teacherId === effectiveUserId
    );
    const isHomeroomTeacher =
      schedule.class?.homeroomTeacherId === effectiveUserId ||
      schedule.targetClasses.some(
        (tc) => tc.class?.homeroomTeacherId === effectiveUserId
      );

    const userOrgAncestors = getOrganizationAncestorIds(userProfile);
    const isStudentParticipant = doesScheduleMatchStudentHierarchy(
      schedule,
      userOrgAncestors,
      userProfile.generationId
    );
    const isParentParticipant = (userProfile.children || []).some(
      (rel) =>
        rel.student &&
        doesScheduleMatchStudentHierarchy(
          schedule,
          getOrganizationAncestorIds(rel.student),
          rel.student.generationId
        )
    );

    if (
      !isAssignedTeacher &&
      !isHomeroomTeacher &&
      !isStudentParticipant &&
      !isParentParticipant &&
      !isManagerInScope
    ) {
      return {
        success: false,
        error:
          'Anda tidak terdaftar sebagai pengampu, wali kelas, santri, atau wali santri pada sesi ini.',
      };
    }

    // Tentukan peran pelapor utama yang paling akurat dengan konteks
    let reporterRoleCode = 'SANTRI';
    if (input.activeRoleHint === 'parent' && isParentParticipant) {
      reporterRoleCode = 'ORANG_TUA';
    } else if (
      input.activeRoleHint === 'teacher' &&
      (isHomeroomTeacher || isAssignedTeacher)
    ) {
      reporterRoleCode =
        isHomeroomTeacher && !isAssignedTeacher ? 'WALI_KELAS' : 'PENGAJAR';
    } else if (input.activeRoleHint === 'student' && isStudentParticipant) {
      reporterRoleCode = 'SANTRI';
    } else if (isHomeroomTeacher && !isAssignedTeacher) {
      reporterRoleCode = 'WALI_KELAS';
    } else if (isAssignedTeacher) {
      reporterRoleCode = 'PENGAJAR';
    } else if (isParentParticipant) {
      reporterRoleCode = 'ORANG_TUA';
    } else if (isStudentParticipant) {
      reporterRoleCode = 'SANTRI';
    } else if (isManagerInScope) {
      reporterRoleCode = 'PJ';
    }

    const roleMeta = getReporterRoleMeta(reporterRoleCode);

    // Parse usulan perubahan (jika pelapor mengusulkan tempat / waktu pengganti)
    const proposedVenue =
      input.suggestedAction === ScheduleIssueSuggestedAction.CHANGE_VENUE &&
      input.proposedVenue?.trim()
        ? input.proposedVenue.trim()
        : null;

    let proposedStartTime: Date | null = null;
    let proposedEndTime: Date | null = null;
    if (
      input.suggestedAction === ScheduleIssueSuggestedAction.RESCHEDULE_TIME &&
      input.proposedDateStr &&
      input.proposedStartTimeStr &&
      input.proposedEndTimeStr
    ) {
      const parsedStart = new Date(
        parseWibDateTimeToUtcIso(input.proposedDateStr, input.proposedStartTimeStr)
      );
      const parsedEnd = new Date(
        parseWibDateTimeToUtcIso(input.proposedDateStr, input.proposedEndTimeStr)
      );
      if (
        !Number.isNaN(parsedStart.getTime()) &&
        !Number.isNaN(parsedEnd.getTime()) &&
        parsedEnd.getTime() > parsedStart.getTime()
      ) {
        proposedStartTime = parsedStart;
        proposedEndTime = parsedEnd;
      }
    }

    const report = await prisma.scheduleIssueReport.create({
      data: {
        scheduleId: schedule.id,
        reporterUserId: effectiveUserId,
        reporterRole: roleMeta.code,
        category: input.category,
        suggestedAction: input.suggestedAction,
        description: input.description,
        proposedVenue,
        proposedStartTime,
        proposedEndTime,
        status: ScheduleIssueReportStatus.PENDING,
        tokenExpiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
      },
    });

    // Atomic Guard: WA ke PJ dikirim maksimal 1 kali per scheduleId
    const shouldNotifyPjWa = await claimOncePerScheduleIssueWa(schedule.id, {
      claimOneTime: async (id) => {
        const res = await prisma.schedule.updateMany({
          where: { id, issueWaNotifiedAt: null },
          data: { issueWaNotifiedAt: new Date() },
        });
        return res.count === 1;
      },
    });

    let waNotified = false;
    if (shouldNotifyPjWa) {
      const pjUsers = await resolveTargetPjRecipients(schedule.organizationId);
      const filteredPj = pjUsers.filter((pj) => pj.id !== effectiveUserId);
      const targets = filteredPj.length > 0 ? filteredPj : pjUsers;

      const { dayDate, startTime, endTime } = formatSessionWibDisplay(
        schedule.startTime,
        schedule.endTime
      );
      const reporterName = getBaseDisplayName(userProfile);

      let proposedChangeText: string | null = null;
      if (proposedVenue) {
        proposedChangeText = `Usulan tempat baru: ${proposedVenue}`;
      } else if (proposedStartTime && proposedEndTime) {
        const pFmt = formatSessionWibDisplay(proposedStartTime, proposedEndTime);
        proposedChangeText = `Usulan waktu baru: ${pFmt.dayDate}, ${pFmt.startTime} - ${pFmt.endTime} WIB`;
      }

      if (targets.length > 0) {
        const sendResults = await Promise.all(
          targets.map((pj) => {
            if (!pj.phoneNumber) return Promise.resolve({ success: false });
            const token = generateIssueConfirmToken(report.id, pj.id, 72);
            return sendScheduleIssueToPjNotification({
              pjPhone: pj.phoneNumber,
              pjName: getBaseDisplayName(pj),
              pjGender: pj.gender,
              scheduleId: schedule.id,
              scheduleTitle: schedule.title,
              dayDate,
              startTime,
              endTime,
              venueName: schedule.venuePlaceName,
              organizationName: schedule.organization?.name || 'Wilayah',
              reporterName,
              reporterRoleLabel: roleMeta.label,
              categoryLabel: getIssueCategoryLabel(input.category),
              suggestedActionLabel: getIssueSuggestedActionLabel(
                input.suggestedAction
              ),
              proposedChangeText,
              description: input.description,
              confirmToken: token,
              pjUserId: pj.id,
            }).catch((err) => {
              console.error('Gagal mengirim notif kendala ke PJ:', err);
              return { success: false };
            });
          })
        );

        waNotified = sendResults.some((r) => r.success);
      }

      // Bila tidak ada satupun WA yang berhasil dikirim (gateway fail / PJ belum ada no WA), buka lock kembali
      if (!waNotified) {
        await prisma.schedule
          .updateMany({
            where: { id: schedule.id },
            data: { issueWaNotifiedAt: null },
          })
          .catch(() => {});
      }
    }

    revalidateScheduleAndIssueTags(schedule.id, [schedule.startTime]);

    return {
      success: true,
      reportId: report.id,
      waNotified,
      message: waNotified
        ? 'Laporan kendala berhasil dikirim dan notifikasi WhatsApp telah diteruskan ke PJ Wilayah.'
        : 'Laporan kendala berhasil disimpan di sistem untuk ditinjau oleh PJ Wilayah.',
    };
  } catch (err: any) {
    console.error('Error in submitScheduleIssueReport:', err);
    return {
      success: false,
      error: err?.message || 'Gagal menyimpan laporan kendala sesi.',
    };
  }
}

/**
 * 2. Mengambil data halaman konfirmasi laporan kendala via Magic Link WA (/kendala/konfirmasi/[token]).
 */
export async function getIssueConfirmPageData(token: string) {
  const verified = verifyIssueConfirmToken(token);
  if (!verified.valid || !verified.reportId || !verified.pjUserId) {
    return {
      success: false,
      error:
        verified.error ||
        'Tautan konfirmasi kendala tidak valid atau telah kedaluwarsa.',
    };
  }

  try {
    const [report, pjUser] = await Promise.all([
      prisma.scheduleIssueReport.findUnique({
        where: { id: verified.reportId },
        include: {
          reporter: {
            select: {
              id: true,
              fullName: true,
              nickname: true,
            },
          },
          handledByPj: {
            select: {
              id: true,
              fullName: true,
              nickname: true,
            },
          },
          schedule: {
            include: {
              organization: { select: { id: true, name: true, type: true } },
              class: { select: { id: true, name: true } },
              targetClasses: {
                include: { class: { select: { id: true, name: true } } },
              },
              teachers: {
                include: {
                  teacher: {
                    select: { id: true, fullName: true, nickname: true },
                  },
                },
                orderBy: [{ isPrimary: 'desc' }, { isSubstitute: 'asc' }],
              },
              issueReports: {
                include: {
                  reporter: {
                    select: { id: true, fullName: true, nickname: true },
                  },
                },
                orderBy: { createdAt: 'desc' },
              },
            },
          },
        },
      }),
      prisma.user.findUnique({
        where: { id: verified.pjUserId },
        select: {
          id: true,
          fullName: true,
          nickname: true,
          status: true,
          organizationId: true,
          roles: { select: { role: true } },
        },
      }),
    ]);

    if (!report || !pjUser || pjUser.status !== 'ACTIVE') {
      return {
        success: false,
        error: 'Data laporan kendala atau akun PJ peninjau tidak ditemukan.',
      };
    }

    const pjRoleCodes = pjUser.roles.map((r) => r.role);
    const isPj = pjRoleCodes.some((r) => MANAGER_ROLES.includes(r));
    if (!isPj) {
      return {
        success: false,
        error: 'Akun Anda tidak lagi memiliki wewenang PJ Wilayah.',
      };
    }

    const scopedOrgIds = await getScopedOrganizationIds(
      pjRoleCodes,
      pjUser.organizationId || null
    );
    if (
      scopedOrgIds !== null &&
      !scopedOrgIds.includes(report.schedule.organizationId)
    ) {
      return {
        success: false,
        error: 'Sesi pengajian berada di luar cakupan wilayah binaan Anda.',
      };
    }

    return {
      success: true,
      report,
      pjUser,
    };
  } catch (err: any) {
    console.error('Error in getIssueConfirmPageData:', err);
    return {
      success: false,
      error: 'Terjadi kesalahan saat memuat rincian laporan kendala.',
    };
  }
}

/**
 * 3. Mengambil daftar laporan kendala untuk halaman Inbox PJ terautentikasi (/jadwal/kendala).
 */
export async function getPjIssueReportsForCurrentUser() {
  const { authUser, dbUser } = await getEffectiveAuthUser();
  if (!authUser || !dbUser) {
    return { authorized: false as const, reports: [] };
  }

  const roleCodes = dbUser.roles.map((r) => r.role);
  const isPj = roleCodes.some((r) => MANAGER_ROLES.includes(r));
  if (!isPj) {
    return { authorized: false as const, reports: [] };
  }

  const scopedOrgIds = await getScopedOrganizationIds(
    roleCodes,
    dbUser.organizationId || null
  );

  const [reports, organizations] = await Promise.all([
    prisma.scheduleIssueReport.findMany({
      where: {
        schedule:
          scopedOrgIds !== null ? { organizationId: { in: scopedOrgIds } } : {},
      },
      include: {
        reporter: {
          select: {
            id: true,
            fullName: true,
            nickname: true,
          },
        },
        handledByPj: {
          select: {
            id: true,
            fullName: true,
            nickname: true,
          },
        },
        schedule: {
          select: {
            id: true,
            title: true,
            status: true,
            startTime: true,
            endTime: true,
            venuePlaceName: true,
            organizationId: true,
            organization: { select: { id: true, name: true, type: true } },
            class: { select: { id: true, name: true } },
            targetClasses: {
              include: { class: { select: { id: true, name: true } } },
            },
            teachers: {
              include: {
                teacher: {
                  select: { id: true, fullName: true, nickname: true },
                },
              },
              orderBy: [{ isPrimary: 'desc' }, { isSubstitute: 'asc' }],
            },
          },
        },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 150,
    }),
    prisma.organization.findMany({
      where: scopedOrgIds !== null ? { id: { in: scopedOrgIds } } : {},
      select: { id: true, name: true, type: true, parentId: true },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    }),
  ]);

  return {
    authorized: true as const,
    reports,
    organizations,
    roleCodes,
    pjUserId: dbUser.id,
    pjName: getBaseDisplayName(dbUser),
  };
}

/**
 * 4. Konfirmasi & eksekusi tindak lanjut laporan kendala oleh PJ (baik dari /jadwal/kendala maupun /kendala/konfirmasi/[token]).
 */
export async function resolveScheduleIssueReport(
  rawInput: z.input<typeof resolveIssueSchema>
): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  const parsed = resolveIssueSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { success: false, error: formatZodError(parsed.error) };
  }

  const input = parsed.data;

  try {
    const existingReport = await prisma.scheduleIssueReport.findUnique({
      where: { id: input.reportId },
      include: {
        reporter: {
          select: {
            id: true,
            fullName: true,
            nickname: true,
            gender: true,
            phoneNumber: true,
          },
        },
        schedule: {
          select: {
            id: true,
            title: true,
            startTime: true,
            endTime: true,
            venuePlaceName: true,
            status: true,
            organizationId: true,
            organization: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!existingReport) {
      return { success: false, error: 'Laporan kendala tidak ditemukan.' };
    }

    // Otorisasi PJ: prioritas token valid, fallback sesi login PJ terautentikasi
    let actorPj: { id: string; name: string } | null = null;

    if (input.token && input.token.trim()) {
      const verified = verifyIssueConfirmToken(input.token.trim());
      if (!verified.valid || !verified.reportId || !verified.pjUserId) {
        return {
          success: false,
          error:
            verified.error || 'Tautan konfirmasi tidak valid atau kedaluwarsa.',
        };
      }
      if (verified.reportId !== existingReport.id) {
        return {
          success: false,
          error: 'Tautan tidak sesuai dengan ID laporan kendala ini.',
        };
      }
      const tokenPj = await prisma.user.findUnique({
        where: { id: verified.pjUserId },
        select: {
          id: true,
          fullName: true,
          nickname: true,
          status: true,
          organizationId: true,
          roles: { select: { role: true } },
        },
      });
      if (!tokenPj || tokenPj.status !== 'ACTIVE') {
        return { success: false, error: 'Akun PJ peninjau tidak aktif.' };
      }
      const roleCodes = tokenPj.roles.map((r) => r.role);
      const isPj = roleCodes.some((r) => MANAGER_ROLES.includes(r));
      const scopedOrgIds = isPj
        ? await getScopedOrganizationIds(
            roleCodes,
            tokenPj.organizationId || null
          )
        : [];
      if (
        !isPj ||
        (scopedOrgIds !== null &&
          !scopedOrgIds.includes(existingReport.schedule.organizationId))
      ) {
        return {
          success: false,
          error: 'PJ tidak memiliki wewenang pada wilayah sesi pengajian ini.',
        };
      }
      actorPj = { id: tokenPj.id, name: getBaseDisplayName(tokenPj) };
    } else {
      const { authUser, dbUser } = await getEffectiveAuthUser();
      if (!authUser || !dbUser) {
        return {
          success: false,
          error: 'Anda harus masuk sebagai PJ Wilayah untuk menindaklanjuti.',
        };
      }
      const roleCodes = dbUser.roles.map((r) => r.role);
      const isPj = roleCodes.some((r) => MANAGER_ROLES.includes(r));
      const scopedOrgIds = isPj
        ? await getScopedOrganizationIds(roleCodes, dbUser.organizationId || null)
        : [];
      if (
        !isPj ||
        (scopedOrgIds !== null &&
          !scopedOrgIds.includes(existingReport.schedule.organizationId))
      ) {
        return {
          success: false,
          error: 'Anda tidak berwenang menindaklanjuti kendala pada wilayah ini.',
        };
      }
      actorPj = { id: dbUser.id, name: getBaseDisplayName(dbUser) };
    }

    // Validasi input kondisional sesuai keputusan PJ
    const oldStartTime = existingReport.schedule.startTime;
    let nextStartTime: Date | null = null;
    let nextEndTime: Date | null = null;
    let nextVenue: string | null = null;

    if (input.decision === 'APPLY_CHANGE_VENUE') {
      const trimmedVenue = input.newVenue?.trim();
      if (!trimmedVenue) {
        return {
          success: false,
          error: 'Nama tempat pengganti wajib diisi untuk aksi Ganti Tempat.',
        };
      }
      nextVenue = trimmedVenue;
    }

    if (input.decision === 'APPLY_RESCHEDULE') {
      if (!input.newDateStr || !input.newStartTimeStr || !input.newEndTimeStr) {
        return {
          success: false,
          error:
            'Tanggal, jam mulai, dan jam selesai baru wajib diisi untuk mengubah waktu sesi.',
        };
      }
      nextStartTime = new Date(
        parseWibDateTimeToUtcIso(input.newDateStr, input.newStartTimeStr)
      );
      nextEndTime = new Date(
        parseWibDateTimeToUtcIso(input.newDateStr, input.newEndTimeStr)
      );
      if (
        Number.isNaN(nextStartTime.getTime()) ||
        Number.isNaN(nextEndTime.getTime()) ||
        nextEndTime.getTime() <= nextStartTime.getTime()
      ) {
        return {
          success: false,
          error: 'Jam selesai baru harus lebih akhir dari jam mulai baru.',
        };
      }
    }

    const decisionMetaMap: Record<
      ResolveIssueDecision,
      {
        status: ScheduleIssueReportStatus;
        actionTaken: string;
        actionLabel: string;
        changeDescription: string | null;
      }
    > = {
      MARK_ACKNOWLEDGED: {
        status: ScheduleIssueReportStatus.ACKNOWLEDGED,
        actionTaken: 'SEDANG_DITINJAU',
        actionLabel: 'Sedang Ditinjau / Dikoordinasikan PJ',
        changeDescription: null,
      },
      RESOLVE_NO_CHANGE: {
        status: ScheduleIssueReportStatus.RESOLVED,
        actionTaken: 'CATATAN_DITANGANI',
        actionLabel: 'Ditangani Lapangan (Jadwal Tetap Berjalan)',
        changeDescription: null,
      },
      APPLY_CANCEL: {
        status: ScheduleIssueReportStatus.RESOLVED,
        actionTaken: 'SESI_DILIBURKAN',
        actionLabel: 'Sesi Diliburkan oleh PJ',
        changeDescription: `Sesi diliburkan oleh PJ terkait kendala (${
          input.resolutionNotes?.trim() || existingReport.description
        })`,
      },
      APPLY_CHANGE_VENUE: {
        status: ScheduleIssueReportStatus.RESOLVED,
        actionTaken: 'TEMPAT_DIGANTI',
        actionLabel: `Lokasi Dipindah ke ${nextVenue}`,
        changeDescription: `Perpindahan lokasi pengajian menjadi di ${nextVenue}`,
      },
      APPLY_RESCHEDULE: {
        status: ScheduleIssueReportStatus.RESOLVED,
        actionTaken: 'WAKTU_DIUBAH',
        actionLabel: 'Waktu Pelaksanaan Sesi Diperbarui PJ',
        changeDescription:
          nextStartTime && nextEndTime
            ? (() => {
                const f = formatSessionWibDisplay(nextStartTime, nextEndTime);
                return `Perubahan waktu sesi menjadi ${f.dayDate}, ${f.startTime} - ${f.endTime} WIB`;
              })()
            : 'Waktu sesi diperbarui',
      },
      REJECT: {
        status: ScheduleIssueReportStatus.REJECTED,
        actionTaken: 'TIDAK_DIUBAH',
        actionLabel: 'Tidak Memerlukan Perubahan Jadwal',
        changeDescription: null,
      },
    };

    const meta = decisionMetaMap[input.decision];
    const now = new Date();
    const cleanedNotes = input.resolutionNotes?.trim() || null;

    await prisma.$transaction(async (tx) => {
      await tx.scheduleIssueReport.update({
        where: { id: existingReport.id },
        data: {
          status: meta.status,
          pjActionTaken: meta.actionTaken,
          resolutionNotes: cleanedNotes,
          handledByPjId: actorPj.id,
          handledAt: now,
        },
      });

      const isScheduleModified =
        input.decision === 'APPLY_CANCEL' ||
        input.decision === 'APPLY_CHANGE_VENUE' ||
        input.decision === 'APPLY_RESCHEDULE';

      if (input.decision === 'APPLY_CANCEL') {
        await tx.schedule.update({
          where: { id: existingReport.scheduleId },
          data: { status: ScheduleStatus.CANCELLED },
        });
      } else if (input.decision === 'APPLY_CHANGE_VENUE' && nextVenue) {
        await tx.schedule.update({
          where: { id: existingReport.scheduleId },
          data: { venuePlaceName: nextVenue },
        });
      } else if (
        input.decision === 'APPLY_RESCHEDULE' &&
        nextStartTime &&
        nextEndTime
      ) {
        await tx.schedule.update({
          where: { id: existingReport.scheduleId },
          data: { startTime: nextStartTime, endTime: nextEndTime },
        });
      }

      // Bila jadwal langsung diubah/diliburkan oleh PJ, selesaikan juga laporan lain yang masih pending di sesi yang sama
      if (isScheduleModified) {
        await tx.scheduleIssueReport.updateMany({
          where: {
            scheduleId: existingReport.scheduleId,
            id: { not: existingReport.id },
            status: {
              in: [
                ScheduleIssueReportStatus.PENDING,
                ScheduleIssueReportStatus.ACKNOWLEDGED,
              ],
            },
          },
          data: {
            status: ScheduleIssueReportStatus.RESOLVED,
            pjActionTaken: meta.actionTaken,
            resolutionNotes:
              cleanedNotes ||
              `Diselesaikan bersamaan dengan tindakan PJ: ${meta.actionLabel}`,
            handledByPjId: actorPj.id,
            handledAt: now,
          },
        });
      }
    });

    // Opsional: Siarkan perubahan jadwal ke peserta melalui engine WhatsApp Hari-H
    let broadcastMessage = '';
    if (
      input.broadcastWhatsappToParticipants &&
      meta.changeDescription
    ) {
      const broadcastRes = await dispatchConfirmedScheduleChangeNotification({
        scheduleId: existingReport.scheduleId,
        changeDescription: meta.changeDescription,
      }).catch((err) => {
        console.error('Gagal menyiarkan perubahan jadwal dari kendala:', err);
        return { success: false, message: 'Gagal menyiarkan WA perubahan' };
      });
      if (broadcastRes.success) {
        broadcastMessage = ' Pengumuman perubahan jadwal telah disiarkan via WhatsApp.';
      }
    }

    // Kirim notifikasi hasil ke pelapor bila bukan sekadar ACKNOWLEDGED & pelapor punya nomor WA
    if (
      input.notifyReporter &&
      input.decision !== 'MARK_ACKNOWLEDGED' &&
      existingReport.reporter.phoneNumber &&
      existingReport.reporterUserId !== actorPj.id
    ) {
      const targetStart = nextStartTime || oldStartTime;
      const targetEnd = nextEndTime || existingReport.schedule.endTime;
      const { dayDate } = formatSessionWibDisplay(targetStart, targetEnd);
      const roleMeta = getReporterRoleMeta(existingReport.reporterRole);

      await sendScheduleIssueResolutionToReporterNotification({
        reporterPhone: existingReport.reporter.phoneNumber,
        reporterName: getBaseDisplayName(existingReport.reporter),
        reporterGender: existingReport.reporter.gender,
        reporterRoleLabel: roleMeta.label,
        scheduleId: existingReport.scheduleId,
        scheduleTitle: existingReport.schedule.title,
        dayDate,
        organizationName:
          existingReport.schedule.organization?.name || 'Wilayah',
        isRejected: input.decision === 'REJECT',
        pjName: actorPj.name,
        actionTakenLabel: meta.actionLabel,
        resolutionNotes: cleanedNotes,
        reportId: existingReport.id,
        reporterUserId: existingReport.reporterUserId,
      }).catch((err) =>
        console.error('Gagal mengirim notif penyelesaian kendala ke pelapor:', err)
      );
    }

    revalidateScheduleAndIssueTags(
      existingReport.scheduleId,
      nextStartTime ? [oldStartTime, nextStartTime] : [oldStartTime]
    );

    return {
      success: true,
      message: `Tindak lanjut "${meta.actionLabel}" berhasil disimpan.${broadcastMessage}`,
    };
  } catch (err: any) {
    console.error('Error in resolveScheduleIssueReport:', err);
    return {
      success: false,
      error: err?.message || 'Gagal memproses tindak lanjut laporan kendala.',
    };
  }
}
