import React from 'react';

export default function ScheduleModuleLoading() {
  return (
    <div className="min-h-screen bg-slate-50/75 animate-fade-in">
      <div className="sticky top-0 z-30 bg-white/95 border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-2.5 sm:px-4 h-14 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-24 rounded-full bg-slate-100 animate-pulse" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-40 rounded bg-slate-200/80 animate-pulse" />
              <div className="h-3 w-28 rounded bg-slate-100 animate-pulse" />
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-9 h-9 rounded-full bg-slate-100 animate-pulse" />
            <div className="h-9 w-20 rounded-full bg-slate-100 animate-pulse" />
          </div>
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-2.5 sm:px-4 pt-3 sm:pt-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="h-8 w-44 rounded-full bg-white border border-slate-200 animate-pulse" />
          <div className="h-4 w-24 rounded bg-slate-100 animate-pulse" />
        </div>

        {[1, 2].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 space-y-2.5"
          >
            <div className="h-4 w-36 rounded bg-slate-100 animate-pulse" />
            <div className="h-5 w-2/3 rounded bg-slate-200/80 animate-pulse" />
            <div className="h-10 w-full rounded-xl bg-slate-50 animate-pulse" />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[1, 2, 3, 4, 5, 6].map((pill) => (
                <div
                  key={pill}
                  className="h-7 w-20 rounded-full bg-slate-100 animate-pulse"
                />
              ))}
            </div>
          </div>
        ))}
      </main>
    </div>
  );
}
