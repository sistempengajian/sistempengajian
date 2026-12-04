'use client';

import React, { useId } from 'react';
import { QUICK_TAGS } from '@/components/presensi/evaluation/types';
import { ADAB_QUICK_PILLS } from './types';

interface AdabSessionFieldsSectionProps {
  adabScore: number;
  keaktifanScore: number;
  selectedTags: string[];
  teacherNote: string;
  onAdabScoreChange: (val: number) => void;
  onKeaktifanScoreChange: (val: number) => void;
  onToggleTag: (tag: string) => void;
  onTeacherNoteChange: (val: string) => void;
  helperText?: string;
  compact?: boolean;
  darkSurface?: boolean;
}

/**
 * Kontrol terpadu untuk menilai Adab & Akhlaq (50-100), Keaktifan & Tartil (50-100),
 * Quick Tags, serta catatan orang tua. Dipakai bersama di mode Individu, Nilai Banyak, dan Adab Sesi.
 */
export function AdabSessionFieldsSection({
  adabScore,
  keaktifanScore,
  selectedTags,
  teacherNote,
  onAdabScoreChange,
  onKeaktifanScoreChange,
  onToggleTag,
  onTeacherNoteChange,
  helperText,
  compact = false,
  darkSurface = false,
}: AdabSessionFieldsSectionProps) {
  const adabSliderId = useId();
  const keaktifanSliderId = useId();
  const noteInputId = useId();

  const cardSurface = darkSurface
    ? 'bg-slate-800/90 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200/90 text-slate-900';
  const labelText = darkSurface ? 'text-slate-200' : 'text-slate-700';
  const mutedText = darkSurface ? 'text-slate-400' : 'text-slate-500';
  const inputSurface = darkSurface
    ? 'bg-slate-800 border-slate-700 text-white placeholder:text-slate-400 focus:border-teal-400'
    : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-teal-500';

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className={`p-2.5 rounded-xl border space-y-1.5 ${cardSurface}`}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor={adabSliderId} className={`font-semibold ${labelText}`}>
              Adab &amp; Akhlaq
            </label>
            <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200/80 tabular-nums">
              {adabScore}/100
            </span>
          </div>
          <input
            id={adabSliderId}
            type="range"
            min={50}
            max={100}
            value={adabScore}
            onChange={(e) => onAdabScoreChange(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
          <div className="flex items-center gap-1 flex-wrap">
            {ADAB_QUICK_PILLS.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onAdabScoreChange(val)}
                className={`min-h-[28px] px-2 rounded-lg text-xs font-semibold tabular-nums border transition cursor-pointer ${
                  adabScore === val
                    ? 'bg-amber-500 text-white border-amber-500'
                    : darkSurface
                      ? 'bg-slate-700/80 text-slate-200 border-slate-600 hover:bg-slate-700'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {val}
              </button>
            ))}
          </div>
        </div>

        <div className={`p-2.5 rounded-xl border space-y-1.5 ${cardSurface}`}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor={keaktifanSliderId} className={`font-semibold ${labelText}`}>
              Keaktifan &amp; Tartil
            </label>
            <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200/80 tabular-nums">
              {keaktifanScore}/100
            </span>
          </div>
          <input
            id={keaktifanSliderId}
            type="range"
            min={50}
            max={100}
            value={keaktifanScore}
            onChange={(e) => onKeaktifanScoreChange(Number(e.target.value))}
            className="w-full accent-teal-500 cursor-pointer"
          />
          <div className="flex items-center gap-1 flex-wrap">
            {ADAB_QUICK_PILLS.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onKeaktifanScoreChange(val)}
                className={`min-h-[28px] px-2 rounded-lg text-xs font-semibold tabular-nums border transition cursor-pointer ${
                  keaktifanScore === val
                    ? 'bg-teal-600 text-white border-teal-600'
                    : darkSurface
                      ? 'bg-slate-700/80 text-slate-200 border-slate-600 hover:bg-slate-700'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {val}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <span className={`block text-xs font-semibold ${labelText}`}>
          Tag Cepat Sesi
        </span>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_TAGS.map((tag) => {
            const isSelected = selectedTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onToggleTag(tag)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-600 font-semibold'
                    : darkSurface
                      ? 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor={noteInputId} className={`block text-xs font-semibold ${labelText}`}>
          Catatan Orang Tua / Sesi{' '}
          <span className={`font-normal ${mutedText}`}>(Opsional)</span>
        </label>
        <textarea
          id={noteInputId}
          rows={2}
          value={teacherNote}
          onChange={(e) => onTeacherNoteChange(e.target.value)}
          placeholder="Tuliskan catatan singkat untuk buku penghubung orang tua..."
          className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/25 ${inputSurface}`}
        />
      </div>

      {helperText && (
        <p className={`text-xs leading-relaxed ${mutedText}`}>{helperText}</p>
      )}
    </div>
  );
}
