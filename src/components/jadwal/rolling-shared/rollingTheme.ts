import { getRoleTheme, getRoleRollingTheme } from '@/lib/theme';
import type { TierLevel } from '@prisma/client';

export interface RollingScopedOrganization {
  id: string;
  name: string;
  type: TierLevel;
  parentId?: string | null;
}

export interface RollingUiAccent {
  isAdmin: boolean;
  roleTitle: string;
  primaryButton: string;
  softBadge: string;
  activeTab: string;
  inputFocus: string;
  iconColor: string;
  activePill: string;
  checkboxAccent: string;
}

export const ROLLING_FIELD_INPUT_CLASS =
  'w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50/90 border border-slate-200/80 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition-colors';

export const ROLLING_FIELD_SELECT_CLASS =
  'w-full min-h-[44px] px-3 py-2.5 bg-slate-50/90 border border-slate-200/80 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 transition-colors';

export const ROLLING_FIELD_LABEL_CLASS =
  'block text-xs font-semibold text-slate-600 mb-1.5';

export function resolveRollingUiAccent(roleCodes: string[] = []): RollingUiAccent {
  const baseTheme = getRoleTheme(roleCodes);
  const rollingTheme = getRoleRollingTheme(roleCodes);
  const isAdmin = baseTheme.roleKey === 'ADMIN_MASTER';

  if (isAdmin) {
    return {
      isAdmin: true,
      roleTitle: rollingTheme.roleTitle,
      primaryButton: 'bg-purple-600 hover:bg-purple-700 text-white shadow-2xs',
      softBadge: 'bg-purple-50 text-purple-800 border-purple-200',
      activeTab: 'border-purple-600 text-purple-700',
      inputFocus: 'focus:ring-purple-500/20 focus:border-purple-500',
      iconColor: 'text-purple-600',
      activePill: 'bg-purple-600 text-white border-purple-600 shadow-2xs',
      checkboxAccent: 'text-purple-600 focus:ring-purple-500',
    };
  }

  return {
    isAdmin: false,
    roleTitle: rollingTheme.roleTitle,
    primaryButton: 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs',
    softBadge: 'bg-blue-50 text-blue-800 border-blue-200',
    activeTab: 'border-blue-600 text-blue-700',
    inputFocus: 'focus:ring-blue-500/20 focus:border-blue-500',
    iconColor: 'text-blue-600',
    activePill: 'bg-blue-600 text-white border-blue-600 shadow-2xs',
    checkboxAccent: 'text-blue-600 focus:ring-blue-500',
  };
}

export function getTierLabelId(tier: TierLevel | string): string {
  if (tier === 'DAERAH') return 'Daerah';
  if (tier === 'DESA') return 'Desa';
  return 'Kelompok';
}

export function getTierBadgeStyle(tier: TierLevel | string): string {
  if (tier === 'DAERAH') return 'bg-purple-50 text-purple-700 border-purple-200/80';
  if (tier === 'DESA') return 'bg-emerald-50 text-emerald-700 border-emerald-200/80';
  return 'bg-sky-50 text-sky-700 border-sky-200/80';
}

export function getIntervalLabel(type: string): string {
  if (type === 'MINGGUAN') return 'Mingguan';
  if (type === 'BULANAN') return 'Bulanan';
  return 'Per Pengajian';
}

export function computeAllowedOrgSet(
  rootOrgId: string,
  orgs: RollingScopedOrganization[]
): Set<string> | null {
  if (!rootOrgId) return null;
  const set = new Set<string>([rootOrgId]);
  let added = true;
  while (added) {
    added = false;
    for (const org of orgs) {
      if (org.parentId && set.has(org.parentId) && !set.has(org.id)) {
        set.add(org.id);
        added = true;
      }
    }
  }
  return set;
}

/**
 * Mengacak elemen array secara adil menggunakan algoritma Fisher-Yates.
 */
export function shuffleFisherYates<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
