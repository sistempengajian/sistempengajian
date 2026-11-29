'use client';

import React, { useMemo, useState } from 'react';
import {
  User,
  UserCheck,
  Search,
  Star,
  Plus,
  X,
  ChevronDown,
} from 'lucide-react';
import type { AvailableTeacher } from '../InteractiveCalendar';
import { getBaseDisplayName, matchesNameQuery } from '@/lib/student-name';
import {
  FIELD_INPUT_CLASS,
  type ScheduleFormAccent,
} from './scheduleFormTheme';

interface ScheduleTeachersSectionProps {
  scopedTeachers: AvailableTeacher[];
  allTeachers: AvailableTeacher[];
  selectedTeacherIds: string[];
  primaryTeacherId: string;
  onAddTeacher: (teacherId: string) => void;
  onRemoveTeacher: (teacherId: string) => void;
  onSetPrimaryTeacher: (teacherId: string) => void;
  substituteTeacherId: string;
  onChangeSubstituteTeacherId: (teacherId: string) => void;
  isProposalMode?: boolean;
  accent: ScheduleFormAccent;
}

export default function ScheduleTeachersSection({
  scopedTeachers,
  allTeachers,
  selectedTeacherIds,
  primaryTeacherId,
  onAddTeacher,
  onRemoveTeacher,
  onSetPrimaryTeacher,
  substituteTeacherId,
  onChangeSubstituteTeacherId,
  isProposalMode = false,
  accent,
}: ScheduleTeachersSectionProps) {
  const [teacherQuery, setTeacherQuery] = useState('');
  const [showPickerList, setShowPickerList] = useState(false);
  const [includeCrossUnitTeachers, setIncludeCrossUnitTeachers] = useState(false);
  const [showBadalField, setShowBadalField] = useState(
    Boolean(substituteTeacherId)
  );
  const [badalQuery, setBadalQuery] = useState('');

  const teacherNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of allTeachers) {
      map.set(t.id, getBaseDisplayName(t));
    }
    return map;
  }, [allTeachers]);

  const baseTeacherPool = useMemo(() => {
    if (includeCrossUnitTeachers || scopedTeachers.length === 0) {
      return allTeachers;
    }
    return scopedTeachers;
  }, [includeCrossUnitTeachers, scopedTeachers, allTeachers]);

  const candidateTeachers = useMemo(() => {
    const q = teacherQuery.trim().toLowerCase();
    return baseTeacherPool.filter((t) => {
      if (selectedTeacherIds.includes(t.id)) return false;
      if (!q) return true;
      return matchesNameQuery(t, q);
    });
  }, [baseTeacherPool, selectedTeacherIds, teacherQuery]);

  const candidateBadalTeachers = useMemo(() => {
    const q = badalQuery.trim().toLowerCase();
    return allTeachers.filter((t) => {
      if (selectedTeacherIds.includes(t.id)) return false;
      if (!q) return true;
      return matchesNameQuery(t, q);
    });
  }, [allTeachers, selectedTeacherIds, badalQuery]);

  const hasExtraUnitTeachers = allTeachers.length > scopedTeachers.length;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
          <User className={`w-3.5 h-3.5 ${accent.iconColor}`} />
          Pengajar / Ustadz
        </span>
        {selectedTeacherIds.length > 0 && (
          <span className="text-xs font-medium text-slate-500">
            {selectedTeacherIds.length} Pengampu
          </span>
        )}
      </div>

      {/* Selected Teacher Chips */}
      {selectedTeacherIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedTeacherIds.map((tId) => {
            const isPrimary = primaryTeacherId === tId;
            const name = teacherNameMap.get(tId) || 'Pengajar';
            return (
              <div
                key={tId}
                className={`inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 rounded-xl border text-xs font-semibold ${
                  isPrimary
                    ? accent.softTag
                    : 'bg-slate-50 border-slate-200/80 text-slate-700'
                }`}
              >
                {isPrimary && <Star className="w-3 h-3 fill-current shrink-0" />}
                <span>{name}</span>
                {isPrimary ? (
                  <span className="text-xs opacity-75 font-medium">
                    · Utama
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSetPrimaryTeacher(tId)}
                    className="px-1.5 py-0.5 rounded-md bg-white/90 border border-slate-200 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Jadikan Utama
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onRemoveTeacher(tId)}
                  aria-label={`Hapus ${name}`}
                  className="p-0.5 rounded hover:bg-rose-50 hover:text-rose-600 text-slate-400 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Searchable Teacher Picker */}
      <div className="space-y-1.5">
        <div className="relative flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={teacherQuery}
              onFocus={() => setShowPickerList(true)}
              onChange={(e) => {
                setTeacherQuery(e.target.value);
                setShowPickerList(true);
              }}
              placeholder={
                selectedTeacherIds.length === 0
                  ? 'Cari & pilih Ustadz utama...'
                  : 'Tambah pengampu pendamping...'
              }
              className={`${FIELD_INPUT_CLASS} pl-9 pr-9 ${accent.inputFocus}`}
            />
            <button
              type="button"
              onClick={() => setShowPickerList((prev) => !prev)}
              aria-label="Tampilkan daftar pengajar"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  showPickerList ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>
        </div>

        {showPickerList && (
          <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            {hasExtraUnitTeachers && (
              <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  {includeCrossUnitTeachers
                    ? `Semua wilayah (${allTeachers.length})`
                    : `Pengajar unit ini (${scopedTeachers.length})`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setIncludeCrossUnitTeachers((prev) => !prev)
                  }
                  className={`font-semibold cursor-pointer ${accent.iconColor}`}
                >
                  {includeCrossUnitTeachers
                    ? 'Khusus unit ini'
                    : 'Tampilkan lintas unit'}
                </button>
              </div>
            )}

            <div className="max-h-40 overflow-y-auto divide-y divide-slate-100">
              {candidateTeachers.length === 0 ? (
                <div className="p-3 text-center text-xs text-slate-500">
                  Tidak ada pengajar tersedia.
                </div>
              ) : (
                candidateTeachers.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      onAddTeacher(t.id);
                      setTeacherQuery('');
                      setShowPickerList(false);
                    }}
                    className="w-full min-h-[42px] px-3 py-2 text-left text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="truncate">{getBaseDisplayName(t)}</span>
                    <Plus className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Ustadz Badal (Tersembunyi di mode pengajuan Pengajar) */}
      {!isProposalMode && (
        <div className="pt-1">
          {!showBadalField && !substituteTeacherId ? (
            <button
              type="button"
              onClick={() => setShowBadalField(true)}
              className="text-xs font-semibold text-amber-700 hover:text-amber-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Delegasikan Ustadz Badal (Opsional)
            </button>
          ) : (
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-amber-600" />
                  Ustadz Badal (Pengganti)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onChangeSubstituteTeacherId('');
                    setBadalQuery('');
                    setShowBadalField(false);
                  }}
                  className="text-xs font-medium text-amber-700 hover:text-rose-600 cursor-pointer"
                >
                  Hapus Badal
                </button>
              </div>

              {substituteTeacherId ? (
                <div className="flex items-center justify-between px-3 py-2 bg-white rounded-lg border border-amber-200 text-xs sm:text-sm font-semibold text-amber-900">
                  <span>
                    {teacherNameMap.get(substituteTeacherId) || 'Ustadz Badal'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeSubstituteTeacherId('')}
                    className="text-xs text-slate-500 hover:text-rose-600 cursor-pointer"
                  >
                    Ganti
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={badalQuery}
                    onChange={(e) => setBadalQuery(e.target.value)}
                    placeholder="Cari nama Ustadz Badal..."
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-amber-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                  <div className="max-h-32 overflow-y-auto bg-white rounded-lg border border-amber-200/70 divide-y divide-slate-100">
                    {candidateBadalTeachers.length === 0 ? (
                      <div className="p-2.5 text-center text-xs text-slate-500">
                        Tidak ada kandidat tersedia.
                      </div>
                    ) : (
                      candidateBadalTeachers.slice(0, 12).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            onChangeSubstituteTeacherId(t.id);
                            setBadalQuery('');
                          }}
                          className="w-full min-h-[38px] px-3 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-amber-50/70 cursor-pointer"
                        >
                          {getBaseDisplayName(t)}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
