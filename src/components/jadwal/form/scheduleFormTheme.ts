import { getRoleTheme } from '@/lib/theme';

export interface ScheduleFormAccent {
  roleKey: 'ADMIN_MASTER' | 'PJ' | 'PENGAJAR' | 'PROPOSAL';
  badgeClass: string;
  inputFocus: string;
  activePill: string;
  softTag: string;
  primaryButton: string;
  checkboxAccent: string;
  iconColor: string;
}

export const FIELD_INPUT_CLASS =
  'w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50/90 border border-slate-200/80 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition-colors';

export const FIELD_SELECT_CLASS =
  'w-full min-h-[44px] px-3 py-2.5 bg-slate-50/90 border border-slate-200/80 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 transition-colors';

export const FIELD_LABEL_CLASS = 'block text-xs font-semibold text-slate-600 mb-1.5';

export function resolveScheduleFormAccent(
  roleCodes: string[] = [],
  isProposalMode = false
): ScheduleFormAccent {
  if (isProposalMode) {
    return {
      roleKey: 'PROPOSAL',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      inputFocus: 'focus:ring-amber-500/20 focus:border-amber-500',
      activePill: 'bg-amber-600 text-white border-amber-600 shadow-2xs',
      softTag: 'bg-amber-50 text-amber-800 border-amber-200',
      primaryButton: 'bg-amber-600 hover:bg-amber-700 text-white',
      checkboxAccent: 'text-amber-600 focus:ring-amber-500',
      iconColor: 'text-amber-600',
    };
  }

  const theme = getRoleTheme(roleCodes);
  if (theme.roleKey === 'ADMIN_MASTER') {
    return {
      roleKey: 'ADMIN_MASTER',
      badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
      inputFocus: 'focus:ring-purple-500/20 focus:border-purple-500',
      activePill: 'bg-purple-600 text-white border-purple-600 shadow-2xs',
      softTag: 'bg-purple-50 text-purple-800 border-purple-200',
      primaryButton: 'bg-purple-600 hover:bg-purple-700 text-white',
      checkboxAccent: 'text-purple-600 focus:ring-purple-500',
      iconColor: 'text-purple-600',
    };
  }

  if (theme.roleKey === 'PJ') {
    return {
      roleKey: 'PJ',
      badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
      inputFocus: 'focus:ring-blue-500/20 focus:border-blue-500',
      activePill: 'bg-blue-600 text-white border-blue-600 shadow-2xs',
      softTag: 'bg-blue-50 text-blue-800 border-blue-200',
      primaryButton: 'bg-blue-600 hover:bg-blue-700 text-white',
      checkboxAccent: 'text-blue-600 focus:ring-blue-500',
      iconColor: 'text-blue-600',
    };
  }

  return {
    roleKey: 'PENGAJAR',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    inputFocus: 'focus:ring-teal-500/20 focus:border-teal-500',
    activePill: 'bg-teal-600 text-white border-teal-600 shadow-2xs',
    softTag: 'bg-teal-50 text-teal-800 border-teal-200',
    primaryButton: 'bg-teal-600 hover:bg-teal-700 text-white',
    checkboxAccent: 'text-teal-600 focus:ring-teal-500',
    iconColor: 'text-teal-600',
  };
}
