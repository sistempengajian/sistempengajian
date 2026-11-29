import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getAuthUserLean } from '@/lib/auth';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { buildGlobalRoleItems } from '@/lib/role-context';
import { getCachedUserRoleSignals, resolveGlobalActiveRole } from '@/lib/role-context-server';
import type { TierLevel, UserRole } from '@prisma/client';

export const ROLLING_MANAGER_ROLES: UserRole[] = [
  'ADMIN_MASTER',
  'PJ_DAERAH',
  'PJ_DESA',
  'PJ_KELOMPOK',
];

export interface RollingScopedOrganization {
  id: string;
  name: string;
  type: TierLevel;
  parentId: string | null;
}

export interface RollingManagerContext {
  actorUserId: string;
  roleCodes: UserRole[];
  isAdminMaster: boolean;
  userOrganizationId: string | null;
  scopedOrgIds: string[] | null;
}

export interface RollingPageContext extends RollingManagerContext {
  scopedOrganizations: RollingScopedOrganization[];
}

export function hasRollingManagerRole(roleCodes: UserRole[]): boolean {
  return roleCodes.some((r) => ROLLING_MANAGER_ROLES.includes(r));
}

export function isOrgAllowed(orgId: string, scopedOrgIds: string[] | null): boolean {
  return scopedOrgIds === null || scopedOrgIds.includes(orgId);
}

/**
 * Menghasilkan filter organizationId yang aman:
 * - null (Admin Master): undefined (akses global)
 * - array kosong: { in: [] } (menolak seluruh akses, bukan bypass!)
 * - array isi: { in: scopedOrgIds }
 */
export function buildOrgWhereFilter(scopedOrgIds: string[] | null): { in: string[] } | undefined {
  if (scopedOrgIds === null) return undefined;
  return { in: scopedOrgIds };
}

/**
 * Guard untuk halaman SSR `/jadwal/rolling-*`.
 * Memastikan pengguna login, memiliki peran Admin/PJ, serta sedang berada di tab peran Pengelola (`manage`).
 * Mendukung ADMIN_MASTER meskipun tidak terikat ke `organizationId` khusus.
 */
export async function requireRollingPageContext(
  searchParamRole?: string | null
): Promise<RollingPageContext> {
  const { authUser, dbUser, effectiveUserId } = await getAuthUserLean();

  if (!authUser || !dbUser || !effectiveUserId) {
    redirect('/login');
  }

  const roleCodes = dbUser.roles.map((r) => r.role as UserRole);
  if (!hasRollingManagerRole(roleCodes)) {
    redirect('/jadwal');
  }

  const signals = await getCachedUserRoleSignals(effectiveUserId);
  const { items: availableRoles } = buildGlobalRoleItems({
    roleCodes,
    hasChildren: signals.hasChildren,
    hasHomeroomClasses: signals.hasHomeroomClasses,
    hasScheduleAssignments: signals.hasScheduleAssignments,
    generationId: dbUser.generationId,
    organizationId: dbUser.organizationId,
  });

  const { activeRole } = await resolveGlobalActiveRole({
    searchParamRole,
    availableRoleIds: availableRoles.map((r) => r.id),
  });

  if (activeRole !== 'manage') {
    redirect('/jadwal');
  }

  const isAdminMaster = roleCodes.includes('ADMIN_MASTER');
  const scopedOrgIds = await getScopedOrganizationIds(
    roleCodes,
    dbUser.organizationId || null
  );

  const scopedOrganizations = await prisma.organization.findMany({
    where: scopedOrgIds !== null ? { id: { in: scopedOrgIds } } : {},
    select: {
      id: true,
      name: true,
      type: true,
      parentId: true,
    },
    orderBy: [{ type: 'asc' }, { name: 'asc' }],
  });

  return {
    actorUserId: effectiveUserId,
    roleCodes,
    isAdminMaster,
    userOrganizationId: dbUser.organizationId || null,
    scopedOrgIds,
    scopedOrganizations,
  };
}

/**
 * Guard untuk seluruh Server Actions modul Rolling.
 * Mendukung impersonation/email mapping via `getAuthUserLean`, verifikasi peran pengelola,
 * serta batas wilayah `getScopedOrganizationIds`.
 */
export async function requireRollingActionContext(): Promise<
  RollingManagerContext | { error: string }
> {
  const { authUser, dbUser, effectiveUserId } = await getAuthUserLean();

  if (!authUser || !dbUser || !effectiveUserId) {
    return { error: 'Anda harus masuk untuk mengelola jadwal rolling.' };
  }

  const roleCodes = dbUser.roles.map((r) => r.role as UserRole);
  if (!hasRollingManagerRole(roleCodes)) {
    return { error: 'Anda tidak memiliki wewenang pengelola jadwal rolling.' };
  }

  const isAdminMaster = roleCodes.includes('ADMIN_MASTER');
  const scopedOrgIds = await getScopedOrganizationIds(
    roleCodes,
    dbUser.organizationId || null
  );

  return {
    actorUserId: effectiveUserId,
    roleCodes,
    isAdminMaster,
    userOrganizationId: dbUser.organizationId || null,
    scopedOrgIds,
  };
}

/**
 * Memvalidasi & menentukan unit wilayah sasaran pembuatan/pembaruan template atau blueprint.
 */
export async function resolveTargetOrganizationId(
  requestedOrgId: string | null | undefined,
  ctx: RollingManagerContext
): Promise<{ organizationId: string; tierLevel: TierLevel } | { error: string }> {
  const candidateId = requestedOrgId?.trim() || ctx.userOrganizationId || '';
  if (!candidateId) {
    return { error: 'Silakan pilih unit organisasi pelaksana terlebih dahulu.' };
  }

  if (!isOrgAllowed(candidateId, ctx.scopedOrgIds)) {
    return { error: 'Anda tidak memiliki hak akses pada unit wilayah tersebut.' };
  }

  const org = await prisma.organization.findUnique({
    where: { id: candidateId },
    select: { id: true, type: true },
  });

  if (!org) {
    return { error: 'Organisasi wilayah tidak ditemukan.' };
  }

  return {
    organizationId: org.id,
    tierLevel: org.type,
  };
}

/**
 * Menghasilkan filter organisasi inklusif (unit dalam scope + induk langsung/kakek)
 * untuk membaca pustaka template/kelas bersama tanpa membuka unit saudara lintas kelompok.
 */
export async function getInclusiveOrgFilter(
  ctx: RollingManagerContext
): Promise<{ in: string[] } | undefined> {
  if (ctx.scopedOrgIds === null) {
    return undefined;
  }

  const allowed = new Set<string>(ctx.scopedOrgIds);
  if (ctx.userOrganizationId) {
    allowed.add(ctx.userOrganizationId);
    const currOrg = await prisma.organization.findUnique({
      where: { id: ctx.userOrganizationId },
      select: {
        parentId: true,
        parent: { select: { parentId: true } },
      },
    });
    if (currOrg?.parentId) allowed.add(currOrg.parentId);
    if (currOrg?.parent?.parentId) allowed.add(currOrg.parent.parentId);
  }

  return { in: Array.from(allowed) };
}
