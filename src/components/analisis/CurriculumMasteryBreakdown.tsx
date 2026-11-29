'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CurriculumCategoryMastery, AnalyticsPeriod } from '@/app/(protected)/analisis/types';
import { BookOpen, CheckCircle, Target, Info, ChevronDown, ChevronUp, Tag, X } from 'lucide-react';
import CircularGauge from './CircularGauge';
import { CURRICULUM_CATEGORIES } from '@/lib/curriculumClassification';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface CurriculumMasteryBreakdownProps {
  categories: CurriculumCategoryMastery[];
  period?: AnalyticsPeriod;
  periodLabel?: string;
}

export const CurriculumMasteryBreakdown: React.FC<CurriculumMasteryBreakdownProps> = ({
  categories,
  period,
  periodLabel,
}) => {
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [showAllKeywordsModal, setShowAllKeywordsModal] = useState<boolean>(false);
  const [mounted, setMounted] = useState(false);
  const keywordsModalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(showAllKeywordsModal);
  useFocusTrap(showAllKeywordsModal, keywordsModalRef, () => setShowAllKeywordsModal(false));

  if (!categories || categories.length === 0) {
    return (
      <div className="rounded-3xl border border-slate-200/80 bg-white p-8 text-center text-slate-500 shadow-xs">
        Belum ada data capaian kurikulum pada unit ini.
      </div>
    );
  }

  // Calculate overall average
  const totalCompleted = categories?.reduce((acc, c) => acc + c.completedItems, 0) || 0;
  const totalTarget = categories?.reduce((acc, c) => acc + c.totalItems, 0) || 0;
  const averageRate = totalTarget > 0 
    ? Math.min(100, Math.round((totalCompleted / totalTarget) * 100)) 
    : (totalCompleted > 0 ? 100 : 0);
  const targetBenchmark = 80; // Standar target 80%

  const toggleCategoryExpand = (catName: string) => {
    setExpandedCategory((prev) => (prev === catName ? null : catName));
  };

  const getPeriodBadge = () => {
    switch (period) {
      case 'THIS_MONTH':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal-50 text-teal-700 border border-teal-200/80 shadow-2xs">
            Target Silabus Bulan Ini
          </span>
        );
      case 'LAST_MONTH':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200/80 shadow-2xs">
            Target Silabus Bulan Lalu
          </span>
        );
      case 'THIS_SEMESTER':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80 shadow-2xs">
            Target Silabus Semester Ini
          </span>
        );
      case 'ALL':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200 shadow-2xs">
            Progres Kumulatif Jenjang
          </span>
        );
    }
  };

  const getSubtitle = () => {
    switch (period) {
      case 'THIS_MONTH':
        return `Penguasaan materi & capaian bulanan per bidang studi terhadap silabus aktif ${periodLabel || ''}`;
      case 'LAST_MONTH':
        return `Evaluasi ketuntasan materi bulan lalu terhadap target silabus ${periodLabel || ''}`;
      case 'THIS_SEMESTER':
        return `Penguasaan materi semester berjalan terhadap target kurikulum semester ${periodLabel || ''}`;
      case 'ALL':
      default:
        return `Penguasaan materi & deskripsi capaian kumulatif terhadap master kurikulum (standar ${targetBenchmark}%)`;
    }
  };

  if (!categories || categories.length === 0 || (totalCompleted === 0 && totalTarget === 0)) {
    return (
      <div className="rounded-3xl border border-slate-200/80 bg-white p-8 text-center text-slate-500 shadow-xs">
        Belum ada data capaian kurikulum pada unit ini.
      </div>
    );
  }

  return (
    <div className="rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-xs flex flex-col justify-between">
      <div>
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600 border border-cyan-200/70 shadow-2xs">
                <BookOpen className="h-4 w-4" />
              </span>
              <h3 className="font-bold text-slate-900 text-base">Ketuntasan Kurikulum</h3>
              {getPeriodBadge()}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {getSubtitle()}
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            {/* Toggle all keywords guide button */}
            <button
              type="button"
              onClick={() => setShowAllKeywordsModal(true)}
              className="min-h-[36px] flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-cyan-700 bg-cyan-50 hover:bg-cyan-100 border border-cyan-200/80 rounded-xl transition shadow-2xs cursor-pointer"
              title="Lihat Panduan Kata Kunci Kategori"
            >
              <Tag className="h-3.5 w-3.5" />
              <span className="sm:hidden">Panduan</span>
            </button>

            {/* Average circle line pill */}
            <div className="flex items-center gap-2.5 rounded-2xl bg-cyan-50/70 p-2 border border-cyan-200/80 shadow-2xs">
              <CircularGauge
                value={averageRate}
                size={36}
                strokeWidth={4}
                strokeColor="stroke-cyan-600"
                trackColor="stroke-cyan-200/70"
              >
                <span className="text-xs font-black text-cyan-950">{averageRate}%</span>
              </CircularGauge>
              <div className="pr-1">
                <span className="text-xs font-bold text-cyan-800 uppercase tracking-wider block">
                  Rerata Capaian
                </span>
                <span className="text-xs font-black text-cyan-950">
                  {totalTarget > 0 ? `${totalCompleted}/${totalTarget} target` : `${totalCompleted} materi`}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Horizontal Bar Chart Scale Grid */}
        <div className="mt-5 space-y-4">
          {/* Sumbu X / Percentage Grid Header */}
          <div className="relative flex items-center justify-between text-xs font-bold text-slate-500 border-b border-slate-100 pb-1.5 px-0.5">
            <span>0%</span>
            <span>25%</span>
            <span>50%</span>
            <span className="text-cyan-700 font-extrabold">Target 80%</span>
            <span>100%</span>
          </div>

          {/* Category Horizontal Bars */}
          {categories.map((cat, idx) => {
            const rate = cat.masteryRate;
            const isTargetMet = rate >= targetBenchmark;
            const barGradient =
              rate >= 80
                ? 'from-emerald-500 to-teal-500'
                : rate >= 60
                ? 'from-cyan-500 to-blue-500'
                : rate >= 40
                ? 'from-amber-400 to-amber-500'
                : 'from-rose-400 to-rose-500';

            const catKeywords = CURRICULUM_CATEGORIES[cat.category]?.keywords || [];
            const isExpanded = expandedCategory === cat.category;

            return (
              <div key={idx} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800">{cat.category}</span>
                    <span className="text-xs font-semibold text-slate-500">
                      {cat.totalItems > 0
                        ? `(${cat.completedItems}/${cat.totalItems} target)`
                        : `(${cat.completedItems} materi tuntas)`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-black text-slate-900">{rate}%</span>
                    {isTargetMet && <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />}
                  </div>
                </div>

                {/* Bar Track with 80% Benchmark Line */}
                <div className="relative h-3 w-full rounded-full bg-slate-100 shadow-inner overflow-hidden">
                  {/* Filled Horizontal Bar */}
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${barGradient} transition-all duration-700 ease-out`}
                    style={{ width: `${Math.min(100, rate)}%` }}
                  />

                  {/* Benchmark Vertical Line Marker */}
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-400/80 z-10"
                    style={{ left: `${targetBenchmark}%` }}
                    title={`Standar Kelulusan: ${targetBenchmark}%`}
                  />
                </div>

                {/* Collapsible Keyword Reference Section */}
                {isExpanded && catKeywords.length > 0 && (
                  <div className="mt-2 p-3 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs text-slate-600 space-y-1.5 animate-fadeIn">
                    <div className="font-bold text-slate-800 flex items-center gap-1.5">
                      <Tag className="h-3 w-3 text-cyan-600" />
                      <span>Kata Kunci Pencocokan Materi</span>
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-slate-600 pl-1">
                      {catKeywords.map((kw, kIdx) => (
                        <li key={kIdx} className="leading-relaxed">
                          <span className="font-medium text-slate-700">{kw}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer Benchmark Note */}
      <div className="mt-5 pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <Target className="h-3.5 w-3.5 text-cyan-600 shrink-0" />
          Target kurikulum disesuaikan dengan silabus periode berjalan (Standar kelulusan {targetBenchmark}%).
        </span>
        <span className="font-bold text-emerald-700 whitespace-nowrap">
          {categories.filter((c) => c.masteryRate >= targetBenchmark).length} / {categories.length} Tuntas Target
        </span>
      </div>

      {/* Modal View for All Keywords */}
      {showAllKeywordsModal &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowAllKeywordsModal(false);
            }}
          >
            <div
              ref={keywordsModalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="curriculum-keywords-modal-title"
              className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden animate-scaleIn"
            >
              <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-100 text-cyan-700">
                    <Tag className="h-4 w-4" />
                  </span>
                  <h4 id="curriculum-keywords-modal-title" className="font-bold text-slate-900 text-sm sm:text-base">
                    Panduan Klasifikasi Bidang Kurikulum
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllKeywordsModal(false)}
                  aria-label="Tutup modal panduan kategori kurikulum"
                  className="h-8 w-8 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                {Object.entries(CURRICULUM_CATEGORIES).map(([catKey, catDef]) => (
                  <div key={catKey} className="border border-slate-200/80 rounded-2xl p-4 bg-white shadow-2xs space-y-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full inline-block"
                        style={{ backgroundColor: catDef.color }}
                      />
                      <h5 className="font-bold text-slate-800 text-sm">{catDef.category}</h5>
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-slate-600 pl-2">
                      {catDef.keywords.map((kw, kwIdx) => (
                        <li key={kwIdx} className="leading-relaxed">
                          <span className="font-medium text-slate-700">{kw}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowAllKeywordsModal(false)}
                  className="px-4 py-2 bg-cyan-700 hover:bg-cyan-800 text-white font-bold text-xs rounded-xl transition shadow-xs cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default CurriculumMasteryBreakdown;
