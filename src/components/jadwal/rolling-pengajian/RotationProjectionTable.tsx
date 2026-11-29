'use client';

import React, { useState } from 'react';
import {
  Sparkles,
  BookOpen,
  User,
  Clock,
  Calendar,
  CalendarDays,
  ArrowRight,
} from 'lucide-react';
import type { RollingIntervalType } from '@prisma/client';
import { getBaseDisplayName } from '@/lib/student-name';

interface RotationProjectionTableProps {
  materialRolling?: any | null;
  teacherRolling?: any | null;
  projectionCount?: number;
}

/**
 * Menghitung indeks antrean yang akurat untuk simulasi urutan pertemuan rutin
 * (asumsi 1 sesi rutin per pekan saat salah satu memakai interval MINGGUAN/BULANAN).
 */
function resolveSimulatedStepIdx(
  sessionIdx: number,
  rollingType: RollingIntervalType,
  queueLength: number
): number {
  if (queueLength <= 0) return 0;
  if (rollingType === 'MINGGUAN') {
    return sessionIdx % queueLength;
  }
  if (rollingType === 'BULANAN') {
    return Math.floor(sessionIdx / 4) % queueLength;
  }
  return sessionIdx % queueLength;
}

export default function RotationProjectionTable({
  materialRolling,
  teacherRolling,
  projectionCount = 6,
}: RotationProjectionTableProps) {
  const [totalCount, setTotalCount] = useState<number>(projectionCount);

  if (!teacherRolling) {
    return (
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-center space-y-1 text-xs text-slate-500">
        <p className="font-semibold text-slate-700">Simulasi Proyeksi Rotasi Belum Tersedia</p>
        <p>Tambahkan minimal 2 antrean Ustadz untuk melihat simulasi giliran.</p>
      </div>
    );
  }

  const matQueues = materialRolling?.queues || [];
  const teachQueues = teacherRolling.queues || [];

  if (teachQueues.length === 0) {
    return (
      <div className="p-4 rounded-xl bg-amber-50 border border-amber-200/80 text-center text-xs text-amber-800">
        Daftar antrean pengajar masih kosong.
      </div>
    );
  }

  const renderIntervalBadge = (type: RollingIntervalType) => {
    switch (type) {
      case 'MINGGUAN':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/70 px-2.5 py-0.5 rounded-full">
            <CalendarDays className="w-3 h-3" /> Mingguan
          </span>
        );
      case 'BULANAN':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-2.5 py-0.5 rounded-full">
            <Calendar className="w-3 h-3" /> Bulanan
          </span>
        );
      case 'PER_PENGAJIAN':
      default:
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200/70 px-2.5 py-0.5 rounded-full">
            <Clock className="w-3 h-3" /> Per Pengajian
          </span>
        );
    }
  };

  const hasMonthlyInterval =
    materialRolling?.rollingType === 'BULANAN' ||
    teacherRolling.rollingType === 'BULANAN';

  const projections = Array.from({ length: totalCount }).map((_, idx) => {
    const matQueueIndex =
      matQueues.length > 0 && materialRolling
        ? resolveSimulatedStepIdx(idx, materialRolling.rollingType, matQueues.length)
        : 0;
    const teachQueueIndex = resolveSimulatedStepIdx(
      idx,
      teacherRolling.rollingType,
      teachQueues.length
    );

    return {
      iterationNumber: idx + 1,
      matQueue: matQueues[matQueueIndex] || null,
      teachQueue: teachQueues[teachQueueIndex] || null,
    };
  });

  return (
    <div className="rounded-xl border border-slate-200/80 bg-white overflow-hidden space-y-3 p-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div>
          <h5 className="font-bold text-xs sm:text-sm text-slate-900 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-blue-600" />
            <span>Simulasi Urutan Pertemuan ({totalCount} Sesi)</span>
          </h5>
          <p className="text-xs text-slate-500">
            {hasMonthlyInterval
              ? 'Asumsi 1 pertemuan/pekan (~4 sesi per bulan kalender). Untuk interval pasti, gunakan Preview di Generator.'
              : 'Prakiraan perputaran pertemuan berikutnya sesuai urutan antrean.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setTotalCount(totalCount === 6 ? 12 : 6)}
          className="self-start sm:self-auto text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
        >
          {totalCount === 6 ? 'Tampilkan 12 Sesi' : 'Tampilkan 6 Sesi'}
        </button>
      </div>

      {/* Ringkasan Interval */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-xs font-semibold text-slate-500 block">
              Materi
            </span>
            <span className="font-bold text-slate-800 text-xs truncate block">
              {materialRolling ? materialRolling.name : 'Kurikulum Bulanan Otomatis'}
            </span>
          </div>
          {materialRolling ? (
            renderIntervalBadge(materialRolling.rollingType)
          ) : (
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 rounded-full shrink-0">
              Otomatis
            </span>
          )}
        </div>

        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-xs font-semibold text-slate-500 block">
              Pengajar ({teachQueues.length} Antrean)
            </span>
            <span className="font-bold text-slate-800 text-xs truncate block">
              {teacherRolling.name}
            </span>
          </div>
          {renderIntervalBadge(teacherRolling.rollingType)}
        </div>
      </div>

      {/* Tabel Proyeksi */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 font-bold">
              <th className="py-2 px-3 w-14 text-center">Sesi</th>
              <th className="py-2 px-3">Pengajar Bertugas</th>
              <th className="py-2 px-3 w-8 text-center text-slate-400">·</th>
              <th className="py-2 px-3">Materi Kajian</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {projections.map((p) => {
              const matItems = p.matQueue?.items || [];
              const teachItems = p.teachQueue?.items || [];

              return (
                <tr key={`proj-${p.iterationNumber}`} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-2.5 px-3 font-bold text-slate-900 text-center">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-slate-100 text-slate-700 text-xs">
                      #{p.iterationNumber}
                    </span>
                  </td>

                  <td className="py-2.5 px-3">
                    <div className="space-y-0.5">
                      {teachItems.map((t: any, tIdx: number) => (
                        <div key={t.id || tIdx} className="space-y-0.5 text-xs">
                          <div className="flex items-center gap-1.5 text-slate-900 font-semibold">
                            <User className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">
                              {t.teacher ? getBaseDisplayName(t.teacher) : 'Pengajar'}
                            </span>
                          </div>
                          {t.substituteTeacher && (
                            <div className="text-xs text-amber-700 pl-5">
                              Badal: {getBaseDisplayName(t.substituteTeacher)}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </td>

                  <td className="py-2.5 px-2 text-center text-slate-300">
                    <ArrowRight className="w-3.5 h-3.5 mx-auto" />
                  </td>

                  <td className="py-2.5 px-3">
                    {materialRolling && matItems.length > 0 ? (
                      <div className="space-y-0.5">
                        {matItems.map((m: any, mIdx: number) => (
                          <div key={m.id || mIdx} className="flex items-center gap-1.5 text-slate-800 text-xs">
                            <BookOpen className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                            <span className="font-medium line-clamp-1">
                              {m.material?.title || 'Materi'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs font-medium text-emerald-700">
                        Kurikulum Bulanan Otomatis
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
