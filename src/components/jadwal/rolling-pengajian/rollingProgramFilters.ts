import { matchesNameQuery } from '@/lib/student-name';
import type { OrgScopeType } from '@/lib/territoryFilterHelpers';

export type RollingProgramTargetFilter = 'ALL' | 'WILAYAH_UMUM' | 'KELAS' | 'GENERASI';

export const VALID_ROLLING_TARGETS: readonly RollingProgramTargetFilter[] = [
  'ALL',
  'WILAYAH_UMUM',
  'KELAS',
  'GENERASI',
];

export const ROLLING_TARGET_LABELS: Record<RollingProgramTargetFilter, string> = {
  ALL: 'Semua',
  WILAYAH_UMUM: 'Umum Se-Wilayah',
  KELAS: 'Per Kelas',
  GENERASI: 'Per Jenjang',
};

export interface RollingTargetOption {
  value: RollingProgramTargetFilter;
  shortLabel: string;
  label: string;
  count: number;
}

function getProgramOrgType(program: any): string {
  return program?.organization?.type || program?.tierLevel || '';
}

function matchesProgramSearch(program: any, query: string): boolean {
  if (!query) return true;
  return Boolean(
    program.name?.toLowerCase().includes(query) ||
      program.venuePlaceName?.toLowerCase().includes(query) ||
      program.organization?.name?.toLowerCase().includes(query) ||
      program.teacherRolling?.name?.toLowerCase().includes(query) ||
      program.materialRolling?.name?.toLowerCase().includes(query) ||
      program.teacherRolling?.queues?.some((qu: any) =>
        qu.items?.some((it: any) => it.teacher && matchesNameQuery(it.teacher, query))
      ) ||
      program.targetClasses?.some((tc: any) => tc.class?.name?.toLowerCase().includes(query))
  );
}

/**
 * Filter daftar Program Rolling Pengajian menurut lingkup, unit wilayah, sasaran program, dan pencarian.
 */
export function filterRollingPrograms(
  programs: any[],
  orgScopeType: OrgScopeType,
  orgId: string,
  targetScope: RollingProgramTargetFilter,
  searchQuery: string
): any[] {
  const q = searchQuery.trim().toLowerCase();
  return programs.filter((item) => {
    if (orgScopeType !== 'ALL' && getProgramOrgType(item) !== orgScopeType) {
      return false;
    }
    if (orgId !== 'ALL' && item.organizationId !== orgId) {
      return false;
    }
    if (targetScope !== 'ALL' && item.targetScope !== targetScope) {
      return false;
    }
    return matchesProgramSearch(item, q);
  });
}

/**
 * Menghitung jumlah program pada tiap sasaran sesuai lingkup & unit wilayah aktif.
 */
export function buildRollingTargetScopeOptions(
  programs: any[],
  orgScopeType: OrgScopeType,
  orgId: string
): RollingTargetOption[] {
  const scoped = programs.filter((item) => {
    if (orgScopeType !== 'ALL' && getProgramOrgType(item) !== orgScopeType) return false;
    if (orgId !== 'ALL' && item.organizationId !== orgId) return false;
    return true;
  });

  const umumCount = scoped.filter((p) => p.targetScope === 'WILAYAH_UMUM').length;
  const kelasCount = scoped.filter((p) => p.targetScope === 'KELAS').length;
  const genCount = scoped.filter((p) => p.targetScope === 'GENERASI').length;

  return [
    {
      value: 'ALL',
      shortLabel: 'Semua',
      label: `Semua (${scoped.length})`,
      count: scoped.length,
    },
    {
      value: 'WILAYAH_UMUM',
      shortLabel: 'Umum Se-Wilayah',
      label: `Umum Se-Wilayah (${umumCount})`,
      count: umumCount,
    },
    {
      value: 'KELAS',
      shortLabel: 'Per Kelas',
      label: `Per Kelas (${kelasCount})`,
      count: kelasCount,
    },
    {
      value: 'GENERASI',
      shortLabel: 'Per Jenjang',
      label: `Per Jenjang (${genCount})`,
      count: genCount,
    },
  ];
}
