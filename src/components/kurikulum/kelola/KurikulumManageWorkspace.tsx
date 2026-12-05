'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CalendarCheck, Target } from 'lucide-react';
import JadwalSubpageHeader from '@/components/jadwal/shared/JadwalSubpageHeader';
import MaterialEditorTab from './MaterialEditorTab';
import ChecklistManagerTab from './ChecklistManagerTab';
import MonthlyTargetTab from './MonthlyTargetTab';
import {
  getManageableMaterialsForWorkspace,
  type WorkspaceMaterialItem,
} from '@/app/(protected)/kurikulum/actions';
import { acquireBodyClass, releaseBodyClass } from '@/lib/body-class-registry';
import { resolveKurikulumAccentTokens } from '@/lib/kurikulum-rbac';

export type KurikulumManageTabId = 'materi' | 'capaian' | 'target';

interface GenerationOption {
  id: string;
  code: string;
  name: string;
}

interface KurikulumManageWorkspaceProps {
  initialTab: KurikulumManageTabId;
  initialGenCode: string;
  initialMaterialId: string | null;
  initialItemId: string | null;
  initialLocalOnly: boolean;
  initialYear: number;
  initialMonth: number;
  currentWibYear: number;
  currentWibMonth: number;
  generations: GenerationOption[];
  initialMaterials: WorkspaceMaterialItem[];
  userTierLevel: 'DAERAH' | 'DESA' | 'KELOMPOK' | null;
  userOrganizationId: string | null;
  userOrganizationName: string;
  roleCodes: string[];
}

export default function KurikulumManageWorkspace({
  initialTab,
  initialGenCode,
  initialMaterialId,
  initialItemId,
  initialLocalOnly,
  initialYear,
  initialMonth,
  currentWibYear,
  currentWibMonth,
  generations,
  initialMaterials,
  userTierLevel,
  userOrganizationId,
  userOrganizationName,
  roleCodes,
}: KurikulumManageWorkspaceProps) {
  const accentTokens = useMemo(
    () => resolveKurikulumAccentTokens(roleCodes),
    [roleCodes]
  );

  // Sembunyikan BottomNav & PwaFloatingBanner saat di halaman form Kelola Kurikulum
  useEffect(() => {
    acquireBodyClass('jurnal-mode');
    return () => {
      releaseBodyClass('jurnal-mode');
    };
  }, []);

  const [activeTab, setActiveTab] = useState<KurikulumManageTabId>(initialTab);
  const [activeGenCode, setActiveGenCode] = useState<string>(initialGenCode);
  const [selectedMaterialId, setSelectedMaterialId] = useState<string | null>(
    initialMaterialId
  );
  const [materials, setMaterials] = useState<WorkspaceMaterialItem[]>(initialMaterials);

  const syncUrl = useCallback(
    (nextTab: KurikulumManageTabId, nextGen: string, nextMatId: string | null) => {
      if (typeof window === 'undefined') return;
      const url = new URL(window.location.href);
      url.searchParams.set('tab', nextTab);
      url.searchParams.set('gen', nextGen);
      if (nextMatId) url.searchParams.set('materialId', nextMatId);
      else url.searchParams.delete('materialId');
      if (nextTab !== 'capaian') {
        url.searchParams.delete('itemId');
        url.searchParams.delete('local');
      }
      window.history.replaceState(null, '', url.toString());
    },
    []
  );

  const handleSwitchTab = (nextTab: KurikulumManageTabId) => {
    setActiveTab(nextTab);
    syncUrl(nextTab, activeGenCode, selectedMaterialId);
  };

  const handleSelectMaterialId = useCallback(
    (nextId: string | null) => {
      setSelectedMaterialId(nextId);
      if (nextId) {
        const matched = materials.find((m) => m.id === nextId);
        if (matched?.targetGeneration?.code) {
          setActiveGenCode(matched.targetGeneration.code);
          syncUrl(activeTab, matched.targetGeneration.code, nextId);
          return;
        }
      }
      syncUrl(activeTab, activeGenCode, nextId);
    },
    [activeGenCode, activeTab, materials, syncUrl]
  );

  const handleChangeGenCode = (nextGenCode: string) => {
    setActiveGenCode(nextGenCode);
    syncUrl(activeTab, nextGenCode, selectedMaterialId);
  };

  const refreshWorkspace = useCallback(
    async (activeMaterialIdOverride?: string | null) => {
      const targetActiveId =
        activeMaterialIdOverride !== undefined
          ? activeMaterialIdOverride
          : selectedMaterialId;
      const res = await getManageableMaterialsForWorkspace({
        year: currentWibYear,
        activeMaterialId: targetActiveId,
      });
      if (res.success) {
        setMaterials(res.data);
      }
    },
    [currentWibYear, selectedMaterialId]
  );

  const handleJumpToChecklistTab = (materialId: string) => {
    setSelectedMaterialId(materialId);
    setActiveTab('capaian');
    syncUrl('capaian', activeGenCode, materialId);
  };

  const backHrefParams = new URLSearchParams();
  if (activeGenCode) backHrefParams.set('gen', activeGenCode);
  if (initialYear !== currentWibYear || initialMonth !== currentWibMonth) {
    backHrefParams.set('month', String(initialMonth));
    backHrefParams.set('year', String(initialYear));
  }
  const backToListHref = backHrefParams.toString()
    ? `/kurikulum?${backHrefParams.toString()}`
    : '/kurikulum';

  const tierLabel = userTierLevel
    ? `${userTierLevel}${userOrganizationName ? ` • ${userOrganizationName}` : ''}`
    : 'Pengelola';

  const tabs: ReadonlyArray<{
    id: KurikulumManageTabId;
    label: string;
    icon: typeof BookOpen;
  }> = [
    { id: 'materi', label: 'Materi', icon: BookOpen },
    { id: 'capaian', label: 'Sub-Capaian', icon: Target },
    { id: 'target', label: 'Target Bulanan', icon: CalendarCheck },
  ];

  return (
    <div className="space-y-4">
      <JadwalSubpageHeader
        backHref={backToListHref}
        backLabel="Kurikulum"
        breadcrumbLabel="Kelola Kurikulum"
        title="Kelola Kurikulum"
        description={`Pengelolaan materi, butir sub-capaian, dan target bulanan (${tierLabel}).`}
      />

      {/* Bar 3 Tab Terpisah */}
      <div
        role="tablist"
        aria-label="Bagian pengelolaan kurikulum"
        className="bg-slate-100/90 p-1 rounded-2xl border border-slate-200/80 flex gap-1 shadow-2xs overflow-x-auto no-scrollbar"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleSwitchTab(tab.id)}
              className={`min-h-[42px] flex-1 min-w-[108px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 border ${
                isActive
                  ? accentTokens.activeGenTab
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Konten Tab Aktif */}
      {activeTab === 'materi' && (
        <MaterialEditorTab
          generations={generations}
          activeGenCode={activeGenCode}
          materials={materials}
          selectedMaterialId={selectedMaterialId}
          onSelectMaterialId={handleSelectMaterialId}
          userTierLevel={userTierLevel}
          currentWibYear={currentWibYear}
          currentWibMonth={currentWibMonth}
          defaultYear={initialYear}
          defaultMonth={initialMonth}
          accentTokens={accentTokens}
          backToListHref={backToListHref}
          onRefreshWorkspace={refreshWorkspace}
          onJumpToChecklistTab={handleJumpToChecklistTab}
        />
      )}

      {activeTab === 'capaian' && (
        <ChecklistManagerTab
          generations={generations}
          materials={materials}
          selectedMaterialId={selectedMaterialId}
          onSelectMaterialId={handleSelectMaterialId}
          initialItemId={initialItemId}
          initialLocalOnly={initialLocalOnly}
          userTierLevel={userTierLevel}
          userOrganizationId={userOrganizationId}
          currentWibYear={currentWibYear}
          currentWibMonth={currentWibMonth}
          accentTokens={accentTokens}
          onRefreshWorkspace={refreshWorkspace}
        />
      )}

      {activeTab === 'target' && (
        <MonthlyTargetTab
          generations={generations}
          activeGenCode={activeGenCode}
          onChangeGenCode={handleChangeGenCode}
          userTierLevel={userTierLevel}
          userOrganizationId={userOrganizationId}
          initialYear={initialYear}
          initialMonth={initialMonth}
          currentWibYear={currentWibYear}
          currentWibMonth={currentWibMonth}
          accentTokens={accentTokens}
          onRefreshWorkspace={refreshWorkspace}
        />
      )}
    </div>
  );
}
