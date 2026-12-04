'use client';

import React from 'react';
import type { StudentSessionAttendanceStatus } from './scheduleDetailTypes';

interface StudentAttendanceStatusBadgeProps {
  status: StudentSessionAttendanceStatus;
  pendingAbsenceType?: 'SAKIT' | 'IZIN' | null;
  compact?: boolean;
}

const ATTENDANCE_BADGE_MAP: Record<
  StudentSessionAttendanceStatus,
  { label: string; shortLabel: string; badgeClass: string; dotClass: string }
> = {
  HADIR: {
    label: 'Hadir',
    shortLabel: 'Hadir',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    dotClass: 'bg-emerald-500',
  },
  TERLAMBAT: {
    label: 'Telat',
    shortLabel: 'Telat',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
    dotClass: 'bg-amber-500',
  },
  IZIN: {
    label: 'Izin',
    shortLabel: 'Izin',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
    dotClass: 'bg-sky-500',
  },
  SAKIT: {
    label: 'Sakit',
    shortLabel: 'Sakit',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/80',
    dotClass: 'bg-violet-500',
  },
  ALPA: {
    label: 'Alpa',
    shortLabel: 'Alpa',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80',
    dotClass: 'bg-rose-500',
  },
  BELUM_ABSEN: {
    label: 'Belum Absen',
    shortLabel: 'Belum',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200/80',
    dotClass: 'bg-slate-400',
  },
};

export default function StudentAttendanceStatusBadge({
  status,
  pendingAbsenceType = null,
  compact = false,
}: StudentAttendanceStatusBadgeProps) {
  if (status === 'BELUM_ABSEN' && pendingAbsenceType) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-200/90 bg-amber-50 text-amber-800 text-[11px] font-semibold shrink-0">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
        <span>{pendingAbsenceType === 'SAKIT' ? 'Sakit (Menunggu)' : 'Izin (Menunggu)'}</span>
      </span>
    );
  }

  const cfg = ATTENDANCE_BADGE_MAP[status] || ATTENDANCE_BADGE_MAP.BELUM_ABSEN;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${cfg.badgeClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dotClass}`} />
      <span>{compact ? cfg.shortLabel : cfg.label}</span>
    </span>
  );
}
