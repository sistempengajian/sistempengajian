'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  GraduationCap,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import type { StudentEvaluationStatus } from '../RealtimeEvaluationSheet';

type AdvancedFilterTab = 'JENJANG' | 'BULAN' | 'STATUS';

interface EvaluationAdvancedFilterModalProps {
  isOpen: boolean;
  activeTab: AdvancedFilterTab;
  onTabChange: (tab: AdvancedFilterTab) => void;
  availableGenerations: Array<{ id: string; name: string }>;
  currentStudentGenerationId?: string;
  currentMonth: number;
  monthNames: string[];
  draftGenFilterIds: string[];
  onDraftGenFilterIdsChange: React.Dispatch<React.SetStateAction<string[]>>;
  draftMonthFilters: number[];
  onDraftMonthFiltersChange: React.Dispatch<React.SetStateAction<number[]>>;
  draftStatusFilters: StudentEvaluationStatus[];
  onDraftStatusFiltersChange: React.Dispatch<React.SetStateAction<StudentEvaluationStatus[]>>;
  totalDraftFilters: number;
  onReset: () => void;
  onClose: () => void;
  onApply: () => void;
}

const STATUS_OPTIONS: Array<{
  value: StudentEvaluationStatus;
  label: string;
  badge: string;
  description: string;
  activeCardClass: string;
  activeCheckClass: string;
  badgeClass: string;
  iconBgClass: string;
  Icon: typeof Circle;
}> = [
  {
    value: 'NOT_STARTED',
    label: 'Belum Dinilai',
    badge: 'Belum Dimulai',
    description: 'Materi belum ada catatan penilaian santri atau checklist belum tersentuh',
    activeCardClass: 'bg-slate-100/80 border-slate-400 text-slate-900 shadow-2xs',
    activeCheckClass: 'bg-slate-800 border-slate-800 text-white',
    badgeClass: 'bg-slate-200 text-slate-700',
    iconBgClass: 'bg-slate-100 text-slate-600',
    Icon: Circle,
  },
  {
    value: 'IN_PROGRESS',
    label: 'Proses',
    badge: 'Berjalan',
    description: 'Materi sebagian tuntas atau ada catatan guru tapi belum tuntas 100%',
    activeCardClass: 'bg-blue-50 border-blue-300 text-blue-950 shadow-2xs',
    activeCheckClass: 'bg-blue-600 border-blue-600 text-white',
    badgeClass: 'bg-blue-100 text-blue-800 border border-blue-200',
    iconBgClass: 'bg-blue-100 text-blue-700',
    Icon: Clock,
  },
  {
    value: 'COMPLETED',
    label: 'Tuntas',
    badge: 'Selesai 100%',
    description: 'Seluruh checklist capaian materi telah berhasil dituntaskan oleh santri',
    activeCardClass: 'bg-emerald-50 border-emerald-300 text-emerald-950 shadow-2xs',
    activeCheckClass: 'bg-emerald-600 border-emerald-600 text-white',
    badgeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
    iconBgClass: 'bg-emerald-100 text-emerald-700',
    Icon: CheckCircle2,
  },
];

/**
 * Modal filter lanjutan materi evaluasi (Jenjang, Bulan, dan Status Penilaian).
 */
export function EvaluationAdvancedFilterModal({
  isOpen,
  activeTab,
  onTabChange,
  availableGenerations,
  currentStudentGenerationId,
  currentMonth,
  monthNames,
  draftGenFilterIds,
  onDraftGenFilterIdsChange,
  draftMonthFilters,
  onDraftMonthFiltersChange,
  draftStatusFilters,
  onDraftStatusFiltersChange,
  totalDraftFilters,
  onReset,
  onClose,
  onApply,
}: EvaluationAdvancedFilterModalProps) {
  const [mounted, setMounted] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isOpen);
  useFocusTrap(isOpen, dialogRef, onClose);

  if (!mounted || !isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="advanced-filter-modal-title"
        className="bg-white w-full sm:max-w-xl md:max-w-2xl rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col max-h-[88vh] sm:max-h-[82vh] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150 overflow-hidden"
      >
        <div className="flex-shrink-0 pt-3 pb-1 flex justify-center sm:hidden">
          <div className="w-10 h-1 bg-slate-300 rounded-full" />
        </div>

        <div className="flex-shrink-0 px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-100/80 text-teal-700 flex items-center justify-center font-bold text-sm border border-teal-200/60">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h3 id="advanced-filter-modal-title" className="text-sm sm:text-base font-bold text-slate-900">
                Filter Materi Pembelajaran
              </h3>
              <p className="text-xs text-slate-500">
                Saring materi berdasarkan jenjang, bulan, dan status penilaian
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal filter"
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-shrink-0 px-4 pt-2 border-b border-slate-200 bg-slate-50/80 flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => onTabChange('JENJANG')}
            className={`flex items-center gap-2 py-2.5 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'JENJANG'
                ? 'border-teal-600 text-teal-900 bg-white rounded-t-xl shadow-2xs'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/60 rounded-t-xl'
            }`}
          >
            <GraduationCap className="w-4 h-4 text-teal-600" />
            <span>Jenjang ({draftGenFilterIds.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange('BULAN')}
            className={`flex items-center gap-2 py-2.5 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'BULAN'
                ? 'border-teal-600 text-teal-900 bg-white rounded-t-xl shadow-2xs'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/60 rounded-t-xl'
            }`}
          >
            <Calendar className="w-4 h-4 text-teal-600" />
            <span>Bulan ({draftMonthFilters.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange('STATUS')}
            className={`flex items-center gap-2 py-2.5 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'STATUS'
                ? 'border-teal-600 text-teal-900 bg-white rounded-t-xl shadow-2xs'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/60 rounded-t-xl'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 text-teal-600" />
            <span>Status ({draftStatusFilters.length})</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {activeTab === 'JENJANG' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-1">
                <span className="text-xs font-bold text-slate-800">Pilih Jenjang / Generasi Santri:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onDraftGenFilterIdsChange(availableGenerations.map((g) => g.id))}
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800 underline cursor-pointer"
                  >
                    Pilih Semua
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => onDraftGenFilterIdsChange([])}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700 underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {availableGenerations.map((gen) => {
                  const isChecked = draftGenFilterIds.includes(gen.id);
                  const isCurrentStudentGen = currentStudentGenerationId === gen.id;
                  return (
                    <button
                      key={gen.id}
                      type="button"
                      role="checkbox"
                      aria-checked={isChecked}
                      onClick={() => {
                        onDraftGenFilterIdsChange((prev) =>
                          prev.includes(gen.id) ? prev.filter((id) => id !== gen.id) : [...prev, gen.id]
                        );
                      }}
                      className={`w-full text-left p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isChecked
                          ? 'bg-teal-50/80 border-teal-300 ring-1 ring-teal-500/20 text-teal-950 shadow-2xs'
                          : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold">{gen.name}</span>
                          {isCurrentStudentGen && (
                            <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-md bg-teal-100 text-teal-800 border border-teal-200">
                              Jenjang Santri
                            </span>
                          )}
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
                          isChecked ? 'bg-teal-600 border-teal-600 text-white' : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'BULAN' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-1 flex-wrap gap-2">
                <span className="text-xs font-bold text-slate-800">Pilih Target Bulan Pembelajaran:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onDraftMonthFiltersChange([currentMonth])}
                    className="text-xs font-bold text-teal-700 bg-teal-50 hover:bg-teal-100 px-2 py-0.5 rounded-md border border-teal-200 transition-colors cursor-pointer"
                  >
                    Bulan Ini ({monthNames[currentMonth - 1]})
                  </button>
                  <button
                    type="button"
                    onClick={() => onDraftMonthFiltersChange([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])}
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800 underline cursor-pointer"
                  >
                    Semua
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => onDraftMonthFiltersChange([])}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700 underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {monthNames.map((name, index) => {
                  const monthNum = index + 1;
                  const isChecked = draftMonthFilters.includes(monthNum);
                  const isNow = monthNum === currentMonth;

                  return (
                    <button
                      key={monthNum}
                      type="button"
                      role="checkbox"
                      aria-checked={isChecked}
                      onClick={() => {
                        onDraftMonthFiltersChange((prev) =>
                          prev.includes(monthNum)
                            ? prev.filter((m) => m !== monthNum)
                            : [...prev, monthNum]
                        );
                      }}
                      className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                        isChecked
                          ? 'bg-teal-50/90 border-teal-300 ring-1 ring-teal-500/20 text-teal-950 font-bold shadow-2xs'
                          : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-xs">{name}</span>
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                            isChecked ? 'bg-teal-600 border-teal-600 text-white' : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                      </div>
                      {isNow && (
                        <div className="mt-1">
                          <span className="text-xs font-bold text-teal-700 bg-teal-100/70 px-1.5 py-0.5 rounded">
                            Bulan Ini
                          </span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'STATUS' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-1">
                <span className="text-xs font-bold text-slate-800">Pilih Status Penilaian Santri:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onDraftStatusFiltersChange(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'])}
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800 underline cursor-pointer"
                  >
                    Pilih Semua
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => onDraftStatusFiltersChange([])}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700 underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {STATUS_OPTIONS.map((opt) => {
                  const isChecked = draftStatusFilters.includes(opt.value);
                  const { Icon } = opt;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="checkbox"
                      aria-checked={isChecked}
                      onClick={() => {
                        onDraftStatusFiltersChange((prev) =>
                          prev.includes(opt.value)
                            ? prev.filter((s) => s !== opt.value)
                            : [...prev, opt.value]
                        );
                      }}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isChecked
                          ? opt.activeCardClass
                          : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className={`w-8 h-8 rounded-xl ${opt.iconBgClass} flex items-center justify-center shrink-0 mt-0.5`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-slate-900">{opt.label}</span>
                            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${opt.badgeClass}`}>
                              {opt.badge}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">{opt.description}</p>
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
                          isChecked ? opt.activeCheckClass : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex-shrink-0 px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onReset}
            disabled={totalDraftFilters === 0}
            className={`inline-flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${
              totalDraftFilters > 0
                ? 'text-rose-600 hover:text-rose-700'
                : 'text-slate-500 cursor-not-allowed'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Pilihan</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs font-bold transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onApply}
              className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
            >
              <span>{totalDraftFilters > 0 ? `Terapkan (${totalDraftFilters})` : 'Terapkan'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
