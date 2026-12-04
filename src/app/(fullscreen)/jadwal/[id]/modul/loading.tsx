import React from 'react';

export default function ScheduleModuleLoading() {
  return (
    <div className="min-h-screen bg-slate-100/80 animate-fade-in">
      <div className="sticky top-0 z-30 bg-white/95 border-b border-slate-200/85">
        <div className="max-w-6xl mx-auto px-2.5 sm:px-4 h-14 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-slate-100 animate-pulse shrink-0" />
            <div className="space-y-1.5 min-w-0">
              <div className="h-3.5 w-40 rounded bg-slate-200/80 animate-pulse" />
              <div className="h-3 w-28 rounded bg-slate-100 animate-pulse" />
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="w-9 h-9 rounded-full bg-slate-100/80 animate-pulse" />
            <div className="h-9 w-20 rounded-full bg-slate-200/75 animate-pulse" />
          </div>
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-2.5 sm:px-4 pt-3 sm:pt-4 space-y-3">
        <div className="rounded-2xl bg-white border border-slate-200/90 shadow-[0_4px_14px_-6px_rgba(15,23,42,0.08)] p-2 sm:px-3 sm:py-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between sm:justify-start gap-2">
            <div className="h-8 w-40 rounded-full bg-slate-100 animate-pulse" />
            <div className="h-8 w-28 rounded-full bg-slate-100 animate-pulse" />
          </div>
          <div className="pt-2 border-t border-slate-100 sm:pt-0 sm:border-t-0 flex items-center justify-between sm:justify-end gap-2">
            <div className="flex items-center gap-1.5">
              <div className="h-7 w-22 rounded-full bg-slate-100 animate-pulse" />
              <div className="h-7 w-18 rounded-full bg-slate-100 animate-pulse" />
            </div>
            <div className="h-4 w-28 rounded bg-slate-100 animate-pulse" />
          </div>
        </div>

        {[1, 2].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-white border border-slate-200/90 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.10),0_2px_6px_-2px_rgba(15,23,42,0.05)] overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-slate-50/75 border-b border-slate-200/70 flex items-center justify-between">
              <div className="h-4 w-40 rounded bg-slate-200/75 animate-pulse" />
              <div className="h-4 w-16 rounded-full bg-white border border-slate-200 animate-pulse" />
            </div>
            <div className="lg:grid lg:grid-cols-12">
              <div className="lg:col-span-5 p-4 space-y-3">
                <div className="h-5 w-3/4 rounded bg-slate-200/80 animate-pulse" />
                <div className="h-10 w-full rounded-xl bg-slate-100/80 animate-pulse" />
                <div className="h-2 w-full rounded-full bg-slate-100 animate-pulse" />
              </div>
              <div className="lg:col-span-7 bg-slate-50/60 border-t lg:border-t-0 lg:border-l border-slate-200/75 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="h-4 w-28 rounded bg-slate-200/75 animate-pulse" />
                  <div className="h-7 w-24 rounded-full bg-white border border-slate-200 animate-pulse" />
                </div>
                <div className="flex flex-wrap gap-2">
                  {[1, 2, 3, 4, 5, 6].map((pill) => (
                    <div
                      key={pill}
                      className="h-8 w-20 rounded-full bg-white border border-slate-200/80 animate-pulse"
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        ))}
      </main>
    </div>
  );
}
