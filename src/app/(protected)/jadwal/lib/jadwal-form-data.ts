import { unstable_cache } from 'next/cache';
import prisma from '@/lib/prisma';
import { CACHE_TAGS } from '@/lib/cache';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { UserRole, type TierLevel } from '@prisma/client';

const MANAGER_ROLES: UserRole[] = [
  'ADMIN_MASTER',
  'PJ_DAERAH',
  'PJ_DESA',
  'PJ_KELOMPOK',
];

const TEACHER_ELIGIBLE_ROLES: UserRole[] = [
  'PENGAJAR',
  'WALI_KELAS',
  'PJ_KELOMPOK',
  'PJ_DESA',
  'PJ_DAERAH',
  'ADMIN_MASTER',
];

export interface JadwalFormTeacher {
  id: string;
  fullName: string;
  nickname?: string | null;
  organizationId: string | null;
}

export interface JadwalFormClass {
  id: string;
  name: string;
  tierLevel: TierLevel;
  organizationId: string;
  organizationName: string | null;
  generationId: string;
  studentCount: number;
  generation: {
    id: string;
    name: string;
  } | null;
}

export interface JadwalFormMaterial {
  id: string;
  title: string;
  targetGeneration: {
    id: string;
    name: string;
  } | null;
}

export interface JadwalFormGeneration {
  id: string;
  name: string;
  code: string;
  color: string | null;
}

export interface JadwalFormOrganization {
  id: string;
  name: string;
  type: TierLevel;
  parentId: string | null;
}

export interface JadwalFormDataResult {
  teachers: JadwalFormTeacher[];
  classes: JadwalFormClass[];
  materials: JadwalFormMaterial[];
  generations: JadwalFormGeneration[];
  scopedOrganizations: JadwalFormOrganization[];
}

export interface FetchJadwalFormDataParams {
  needFormData: boolean;
  needTeachersOnly?: boolean;
  roleCodes: string[];
  userOrgId: string | null;
  userId?: string | null;
  precomputedManagerScopedOrgIds?: string[] | null;
  fallbackScheduleOrgId?: string | null;
}

/**
 * Mengambil seluruh data referensi untuk modal Buat/Edit/Badal Jadwal secara aman
 * sesuai hierarki organisasi pengguna serta menghitung jumlah santri aktif tiap kelas.
 */
export async function fetchJadwalFormData(
  params: FetchJadwalFormDataParams
): Promise<JadwalFormDataResult> {
  if (!params.needFormData && !params.needTeachersOnly) {
    return {
      teachers: [],
      classes: [],
      materials: [],
      generations: [],
      scopedOrganizations: [],
    };
  }

  const normalizedRolesKey = [...params.roleCodes].sort().join(',');
  const precomputedKey =
    params.precomputedManagerScopedOrgIds !== undefined &&
    params.precomputedManagerScopedOrgIds !== null
      ? [...params.precomputedManagerScopedOrgIds].sort().join(',')
      : String(params.precomputedManagerScopedOrgIds);

  return unstable_cache(
    () => executeFetchJadwalFormData(params),
    [
      'jadwal:form-data:v1',
      String(params.needFormData),
      String(Boolean(params.needTeachersOnly)),
      normalizedRolesKey,
      params.userOrgId || 'none',
      params.userId || 'anon',
      precomputedKey,
      params.fallbackScheduleOrgId || 'none',
    ],
    {
      revalidate: 600,
      tags: [CACHE_TAGS.JADWAL_FORM_DATA],
    }
  )();
}

async function executeFetchJadwalFormData({
  needFormData,
  needTeachersOnly = false,
  roleCodes,
  userOrgId,
  userId = null,
  precomputedManagerScopedOrgIds,
  fallbackScheduleOrgId = null,
}: FetchJadwalFormDataParams): Promise<JadwalFormDataResult> {
  if (!needFormData && !needTeachersOnly) {
    return {
      teachers: [],
      classes: [],
      materials: [],
      generations: [],
      scopedOrganizations: [],
    };
  }

  const validRoles = roleCodes.filter((r): r is UserRole =>
    Object.values(UserRole).includes(r as UserRole)
  );
  const isAdminMaster = validRoles.includes('ADMIN_MASTER');
  const isManager = validRoles.some((r) => MANAGER_ROLES.includes(r));

  let scopedOrgIds: string[] | null = null;
  if (!isAdminMaster) {
    if (isManager && precomputedManagerScopedOrgIds !== undefined && precomputedManagerScopedOrgIds !== null) {
      scopedOrgIds = [...precomputedManagerScopedOrgIds];
    } else {
      scopedOrgIds = await getScopedOrganizationIds(validRoles, userOrgId);
    }

    if (scopedOrgIds !== null) {
      const orgSet = new Set(scopedOrgIds);
      if (fallbackScheduleOrgId) {
        orgSet.add(fallbackScheduleOrgId);
      }

      // Non-manager pengajar/wali kelas tetap berhak melihat unit kelas binaan miliknya
      if (!isManager && userId) {
        const homeroomClasses = await prisma.class.findMany({
          where: { homeroomTeacherId: userId },
          select: { organizationId: true },
        });
        for (const hc of homeroomClasses) {
          orgSet.add(hc.organizationId);
        }
      }

      scopedOrgIds = Array.from(orgSet);
    }
  }

  // Ambil daftar organisasi dalam scope terlebih dahulu bila form data dibutuhkan
  const scopedOrganizations = needFormData
    ? await prisma.organization.findMany({
        where: scopedOrgIds !== null ? { id: { in: scopedOrgIds } } : {},
        select: {
          id: true,
          name: true,
          type: true,
          parentId: true,
        },
        orderBy: [{ type: 'asc' }, { name: 'asc' }],
      })
    : [];

  // Kumpulkan ID organisasi untuk filter guru (unit dalam scope + unit induk langsung bagi Manager)
  let teacherScopeOrgIds: string[] | null = null;
  if (!needFormData && needTeachersOnly && fallbackScheduleOrgId) {
    teacherScopeOrgIds = [fallbackScheduleOrgId];
  } else if (scopedOrgIds !== null) {
    const teacherOrgSet = new Set(scopedOrgIds);
    if (isManager) {
      const directParentIds = scopedOrganizations
        .map((org) => org.parentId)
        .filter((pid): pid is string => Boolean(pid));
      for (const pid of directParentIds) {
        teacherOrgSet.add(pid);
      }
      if (directParentIds.length > 0) {
        const parentOrgs = await prisma.organization.findMany({
          where: { id: { in: directParentIds } },
          select: { parentId: true },
        });
        for (const po of parentOrgs) {
          if (po.parentId) teacherOrgSet.add(po.parentId);
        }
      }
    }
    teacherScopeOrgIds = Array.from(teacherOrgSet);
  }

  const [teachers, rawClasses, materials, generations] = await Promise.all([
    needFormData || needTeachersOnly
      ? prisma.user.findMany({
          where: {
            status: 'ACTIVE',
            ...(teacherScopeOrgIds !== null ? { organizationId: { in: teacherScopeOrgIds } } : {}),
            roles: {
              some: {
                role: { in: TEACHER_ELIGIBLE_ROLES },
              },
            },
          },
          select: {
            id: true,
            fullName: true,
            nickname: true,
            organizationId: true,
          },
          orderBy: { fullName: 'asc' },
        })
      : Promise.resolve([]),
    needFormData
      ? prisma.class.findMany({
          where: scopedOrgIds !== null ? { organizationId: { in: scopedOrgIds } } : {},
          select: {
            id: true,
            name: true,
            tierLevel: true,
            organizationId: true,
            generationId: true,
            organization: {
              select: {
                name: true,
              },
            },
            generation: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
    needFormData
      ? prisma.material.findMany({
          where: { isActive: true },
          select: {
            id: true,
            title: true,
            targetGeneration: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          orderBy: { title: 'asc' },
        })
      : Promise.resolve([]),
    needFormData
      ? prisma.generation.findMany({
          select: {
            id: true,
            name: true,
            code: true,
            color: true,
          },
          orderBy: { minAge: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  // Hitung jumlah santri aktif tiap kombinasi (organizationId, generationId) dalam 1 query agregasi
  const studentCountMap = new Map<string, number>();
  if (rawClasses.length > 0) {
    const uniqueOrgIds = Array.from(new Set(rawClasses.map((c) => c.organizationId)));
    const uniqueGenIds = Array.from(new Set(rawClasses.map((c) => c.generationId)));
    const counts = await prisma.user.groupBy({
      by: ['organizationId', 'generationId'],
      where: {
        status: 'ACTIVE',
        organizationId: { in: uniqueOrgIds },
        generationId: { in: uniqueGenIds },
        roles: { some: { role: 'SANTRI' } },
      },
      _count: { _all: true },
    });

    for (const row of counts) {
      if (row.organizationId && row.generationId) {
        studentCountMap.set(`${row.organizationId}:${row.generationId}`, row._count._all);
      }
    }
  }

  const classes: JadwalFormClass[] = rawClasses.map((cls) => ({
    id: cls.id,
    name: cls.name,
    tierLevel: cls.tierLevel,
    organizationId: cls.organizationId,
    organizationName: cls.organization?.name ?? null,
    generationId: cls.generationId,
    studentCount: studentCountMap.get(`${cls.organizationId}:${cls.generationId}`) ?? 0,
    generation: cls.generation,
  }));

  return {
    teachers,
    classes,
    materials,
    generations,
    scopedOrganizations,
  };
}
