'use client';

import React, { useCallback, useMemo, useState } from 'react';
import {
  ChevronDown,
  GraduationCap,
  Loader2,
  Search,
  Users,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { getScheduleClassStudentsAction } from '@/app/(protected)/jadwal/actions';
import StudentAttendanceStatusBadge from './StudentAttendanceStatusBadge';
import type {
  DetailAccentTokens,
  FilteredTargetClassItem,
  ScheduleClassStudentsResult,
} from './scheduleDetailTypes';

interface GenerationAccordionTarget {
  id: string;
  name: string;
  code: string;
}

interface ScheduleClassAccordionListProps {
  scheduleId: string;
  hasClassTarget: boolean;
  resolvedTargetClasses: FilteredTargetClassItem[];
  targetScope?: string;
  targetGenerations?: GenerationAccordionTarget[];
  organizationName?: string | null;
  totalTargetStudents: number;
  isStudentMode: boolean;
  isParentMode: boolean;
  viewRole?: string | null;
  accent: DetailAccentTokens;
}

export default function ScheduleClassAccordionList({
  scheduleId,
  hasClassTarget,
  resolvedTargetClasses,
  targetScope,
  targetGenerations = [],
  organizationName,
  totalTargetStudents,
  isStudentMode,
  isParentMode,
  viewRole,
  accent,
}: ScheduleClassAccordionListProps) {
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [showAllClasses, setShowAllClasses] = useState(false);
  const [rosterCache, setRosterCache] = useState<Record<string, ScheduleClassStudentsResult>>({});
  const [loadingKeys, setLoadingKeys] = useState<Record<string, boolean>>({});
  const [errorKeys, setErrorKeys] = useState<Record<string, string>>({});
  const [searchByKey, setSearchByKey] = useState<Record<string, string>>({});

  const roleCacheSuffix = useMemo(() => {
    if (viewRole) return viewRole;
    if (isParentMode) return 'parent';
    if (isStudentMode) return 'student';
    return 'collective';
  }, [viewRole, isParentMode, isStudentMode]);

  const loadRoster = useCallback(
    async (
      targetKey: string,
      params: { classId?: string; generationId?: string },
      forceRefresh = false
    ) => {
      const cacheKeyStr = `${targetKey}::${roleCacheSuffix}`;
      if (!forceRefresh && (rosterCache[cacheKeyStr] || loadingKeys[cacheKeyStr])) {
        return;
      }

      setLoadingKeys((prev) => ({ ...prev, [cacheKeyStr]: true }));
      setErrorKeys((prev) => {
        const next = { ...prev };
        delete next[cacheKeyStr];
        return next;
      });

      try {
        const res = await getScheduleClassStudentsAction({
          scheduleId,
          classId: params.classId || null,
          generationId: params.generationId || null,
          viewRole: viewRole || (isParentMode ? 'parent' : isStudentMode ? 'student' : null),
        });

        if (res.error || !res.data) {
          setErrorKeys((prev) => ({
            ...prev,
            [cacheKeyStr]: res.error || 'Gagal memuat daftar santri.',
          }));
        } else {
          setRosterCache((prev) => ({
            ...prev,
            [cacheKeyStr]: res.data!,
          }));
        }
      } catch (err: any) {
        setErrorKeys((prev) => ({
          ...prev,
          [cacheKeyStr]: err?.message || 'Gagal memuat daftar santri.',
        }));
      } finally {
        setLoadingKeys((prev) => ({ ...prev, [cacheKeyStr]: false }));
      }
    },
    [
      scheduleId,
      roleCacheSuffix,
      rosterCache,
      loadingKeys,
      viewRole,
      isParentMode,
      isStudentMode,
    ]
  );

  const toggleAccordion = (
    targetKey: string,
    params: { classId?: string; generationId?: string }
  ) => {
    const nextOpen = !expandedKeys[targetKey];
    setExpandedKeys((prev) => ({ ...prev, [targetKey]: nextOpen }));
    if (nextOpen) {
      loadRoster(targetKey, params);
    }
  };

  const renderRosterBody = (
    targetKey: string,
    params: { classId?: string; generationId?: string }
  ) => {
    const cacheKeyStr = `${targetKey}::${roleCacheSuffix}`;
    const isLoading = Boolean(loadingKeys[cacheKeyStr]);
    const errMsg = errorKeys[cacheKeyStr] || null;
    const result = rosterCache[cacheKeyStr];
    const query = (searchByKey[targetKey] || '').trim().toLowerCase();

    if (isLoading && !result) {
      return (
        <div className="px-4 py-3.5 border-t border-slate-200/70 bg-white/90 flex items-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-slate-400 shrink-0" />
          <span>Memuat daftar santri...</span>
        </div>
      );
    }

    if (errMsg) {
      return (
        <div className="px-4 py-3 border-t border-slate-200/70 bg-rose-50/70 flex items-center justify-between gap-2 text-xs text-rose-700">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{errMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => loadRoster(targetKey, params, true)}
            className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 font-bold hover:bg-rose-100 shrink-0 cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      );
    }

    const students = result?.students || [];
    if (students.length === 0) {
      return (
        <div className="px-4 py-3.5 border-t border-slate-200/70 bg-white/90 text-xs text-slate-500 text-center">
          Belum ada santri aktif pada kelompok peserta ini.
        </div>
      );
    }

    const filteredStudents = query
      ? students.filter(
          (st) =>
            st.displayName.toLowerCase().includes(query) ||
            st.fullName.toLowerCase().includes(query)
        )
      : students;

    return (
      <div className="border-t border-slate-200/70 bg-white/95 p-3 sm:p-3.5 space-y-2.5">
        {students.length > 6 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchByKey[targetKey] || ''}
              onChange={(e) =>
                setSearchByKey((prev) => ({ ...prev, [targetKey]: e.target.value }))
              }
              placeholder="Cari nama santri..."
              className="w-full min-h-[34px] pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/90 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-400"
            />
          </div>
        )}

        {filteredStudents.length === 0 ? (
          <div className="py-3 text-center text-xs text-slate-500">
            Santri tidak ditemukan untuk kata kunci &ldquo;{searchByKey[targetKey]}&rdquo;.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {filteredStudents.map((st, idx) => (
              <div
                key={st.studentId}
                className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                  st.isSelfOrChild
                    ? 'bg-emerald-50/60 border-emerald-200/90'
                    : 'bg-slate-50/75 border-slate-200/75'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-white border border-slate-200/80 text-[11px] font-bold text-slate-600 flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {st.displayName}
                      </span>
                      {st.isSelfOrChild && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold shrink-0">
                          {isParentMode ? 'Ananda' : 'Saya'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 truncate">
                      {st.displayName !== st.fullName && (
                        <>
                          <span className="truncate">{st.fullName}</span>
                          <span>·</span>
                        </>
                      )}
                      <span className="shrink-0">
                        {st.gender === 'FEMALE' ? 'Akhwat' : 'Ikhwan'}
                      </span>
                    </div>
                  </div>
                </div>

                {result?.canSeeAttendance && st.attendanceStatus && (
                  <StudentAttendanceStatusBadge
                    status={st.attendanceStatus}
                    pendingAbsenceType={st.pendingAbsenceType}
                    compact
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  if (hasClassTarget) {
    if (resolvedTargetClasses.length === 0) {
      return (
        <div className="p-4 rounded-2xl bg-slate-50/80 border border-dashed border-slate-200 text-xs text-slate-600 text-center">
          Belum ada peserta santri aktif pada daftar kelas yang terhubung dengan sesi ini.
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        <div className="space-y-2">
          {resolvedTargetClasses.map((cls, idx) => {
            const targetKey = `class:${cls.classId}`;
            const isOpen = Boolean(expandedKeys[targetKey]);
            const hiddenOnMobile = idx >= 6 && !showAllClasses;

            return (
              <div
                key={cls.classId}
                className={`rounded-2xl border transition-colors overflow-hidden ${
                  isOpen
                    ? accent.accordionActive
                    : 'border-slate-200/80 bg-slate-50/75 hover:bg-slate-50'
                } ${hiddenOnMobile ? 'hidden sm:block' : 'block'}`}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleAccordion(targetKey, { classId: cls.classId })}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left cursor-pointer select-none"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${accent.softBadge}`}
                    >
                      <GraduationCap className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {cls.className}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {cls.generationName || 'Umum'} · {cls.tierLevel}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold text-slate-700 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200/80 tabular-nums">
                      {cls.totalStudents} Santri
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${
                        isOpen ? `rotate-180 ${accent.iconText}` : 'text-slate-400'
                      }`}
                    />
                  </div>
                </button>

                {isOpen && renderRosterBody(targetKey, { classId: cls.classId })}
              </div>
            );
          })}
        </div>

        {resolvedTargetClasses.length > 6 && (
          <button
            type="button"
            onClick={() => setShowAllClasses((prev) => !prev)}
            className="sm:hidden w-full min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200/80 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            <span>
              {showAllClasses
                ? 'Ringkas Daftar Kelas'
                : `Lihat Semua (${resolvedTargetClasses.length} Kelas)`}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                showAllClasses ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}
      </div>
    );
  }

  if (targetScope === 'GENERASI' && targetGenerations.length > 0) {
    return (
      <div className="space-y-2">
        {targetGenerations.map((gen) => {
          const targetKey = `gen:${gen.id}`;
          const isOpen = Boolean(expandedKeys[targetKey]);

          return (
            <div
              key={gen.id}
              className={`rounded-2xl border transition-colors overflow-hidden ${
                isOpen
                  ? accent.accordionActive
                  : 'border-slate-200/80 bg-slate-50/75 hover:bg-slate-50'
              }`}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggleAccordion(targetKey, { generationId: gen.id })}
                className="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left cursor-pointer select-none"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${accent.softBadge}`}
                  >
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                      {gen.name}
                    </div>
                    <div className="text-xs text-slate-500 font-mono truncate">{gen.code}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold">
                    Lihat Santri
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      isOpen ? `rotate-180 ${accent.iconText}` : 'text-slate-400'
                    }`}
                  />
                </div>
              </button>

              {isOpen && renderRosterBody(targetKey, { generationId: gen.id })}
            </div>
          );
        })}
      </div>
    );
  }

  const wilayahKey = 'wilayah:ALL';
  const isWilayahOpen = Boolean(expandedKeys[wilayahKey]);

  return (
    <div
      className={`rounded-2xl border transition-colors overflow-hidden ${
        isWilayahOpen
          ? accent.accordionActive
          : 'border-slate-200/80 bg-slate-50/80 hover:bg-slate-50'
      }`}
    >
      <button
        type="button"
        aria-expanded={isWilayahOpen}
        onClick={() => toggleAccordion(wilayahKey, {})}
        className="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left cursor-pointer select-none"
      >
        <div className="flex items-center gap-2.5 min-w-0 text-xs text-slate-600">
          <CheckCircle2 className={`w-4 h-4 shrink-0 ${accent.iconText}`} />
          <span>
            Sesi pengajian ini terbuka untuk{' '}
            <strong>seluruh santri dan jamaah</strong> di lingkungan{' '}
            <strong>{organizationName || 'Wilayah'}</strong>.
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {totalTargetStudents > 0 && (
            <span className="text-xs font-semibold text-slate-700 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200/80 tabular-nums">
              {totalTargetStudents} Santri
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-200 ${
              isWilayahOpen ? `rotate-180 ${accent.iconText}` : 'text-slate-400'
            }`}
          />
        </div>
      </button>

      {isWilayahOpen && renderRosterBody(wilayahKey, {})}
    </div>
  );
}
