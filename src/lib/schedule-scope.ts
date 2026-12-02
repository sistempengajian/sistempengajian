import prisma from '@/lib/prisma';

export interface OrganizationHierarchyLike {
  id?: string | null;
  organizationId?: string | null;
  parentId?: string | null;
  organization?: {
    id?: string | null;
    parentId?: string | null;
    parent?: {
      id?: string | null;
      parentId?: string | null;
    } | null;
  } | null;
}

export interface StudentScheduleMatchTarget {
  organizationId: string;
  classId?: string | null;
  class?: { generationId?: string | null } | null;
  targetGenerations?: Array<{ generationId: string }>;
  targetClasses?: Array<{ classId?: string; class?: { generationId?: string | null } | null }>;
}

/**
 * Mengambil rantai ID organisasi milik user/santri dari tingkatan terbawah ke atas:
 * [Kelompok, Desa Induk, Daerah Induk] (SSOT bersama untuk Dashboard, Bot Izin, & Bot Materi).
 */
export function getOrganizationAncestorIds(source?: OrganizationHierarchyLike | null): string[] {
  if (!source) return [];
  const ids = [
    source.organizationId,
    source.organization?.id,
    source.id && !source.organizationId && !source.organization ? source.id : null,
    source.parentId,
    source.organization?.parentId,
    source.organization?.parent?.id,
    source.organization?.parent?.parentId,
  ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

  return Array.from(new Set(ids));
}

/**
 * Mengambil ID organisasi beserta seluruh organisasi turunannya (DESA -> KELOMPOK, DAERAH -> DESA -> KELOMPOK)
 * untuk keperluan sinkronisasi jadwal top-down (Broadcast & Cron Pengingat).
 */
export async function resolveDescendantOrganizationIds(
  organizationId?: string | null
): Promise<string[]> {
  if (!organizationId) return [];

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      type: true,
      children: {
        select: {
          id: true,
          children: {
            select: { id: true },
          },
        },
      },
    },
  });

  if (!org) return [organizationId];

  const ids = new Set<string>([org.id]);
  if (org.type === 'DESA' || org.type === 'DAERAH') {
    for (const child of org.children || []) {
      ids.add(child.id);
      if (org.type === 'DAERAH') {
        for (const grandChild of child.children || []) {
          ids.add(grandChild.id);
        }
      }
    }
  }

  return Array.from(ids);
}

/**
 * Helper terpadu untuk membangun klausa Prisma OR jadwal milik seorang santri/anak
 * pada hierarki organisasinya (Kelompok + Desa Induk + Daerah Induk).
 */
export function buildStudentScheduleWhereFilters(
  orgIds: string[],
  generationId?: string | null
): any[] {
  const validOrgIds = Array.from(new Set(orgIds.filter(Boolean)));
  if (validOrgIds.length === 0) return [];

  const filters: any[] = [];
  if (generationId) {
    filters.push(
      {
        organizationId: { in: validOrgIds },
        targetGenerations: { some: { generationId } },
      },
      {
        organizationId: { in: validOrgIds },
        class: { generationId },
      },
      {
        organizationId: { in: validOrgIds },
        targetClasses: { some: { class: { generationId } } },
      }
    );
  }
  filters.push({
    organizationId: { in: validOrgIds },
    classId: null,
    targetClasses: { none: {} },
    targetGenerations: { none: {} },
  });
  return filters;
}

/**
 * Evaluasi in-memory (Zero N+1) apakah sebuah jadwal relevan bagi santri tertentu
 * berdasarkan rantai hierarki organisasi [Kelompok, Desa, Daerah] dan jenjang santri.
 */
export function doesScheduleMatchStudentHierarchy(
  schedule: StudentScheduleMatchTarget,
  orgHierarchyIds: string[],
  generationId?: string | null
): boolean {
  if (orgHierarchyIds.length === 0 || !orgHierarchyIds.includes(schedule.organizationId)) {
    return false;
  }

  const targetGens = schedule.targetGenerations || [];
  const targetClasses = schedule.targetClasses || [];

  if (generationId) {
    if (targetGens.some((tg) => tg.generationId === generationId)) return true;
    if (schedule.class?.generationId === generationId) return true;
    if (targetClasses.some((tc) => tc.class?.generationId === generationId)) return true;
  }

  // Jadwal umum wilayah tanpa pembatasan kelas maupun jenjang
  return !schedule.classId && targetClasses.length === 0 && targetGens.length === 0;
}

/**
 * Memilih jadwal terdekat bagi santri dari kandidat yang sudah terurut `startTime asc`.
 * Jika waktu mulai persis sama, utamakan organisasi yang lebih dekat ke santri (Kelompok > Desa > Daerah).
 */
export function pickNearestMatchingScheduleForStudent<
  T extends StudentScheduleMatchTarget & { startTime: Date },
>(
  sortedSchedules: T[],
  orgHierarchyIds: string[],
  generationId?: string | null
): T | null {
  const matching = sortedSchedules.filter((sch) =>
    doesScheduleMatchStudentHierarchy(sch, orgHierarchyIds, generationId)
  );
  if (matching.length === 0) return null;
  if (matching.length === 1) return matching[0];

  const earliestTimeMs = matching[0].startTime.getTime();
  const tiedAtEarliest = matching.filter((sch) => sch.startTime.getTime() === earliestTimeMs);
  if (tiedAtEarliest.length === 1) return tiedAtEarliest[0];

  // Tie-breaker: indeks paling kecil di orgHierarchyIds (Kelompok=0, Desa=1, Daerah=2)
  tiedAtEarliest.sort((a, b) => {
    const idxA = orgHierarchyIds.indexOf(a.organizationId);
    const idxB = orgHierarchyIds.indexOf(b.organizationId);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });
  return tiedAtEarliest[0];
}
