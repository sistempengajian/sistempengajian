import { UserRole } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getEffectiveAuthUser } from '@/lib/auth';
import { getScopedOrganizationIds } from '@/lib/scoped-access';

export interface ScopedClassInfo {
  id: string;
  name: string;
  organizationId: string;
  generationId: string;
  organizationName: string;
  generationName: string;
  generationMinAge: number;
  isHomeroom: boolean;
}

export interface CallerAnalyticsContext {
  user: {
    id: string;
    fullName: string;
    nickname?: string | null;
    avatarUrl: string | null;
    organizationId: string | null;
    generationId: string | null;
    generationName: string | null;
    roleCodes: UserRole[];
  };
  isAdminMaster: boolean;
  isPjDaerah: boolean;
  isPjDesa: boolean;
  isPjKelompok: boolean;
  isManager: boolean;
  isTeacher: boolean;
  isParent: boolean;
  isStudent: boolean;
  scopedOrgIds: string[] | null; // null berarti akses seluruh organisasi (ADMIN_MASTER)
  allOrgsById: Map<string, { id: string; name: string; type: string; parentId: string | null }>;
  orgAncestorsById: Map<string, string[]>;
  teacherClasses: ScopedClassInfo[];
  teacherClassPairSet: Set<string>; // `${organizationId}:${generationId}`
  teacherWilayahOrgIds: Set<string>;
  childStudentIds: Set<string>;
}

/**
 * Helper pure: kumpulkan seluruh anak/cucu organisasi dari adjacency map.
 */
function collectDescendants(
  rootId: string,
  childrenMap: Map<string, string[]>
): string[] {
  const visited = new Set<string>();
  const stack = [rootId];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (visited.has(curr)) continue;
    visited.add(curr);
    const children = childrenMap.get(curr) || [];
    for (const c of children) {
      stack.push(c);
    }
  }
  return Array.from(visited);
}

/**
 * Resolves caller identity strictly from server session (`getEffectiveAuthUser`)
 * and builds cascading RBAC + Teacher (Homeroom & ScheduleTeacher) + Parent boundaries.
 * Never trusts an arbitrary unauthenticated `userId` parameter.
 */
export async function resolveCallerAnalyticsContext(
  expectedUserId?: string
): Promise<CallerAnalyticsContext> {
  const { authUser, dbUser, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !dbUser) {
    throw new Error('Unauthorized: Silakan login terlebih dahulu.');
  }

  if (
    expectedUserId &&
    expectedUserId !== dbUser.id &&
    expectedUserId !== effectiveUserId &&
    expectedUserId !== authUser.id
  ) {
    throw new Error('Forbidden: ID pengguna tidak sesuai sesi aktif.');
  }

  const [user, allOrgsRaw] = await Promise.all([
    prisma.user.findUnique({
      where: { id: dbUser.id },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        avatarUrl: true,
        organizationId: true,
        generationId: true,
        generation: { select: { name: true, minAge: true } },
        roles: { select: { role: true } },
        children: { select: { studentUserId: true } },
        homeroomClasses: {
          include: {
            organization: { select: { name: true } },
            generation: { select: { name: true, minAge: true } },
          },
          orderBy: [{ generation: { minAge: 'asc' } }, { name: 'asc' }],
        },
        scheduleAssignments: {
          where: {
            schedule: {
              status: { not: 'CANCELLED' },
            },
          },
          select: {
            schedule: {
              select: {
                id: true,
                classId: true,
                organizationId: true,
                targetClasses: { select: { classId: true } },
                targetGenerations: { select: { generationId: true } },
              },
            },
          },
        },
        markedAttendances: {
          where: {
            session: {
              schedule: {
                status: { not: 'CANCELLED' },
              },
            },
          },
          select: {
            student: {
              select: {
                organizationId: true,
                generationId: true,
              },
            },
            session: {
              select: {
                schedule: {
                  select: {
                    id: true,
                    classId: true,
                    organizationId: true,
                    targetClasses: { select: { classId: true } },
                    targetGenerations: { select: { generationId: true } },
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.organization.findMany({
      select: { id: true, name: true, type: true, parentId: true },
    }),
  ]);

  if (!user) {
    throw new Error('Pengguna tidak ditemukan.');
  }

  const allOrgsById = new Map(allOrgsRaw.map((o) => [o.id, o]));
  const orgChildrenMap = new Map<string, string[]>();
  allOrgsRaw.forEach((o) => {
    if (o.parentId) {
      if (!orgChildrenMap.has(o.parentId)) orgChildrenMap.set(o.parentId, []);
      orgChildrenMap.get(o.parentId)!.push(o.id);
    }
  });

  const orgAncestorsById = new Map<string, string[]>();
  allOrgsRaw.forEach((o) => {
    const chain: string[] = [];
    let curr: typeof o | undefined = o;
    const seen = new Set<string>();
    while (curr && !seen.has(curr.id)) {
      seen.add(curr.id);
      chain.push(curr.id);
      curr = curr.parentId ? allOrgsById.get(curr.parentId) : undefined;
    }
    orgAncestorsById.set(o.id, chain);
  });

  const roleCodes = user.roles.map((r) => r.role);
  const isAdminMaster = roleCodes.includes('ADMIN_MASTER');
  const isPjDaerah = roleCodes.includes('PJ_DAERAH');
  const isPjDesa = roleCodes.includes('PJ_DESA');
  const isPjKelompok = roleCodes.includes('PJ_KELOMPOK');
  const isManager = isAdminMaster || isPjDaerah || isPjDesa || isPjKelompok;

  const isParent = roleCodes.includes('ORANG_TUA') || user.children.length > 0;
  const isStudent = roleCodes.includes('SANTRI');

  const hasExplicitTeacherRole =
    roleCodes.includes('PENGAJAR') || roleCodes.includes('WALI_KELAS');
  const isTeacher =
    hasExplicitTeacherRole ||
    user.homeroomClasses.length > 0 ||
    user.scheduleAssignments.length > 0 ||
    user.markedAttendances.length > 0;

  const scopedOrgIds = await getScopedOrganizationIds(roleCodes, user.organizationId);

  // Kumpulkan seluruh cakupan kelas guru (Wali Kelas + ScheduleTeacher + Riwayat Pengisian Presensi/Badal)
  const homeroomClassIdSet = new Set(user.homeroomClasses.map((c) => c.id));
  const assignedClassIds = new Set<string>(homeroomClassIdSet);
  const teacherOrgGenConditions: Array<{ organizationId: string; generationId: string }> = [];
  const teacherClassPairSet = new Set<string>();
  const teacherWilayahOrgIds = new Set<string>();

  user.homeroomClasses.forEach((c) => {
    teacherClassPairSet.add(`${c.organizationId}:${c.generationId}`);
  });

  user.scheduleAssignments.forEach(({ schedule }) => {
    if (!schedule) return;
    if (schedule.classId) {
      assignedClassIds.add(schedule.classId);
    }
    schedule.targetClasses.forEach((tc) => {
      assignedClassIds.add(tc.classId);
    });
    if (schedule.targetGenerations.length > 0) {
      const descOrgs = collectDescendants(schedule.organizationId, orgChildrenMap);
      descOrgs.forEach((orgId) => {
        schedule.targetGenerations.forEach((tg) => {
          const pairKey = `${orgId}:${tg.generationId}`;
          if (!teacherClassPairSet.has(pairKey)) {
            teacherClassPairSet.add(pairKey);
            teacherOrgGenConditions.push({
              organizationId: orgId,
              generationId: tg.generationId,
            });
          }
        });
      });
    }
    if (
      !schedule.classId &&
      schedule.targetClasses.length === 0 &&
      schedule.targetGenerations.length === 0
    ) {
      const descOrgs = collectDescendants(schedule.organizationId, orgChildrenMap);
      descOrgs.forEach((orgId) => teacherWilayahOrgIds.add(orgId));
    }
  });

  // Gabungkan kelas dari riwayat pengisian presensi/badal pengajar (AttendanceRecord.markedByUserId)
  user.markedAttendances.forEach((att) => {
    const sched = att.session?.schedule;
    if (sched?.classId) {
      assignedClassIds.add(sched.classId);
    }
    sched?.targetClasses.forEach((tc) => {
      assignedClassIds.add(tc.classId);
    });
    if (att.student?.organizationId && att.student?.generationId) {
      const pairKey = `${att.student.organizationId}:${att.student.generationId}`;
      if (!teacherClassPairSet.has(pairKey)) {
        teacherClassPairSet.add(pairKey);
        teacherOrgGenConditions.push({
          organizationId: att.student.organizationId,
          generationId: att.student.generationId,
        });
      }
    }
  });

  let teacherClasses: ScopedClassInfo[] = user.homeroomClasses.map((c) => ({
    id: c.id,
    name: c.name,
    organizationId: c.organizationId,
    generationId: c.generationId,
    organizationName: c.organization.name,
    generationName: c.generation.name,
    generationMinAge: c.generation.minAge,
    isHomeroom: true,
  }));

  if (
    assignedClassIds.size > user.homeroomClasses.length ||
    teacherOrgGenConditions.length > 0 ||
    teacherWilayahOrgIds.size > 0
  ) {
    const extraOr: any[] = [];
    if (assignedClassIds.size > 0) {
      extraOr.push({ id: { in: Array.from(assignedClassIds) } });
    }
    if (teacherOrgGenConditions.length > 0) {
      extraOr.push({ OR: teacherOrgGenConditions });
    }
    if (teacherWilayahOrgIds.size > 0) {
      extraOr.push({ organizationId: { in: Array.from(teacherWilayahOrgIds) } });
    }

    const foundTeacherClasses = await prisma.class.findMany({
      where: { OR: extraOr },
      include: {
        organization: { select: { name: true } },
        generation: { select: { name: true, minAge: true } },
      },
      orderBy: [{ generation: { minAge: 'asc' } }, { name: 'asc' }],
    });

    const classMap = new Map<string, ScopedClassInfo>();
    teacherClasses.forEach((tc) => classMap.set(tc.id, tc));
    foundTeacherClasses.forEach((c) => {
      teacherClassPairSet.add(`${c.organizationId}:${c.generationId}`);
      if (!classMap.has(c.id)) {
        classMap.set(c.id, {
          id: c.id,
          name: c.name,
          organizationId: c.organizationId,
          generationId: c.generationId,
          organizationName: c.organization.name,
          generationName: c.generation.name,
          generationMinAge: c.generation.minAge,
          isHomeroom: homeroomClassIdSet.has(c.id),
        });
      }
    });
    teacherClasses = Array.from(classMap.values()).sort(
      (a, b) => a.generationMinAge - b.generationMinAge || a.name.localeCompare(b.name)
    );
  }

  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      nickname: user.nickname,
      avatarUrl: user.avatarUrl,
      organizationId: user.organizationId,
      generationId: user.generationId,
      generationName: user.generation?.name || null,
      roleCodes,
    },
    isAdminMaster,
    isPjDaerah,
    isPjDesa,
    isPjKelompok,
    isManager,
    isTeacher,
    isParent,
    isStudent,
    scopedOrgIds,
    allOrgsById,
    orgAncestorsById,
    teacherClasses,
    teacherClassPairSet,
    teacherWilayahOrgIds,
    childStudentIds: new Set(user.children.map((c) => c.studentUserId)),
  };
}

/**
 * Membangun filter Prisma `UserWhereInput` untuk santri yang boleh diakses caller di cakupan Staff (`STAFF_ONLY`)
 * atau dalam cakupan Guru saja (`TEACHER_ONLY`). Mengembalikan `null` jika bebas batas (`ADMIN_MASTER`),
 * atau `'NONE'` jika caller tidak punya satu pun entitas binaan.
 */
export function buildStaffStudentScopeFilter(
  ctx: CallerAnalyticsContext,
  mode: 'FULL_STAFF' | 'TEACHER_ONLY' = 'FULL_STAFF'
): { unrestricted: true } | { empty: true } | { where: any } {
  if (mode === 'FULL_STAFF' && ctx.isAdminMaster) {
    return { unrestricted: true };
  }

  if (mode === 'FULL_STAFF' && ctx.isManager) {
    if (!ctx.scopedOrgIds || ctx.scopedOrgIds.length === 0) {
      // Fallback ke kelas binaan guru jika PJ belum terhubung organisasi
      if (!ctx.isTeacher) return { empty: true };
    } else {
      return { where: { organizationId: { in: ctx.scopedOrgIds } } };
    }
  }

  // Pure Teacher atau activeRole === 'teacher'
  const orConditions: any[] = [];
  if (ctx.teacherClasses.length > 0) {
    orConditions.push(
      ...ctx.teacherClasses.map((c) => ({
        organizationId: c.organizationId,
        generationId: c.generationId,
      }))
    );
  }
  ctx.teacherClassPairSet.forEach((pair) => {
    const [organizationId, generationId] = pair.split(':');
    if (organizationId && generationId) {
      orConditions.push({ organizationId, generationId });
    }
  });
  if (ctx.teacherWilayahOrgIds.size > 0) {
    orConditions.push({ organizationId: { in: Array.from(ctx.teacherWilayahOrgIds) } });
  }

  // Fallback terakhir bila pengajar baru belum mendapat jadwal / kelas namun berstatus PENGAJAR
  if (orConditions.length === 0 && ctx.user.organizationId && ctx.isTeacher) {
    orConditions.push({ organizationId: ctx.user.organizationId });
  }

  if (orConditions.length === 0) {
    return { empty: true };
  }

  return { where: { OR: orConditions } };
}

/**
 * Memvalidasi IDOR: memastikan seluruh `studentIds` benar-benar berada di bawah kewenangan caller.
 */
export async function assertAuthorizedStudents(
  ctx: CallerAnalyticsContext,
  studentIds: string[],
  options: { allowSelfAndChildren: boolean }
): Promise<void> {
  const uniqueIds = Array.from(new Set(studentIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return;
  }

  if (ctx.isAdminMaster) {
    return;
  }

  const students = await prisma.user.findMany({
    where: { id: { in: uniqueIds } },
    select: {
      id: true,
      organizationId: true,
      generationId: true,
    },
  });

  if (students.length !== uniqueIds.length) {
    throw new Error('Forbidden: Sebagian data santri tidak ditemukan atau tidak sah.');
  }

  const scopedOrgSet = new Set(ctx.scopedOrgIds || []);

  for (const st of students) {
    if (options.allowSelfAndChildren) {
      if (st.id === ctx.user.id || ctx.childStudentIds.has(st.id)) {
        continue;
      }
    }

    if (ctx.isManager && st.organizationId && scopedOrgSet.has(st.organizationId)) {
      continue;
    }

    if (ctx.isTeacher) {
      if (
        st.organizationId &&
        st.generationId &&
        ctx.teacherClassPairSet.has(`${st.organizationId}:${st.generationId}`)
      ) {
        continue;
      }
      if (st.organizationId && ctx.teacherWilayahOrgIds.has(st.organizationId)) {
        continue;
      }
      if (
        ctx.teacherClasses.length === 0 &&
        ctx.teacherClassPairSet.size === 0 &&
        ctx.teacherWilayahOrgIds.size === 0 &&
        ctx.user.organizationId &&
        st.organizationId === ctx.user.organizationId
      ) {
        continue;
      }
    }

    throw new Error(
      'Forbidden: Anda tidak memiliki otorisasi untuk mengakses data santri tersebut.'
    );
  }
}
