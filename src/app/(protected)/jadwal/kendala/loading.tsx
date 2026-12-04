import React from 'react';
import PageContainer from '@/components/ui/PageContainer';
import {
  JADWAL_SUBPAGE_CARD_CLASS,
  JADWAL_SUBPAGE_TOOLBAR_CLASS,
} from '@/components/jadwal/shared/JadwalSubpageHeader';

export default function PjScheduleIssuesLoading() {
  return (
    <PageContainer
      variant="medium"
      className="space-y-3.5 sm:space-y-4 animate-fade-in"
    >
      {/* Breadcrumb + Boxless Header Skeleton */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 pr-14 sm:pr-16 xl:pr-0">
          <div className="h-9 w-24 rounded-xl bg-white/85 border border-white/90 animate-pulse" />
          <div className="h-4 w-32 rounded bg-slate-300/40 animate-pulse" />
        </div>

        <div className="pt-0.5 pb-0.5 pl-1.5 sm:pl-2 pr-14 sm:pr-16 xl:pr-4 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="h-7 w-60 max-w-full rounded-xl bg-slate-300/45 animate-pulse" />
            <div className="h-6 w-28 rounded-full bg-amber-100/80 animate-pulse" />
          </div>
          <div className="h-4 w-80 max-w-full rounded-lg bg-slate-300/35 animate-pulse" />
        </div>
      </div>

      {/* Unified Toolbar Skeleton */}
      <div
        className={`${JADWAL_SUBPAGE_TOOLBAR_CLASS} flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between`}
      >
        <div className="h-9 w-full sm:w-64 rounded-xl bg-slate-100 animate-pulse sm:order-2" />
        <div className="h-9 w-full sm:w-80 rounded-full bg-slate-100 animate-pulse sm:order-1" />
      </div>

      {/* Cards List Skeleton */}
      <div className="space-y-3.5">
        {[1, 2, 3].map((idx) => (
          <div key={idx} className={`${JADWAL_SUBPAGE_CARD_CLASS} p-4 sm:p-5 space-y-3`}>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2 flex-1">
                <div className="flex items-center gap-1.5">
                  <div className="h-5 w-24 rounded-full bg-amber-100/75 animate-pulse" />
                  <div className="h-5 w-28 rounded-full bg-slate-100 animate-pulse" />
                </div>
                <div className="h-5 w-52 max-w-full rounded-lg bg-slate-200/80 animate-pulse" />
                <div className="h-3.5 w-64 max-w-full rounded bg-slate-100 animate-pulse" />
              </div>
              <div className="h-9 w-24 rounded-xl bg-slate-100 animate-pulse shrink-0" />
            </div>
            <div className="h-20 w-full rounded-2xl bg-amber-50/60 border border-amber-100 animate-pulse" />
          </div>
        ))}
      </div>
    </PageContainer>
  );
}
