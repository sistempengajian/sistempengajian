import React from 'react';
import PageContainer from '@/components/ui/PageContainer';

export default function KurikulumKelolaLoading() {
  return (
    <PageContainer variant="standard" className="space-y-4 animate-fade-in pb-24 sm:pb-10">
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="h-9 w-28 bg-white/90 rounded-xl animate-pulse" />
          <div className="h-4 w-32 bg-slate-200/80 rounded animate-pulse" />
        </div>
        <div className="pl-2 space-y-1.5">
          <div className="h-7 w-48 bg-slate-200/90 rounded-lg animate-pulse" />
          <div className="h-4 w-80 bg-slate-100 rounded animate-pulse" />
        </div>
      </div>

      {/* Tabs skeleton */}
      <div className="h-12 w-full bg-slate-100 rounded-2xl border border-slate-200/70 animate-pulse" />

      {/* Single-column focused form & accordion skeletons */}
      <div className="space-y-4">
        <div className="h-14 w-full bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
          <div className="h-5 w-40 bg-slate-200 rounded animate-pulse" />
          <div className="h-11 w-full bg-slate-100 rounded-xl animate-pulse" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-10 bg-slate-100 rounded-xl animate-pulse" />
            ))}
          </div>
          <div className="h-24 w-full bg-slate-100 rounded-xl animate-pulse" />
        </div>
        <div className="h-14 w-full bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
      </div>
    </PageContainer>
  );
}
