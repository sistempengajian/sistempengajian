export type OrgScopeType = 'ALL' | 'DAERAH' | 'DESA' | 'KELOMPOK';

export const VALID_ORG_SCOPES: readonly OrgScopeType[] = [
  'ALL',
  'DAERAH',
  'DESA',
  'KELOMPOK',
];

export const ORG_SCOPE_LABELS: Record<OrgScopeType, string> = {
  ALL: 'Semua',
  DAERAH: 'Daerah',
  DESA: 'Desa',
  KELOMPOK: 'Kelompok',
};

export interface ScopedOrgOption {
  id: string;
  name: string;
  type: string;
  parentId?: string | null;
}

export interface OrgScopeOption {
  type: OrgScopeType;
  label: string;
  count: number;
}

export interface TerritoryFilterAccent {
  roleBadge: string;
  softPill: string;
  selectedChip: string;
  checkBadge: string;
  countBadge: string;
  icon: string;
  activeTab: string;
  ctaBtn: string;
  ringFocus: string;
}

export function resolveTerritoryFilterAccent(
  roleCodes: readonly string[] = []
): TerritoryFilterAccent {
  const isAdminMaster = roleCodes.includes('ADMIN_MASTER');

  if (isAdminMaster) {
    return {
      roleBadge: 'bg-purple-50 text-purple-800 border-purple-200/90',
      softPill: 'bg-purple-50 text-purple-800 border-purple-300/80',
      selectedChip: 'bg-purple-50 text-purple-900 border-purple-300 shadow-2xs',
      checkBadge: 'bg-purple-600 text-white',
      countBadge: 'bg-purple-600 text-white',
      icon: 'text-purple-600',
      activeTab: 'bg-purple-600 text-white shadow-2xs',
      ctaBtn: 'bg-purple-600 hover:bg-purple-700 text-white shadow-2xs border-purple-600',
      ringFocus: 'focus:ring-purple-500/20 focus:border-purple-500',
    };
  }

  return {
    roleBadge: 'bg-blue-50 text-blue-800 border-blue-200/90',
    softPill: 'bg-blue-50 text-blue-800 border-blue-300/80',
    selectedChip: 'bg-blue-50 text-blue-900 border-blue-300 shadow-2xs',
    checkBadge: 'bg-blue-600 text-white',
    countBadge: 'bg-blue-600 text-white',
    icon: 'text-blue-600',
    activeTab: 'bg-blue-600 text-white shadow-2xs',
    ctaBtn: 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs border-blue-600',
    ringFocus: 'focus:ring-blue-500/20 focus:border-blue-500',
  };
}

/**
 * Menyusun pilihan pill Lingkup Wilayah (Semua, Daerah, Desa, Kelompok)
 * sesuai tipe organisasi yang tersedia pada cakupan admin/PJ.
 */
export function buildAvailableOrgScopes<T extends ScopedOrgOption>(
  organizations: readonly T[]
): OrgScopeOption[] {
  if (organizations.length === 0) return [];

  const counts: Record<Exclude<OrgScopeType, 'ALL'>, number> = {
    DAERAH: 0,
    DESA: 0,
    KELOMPOK: 0,
  };

  for (const org of organizations) {
    if (org.type === 'DAERAH' || org.type === 'DESA' || org.type === 'KELOMPOK') {
      counts[org.type] += 1;
    }
  }

  const orderedScopes: Exclude<OrgScopeType, 'ALL'>[] = ['DAERAH', 'DESA', 'KELOMPOK'];
  const options: OrgScopeOption[] = [
    { type: 'ALL', label: ORG_SCOPE_LABELS.ALL, count: organizations.length },
  ];

  for (const scope of orderedScopes) {
    if (counts[scope] > 0) {
      options.push({
        type: scope,
        label: ORG_SCOPE_LABELS[scope],
        count: counts[scope],
      });
    }
  }

  return options;
}

/**
 * Menyaring daftar unit organisasi berdasarkan lingkup yang dipilih di Step 1.
 */
export function filterOrganizationsByScope<T extends ScopedOrgOption>(
  organizations: readonly T[],
  scopeType: OrgScopeType
): T[] {
  if (scopeType === 'ALL') return [...organizations];
  return organizations.filter((org) => org.type === scopeType);
}

/**
 * Menormalkan kombinasi lingkup & unit organisasi agar selalu valid terhadap daftar organisasi.
 */
export function resolveEffectiveRegionSelection<T extends ScopedOrgOption>(
  organizations: readonly T[],
  scopeType: OrgScopeType,
  orgId: string
): {
  availableScopes: OrgScopeOption[];
  hasMultiScope: boolean;
  effectiveScopeType: OrgScopeType;
  scopedUnits: T[];
  effectiveOrgId: string;
  selectedOrg: T | null;
} {
  const availableScopes = buildAvailableOrgScopes(organizations);
  const concreteScopes = availableScopes.filter((s) => s.type !== 'ALL');
  const hasMultiScope = concreteScopes.length > 1;

  const effectiveScopeType: OrgScopeType =
    hasMultiScope &&
    (scopeType === 'ALL' || availableScopes.some((s) => s.type === scopeType))
      ? scopeType
      : 'ALL';

  const scopedUnits = filterOrganizationsByScope(organizations, effectiveScopeType);
  const effectiveOrgId =
    (!hasMultiScope || effectiveScopeType !== 'ALL') &&
    orgId !== 'ALL' &&
    scopedUnits.some((o) => o.id === orgId)
      ? orgId
      : 'ALL';
  const selectedOrg =
    effectiveOrgId !== 'ALL'
      ? organizations.find((o) => o.id === effectiveOrgId) || null
      : null;

  return {
    availableScopes,
    hasMultiScope,
    effectiveScopeType,
    scopedUnits,
    effectiveOrgId,
    selectedOrg,
  };
}
