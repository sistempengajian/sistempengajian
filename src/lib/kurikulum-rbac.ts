import { TierLevel } from '@prisma/client';
import { getRoleTheme, type RoleTheme } from '@/lib/theme';
import type { TerritoryFilterAccent } from '@/lib/territoryFilterHelpers';

export const KURIKULUM_TIER_RANK: Record<TierLevel, number> = {
  DAERAH: 3,
  DESA: 2,
  KELOMPOK: 1,
};

export function getTierRank(tier?: TierLevel | string | null): number {
  if (!tier) return 0;
  return KURIKULUM_TIER_RANK[tier as TierLevel] ?? 0;
}

export interface MaterialManageAccessParams {
  canManage: boolean;
  userTierLevel?: TierLevel | string | null;
  userOrganizationId?: string | null;
  scopedOrgIds?: readonly string[] | null;
  materialCreatorTierLevel?: TierLevel | string | null;
  materialOrganizationId?: string | null;
  materialOrganizationParentId?: string | null;
}

export interface MaterialManageAccessResult {
  isOwner: boolean;
  canEditOriginal: boolean;
  canDeleteOriginal: boolean;
  canCustomizeLocal: boolean;
}

/**
 * Mengevaluasi hak kelola materi kurikulum berdasarkan tingkatan hierarki dan kepemilikan organisasi.
 * Mencegah PJ Desa/Kelompok mengubah atau menghapus materi milik wilayah sejajar di luar cakupannya.
 */
export function evaluateMaterialManageAccess(
  params: MaterialManageAccessParams
): MaterialManageAccessResult {
  const {
    canManage,
    userTierLevel,
    userOrganizationId,
    scopedOrgIds,
    materialCreatorTierLevel,
    materialOrganizationId,
    materialOrganizationParentId,
  } = params;

  if (!canManage) {
    return {
      isOwner: false,
      canEditOriginal: false,
      canDeleteOriginal: false,
      canCustomizeLocal: false,
    };
  }

  const userRank = getTierRank(userTierLevel);
  const matRank = getTierRank(materialCreatorTierLevel || TierLevel.KELOMPOK);

  let isOwner = false;
  let canCustomizeLocal = false;

  if (userRank >= 3) {
    // ADMIN_MASTER atau PJ_DAERAH
    if (matRank >= 3 || !materialOrganizationId) {
      isOwner = true;
    } else if (scopedOrgIds === null || scopedOrgIds === undefined) {
      isOwner = true;
    } else {
      isOwner = scopedOrgIds.includes(materialOrganizationId);
    }
  } else if (userRank === 2) {
    // PJ_DESA
    if (matRank >= 3) {
      // Materi tingkat Daerah: hanya boleh kustomisasi lokal Desa
      isOwner = false;
      canCustomizeLocal = Boolean(userOrganizationId);
    } else if (matRank === 2) {
      // Materi tingkat Desa: hanya pemilik organisasi yang sama
      isOwner = Boolean(
        userOrganizationId &&
          materialOrganizationId &&
          materialOrganizationId === userOrganizationId
      );
    } else {
      // Materi tingkat Kelompok: harus kelompok di bawah naungan Desa ini
      isOwner = Array.isArray(scopedOrgIds)
        ? Boolean(
            materialOrganizationId && scopedOrgIds.includes(materialOrganizationId)
          )
        : Boolean(
            userOrganizationId &&
              (materialOrganizationId === userOrganizationId ||
                materialOrganizationParentId === userOrganizationId)
          );
    }
  } else if (userRank === 1) {
    // PJ_KELOMPOK
    if (matRank > 1) {
      // Materi tingkat Daerah atau Desa: hanya boleh kustomisasi lokal Kelompok
      isOwner = false;
      canCustomizeLocal = Boolean(userOrganizationId);
    } else {
      // Materi tingkat Kelompok: harus milik Kelompok ini sendiri
      isOwner = Boolean(
        userOrganizationId &&
          materialOrganizationId &&
          materialOrganizationId === userOrganizationId
      );
    }
  }

  return {
    isOwner,
    canEditOriginal: isOwner,
    canDeleteOriginal: isOwner,
    canCustomizeLocal,
  };
}

/**
 * Menentukan `organizationId` yang ditulis ke tabel `material_monthly_targets`
 * sesuai tingkatan PJ: Daerah menggunakan `null` (target baku global daerah),
 * sedangkan Desa/Kelompok menggunakan ID organisasinya masing-masing.
 */
export function resolveEffectiveMonthlyTargetOrgId(
  userTierLevel?: TierLevel | string | null,
  userOrganizationId?: string | null
): string | null {
  if (userTierLevel === TierLevel.DAERAH) {
    return null;
  }
  return userOrganizationId || null;
}

/**
 * Memeriksa apakah pengguna berwenang mengubah/menghapus baris Target Bulanan tertentu.
 * Target baku Daerah (`organizationId = null` / `tierLevel = DAERAH`) terkunci bagi PJ Desa/Kelompok.
 */
export function evaluateMonthlyTargetOwnership(params: {
  userTierLevel?: TierLevel | string | null;
  userOrganizationId?: string | null;
  scopedOrgIds?: readonly string[] | null;
  targetTierLevel?: TierLevel | string | null;
  targetOrganizationId?: string | null;
}): boolean {
  const {
    userTierLevel,
    userOrganizationId,
    scopedOrgIds,
    targetTierLevel,
    targetOrganizationId,
  } = params;

  const userRank = getTierRank(userTierLevel);
  if (userRank === 0) return false;

  const isDaerahTarget = !targetOrganizationId || targetTierLevel === TierLevel.DAERAH;
  if (isDaerahTarget) {
    return userRank >= 3;
  }

  if (scopedOrgIds === null) {
    return userRank >= 3;
  }

  if (Array.isArray(scopedOrgIds)) {
    return scopedOrgIds.includes(targetOrganizationId);
  }

  return Boolean(userOrganizationId && targetOrganizationId === userOrganizationId);
}

export interface KurikulumAccentTokens {
  roleKey: RoleTheme['roleKey'];
  theme: RoleTheme;
  filterAccent: TerritoryFilterAccent;
  activeGenTab: string;
  softBadge: string;
  outlinePill: string;
  primaryBtn: string;
  softBtn: string;
  softPanelBorder: string;
  ringFocus: string;
  iconText: string;
}

/**
 * Token warna peran konsisten untuk halaman `/kurikulum` dan seluruh toolbar/sheet/kartu.
 */
export function resolveKurikulumAccentTokens(
  roleCodes: readonly string[] = []
): KurikulumAccentTokens {
  const theme = getRoleTheme([...roleCodes]);

  switch (theme.roleKey) {
    case 'ADMIN_MASTER':
      return {
        roleKey: 'ADMIN_MASTER',
        theme,
        filterAccent: {
          roleBadge: 'bg-purple-50 text-purple-800 border-purple-200/90',
          softPill: 'bg-purple-50 text-purple-800 border-purple-300/80',
          selectedChip: 'bg-purple-50 text-purple-900 border-purple-300 shadow-2xs',
          checkBadge: 'bg-purple-600 text-white',
          countBadge: 'bg-purple-600 text-white',
          icon: 'text-purple-600',
          activeTab: 'bg-purple-600 text-white shadow-2xs',
          ctaBtn: 'bg-purple-600 hover:bg-purple-700 text-white shadow-2xs border-purple-600',
          ringFocus: 'focus:ring-purple-500/20 focus:border-purple-500',
        },
        activeGenTab:
          'bg-purple-600 text-white shadow-xs border-purple-600',
        softBadge: 'bg-purple-50 text-purple-800 border-purple-200/80',
        outlinePill:
          'bg-purple-50 hover:bg-purple-100 text-purple-800 border-purple-200/80',
        primaryBtn:
          'bg-purple-600 hover:bg-purple-700 text-white border-purple-600',
        softBtn:
          'bg-purple-50 hover:bg-purple-100 text-purple-800 border-purple-200/80',
        softPanelBorder: 'border-purple-200/75',
        ringFocus: 'focus:ring-purple-500/20 focus:border-purple-500',
        iconText: 'text-purple-600',
      };

    case 'PJ':
      return {
        roleKey: 'PJ',
        theme,
        filterAccent: {
          roleBadge: 'bg-blue-50 text-blue-800 border-blue-200/90',
          softPill: 'bg-blue-50 text-blue-800 border-blue-300/80',
          selectedChip: 'bg-blue-50 text-blue-900 border-blue-300 shadow-2xs',
          checkBadge: 'bg-blue-600 text-white',
          countBadge: 'bg-blue-600 text-white',
          icon: 'text-blue-600',
          activeTab: 'bg-blue-600 text-white shadow-2xs',
          ctaBtn: 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs border-blue-600',
          ringFocus: 'focus:ring-blue-500/20 focus:border-blue-500',
        },
        activeGenTab: 'bg-blue-600 text-white shadow-xs border-blue-600',
        softBadge: 'bg-sky-50 text-blue-800 border-blue-200/80',
        outlinePill:
          'bg-sky-50 hover:bg-sky-100 text-blue-800 border-blue-200/80',
        primaryBtn: 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600',
        softBtn: 'bg-sky-50 hover:bg-sky-100 text-blue-800 border-blue-200/80',
        softPanelBorder: 'border-blue-200/75',
        ringFocus: 'focus:ring-blue-500/20 focus:border-blue-500',
        iconText: 'text-blue-600',
      };

    case 'ORANG_TUA':
      return {
        roleKey: 'ORANG_TUA',
        theme,
        filterAccent: {
          roleBadge: 'bg-indigo-50 text-indigo-800 border-indigo-200/90',
          softPill: 'bg-indigo-50 text-indigo-800 border-indigo-300/80',
          selectedChip: 'bg-indigo-50 text-indigo-900 border-indigo-300 shadow-2xs',
          checkBadge: 'bg-indigo-600 text-white',
          countBadge: 'bg-indigo-600 text-white',
          icon: 'text-indigo-600',
          activeTab: 'bg-indigo-600 text-white shadow-2xs',
          ctaBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs border-indigo-600',
          ringFocus: 'focus:ring-indigo-500/20 focus:border-indigo-500',
        },
        activeGenTab:
          'bg-indigo-600 text-white shadow-xs border-indigo-600',
        softBadge: 'bg-indigo-50 text-indigo-800 border-indigo-200/80',
        outlinePill:
          'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200/80',
        primaryBtn:
          'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-600',
        softBtn:
          'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200/80',
        softPanelBorder: 'border-indigo-200/75',
        ringFocus: 'focus:ring-indigo-500/20 focus:border-indigo-500',
        iconText: 'text-indigo-600',
      };

    case 'SANTRI':
      return {
        roleKey: 'SANTRI',
        theme,
        filterAccent: {
          roleBadge: 'bg-emerald-50 text-emerald-800 border-emerald-200/90',
          softPill: 'bg-emerald-50 text-emerald-800 border-emerald-300/80',
          selectedChip: 'bg-emerald-50 text-emerald-900 border-emerald-300 shadow-2xs',
          checkBadge: 'bg-emerald-600 text-white',
          countBadge: 'bg-emerald-600 text-white',
          icon: 'text-emerald-600',
          activeTab: 'bg-emerald-600 text-white shadow-2xs',
          ctaBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs border-emerald-600',
          ringFocus: 'focus:ring-emerald-500/20 focus:border-emerald-500',
        },
        activeGenTab:
          'bg-emerald-600 text-white shadow-xs border-emerald-600',
        softBadge: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
        outlinePill:
          'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200/80',
        primaryBtn:
          'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600',
        softBtn:
          'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200/80',
        softPanelBorder: 'border-emerald-200/75',
        ringFocus: 'focus:ring-emerald-500/20 focus:border-emerald-500',
        iconText: 'text-emerald-600',
      };

    case 'PENGAJAR':
    default:
      return {
        roleKey: 'PENGAJAR',
        theme,
        filterAccent: {
          roleBadge: 'bg-teal-50 text-teal-800 border-teal-200/90',
          softPill: 'bg-teal-50 text-teal-800 border-teal-300/80',
          selectedChip: 'bg-teal-50 text-teal-900 border-teal-300 shadow-2xs',
          checkBadge: 'bg-teal-600 text-white',
          countBadge: 'bg-teal-600 text-white',
          icon: 'text-teal-600',
          activeTab: 'bg-teal-600 text-white shadow-2xs',
          ctaBtn: 'bg-teal-600 hover:bg-teal-700 text-white shadow-2xs border-teal-600',
          ringFocus: 'focus:ring-teal-500/20 focus:border-teal-500',
        },
        activeGenTab: 'bg-teal-600 text-white shadow-xs border-teal-600',
        softBadge: 'bg-teal-50 text-teal-800 border-teal-200/80',
        outlinePill:
          'bg-teal-50 hover:bg-teal-100 text-teal-800 border-teal-200/80',
        primaryBtn: 'bg-teal-600 hover:bg-teal-700 text-white border-teal-600',
        softBtn: 'bg-teal-50 hover:bg-teal-100 text-teal-800 border-teal-200/80',
        softPanelBorder: 'border-teal-200/75',
        ringFocus: 'focus:ring-teal-500/20 focus:border-teal-500',
        iconText: 'text-teal-600',
      };
  }
}
