import React from 'react';
import PageContainer from '@/components/ui/PageContainer';

export default function ScheduleDetailLoading() {
  return (
    <PageContainer variant="medium" className="space-y-4 animate-fade-in">
      {/* Single-Line Breadcrumb Skeleton */}
      <div className="flex items-center gap-2 pr-14 sm:pr-16 xl:pr-0">
        <div className="h-9 w-24 bg-white/85 rounded-xl border border-white/90 animate-pulse" />
        <div className="h-4 w-40 bg-slate-400/15 rounded-md animate-pulse" />
      </div>

      {/* Compact Hero Skeleton */}
      <div className="rounded-3xl bg-white/90 backdrop-blur-md border border-white/90 p-4 sm:p-6 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)] space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-7 w-32 bg-emerald-100/70 rounded-full animate-pulse" />
            <div className="h-7 w-36 bg-slate-100 rounded-full animate-pulse" />
          </div>
          <div className="w-9 h-9 rounded-full bg-slate-100 animate-pulse" />
        </div>
        <div className="h-7 w-2/3 bg-slate-200/85 rounded-xl animate-pulse" />
        <div className="flex flex-wrap gap-3">
          <div className="h-4 w-44 bg-slate-100 rounded-md animate-pulse" />
          <div className="h-4 w-28 bg-slate-100 rounded-md animate-pulse" />
          <div className="h-4 w-24 bg-slate-100 rounded-md animate-pulse" />
        </div>
      </div>

      {/* 1-Row Attendance Strip Skeleton */}
      <div className="rounded-2xl bg-white/90 backdrop-blur-md border border-white/90 px-4 py-3 space-y-2 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)]">
        <div className="flex items-center justify-between gap-2">
          <div className="h-4 w-56 bg-slate-100 rounded animate-pulse" />
          <div className="h-4 w-16 bg-slate-100 rounded animate-pulse" />
        </div>
        <div className="h-1.5 w-full bg-slate-100 rounded-full animate-pulse" />
      </div>

      {/* Segmented Tabs Skeleton */}
      <div className="rounded-2xl bg-white/85 border border-white/90 p-1.5 flex gap-1.5 shadow-[0_4px_14px_-6px_rgba(15,23,42,0.08)]">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-10 flex-1 bg-slate-100 rounded-xl animate-pulse" />
        ))}
      </div>

      {/* Active Tab Body Skeleton */}
      <div className="rounded-3xl bg-white/90 backdrop-blur-md border border-white/90 p-4 sm:p-5 space-y-3 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)]">
        <div className="h-5 w-40 bg-slate-200/80 rounded animate-pulse" />
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-16 bg-slate-50 rounded-2xl animate-pulse" />
        ))}
      </div>
    </PageContainer>
  );
}
