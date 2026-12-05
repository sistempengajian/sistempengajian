import React from 'react';

export default function KurikulumLoading() {
  return (
    <div className="space-y-3.5 sm:space-y-4 max-w-4xl mx-auto px-4 sm:px-6 py-4 sm:py-6 animate-fade-in pb-20 sm:pb-8">
      {/* Top Header Skeleton selaras gaya boxless /jadwal */}
      <header className="pt-1 pb-0.5 pr-12 sm:pr-0 pl-2 flex items-start justify-between gap-2">
        <div className="space-y-1.5">
          <div className="h-7 w-52 bg-slate-200/90 rounded-lg animate-pulse" />
          <div className="h-4 w-72 sm:w-96 bg-slate-100 rounded-md animate-pulse" />
        </div>
      </header>

      {/* Generation Tabs Selector Skeleton */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="h-10 w-28 bg-white/80 border border-slate-200/70 rounded-xl shrink-0 animate-pulse"
          />
        ))}
      </div>

      {/* Filter & Search Bar Skeleton */}
      <div className="bg-white/80 border border-slate-200/70 rounded-2xl p-2.5 flex items-center gap-2">
        <div className="h-10 flex-1 bg-slate-100 rounded-xl animate-pulse" />
        <div className="h-10 w-28 bg-slate-100 rounded-xl animate-pulse shrink-0" />
      </div>

      {/* Curriculum Target & Materials Skeleton List */}
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="bg-white/80 backdrop-blur-md p-4 sm:p-5 rounded-2xl border border-slate-200/70 shadow-2xs space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="space-y-1.5 flex-1">
                <div className="flex items-center gap-2">
                  <div className="h-5 w-44 bg-slate-200/90 rounded-md animate-pulse" />
                  <div className="h-4 w-16 bg-slate-100 rounded-full animate-pulse" />
                </div>
                <div className="h-3 w-64 bg-slate-100 rounded-md animate-pulse" />
              </div>
              <div className="w-9 h-9 rounded-xl bg-slate-100 animate-pulse" />
            </div>
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-slate-200 rounded-full w-2/3 animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
