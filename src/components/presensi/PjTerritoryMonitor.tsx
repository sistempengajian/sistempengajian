'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  MapPin,
  Clock,
  Users,
  FileText,
  ArrowRight,
  Calendar,
} from 'lucide-react';
import type { UserRole } from '@prisma/client';
import type {
  PjTerritorySessionItem,
  PjTerritoryOrgOption,
} from '@/app/(protected)/presensi/lib/presensi-queries';
import { usePersistedSessionFilters } from '@/hooks/usePersistedSessionFilters';
import { isOneOf, isValidIdInList } from '@/lib/filter-storage';
import {
  ORG_SCOPE_LABELS,
  type OrgScopeType,
  VALID_ORG_SCOPES,
  buildAvailableOrgScopes,
  filterOrganizationsByScope,
  resolveEffectiveRegionSelection,
  resolveTerritoryFilterAccent,
} from '@/lib/territoryFilterHelpers';
import {
  DesktopScopePills,
  DesktopUnitPillsRow,
  MobileActiveFilterChips,
  type MobileActiveFilterChipItem,
  MobileFilterTriggerButton,
  SearchToolbarField,
} from '@/components/ui/FilterBottomSheetDialog';
import JadwalSubpageHeader, {
  JADWAL_SUBPAGE_CARD_CLASS,
  JADWAL_SUBPAGE_EMPTY_CLASS,
  JADWAL_SUBPAGE_TOOLBAR_CLASS,
} from '@/components/jadwal/shared/JadwalSubpageHeader';
import PjTerritoryFilterSheet from './PjTerritoryFilterSheet';
import {
  type PjOrgScope,
  type PjStatusTab,
  VALID_PJ_STATUS_TABS,
  buildTerritoryStatusOptions,
  filterTerritorySessions,
} from './pjTerritoryFilters';

interface PjTerritoryMonitorProps {
  roleCodes: UserRole[];
  sessions: PjTerritorySessionItem[];
  organizations: PjTerritoryOrgOption[];
  pendingLeaveTotal: number;
  summary: {
    activeCount: number;
    scheduledCount: number;
    completedCount: number;
    attendanceRate: number;
  };
}

export default function PjTerritoryMonitor({
  roleCodes,
  sessions,
  organizations,
  pendingLeaveTotal,
  summary,
}: PjTerritoryMonitorProps) {
  const isAdminMaster = roleCodes.includes('ADMIN_MASTER');
  const [statusTab, setStatusTab] = useState<PjStatusTab>('ALL');
  const [selectedScopeType, setSelectedScopeType] = useState<PjOrgScope>('ALL');
  const [selectedOrgId, setSelectedOrgId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);

  usePersistedSessionFilters<{
    statusTab: PjStatusTab;
    selectedScopeType: PjOrgScope;
    selectedOrgId: string;
    searchQuery: string;
  }>({
    scopeKey: 'presensi:pj',
    currentState: { statusTab, selectedScopeType, selectedOrgId, searchQuery },
    onRestore: (saved) => {
      if (isOneOf(saved.statusTab, VALID_PJ_STATUS_TABS)) {
        setStatusTab(
          saved.statusTab === 'PENDING_LEAVE' && pendingLeaveTotal === 0
            ? 'ALL'
            : saved.statusTab
        );
      }

      const validScopes = buildAvailableOrgScopes(organizations);
      const concreteCount = validScopes.filter((s) => s.type !== 'ALL').length;
      const legacyMatchedOrg =
        saved.selectedOrgId !== 'ALL'
          ? organizations.find((o) => o.id === saved.selectedOrgId)
          : undefined;
      const explicitScope: OrgScopeType =
        concreteCount > 1 &&
        isOneOf(saved.selectedScopeType, VALID_ORG_SCOPES) &&
        validScopes.some((s) => s.type === saved.selectedScopeType)
          ? saved.selectedScopeType
          : 'ALL';
      const restoredScope: OrgScopeType =
        explicitScope !== 'ALL'
          ? explicitScope
          : concreteCount > 1 &&
              legacyMatchedOrg &&
              isOneOf(legacyMatchedOrg.type, VALID_ORG_SCOPES)
            ? legacyMatchedOrg.type
            : 'ALL';
      setSelectedScopeType(restoredScope);

      const orgPool = filterOrganizationsByScope(organizations, restoredScope);
      if (
        saved.selectedOrgId === 'ALL' ||
        isValidIdInList(saved.selectedOrgId, orgPool.map((o) => o.id))
      ) {
        setSelectedOrgId(saved.selectedOrgId);
      } else {
        setSelectedOrgId('ALL');
      }

      if (typeof saved.searchQuery === 'string') setSearchQuery(saved.searchQuery);
    },
  });

  const baseAccent = useMemo(() => resolveTerritoryFilterAccent(roleCodes), [roleCodes]);
  const accent = {
    ...baseAccent,
    roleLabel: isAdminMaster
      ? 'Admin Master'
      : roleCodes.includes('PJ_DAERAH')
        ? 'PJ Daerah'
        : roleCodes.includes('PJ_DESA')
          ? 'PJ Desa'
          : 'PJ Kelompok',
  };

  const {
    availableScopes,
    hasMultiScope,
    effectiveScopeType,
    scopedUnits,
    effectiveOrgId,
    selectedOrg,
  } = useMemo(
    () => resolveEffectiveRegionSelection(organizations, selectedScopeType, selectedOrgId),
    [organizations, selectedScopeType, selectedOrgId]
  );

  const effectiveStatusTab: PjStatusTab =
    statusTab === 'PENDING_LEAVE' && pendingLeaveTotal === 0 ? 'ALL' : statusTab;

  const statusOptions = useMemo(
    () =>
      buildTerritoryStatusOptions(
        sessions,
        pendingLeaveTotal,
        effectiveOrgId,
        effectiveScopeType
      ),
    [sessions, pendingLeaveTotal, effectiveOrgId, effectiveScopeType]
  );

  const filteredSessions = useMemo(
    () =>
      filterTerritorySessions(
        sessions,
        effectiveOrgId,
        effectiveStatusTab,
        searchQuery,
        effectiveScopeType
      ),
    [sessions, effectiveOrgId, effectiveStatusTab, searchQuery, effectiveScopeType]
  );

  const hasRegionFilter = effectiveScopeType !== 'ALL' || effectiveOrgId !== 'ALL';
  const activeFilterCount = (hasRegionFilter ? 1 : 0) + (effectiveStatusTab !== 'ALL' ? 1 : 0);

  const activeStatusShortLabel =
    statusOptions.find((opt) => opt.k === effectiveStatusTab)?.shortLabel || '';

  const mobileActiveChips: MobileActiveFilterChipItem[] = [];
  if (effectiveStatusTab !== 'ALL') {
    mobileActiveChips.push({
      key: 'status',
      label: activeStatusShortLabel,
      ariaLabel: `Hapus filter kategori ${activeStatusShortLabel}`,
      onRemove: () => setStatusTab('ALL'),
    });
  }
  if (effectiveScopeType !== 'ALL') {
    mobileActiveChips.push({
      key: 'scope',
      label: `Lingkup: ${ORG_SCOPE_LABELS[effectiveScopeType]}`,
      ariaLabel: `Hapus filter lingkup ${ORG_SCOPE_LABELS[effectiveScopeType]}`,
      onRemove: () => {
        setSelectedScopeType('ALL');
        setSelectedOrgId('ALL');
      },
    });
  }
  if (effectiveOrgId !== 'ALL' && selectedOrg) {
    mobileActiveChips.push({
      key: 'org',
      label: selectedOrg.name,
      ariaLabel: `Hapus filter wilayah ${selectedOrg.name}`,
      onRemove: () => setSelectedOrgId('ALL'),
    });
  }

  const handleSelectDesktopScope = (nextScope: OrgScopeType) => {
    setSelectedScopeType(nextScope);
    if (nextScope === 'ALL') {
      setSelectedOrgId('ALL');
      return;
    }
    const matching = filterOrganizationsByScope(organizations, nextScope);
    if (!matching.some((o) => o.id === selectedOrgId)) {
      setSelectedOrgId('ALL');
    }
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <JadwalSubpageHeader
        backHref="/jadwal?role=manage"
        backLabel="Jadwal"
        breadcrumbLabel="Monitor Presensi"
        title="Presensi Wilayah"
        description="Pantau pengajian berlangsung, terjadwal 7 hari ke depan, selesai 7 hari terakhir, dan surat izin wilayah binaan."
        titleBadge={
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border shadow-2xs ${accent.roleBadge}`}
          >
            <ShieldCheck className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`} aria-hidden="true" />
            <span>{accent.roleLabel}</span>
          </span>
        }
      />

      {/* 3 KPI Strip Terpisah (Kartu Timbul Selaras) */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className={`${JADWAL_SUBPAGE_CARD_CLASS} p-3 sm:p-4 min-w-0`}>
          <p className="text-xs font-semibold text-slate-500 truncate">Berlangsung</p>
          <p className="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
            {summary.activeCount}{' '}
            <span className="text-xs font-bold text-emerald-600">Live</span>
          </p>
        </div>
        <div className={`${JADWAL_SUBPAGE_CARD_CLASS} p-3 sm:p-4 min-w-0`}>
          <p className="text-xs font-semibold text-slate-500 truncate">Kehadiran</p>
          <p className="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
            {summary.attendanceRate}%
          </p>
        </div>
        <button
          type="button"
          disabled={pendingLeaveTotal === 0}
          aria-pressed={effectiveStatusTab === 'PENDING_LEAVE'}
          onClick={() => {
            if (pendingLeaveTotal === 0) return;
            setStatusTab((prev) =>
              prev === 'PENDING_LEAVE' ? 'ALL' : 'PENDING_LEAVE'
            );
          }}
          className={`p-3 sm:p-4 min-w-0 text-left transition-all ${
            pendingLeaveTotal > 0
              ? 'rounded-2xl border bg-amber-50 border-amber-300 hover:bg-amber-100/80 shadow-[0_6px_22px_-6px_rgba(180,83,9,0.14)] cursor-pointer active:scale-[0.99]'
              : `${JADWAL_SUBPAGE_CARD_CLASS} cursor-default`
          } ${effectiveStatusTab === 'PENDING_LEAVE' ? 'ring-2 ring-amber-400/70' : ''}`}
        >
          <p
            className={`text-xs font-semibold truncate ${
              pendingLeaveTotal > 0 ? 'text-amber-800' : 'text-slate-500'
            }`}
          >
            Izin Baru
          </p>
          <p
            className={`text-lg sm:text-xl font-extrabold mt-0.5 tabular-nums ${
              pendingLeaveTotal > 0 ? 'text-amber-950' : 'text-slate-900'
            }`}
          >
            {pendingLeaveTotal}
          </p>
        </button>
      </div>

      {/* Filter Toolbar Ringkas (Mobile: Search + 1 Tombol Sheet; Desktop: Search + 2-Step Pill Wilayah + Pill Kategori) */}
      <div className={`${JADWAL_SUBPAGE_TOOLBAR_CLASS} space-y-2`}>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <SearchToolbarField
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Cari pengajian, lokasi, atau pengajar..."
            clearAriaLabel="Hapus pencarian pengajian"
            ringFocusClass={accent.ringFocus}
          />

          <MobileFilterTriggerButton
            isOpen={isFilterSheetOpen}
            activeCount={activeFilterCount}
            ariaLabel="Buka filter wilayah dan kategori sesi"
            title="Filter Wilayah & Sesi"
            onOpen={() => setIsFilterSheetOpen(true)}
            accent={baseAccent}
          />

          {organizations.length > 1 && (
            <DesktopScopePills
              availableScopes={availableScopes}
              hasMultiScope={hasMultiScope}
              effectiveScopeType={effectiveScopeType}
              onSelectScope={handleSelectDesktopScope}
              ariaLabel="Filter lingkup wilayah"
              accent={baseAccent}
            />
          )}
        </div>

        <DesktopUnitPillsRow
          organizationsCount={organizations.length}
          hasMultiScope={hasMultiScope}
          effectiveScopeType={effectiveScopeType}
          scopedUnits={scopedUnits}
          effectiveOrgId={effectiveOrgId}
          onSelectOrg={setSelectedOrgId}
          accent={baseAccent}
        />

        <MobileActiveFilterChips chips={mobileActiveChips} accent={baseAccent} />

        {/* Desktop/Tablet: Pill Status ringkas >= 38px */}
        <div className="hidden sm:block pt-2 border-t border-slate-100">
          <div
            role="group"
            aria-label="Filter status sesi wilayah"
            className="hidden sm:inline-flex flex-wrap items-center gap-1 p-0.5 rounded-2xl bg-slate-100/90 border border-slate-200/70"
          >
            {statusOptions.map((tab) => {
              const isAct = effectiveStatusTab === tab.k;
              return (
                <button
                  key={tab.k}
                  type="button"
                  aria-pressed={isAct}
                  onClick={() => setStatusTab(tab.k)}
                  className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    isAct
                      ? accent.activeTab
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Daftar Sesi Wilayah (Kartu Timbul Langsung di Atas Kanvas) */}
      {filteredSessions.length === 0 ? (
        <div className={JADWAL_SUBPAGE_EMPTY_CLASS}>
          <Calendar className="w-8 h-8 text-slate-400" aria-hidden="true" />
          <p className="text-sm font-bold text-slate-800">
            Tidak ada sesi pengajian yang cocok dengan filter
          </p>
          <p className="text-xs text-slate-500 max-w-sm">
            Coba ubah kata kunci pencarian, pilihan unit organisasi, atau status sesi di atas.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredSessions.map((s) => {
            const presentTotal = s.hadirCount + s.terlambatCount;
            const hadirPct =
              s.totalRecorded > 0
                ? Math.round((s.hadirCount / s.totalRecorded) * 100)
                : 0;
            const latePct =
              s.totalRecorded > 0
                ? Math.round((s.terlambatCount / s.totalRecorded) * 100)
                : 0;
            const excPct =
              s.totalRecorded > 0
                ? Math.round(((s.izinCount + s.sakitCount) / s.totalRecorded) * 100)
                : 0;

            return (
              <div
                key={s.scheduleId}
                className={`${JADWAL_SUBPAGE_CARD_CLASS} p-4 sm:p-5 space-y-3`}
              >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {s.status === 'ACTIVE' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span>Berlangsung</span>
                          </span>
                        ) : s.status === 'COMPLETED' ? (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            Selesai
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            Terjadwal
                          </span>
                        )}
                        <span className="text-xs capitalize font-semibold text-slate-600">
                          {s.organizationType?.toLowerCase()}  {s.organizationName?.toLowerCase()}
                        </span>

                      </div>

                      <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                        {s.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>{s.dateLabel}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            {s.startTime} - {s.endTime} WIB
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          <span className="truncate max-w-[180px]">{s.venueName}</span>
                        </span>
                        {s.teacherNames.length > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-slate-400" />
                            <span className="truncate max-w-[200px]">
                              {s.teacherNames.join(', ')}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bar Kehadiran atau Info Standby */}
                  {s.totalRecorded > 0 ? (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs font-semibold">
                        <span className="text-slate-700">
                          {s.hadirCount} Hadir ·{' '}
                          <span className="text-amber-700">{s.terlambatCount} Telat</span> ·{' '}
                          {s.izinCount + s.sakitCount} Izin/Sakit
                        </span>
                        <span className="text-slate-500">
                          {presentTotal}/{s.totalRecorded} Masuk
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden flex">
                        <div className="bg-emerald-500 h-full" style={{ width: `${hadirPct}%` }} />
                        <div className="bg-amber-400 h-full" style={{ width: `${latePct}%` }} />
                        <div className="bg-sky-400 h-full" style={{ width: `${excPct}%` }} />
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      {s.status === 'COMPLETED'
                        ? 'Sesi telah selesai tanpa catatan presensi.'
                        : s.status === 'ACTIVE'
                        ? s.isSessionActive
                          ? 'QR presensi sedang aktif dibuka (belum ada santri tercatat).'
                          : 'Sesi berstatus berlangsung (belum ada catatan presensi).'
                        : `Belum dibuka pengajar`}
                    </p>
                  )}

                  {/* Footer Actions */}
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      {s.pendingLeaveCount > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold">
                          <FileText className="w-3.5 h-3.5" />
                          <span>{s.pendingLeaveCount} Izin Perlu Review</span>
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500 font-medium">
                          Toleransi telat {s.cutoffMinutes} menit
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        href={`/jadwal/${s.scheduleId}`}
                        className="min-h-[42px] inline-flex items-center px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
                      >
                        Rincian Jadwal
                      </Link>
                      <Link
                        href={`/presensi?scheduleId=${s.scheduleId}&role=manage`}
                        className={`min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 ${accent.ctaBtn}`}
                      >
                        <span>Buka Cockpit</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      )}

      {/* Modal Bottom Sheet Filter Wilayah & Kategori Sesi */}
      <PjTerritoryFilterSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        organizations={organizations}
        sessions={sessions}
        pendingLeaveTotal={pendingLeaveTotal}
        searchQuery={searchQuery}
        selectedScopeType={effectiveScopeType}
        selectedOrgId={effectiveOrgId}
        statusTab={effectiveStatusTab}
        onApply={(nextScopeType, nextOrgId, nextStatusTab) => {
          setSelectedScopeType(nextScopeType);
          setSelectedOrgId(nextOrgId);
          setStatusTab(nextStatusTab);
        }}
        accent={baseAccent}
      />
    </div>
  );
}
