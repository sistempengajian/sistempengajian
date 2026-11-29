'use client';

import React, { useMemo, useState } from 'react';
import {
  Users,
  Globe2,
  BookOpen,
  GraduationCap,
  Search,
  Check,
  X,
} from 'lucide-react';
import { RollingTargetScope } from '@prisma/client';
import type {
  AvailableClass,
  AvailableGeneration,
} from '../InteractiveCalendar';
import {
  FIELD_INPUT_CLASS,
  type ScheduleFormAccent,
} from './scheduleFormTheme';

interface ScheduleTargetSectionProps {
  targetScope: RollingTargetScope;
  onChangeTargetScope: (scope: RollingTargetScope) => void;
  selectedClassIds: string[];
  onChangeSelectedClassIds: (ids: string[]) => void;
  filteredClasses: AvailableClass[];
  showOrganizationSubLabel: boolean;
  selectedOrgName: string;
  selectedGenerationIds: string[];
  onChangeSelectedGenerationIds: (ids: string[]) => void;
  availableGenerations: AvailableGeneration[];
  accent: ScheduleFormAccent;
}

const SCOPE_OPTIONS: Array<{
  value: RollingTargetScope;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: RollingTargetScope.WILAYAH_UMUM, label: 'Umum', icon: Globe2 },
  { value: RollingTargetScope.KELAS, label: 'Kelas', icon: BookOpen },
  { value: RollingTargetScope.GENERASI, label: 'Jenjang', icon: GraduationCap },
];

export default function ScheduleTargetSection({
  targetScope,
  onChangeTargetScope,
  selectedClassIds,
  onChangeSelectedClassIds,
  filteredClasses,
  showOrganizationSubLabel,
  selectedOrgName,
  selectedGenerationIds,
  onChangeSelectedGenerationIds,
  availableGenerations,
  accent,
}: ScheduleTargetSectionProps) {
  const [classSearchQuery, setClassSearchQuery] = useState('');

  const classMap = useMemo(() => {
    const map = new Map<string, AvailableClass>();
    for (const c of filteredClasses) {
      map.set(c.id, c);
    }
    return map;
  }, [filteredClasses]);

  const displayedClasses = useMemo(() => {
    const q = classSearchQuery.trim().toLowerCase();
    if (!q) return filteredClasses;
    return filteredClasses.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.generation?.name || '').toLowerCase().includes(q) ||
        (c.organizationName || '').toLowerCase().includes(q)
    );
  }, [filteredClasses, classSearchQuery]);

  const totalSelectedStudents = useMemo(
    () =>
      selectedClassIds.reduce(
        (sum, id) => sum + (classMap.get(id)?.studentCount ?? 0),
        0
      ),
    [selectedClassIds, classMap]
  );

  const toggleClass = (classId: string) => {
    if (selectedClassIds.includes(classId)) {
      onChangeSelectedClassIds(selectedClassIds.filter((id) => id !== classId));
    } else {
      onChangeSelectedClassIds([...selectedClassIds, classId]);
    }
  };

  const toggleGeneration = (genId: string) => {
    if (selectedGenerationIds.includes(genId)) {
      onChangeSelectedGenerationIds(
        selectedGenerationIds.filter((id) => id !== genId)
      );
    } else {
      onChangeSelectedGenerationIds([...selectedGenerationIds, genId]);
    }
  };

  return (
    <div className="px-4 sm:px-6 py-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
          <Users className={`w-3.5 h-3.5 ${accent.iconColor}`} />
          Sasaran Peserta
        </span>
        {targetScope === RollingTargetScope.KELAS && selectedClassIds.length > 0 && (
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${accent.softTag}`}
            >
              {selectedClassIds.length} Kelas · {totalSelectedStudents} Santri
            </span>
            <button
              type="button"
              onClick={() => onChangeSelectedClassIds([])}
              className="text-xs font-medium text-slate-500 hover:text-rose-600 cursor-pointer"
            >
              Reset
            </button>
          </div>
        )}
        {targetScope === RollingTargetScope.GENERASI &&
          selectedGenerationIds.length > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${accent.softTag}`}
            >
              {selectedGenerationIds.length} Jenjang
            </span>
          )}
      </div>

      {/* Segmented Scope Selector */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 border border-slate-200/60">
        {SCOPE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = targetScope === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChangeTargetScope(opt.value)}
              className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                active
                  ? 'bg-white text-slate-900 shadow-2xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-800 border border-transparent'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${
                  active ? accent.iconColor : 'text-slate-400'
                }`}
              />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      {/* Mode: UMUM */}
      {targetScope === RollingTargetScope.WILAYAH_UMUM && (
        <p className="text-xs text-slate-500 bg-slate-50/90 px-3 py-2 rounded-xl border border-slate-200/60">
          Terbuka untuk seluruh santri & jamaah di{' '}
          <span className="font-semibold text-slate-700">
            {selectedOrgName || 'unit terpilih'}
          </span>
          .
        </p>
      )}

      {/* Mode: KELAS (Single & Gabungan dalam 1 checklist rapi) */}
      {targetScope === RollingTargetScope.KELAS && (
        <div className="space-y-2">
          {selectedClassIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selectedClassIds.map((id) => {
                const cls = classMap.get(id);
                if (!cls) return null;
                return (
                  <span
                    key={id}
                    className={`inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg text-xs font-semibold border ${accent.softTag}`}
                  >
                    <span>{cls.name}</span>
                    <button
                      type="button"
                      onClick={() => toggleClass(id)}
                      aria-label={`Hapus kelas ${cls.name}`}
                      className="p-0.5 rounded hover:bg-slate-900/10 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          {filteredClasses.length > 5 && (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Cari kelas, jenjang, atau kelompok..."
                value={classSearchQuery}
                onChange={(e) => setClassSearchQuery(e.target.value)}
                className={`${FIELD_INPUT_CLASS} pl-9 ${accent.inputFocus}`}
              />
            </div>
          )}

          <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50/40 divide-y divide-slate-100">
            {displayedClasses.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                {filteredClasses.length === 0
                  ? 'Belum ada kelas terdaftar di unit wilayah ini.'
                  : 'Tidak ada kelas sesuai pencarian.'}
              </div>
            ) : (
              displayedClasses.map((cls) => {
                const isSelected = selectedClassIds.includes(cls.id);
                const count = cls.studentCount ?? 0;
                return (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => toggleClass(cls.id)}
                    className={`w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-white' : 'hover:bg-white/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? accent.activePill
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3" />}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                          {cls.name}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {[
                            cls.generation?.name,
                            showOrganizationSubLabel ? cls.organizationName : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Kelas Pengajian'}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-semibold ${
                        count > 0
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                          : 'bg-slate-100 text-slate-500 border border-slate-200/80'
                      }`}
                    >
                      {count} Santri
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Mode: GENERASI / JENJANG (Multi-select pills) */}
      {targetScope === RollingTargetScope.GENERASI && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {availableGenerations.map((gen) => {
            const active = selectedGenerationIds.includes(gen.id);
            return (
              <button
                key={gen.id}
                type="button"
                onClick={() => toggleGeneration(gen.id)}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                  active
                    ? accent.softTag
                    : 'bg-slate-50/90 border-slate-200/80 text-slate-700 hover:bg-white'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  {gen.color && (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: gen.color }}
                    />
                  )}
                  <span className="truncate">{gen.name}</span>
                </span>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
          {availableGenerations.length === 0 && (
            <p className="col-span-full text-xs text-slate-500">
              Data jenjang usia belum tersedia.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
