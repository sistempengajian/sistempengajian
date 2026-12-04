import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronRight } from 'lucide-react';

/**
 * Standar kelas permukaan kartu timbul untuk sub-halaman jadwal (Admin & PJ),
 * selaras dengan elevasi kartu pada /jadwal/[id]/modul.
 */
export const JADWAL_SUBPAGE_CARD_CLASS =
  'bg-white rounded-2xl border border-slate-200/90 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)]';

/**
 * Standar kelas permukaan toolbar pencarian & filter ringkas.
 */
export const JADWAL_SUBPAGE_TOOLBAR_CLASS =
  'bg-white rounded-2xl border border-slate-200/90 shadow-[0_4px_14px_-6px_rgba(15,23,42,0.08)] p-2.5 sm:px-3.5 sm:py-2.5';

/**
 * Standar kelas empty-state sub-halaman jadwal.
 */
export const JADWAL_SUBPAGE_EMPTY_CLASS =
  'bg-white rounded-2xl border border-dashed border-slate-300/80 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.08)] p-8 sm:p-10 text-center flex flex-col items-center justify-center gap-2.5';

export interface JadwalSubpageHeaderProps {
  backHref?: string;
  backLabel?: string;
  breadcrumbLabel: string;
  title: string;
  description?: string;
  titleBadge?: React.ReactNode;
  breadcrumbSuffix?: React.ReactNode;
}

/**
 * Header seragam sub-halaman `/jadwal` di dalam shell `(protected)`:
 * 1) Baris breadcrumb tipis dengan ruang aman di pojok kanan untuk `FloatingRoleSwitcher`
 * 2) Header boxless (`h1` + deskripsi) identik halaman `/jadwal`, ber-padding kanan lega
 */
export default function JadwalSubpageHeader({
  backHref = '/jadwal',
  backLabel = 'Jadwal',
  breadcrumbLabel,
  title,
  description,
  titleBadge,
  breadcrumbSuffix,
}: JadwalSubpageHeaderProps) {
  return (
    <div className="space-y-2.5">
      {/* Baris Breadcrumb (ruang kanan aman FloatingRoleSwitcher) */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center justify-between gap-2 text-xs pr-14 sm:pr-16 xl:pr-0 min-w-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href={backHref}
            prefetch={true}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold text-slate-700 hover:text-slate-900 bg-white/90 backdrop-blur-md hover:bg-white border border-white/90 transition-all active:scale-95 shadow-[0_6px_16px_-6px_rgba(15,23,42,0.10)] shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>
          <ChevronRight
            className="w-3.5 h-3.5 shrink-0 text-slate-400"
            aria-hidden="true"
          />
          <span className="text-slate-800 font-semibold truncate">
            {breadcrumbLabel}
          </span>
        </div>

        {breadcrumbSuffix}
      </nav>

      {/* Header Halaman + Deskripsi Boxless (Identik /jadwal, Aman dari Tepi Layar & Switcher) */}
      <header className="pt-0.5 pb-0.5 pl-1.5 sm:pl-2 pr-14 sm:pr-16 xl:pr-4 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">
            {title}
          </h1>
          
        </div>
        {description && (
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            {description}
          </p>
        )}
      </header>
    </div>
  );
}
