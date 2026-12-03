import { unstable_cache } from 'next/cache';
import {
  AttendanceStatus,
  StudentAbsenceType,
  UserRole,
} from '@prisma/client';
import prisma from '@/lib/prisma';
import { CACHE_TAGS } from '@/lib/cache';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import type { RoleTabId, RoleTabItem } from '@/components/navigation/RoleNavTabs';
import {
  buildDisambiguatedDisplayNameMap,
  getBaseDisplayName,
} from '@/lib/student-name';
import { formatWibDateInput, parseWibDateTime } from '@/lib/schedule-wib';
import {
  getWibMonthDateRange,
  mergeScheduleItemsById,
  parseYearMonth,
} from './jadwal-window-utils';

export const JADWAL_LIST_INCLUDE = {
  teachers: {
    include: {
      teacher: {
        select: {
          id: true,
          fullName: true,
          nickname: true,
        },
      },
    },
  },
  organization: {
    select: {
      id: true,
      name: true,
      type: true,
    },
  },
  class: {
    select: {
      id: true,
      name: true,
      tierLevel: true,
      homeroomTeacherId: true,
      generation: {
        select: {
          name: true,
          code: true,
        },
      },
    },
  },
  targetClasses: {
    include: {
      class: {
        select: {
          id: true,
          name: true,
          tierLevel: true,
          homeroomTeacherId: true,
        },
      },
    },
  },
  targetGenerations: {
    include: {
      generation: {
        select: {
          id: true,
          name: true,
          code: true,
          color: true,
        },
      },
    },
  },
  scheduleMaterials: {
    include: {
      material: {
        select: {
          id: true,
          title: true,
        },
      },
    },
    orderBy: { slotIndex: 'asc' as const },
  },
  attendanceSessions: {
    select: {
      id: true,
      isActive: true,
      openedAt: true,
    },
    orderBy: { createdAt: 'desc' as const },
    take: 1,
  },
  issueReports: {
    where: {
      status: { in: ['PENDING', 'ACKNOWLEDGED'] as any },
    },
    select: {
      id: true,
      reporterUserId: true,
    },
  },
};

export interface ParentChildSummary {
  id: string;
  fullName: string;
  nickname?: string | null;
  displayName?: string | null;
  generationId?: string | null;
  organizationId?: string | null;
  parentOrgId?: string | null;
  classIds: string[];
}

export interface JadwalRoleConfigEntry {
  scheduleWhere: any;
  cacheScopeKey: string;
  canManage: boolean;
  canPropose: boolean;
  userTierLevel: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  headerTitle: string;
  headerSubtitle: string;
  personalStudentIds: string[];
  parentChildrenInfo?: ParentChildSummary[];
}

export interface BuiltJadwalContext {
  roleCodes: UserRole[];
  isManager: boolean;
  availableRoles: RoleTabItem[];
  scopedOrgIds: string[] | null;
  roleConfigs: Record<RoleTabId, JadwalRoleConfigEntry>;
}

/**
 * Membangun konfigurasi tab peran, scope organisasi, dan filter Prisma untuk pengguna `/jadwal` & `/api/jadwal/*`.
 */
export async function buildUserJadwalContext(
  userProfile: any,
  effectiveUserId: string
): Promise<BuiltJadwalContext> {
  const roleCodes = (userProfile?.roles.map((r: any) => r.role) || []) as UserRole[];
  const isPjDaerah =
    roleCodes.includes('PJ_DAERAH') || roleCodes.includes('ADMIN_MASTER');
  const isPjDesa = roleCodes.includes('PJ_DESA');
  const isPjKelompok = roleCodes.includes('PJ_KELOMPOK');
  const isManager = isPjDaerah || isPjDesa || isPjKelompok;

  const isTeacher =
    roleCodes.includes('PENGAJAR') ||
    roleCodes.includes('WALI_KELAS') ||
    Boolean(userProfile?.homeroomClasses?.length) ||
    Boolean(userProfile?.scheduleAssignments?.length);

  const isParent =
    roleCodes.includes('ORANG_TUA') || Boolean(userProfile?.children?.length);

  const isSantri =
    roleCodes.includes('SANTRI') ||
    (Boolean(userProfile?.generationId) &&
      Boolean(userProfile?.organizationId) &&
      !isManager &&
      !isTeacher);

  const availableRoles: RoleTabItem[] = [];

  if (isManager) {
    let badge = 'PJ Wilayah';
    if (roleCodes.includes('ADMIN_MASTER')) badge = 'Admin Master';
    else if (roleCodes.includes('PJ_DAERAH')) badge = 'PJ Daerah';
    else if (roleCodes.includes('PJ_DESA')) badge = 'PJ Desa';
    else if (roleCodes.includes('PJ_KELOMPOK')) badge = 'PJ Kelompok';

    availableRoles.push({
      id: 'manage',
      label: 'Kelola Jadwal Wilayah',
      roleTitle: 'Pengurus Wilayah',
      badge,
      subtitle: 'Kalender sesi pengajian, badal & presensi wilayah',
      iconName: 'ShieldCheck',
      colorTheme: 'emerald',
      href: '/jadwal?role=manage',
    });
  }

  if (isTeacher) {
    availableRoles.push({
      id: 'teacher',
      label: 'Jadwal Mengajar Saya',
      roleTitle: 'Pengajar & Badal',
      badge: 'Pengajar',
      subtitle: 'Sesi pengampu, kesiapan badal & buka QR kelas',
      iconName: 'GraduationCap',
      colorTheme: 'teal',
      href: '/jadwal?role=teacher',
    });
  }

  if (isParent) {
    availableRoles.push({
      id: 'parent',
      label: 'Jadwal Pengajian Anak',
      roleTitle: 'Orang Tua / Wali',
      badge: 'Orang Tua',
      subtitle: 'Kalender jadwal pengajian kelas ananda',
      iconName: 'Heart',
      colorTheme: 'indigo',
      href: '/jadwal?role=parent',
    });
  }

  if (isSantri) {
    availableRoles.push({
      id: 'student',
      label: 'Jadwal Pengajian Saya',
      roleTitle: 'Santri Binaan',
      badge: 'Santri',
      subtitle: 'Jadwal kelas pengajian & agenda umum santri',
      iconName: 'Calendar',
      colorTheme: 'amber',
      href: '/jadwal?role=student',
    });
  }

  if (availableRoles.length === 0) {
    availableRoles.push({
      id: 'manage',
      label: 'Jadwal Pengajian',
      roleTitle: 'Pengguna Sistem',
      badge: 'Umum',
      subtitle: 'Kalender sesi pengajian dan agenda kegiatan',
      iconName: 'Calendar',
      colorTheme: 'emerald',
      href: '/jadwal?role=manage',
    });
  }

  const scopedOrgIds = isManager
    ? await getScopedOrganizationIds(roleCodes, userProfile?.organizationId || null)
    : null;

  let parentChildrenInfo: ParentChildSummary[] = [];
  let allChildClassIds: string[] = [];
  let allChildOrgIds: string[] = [];
  let allChildGenerationIds: string[] = [];

  if (isParent && userProfile?.children && userProfile.children.length > 0) {
    const childClassResults: Array<Array<{ id: string }>> = await Promise.all(
      userProfile.children.map((rel: any) => {
        const student = rel.student;
        return prisma.class.findMany({
          where: {
            generationId: student.generationId || undefined,
            OR: [
              { organizationId: student.organizationId || undefined },
              { organizationId: student.organization?.parentId || undefined },
            ],
          },
          select: { id: true },
        });
      })
    );

    allChildClassIds = childClassResults.flat().map((c: { id: string }) => c.id);
    const childDisplayMap = buildDisambiguatedDisplayNameMap(
      userProfile.children.map((rel: any) => rel.student)
    );

    parentChildrenInfo = userProfile.children.map((rel: any, idx: number) => ({
      id: rel.student.id,
      fullName: rel.student.fullName,
      nickname: rel.student.nickname,
      displayName:
        childDisplayMap.get(rel.student.id) || getBaseDisplayName(rel.student),
      generationId: rel.student.generationId,
      organizationId: rel.student.organizationId,
      parentOrgId: rel.student.organization?.parentId,
      classIds: childClassResults[idx]?.map((c: { id: string }) => c.id) || [],
    }));

    allChildOrgIds = Array.from(
      new Set(
        userProfile.children
          .flatMap((rel: any) => [
            rel.student.organizationId,
            rel.student.organization?.parentId,
          ])
          .filter(Boolean) as string[]
      )
    );

    allChildGenerationIds = Array.from(
      new Set(
        userProfile.children
          .map((rel: any) => rel.student.generationId)
          .filter(Boolean) as string[]
      )
    );
  }

  let studentClassIds: string[] = [];
  if (isSantri) {
    const studentClasses = await prisma.class.findMany({
      where: {
        generationId: userProfile?.generationId || undefined,
        OR: [
          { organizationId: userProfile?.organizationId || undefined },
          { organizationId: userProfile?.organization?.parentId || undefined },
        ],
      },
      select: { id: true },
    });
    studentClassIds = studentClasses.map((c) => c.id);
  }

  const manageScopeKey =
    scopedOrgIds !== null ? `orgs:${[...scopedOrgIds].sort().join(',')}` : 'orgs:ALL';

  const roleConfigs: Record<RoleTabId, JadwalRoleConfigEntry> = {
    manage: {
      scheduleWhere:
        scopedOrgIds !== null ? { organizationId: { in: scopedOrgIds } } : {},
      cacheScopeKey: manageScopeKey,
      canManage: isManager,
      canPropose: isManager || isTeacher,
      userTierLevel: isPjDaerah
        ? 'DAERAH'
        : isPjDesa
          ? 'DESA'
          : isPjKelompok
            ? 'KELOMPOK'
            : (userProfile?.organization?.type as any) || null,
      headerTitle: 'Kelola Jadwal Pengajian Wilayah',
      headerSubtitle: `Kalender sesi pengajian, alokasi ustadz, dan delegasi badal di lingkungan ${
        userProfile?.organization?.name || 'wilayah binaan'
      }.`,
      personalStudentIds: [],
    },
    teacher: {
      scheduleWhere: {
        OR: [
          {
            teachers: { some: { teacherId: effectiveUserId } },
            OR: [{ approvalStatus: 'APPROVED' }, { approvalStatus: null }],
          },
          { requestedByUserId: effectiveUserId },
          ...((userProfile?.homeroomClasses || []).length > 0
            ? [
                {
                  AND: [
                    {
                      OR: [
                        {
                          classId: {
                            in: (userProfile?.homeroomClasses || []).map(
                              (c: any) => c.id
                            ),
                          },
                        },
                        {
                          targetClasses: {
                            some: {
                              classId: {
                                in: (userProfile?.homeroomClasses || []).map(
                                  (c: any) => c.id
                                ),
                              },
                            },
                          },
                        },
                      ],
                    },
                    {
                      OR: [
                        { approvalStatus: 'APPROVED' },
                        { approvalStatus: null },
                      ],
                    },
                  ],
                },
              ]
            : []),
        ],
      },
      cacheScopeKey: `teacher:${effectiveUserId}`,
      canManage: false,
      canPropose: isManager || isTeacher,
      userTierLevel: (userProfile?.organization?.type as any) || null,
      headerTitle: 'Jadwal Mengajar & Kelas Binaan',
      headerSubtitle:
        'Kalender sesi pengajian yang Anda ampu sebagai Ustadz utama atau badal, serta sesi aktif kelas binaan Anda.',
      personalStudentIds: [],
    },
    parent: {
      scheduleWhere: {
        AND: [
          { OR: [{ approvalStatus: null }, { approvalStatus: 'APPROVED' }] },
          {
            OR: [
              ...(allChildClassIds.length > 0
                ? [
                    { classId: { in: allChildClassIds } },
                    { targetClasses: { some: { classId: { in: allChildClassIds } } } },
                  ]
                : []),
              ...(allChildGenerationIds.length > 0
                ? [
                    {
                      targetGenerations: {
                        some: { generationId: { in: allChildGenerationIds } },
                      },
                    },
                  ]
                : []),
              {
                classId: null,
                targetClasses: { none: {} },
                targetGenerations: { none: {} },
                organizationId: { in: allChildOrgIds },
              },
            ],
          },
        ],
      },
      cacheScopeKey: `parent:${effectiveUserId}`,
      canManage: false,
      canPropose: false,
      userTierLevel: null,
      headerTitle: 'Jadwal Pengajian Anak',
      headerSubtitle:
        'Pantau jadwal sesi pengajian kelas ananda dan agenda kegiatan pengajian keluarga.',
      personalStudentIds: parentChildrenInfo.map((c) => c.id),
      parentChildrenInfo,
    },
    student: {
      scheduleWhere: {
        AND: [
          { OR: [{ approvalStatus: null }, { approvalStatus: 'APPROVED' }] },
          {
            OR: [
              ...(studentClassIds.length > 0
                ? [
                    { classId: { in: studentClassIds } },
                    { targetClasses: { some: { classId: { in: studentClassIds } } } },
                  ]
                : []),
              ...(userProfile?.generationId
                ? [
                    {
                      targetGenerations: {
                        some: { generationId: userProfile.generationId },
                      },
                    },
                  ]
                : []),
              {
                classId: null,
                targetClasses: { none: {} },
                targetGenerations: { none: {} },
                organizationId: {
                  in: [
                    userProfile?.organizationId,
                    userProfile?.organization?.parentId,
                    userProfile?.organization?.parent?.parentId,
                  ].filter(Boolean) as string[],
                },
              },
            ],
          },
        ],
      },
      cacheScopeKey: `student:${effectiveUserId}`,
      canManage: false,
      canPropose: false,
      userTierLevel: null,
      headerTitle: 'Jadwal Pengajian Saya',
      headerSubtitle:
        'Jadwal sesi pengajian kelas Anda dan agenda pengajian umum di lingkungan wilayah Anda.',
      personalStudentIds: [effectiveUserId],
    },
  };

  return {
    roleCodes,
    isManager,
    availableRoles,
    scopedOrgIds,
    roleConfigs,
  };
}

async function fetchPersonalAttendanceCached(params: {
  scheduleIds: string[];
  studentIds: string[];
  cacheMonths: string[];
}) {
  if (params.scheduleIds.length === 0 || params.studentIds.length === 0) {
    return {
      records: [] as Array<{
        studentId: string;
        status: AttendanceStatus;
        scheduleId: string;
      }>,
      pendingAbsences: [] as Array<{
        studentId: string;
        scheduleId: string;
        absenceType: StudentAbsenceType;
      }>,
    };
  }

  const sortedStudents = [...params.studentIds].sort();
  const sortedSchedules = [...params.scheduleIds].sort();
  const tags: string[] = [
    CACHE_TAGS.JADWAL_PAGE,
    ...sortedStudents.map((id) => CACHE_TAGS.jadwalAttendanceUser(id)),
    ...params.cacheMonths.map((ym) => CACHE_TAGS.jadwalMonth(ym)),
  ];

  return unstable_cache(
    async (studentIds: string[], scheduleIds: string[]) => {
      const [rawRecords, rawPending] = await Promise.all([
        prisma.attendanceRecord.findMany({
          where: {
            studentId: { in: studentIds },
            session: { scheduleId: { in: scheduleIds } },
          },
          select: {
            studentId: true,
            status: true,
            session: { select: { scheduleId: true } },
          },
          orderBy: { updatedAt: 'desc' },
        }),
        prisma.studentAbsenceRequest.findMany({
          where: {
            studentId: { in: studentIds },
            scheduleId: { in: scheduleIds },
            status: 'PENDING',
          },
          select: {
            studentId: true,
            scheduleId: true,
            absenceType: true,
          },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      return {
        records: rawRecords.map((r) => ({
          studentId: r.studentId,
          status: r.status,
          scheduleId: r.session.scheduleId,
        })),
        pendingAbsences: rawPending,
      };
    },
    [
      'jadwal:personal-attendance:v1',
      sortedStudents.join(','),
      params.cacheMonths.join(','),
    ],
    { revalidate: 60, tags }
  )(sortedStudents, sortedSchedules);
}

/**
 * Menggabungkan relasi kelas, santri terhubung, status absensi personal, & ringkasan kendala
 * tanpa membocorkan ID pelapor pengguna lain.
 */
async function enrichSchedulesForClient(params: {
  rawSchedules: any[];
  roleId: RoleTabId;
  actorUserId: string;
  personalStudentIds: string[];
  parentChildrenInfo?: ParentChildSummary[];
  cacheMonths: string[];
}) {
  const {
    rawSchedules,
    roleId,
    actorUserId,
    personalStudentIds,
    parentChildrenInfo,
    cacheMonths,
  } = params;

  const scheduleIds = rawSchedules.map((s) => s.id);
  const needsPersonalAttendance =
    (roleId === 'student' || roleId === 'parent') &&
    personalStudentIds.length > 0 &&
    scheduleIds.length > 0;

  const personalData = needsPersonalAttendance
    ? await fetchPersonalAttendanceCached({
        scheduleIds,
        studentIds: personalStudentIds,
        cacheMonths,
      })
    : { records: [], pendingAbsences: [] };

  const recordMap = new Map<string, AttendanceStatus>();
  for (const r of personalData.records) {
    const key = `${r.scheduleId}:${r.studentId}`;
    if (!recordMap.has(key)) {
      recordMap.set(key, r.status);
    }
  }

  const pendingAbsenceMap = new Map<string, StudentAbsenceType>();
  for (const p of personalData.pendingAbsences) {
    const key = `${p.scheduleId}:${p.studentId}`;
    if (!pendingAbsenceMap.has(key)) {
      pendingAbsenceMap.set(key, p.absenceType);
    }
  }

  return rawSchedules.map((sch) => {
    const connectedClasses: string[] = [];
    if (sch.class?.name && !connectedClasses.includes(sch.class.name)) {
      connectedClasses.push(sch.class.name);
    }
    if (sch.targetClasses) {
      for (const tc of sch.targetClasses) {
        if (tc.class?.name && !connectedClasses.includes(tc.class.name)) {
          connectedClasses.push(tc.class.name);
        }
      }
    }

    let connectedStudents: Array<{
      id: string;
      fullName: string;
      nickname?: string | null;
      displayName?: string | null;
    }> = [];

    if (roleId === 'parent' && parentChildrenInfo && parentChildrenInfo.length > 0) {
      const scheduleClassIds = new Set<string>();
      if (sch.class?.id) scheduleClassIds.add(sch.class.id);
      if (sch.targetClasses) {
        for (const tc of sch.targetClasses) {
          if (tc.class?.id) scheduleClassIds.add(tc.class.id);
        }
      }

      const scheduleGenIds = new Set<string>();
      if (sch.targetGenerations) {
        for (const tg of sch.targetGenerations) {
          if (tg.generation?.id) scheduleGenIds.add(tg.generation.id);
        }
      }

      const isGeneral = scheduleClassIds.size === 0 && scheduleGenIds.size === 0;

      for (const child of parentChildrenInfo) {
        const classMatched = child.classIds.some((cId) => scheduleClassIds.has(cId));
        if (classMatched) {
          connectedStudents.push({
            id: child.id,
            fullName: child.fullName,
            nickname: child.nickname,
            displayName: child.displayName,
          });
          continue;
        }

        const genMatched =
          child.generationId && scheduleGenIds.has(child.generationId);
        if (genMatched) {
          connectedStudents.push({
            id: child.id,
            fullName: child.fullName,
            nickname: child.nickname,
            displayName: child.displayName,
          });
          continue;
        }

        if (
          isGeneral &&
          (sch.organizationId === child.organizationId ||
            sch.organizationId === child.parentOrgId)
        ) {
          connectedStudents.push({
            id: child.id,
            fullName: child.fullName,
            nickname: child.nickname,
            displayName: child.displayName,
          });
          continue;
        }
      }

      if (connectedStudents.length === 0 && parentChildrenInfo.length === 1) {
        connectedStudents.push({
          id: parentChildrenInfo[0].id,
          fullName: parentChildrenInfo[0].fullName,
          nickname: parentChildrenInfo[0].nickname,
          displayName: parentChildrenInfo[0].displayName,
        });
      }
    }

    const activeIssueReports: Array<{ id: string; reporterUserId: string }> =
      sch.issueReports || [];
    const pendingIssueCount = activeIssueReports.length;
    const hasOwnPendingIssue = activeIssueReports.some(
      (ir) => ir.reporterUserId === actorUserId
    );

    const personalAttendanceStatus =
      roleId === 'student'
        ? (recordMap.get(`${sch.id}:${actorUserId}`) ?? null)
        : null;
    const pendingAbsenceType =
      roleId === 'student'
        ? (pendingAbsenceMap.get(`${sch.id}:${actorUserId}`) ?? null)
        : null;

    const childrenAttendance =
      roleId === 'parent'
        ? connectedStudents.map((child) => ({
            studentId: child.id,
            status: recordMap.get(`${sch.id}:${child.id}`) ?? null,
            pendingAbsenceType:
              pendingAbsenceMap.get(`${sch.id}:${child.id}`) ?? null,
          }))
        : undefined;

    const { issueReports: _omitIssueReports, ...restSchedule } = sch;

    return {
      ...restSchedule,
      connectedStudents,
      connectedClasses,
      personalAttendanceStatus,
      pendingAbsenceType,
      childrenAttendance,
      pendingIssueCount,
      hasOwnPendingIssue,
    };
  });
}

async function fetchSingleMonthRawSchedulesCached(params: {
  roleId: RoleTabId;
  cacheScopeKey: string;
  yearMonth: string;
  scheduleWhere: any;
}) {
  const { startUtc, endUtc } = getWibMonthDateRange(params.yearMonth);

  return unstable_cache(
    async () => {
      return prisma.schedule.findMany({
        where: {
          AND: [
            params.scheduleWhere,
            {
              startTime: {
                gte: startUtc,
                lte: endUtc,
              },
            },
          ],
        },
        include: JADWAL_LIST_INCLUDE,
        orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
      });
    },
    ['jadwal:month-v1', params.roleId, params.cacheScopeKey, params.yearMonth],
    {
      revalidate: 180,
      tags: [
        CACHE_TAGS.UPCOMING_SCHEDULE,
        CACHE_TAGS.JADWAL_PAGE,
        CACHE_TAGS.JADWAL_ISSUES,
        CACHE_TAGS.jadwalMonth(params.yearMonth),
      ],
    }
  )();
}

/**
 * Mengambil kumpulan jadwal untuk daftar `YYYY-MM` tertentu dengan Data Cache per-bulan
 * dan status presensi personal yang ter-tag per santri/orang tua.
 */
export async function getCachedRoleSchedulesForMonths(params: {
  roleId: RoleTabId;
  config: JadwalRoleConfigEntry;
  actorUserId: string;
  yearMonths: string[];
}) {
  const normalizedMonths = Array.from(
    new Set(
      params.yearMonths
        .map((ym) => parseYearMonth(ym)?.key)
        .filter((v): v is string => Boolean(v))
    )
  ).slice(0, 6);

  const monthResults = await Promise.all(
    normalizedMonths.map((ym) =>
      fetchSingleMonthRawSchedulesCached({
        roleId: params.roleId,
        cacheScopeKey: params.config.cacheScopeKey,
        yearMonth: ym,
        scheduleWhere: params.config.scheduleWhere,
      })
    )
  );

  const rawMerged = monthResults.flat();
  const enriched = await enrichSchedulesForClient({
    rawSchedules: rawMerged,
    roleId: params.roleId,
    actorUserId: params.actorUserId,
    personalStudentIds: params.config.personalStudentIds,
    parentChildrenInfo: params.config.parentChildrenInfo,
    cacheMonths: normalizedMonths,
  });

  return {
    loadedMonths: normalizedMonths,
    schedules: mergeScheduleItemsById([], enriched as any[]),
  };
}

/**
 * Query cursor-pagination (Keyset `(startTime, id)`) untuk mode Agenda (`PAST`, `UPCOMING`, `ALL`),
 * bebas halaman kosong walau ada bulan tanpa sesi.
 */
export async function fetchAgendaCursorSchedules(params: {
  roleId: RoleTabId;
  config: JadwalRoleConfigEntry;
  actorUserId: string;
  timeRange: 'UPCOMING' | 'PAST' | 'ALL';
  cursorStartTimeIso?: string | null;
  cursorId?: string | null;
  limit?: number;
}) {
  const safeLimit = Math.min(Math.max(5, params.limit ?? 20), 40);
  const todayWibStr = formatWibDateInput(new Date());
  const startOfTodayWib = parseWibDateTime(todayWibStr, '00:00:00');

  const whereClauses: any[] = [params.config.scheduleWhere];

  if (params.timeRange === 'UPCOMING') {
    whereClauses.push({ endTime: { gte: startOfTodayWib } });
  } else if (params.timeRange === 'PAST') {
    whereClauses.push({ endTime: { lt: startOfTodayWib } });
  }

  if (params.cursorStartTimeIso && params.cursorId) {
    const cursorDate = new Date(params.cursorStartTimeIso);
    if (!Number.isNaN(cursorDate.getTime())) {
      if (params.timeRange === 'PAST') {
        whereClauses.push({
          OR: [
            { startTime: { lt: cursorDate } },
            { startTime: cursorDate, id: { lt: params.cursorId } },
          ],
        });
      } else {
        whereClauses.push({
          OR: [
            { startTime: { gt: cursorDate } },
            { startTime: cursorDate, id: { gt: params.cursorId } },
          ],
        });
      }
    }
  }

  const rows = await prisma.schedule.findMany({
    where: { AND: whereClauses },
    include: JADWAL_LIST_INCLUDE,
    orderBy:
      params.timeRange === 'PAST'
        ? [{ startTime: 'desc' }, { id: 'desc' }]
        : [{ startTime: 'asc' }, { id: 'asc' }],
    take: safeLimit + 1,
  });

  const hasMore = rows.length > safeLimit;
  const slicedRows = hasMore ? rows.slice(0, safeLimit) : rows;
  const coveredMonths = Array.from(
    new Set(
      slicedRows.map((r) => formatWibDateInput(r.startTime).slice(0, 7))
    )
  );

  const enriched = await enrichSchedulesForClient({
    rawSchedules: slicedRows,
    roleId: params.roleId,
    actorUserId: params.actorUserId,
    personalStudentIds: params.config.personalStudentIds,
    parentChildrenInfo: params.config.parentChildrenInfo,
    cacheMonths: coveredMonths,
  });

  const lastRow = slicedRows[slicedRows.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? {
          cursorStartTime:
            lastRow.startTime instanceof Date
              ? lastRow.startTime.toISOString()
              : String(lastRow.startTime),
          cursorId: lastRow.id,
        }
      : null;

  return {
    items: enriched,
    hasMore,
    nextCursor,
  };
}

/**
 * Mengambil jumlah laporan kendala aktif (`PENDING` / `ACKNOWLEDGED`) dalam wilayah PJ (ter-cache).
 */
export async function getCachedPendingScheduleIssuesCount(params: {
  isManager: boolean;
  scopedOrgIds: string[] | null;
}): Promise<number> {
  if (!params.isManager) return 0;

  const orgScopeKey =
    params.scopedOrgIds !== null
      ? [...params.scopedOrgIds].sort().join(',')
      : 'ALL';

  return unstable_cache(
    async () => {
      return prisma.scheduleIssueReport.count({
        where: {
          status: { in: ['PENDING', 'ACKNOWLEDGED'] },
          ...(params.scopedOrgIds !== null
            ? { schedule: { organizationId: { in: params.scopedOrgIds } } }
            : {}),
        },
      });
    },
    ['jadwal:pending-issues-count:v1', orgScopeKey],
    {
      revalidate: 120,
      tags: [CACHE_TAGS.JADWAL_ISSUES, CACHE_TAGS.JADWAL_PAGE],
    }
  )();
}
