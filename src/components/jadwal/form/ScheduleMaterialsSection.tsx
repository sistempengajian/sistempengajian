'use client';

import React, { useMemo, useState } from 'react';
import { BookOpen, Search, Plus, X } from 'lucide-react';
import type { AvailableMaterial } from '../InteractiveCalendar';
import {
  FIELD_INPUT_CLASS,
  type ScheduleFormAccent,
} from './scheduleFormTheme';

interface ScheduleMaterialsSectionProps {
  availableMaterials: AvailableMaterial[];
  selectedMaterialIds: string[];
  onAddMaterial: (materialId: string) => void;
  onRemoveMaterial: (materialId: string) => void;
  preferredGenerationIds?: string[];
  accent: ScheduleFormAccent;
}

export default function ScheduleMaterialsSection({
  availableMaterials,
  selectedMaterialIds,
  onAddMaterial,
  onRemoveMaterial,
  preferredGenerationIds = [],
  accent,
}: ScheduleMaterialsSectionProps) {
  const [query, setQuery] = useState('');
  const [genFilterId, setGenFilterId] = useState<string>('ALL');
  const [isOpenList, setIsOpenList] = useState(false);

  const generationChips = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of availableMaterials) {
      if (m.targetGeneration?.id && m.targetGeneration?.name) {
        map.set(m.targetGeneration.id, m.targetGeneration.name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [availableMaterials]);

  const selectedMaterials = useMemo(() => {
    const map = new Map(availableMaterials.map((m) => [m.id, m]));
    return selectedMaterialIds
      .map((id) => map.get(id))
      .filter((m): m is AvailableMaterial => Boolean(m));
  }, [availableMaterials, selectedMaterialIds]);

  const filteredCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = availableMaterials.filter((m) => {
      if (selectedMaterialIds.includes(m.id)) return false;
      if (genFilterId === 'UMUM' && m.targetGeneration) return false;
      if (
        genFilterId !== 'ALL' &&
        genFilterId !== 'UMUM' &&
        m.targetGeneration?.id !== genFilterId
      ) {
        return false;
      }
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        (m.targetGeneration?.name || '').toLowerCase().includes(q)
      );
    });

    if (preferredGenerationIds.length === 0) return list;
    return [...list].sort((a, b) => {
      const aPref =
        a.targetGeneration?.id && preferredGenerationIds.includes(a.targetGeneration.id)
          ? 0
          : 1;
      const bPref =
        b.targetGeneration?.id && preferredGenerationIds.includes(b.targetGeneration.id)
          ? 0
          : 1;
      return aPref - bPref;
    });
  }, [
    availableMaterials,
    selectedMaterialIds,
    genFilterId,
    query,
    preferredGenerationIds,
  ]);

  return (
    <div className="space-y-2.5 pt-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
          <BookOpen className={`w-3.5 h-3.5 ${accent.iconColor}`} />
          Materi Tambahan (Maks. 3)
        </span>
        {selectedMaterials.length > 0 && (
          <span className="text-xs font-medium text-slate-500">
            {selectedMaterials.length}/3 dipilih
          </span>
        )}
      </div>

      <p className="text-xs text-slate-500">
        Target bulanan jenjang aktif otomatis; tambah materi khusus di bawah bila diperlukan.
      </p>

      {selectedMaterials.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedMaterials.map((mat, idx) => (
            <span
              key={mat.id}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/90 text-xs font-semibold text-slate-800"
            >
              <span className="text-slate-400 font-bold">{idx + 1}.</span>
              <span className="max-w-[200px] sm:max-w-[260px] truncate">
                {mat.title}
              </span>
              {mat.targetGeneration && (
                <span className="text-xs text-slate-500 font-medium">
                  ({mat.targetGeneration.name})
                </span>
              )}
              <button
                type="button"
                onClick={() => onRemoveMaterial(mat.id)}
                aria-label={`Hapus materi ${mat.title}`}
                className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {selectedMaterials.length < 3 && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onFocus={() => setIsOpenList(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setIsOpenList(true);
              }}
              placeholder="Cari & tambah materi khusus (opsional)..."
              className={`${FIELD_INPUT_CLASS} pl-9 ${accent.inputFocus}`}
            />
          </div>

          {isOpenList && (
            <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
              {generationChips.length > 0 && (
                <div className="px-2.5 py-2 bg-slate-50/80 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setGenFilterId('ALL')}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                      genFilterId === 'ALL'
                        ? accent.activePill
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    Semua
                  </button>
                  {generationChips.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setGenFilterId(chip.id)}
                      className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                        genFilterId === chip.id
                          ? accent.activePill
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {chip.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setGenFilterId('UMUM')}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                      genFilterId === 'UMUM'
                        ? accent.activePill
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    Umum
                  </button>
                </div>
              )}

              <div className="max-h-40 overflow-y-auto divide-y divide-slate-100">
                {filteredCandidates.length === 0 ? (
                  <div className="p-3 text-center text-xs text-slate-500">
                    Tidak ada materi yang cocok.
                  </div>
                ) : (
                  filteredCandidates.map((mat) => (
                    <button
                      key={mat.id}
                      type="button"
                      onClick={() => {
                        onAddMaterial(mat.id);
                        setQuery('');
                        if (selectedMaterials.length + 1 >= 3) {
                          setIsOpenList(false);
                        }
                      }}
                      className="w-full min-h-[42px] px-3 py-2 text-left text-xs sm:text-sm hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="truncate font-medium text-slate-800">
                        {mat.title}
                        {mat.targetGeneration && (
                          <span className="ml-1.5 text-xs text-slate-500 font-normal">
                            · {mat.targetGeneration.name}
                          </span>
                        )}
                      </span>
                      <Plus className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
