import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type {
  PjTerritoryOrgOption,
  PjTerritorySessionItem,
} from '@/app/(protected)/presensi/lib/presensi-queries';
import {
  buildAvailableOrgScopes,
  filterOrganizationsByScope,
  resolveEffectiveRegionSelection,
} from '@/lib/territoryFilterHelpers';
import {
  buildTerritoryStatusOptions,
  filterTerritorySessions,
} from '@/components/presensi/pjTerritoryFilters';
import {
  filterRollingPrograms,
  buildRollingTargetScopeOptions,
} from '@/components/jadwal/rolling-pengajian/rollingProgramFilters';
import {
  filterKendalaReports,
  buildKendalaStatusOptions,
  deriveFallbackOrgsFromReports,
} from '@/components/jadwal/kendala/kendalaFilters';
import {
  resolveSchedulePrimaryCtaLabel,
  resolveSessionNotesSummary,
} from '@/components/jadwal/detail/scheduleDetailHelpers';
import {
  buildModulHrefFromPresensi,
  resolveModulNavigationTargets,
} from '@/lib/modul-navigation-helpers';

const REPO_ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

test('Task 1: JadwalSubpageHeader exposes shared card/toolbar tokens and boxless header with switcher-safe right padding', () => {
  const src = readRepoFile('src/components/jadwal/shared/JadwalSubpageHeader.tsx');

  assert.match(src, /export const JADWAL_SUBPAGE_CARD_CLASS\b/);
  assert.match(src, /export const JADWAL_SUBPAGE_TOOLBAR_CLASS\b/);
  assert.match(src, /export const JADWAL_SUBPAGE_EMPTY_CLASS\b/);

  // Layered elevated shadow token identik dengan modul ajar
  assert.match(
    src,
    /shadow-\[0_6px_22px_-6px_rgba\(15,23,42,0\.10\),0_2px_6px_-2px_rgba\(15,23,42,0\.05\)\]/
  );

  // Breadcrumb row harus punya ruang aman kanan agar tidak tertimpa FloatingRoleSwitcher
  assert.match(src, /pr-14 sm:pr-16 xl:pr-0/);

  // Header judul + deskripsi harus boxless (tanpa kartu) dan punya padding kanan aman
  assert.match(src, /<header\b[^>]*pr-(?:8|14) sm:pr-16 xl:pr-4/);
  assert.match(src, /<h1\b[^>]*text-xl sm:text-2xl font-extrabold text-slate-900/);
  assert.doesNotMatch(
    src,
    /<header[^>]*bg-white/,
    'Header boxless tidak boleh dibungkus background kartu putih'
  );
});

test('Task 2: /jadwal/kendala aligns to medium container, JadwalSubpageHeader, unified toolbar, elevated cards, and loading skeleton', () => {
  const pageSrc = readRepoFile('src/app/(protected)/jadwal/kendala/page.tsx');
  const loadingSrc = readRepoFile('src/app/(protected)/jadwal/kendala/loading.tsx');
  const inboxSrc = readRepoFile('src/components/jadwal/kendala/PjIssueInboxClient.tsx');
  const kendalaSheetSrc = readRepoFile('src/components/jadwal/kendala/KendalaFilterSheet.tsx');
  const panelSrc = readRepoFile('src/components/jadwal/kendala/IssueResolutionPanel.tsx');

  assert.match(pageSrc, /<PageContainer[^>]*variant="medium"/);
  assert.doesNotMatch(pageSrc, /variant="standard"/);
  assert.match(pageSrc, /organizations=/);
  assert.match(pageSrc, /roleCodes=/);

  assert.match(loadingSrc, /<PageContainer[^>]*variant="medium"/);
  assert.match(loadingSrc, /pr-14 sm:pr-16 xl:pr-4/);

  assert.match(inboxSrc, /import JadwalSubpageHeader/);
  assert.match(inboxSrc, /JADWAL_SUBPAGE_TOOLBAR_CLASS/);
  assert.match(inboxSrc, /JADWAL_SUBPAGE_EMPTY_CLASS/);
  assert.match(inboxSrc, /<JadwalSubpageHeader/);
  assert.match(inboxSrc, /aria-label="Filter status laporan kendala"/);
  assert.match(inboxSrc, /<KendalaFilterSheet/);
  assert.match(kendalaSheetSrc, /<FilterBottomSheetDialog/);
  assert.match(kendalaSheetSrc, /Status Laporan/);
  assert.match(panelSrc, /JADWAL_SUBPAGE_CARD_CLASS/);
});

test('Task 3: /jadwal/rolling-pengajian and /jadwal/rolling-jadwal use medium container, boxless JadwalSubpageHeader, tabs + CTA row, and medium StickyAccordionPortal', () => {
  const pengajianPage = readRepoFile('src/app/(protected)/jadwal/rolling-pengajian/page.tsx');
  const pengajianLoading = readRepoFile('src/app/(protected)/jadwal/rolling-pengajian/loading.tsx');
  const jadwalPage = readRepoFile('src/app/(protected)/jadwal/rolling-jadwal/page.tsx');
  const jadwalLoading = readRepoFile('src/app/(protected)/jadwal/rolling-jadwal/loading.tsx');
  const hubSrc = readRepoFile('src/components/jadwal/rolling-pengajian/UnifiedRollingHub.tsx');

  for (const [name, src] of [
    ['rolling-pengajian/page', pengajianPage],
    ['rolling-pengajian/loading', pengajianLoading],
    ['rolling-jadwal/page', jadwalPage],
    ['rolling-jadwal/loading', jadwalLoading],
  ] as const) {
    assert.match(src, /<PageContainer[^>]*variant="medium"/, `${name} must use variant="medium"`);
    assert.doesNotMatch(src, /variant="wide"/, `${name} must not remain variant="wide"`);
  }

  assert.match(hubSrc, /import JadwalSubpageHeader/);
  assert.match(hubSrc, /<JadwalSubpageHeader/);
  assert.match(hubSrc, /role="tablist"/);
  assert.match(hubSrc, /JADWAL_SUBPAGE_TOOLBAR_CLASS/);
  assert.match(hubSrc, /JADWAL_SUBPAGE_CARD_CLASS/);
  assert.match(hubSrc, /containerVariant="medium"/);
});

test('Task 4: /jadwal/rolling-materi and /jadwal/rolling-pengajar use medium container, boxless JadwalSubpageHeader, elevated cards, and medium StickyAccordionPortal', () => {
  const materiPage = readRepoFile('src/app/(protected)/jadwal/rolling-materi/page.tsx');
  const materiLoading = readRepoFile('src/app/(protected)/jadwal/rolling-materi/loading.tsx');
  const materiView = readRepoFile('src/components/jadwal/rolling-materi/MaterialRollingListView.tsx');
  const pengajarPage = readRepoFile('src/app/(protected)/jadwal/rolling-pengajar/page.tsx');
  const pengajarLoading = readRepoFile('src/app/(protected)/jadwal/rolling-pengajar/loading.tsx');
  const pengajarView = readRepoFile('src/components/jadwal/rolling-pengajar/TeacherRollingListView.tsx');

  for (const [name, src] of [
    ['rolling-materi/page', materiPage],
    ['rolling-materi/loading', materiLoading],
    ['rolling-pengajar/page', pengajarPage],
    ['rolling-pengajar/loading', pengajarLoading],
  ] as const) {
    assert.match(src, /<PageContainer[^>]*variant="medium"/, `${name} must use variant="medium"`);
    assert.doesNotMatch(src, /variant="wide"/, `${name} must not remain variant="wide"`);
  }

  for (const [name, src] of [
    ['MaterialRollingListView', materiView],
    ['TeacherRollingListView', pengajarView],
  ] as const) {
    assert.match(src, /import JadwalSubpageHeader/, `${name} must use JadwalSubpageHeader`);
    assert.match(src, /<JadwalSubpageHeader/, `${name} must render JadwalSubpageHeader`);
    assert.match(src, /JADWAL_SUBPAGE_TOOLBAR_CLASS/, `${name} must use shared toolbar class`);
    assert.match(src, /JADWAL_SUBPAGE_CARD_CLASS/, `${name} must use shared card class`);
    assert.match(src, /JADWAL_SUBPAGE_EMPTY_CLASS/, `${name} must use shared empty class`);
    assert.match(src, /containerVariant="medium"/, `${name} StickyAccordionPortal must use medium`);
    assert.doesNotMatch(src, /bg-white\/80/, `${name} must upgrade old bg-white/80 cards to solid elevated cards`);
  }
});

test('Task 5: /jadwal/[id] and its loading skeleton harmonize switcher-safe breadcrumb padding and elevated shadows', () => {
  const detailSrc = readRepoFile('src/components/jadwal/detail/ScheduleDetailView.tsx');
  const detailLoading = readRepoFile('src/app/(protected)/jadwal/[id]/loading.tsx');

  assert.match(detailSrc, /pr-14 sm:pr-16 xl:pr-0/);
  assert.match(
    detailSrc,
    /shadow-\[0_6px_22px_-6px_rgba\(15,23,42,0\.10\),0_2px_6px_-2px_rgba\(15,23,42,0\.05\)\]/
  );

  assert.match(detailLoading, /pr-14 sm:pr-16 xl:pr-0/);
  assert.match(
    detailLoading,
    /shadow-\[0_6px_22px_-6px_rgba\(15,23,42,0\.10\),0_2px_6px_-2px_rgba\(15,23,42,0\.05\)\]/
  );
});

test('Final fix pass: mobile UnifiedRollingHub & PjIssueInboxClient use SlidersHorizontal bottom-sheet filter, 2-step region pills, and >=38px/40px touch targets', () => {
  const hubSrc = readRepoFile('src/components/jadwal/rolling-pengajian/UnifiedRollingHub.tsx');
  const rollingSheetSrc = readRepoFile('src/components/jadwal/rolling-pengajian/RollingProgramFilterSheet.tsx');
  const inboxSrc = readRepoFile('src/components/jadwal/kendala/PjIssueInboxClient.tsx');
  const controlsSrc = readRepoFile('src/components/ui/FilterBottomSheetDialog.tsx');

  // Mobile UnifiedRollingHub tabs keep min-w-0, mobile-compact px-1.5, >=40px touch height
  assert.match(hubSrc, /role="tab"[\s\S]*?min-h-\[40px\] sm:min-h-\[38px\][\s\S]*?min-w-0 overflow-hidden/);
  assert.match(hubSrc, /className="hidden sm:inline w-3\.5 h-3\.5 shrink-0"/);

  // Rolling Program Tab filter redesigned to match /presensi?role=manage
  assert.match(hubSrc, /<RollingProgramFilterSheet/);
  assert.match(hubSrc, /orgScopeFilter/);
  assert.match(hubSrc, /Filter sasaran program/);
  assert.match(hubSrc, /Filter lingkup wilayah program/);
  assert.match(rollingSheetSrc, /<FilterBottomSheetDialog/);
  assert.match(rollingSheetSrc, /Sasaran Program/);

  // Kendala inbox filter redesigned to match /presensi?role=manage
  assert.doesNotMatch(inboxSrc, /min-h-\[30px\]/);
  assert.doesNotMatch(inboxSrc, /min-w-\[32px\]/);
  assert.doesNotMatch(
    inboxSrc,
    /<select(?:(?!<\/select>)[\s\S])*?aria-label="Filter status laporan kendala"/
  );
  assert.match(inboxSrc, /selectedScopeType/);
  assert.match(inboxSrc, /hidden sm:inline-flex/);
  assert.match(controlsSrc, /SlidersHorizontal/);
  assert.match(controlsSrc, /aria-haspopup="dialog"/);
  assert.match(controlsSrc, /min-h-\[40px\] min-w-\[40px\][^"]*sm:hidden/);
  assert.match(controlsSrc, /min-h-\[38px\] max-w-full min-w-0/);
});

test('Presensi Manage Alignment: /presensi?role=manage aligns to medium container, compact toolbar with mobile SlidersHorizontal bottom-sheet modal, and Cockpit breadcrumb', () => {
  const serverSrc = readRepoFile('src/app/(protected)/presensi/views/PjMonitorServer.tsx');
  const monitorSrc = readRepoFile('src/components/presensi/PjTerritoryMonitor.tsx');
  const filterSheetSrc = readRepoFile('src/components/presensi/PjTerritoryFilterSheet.tsx');
  const globalsSrc = readRepoFile('src/app/globals.css');
  const cockpitSrc = readRepoFile('src/components/presensi/ClassroomCockpit.tsx');

  assert.match(serverSrc, /<PageContainer[^>]*variant="medium"/);
  assert.doesNotMatch(serverSrc, /variant="standard"/);

  assert.match(monitorSrc, /import JadwalSubpageHeader/);
  assert.match(monitorSrc, /<JadwalSubpageHeader/);
  assert.match(monitorSrc, /backHref="\/jadwal\?role=manage"/);
  assert.match(monitorSrc, /JADWAL_SUBPAGE_CARD_CLASS/);
  assert.match(monitorSrc, /JADWAL_SUBPAGE_TOOLBAR_CLASS/);
  assert.match(monitorSrc, /JADWAL_SUBPAGE_EMPTY_CLASS/);
  assert.doesNotMatch(monitorSrc, /bg-white\/85 backdrop-blur-md p-4 sm:p-6 rounded-3xl/);

  // Also keep trigger, search clear, and chip checks across unified toolbar controls
  assert.match(monitorSrc, /<MobileFilterTriggerButton/);
  assert.match(monitorSrc, /<SearchToolbarField/);
  assert.match(monitorSrc, /<MobileActiveFilterChips/);
  assert.match(monitorSrc, /selectedScopeType/);
  assert.match(monitorSrc, /effectiveStatusTab/);
  assert.match(monitorSrc, /hidden sm:inline-flex/);
  assert.doesNotMatch(monitorSrc, /overflow-x-auto hide-scrollbar/);

  // Bottom-sheet native <dialog> modal requirements + strict bottom=0 anchor + 2-step filter
  const sheetDialogSrc = readRepoFile('src/components/ui/FilterBottomSheetDialog.tsx');
  assert.match(sheetDialogSrc, /<dialog[\s\S]*?sheet-dialog sheet-dialog-slide/);
  assert.match(sheetDialogSrc, /closedby/);
  assert.match(sheetDialogSrc, /closeTopLayerDialog/);
  assert.match(sheetDialogSrc, /acquireBodyClass\('modal-open'\)/);
  assert.match(sheetDialogSrc, /Lingkup Wilayah/);
  assert.match(sheetDialogSrc, /resolveEffectiveRegionSelection/);
  assert.match(sheetDialogSrc, /Reset/);
  assert.doesNotMatch(sheetDialogSrc, /min-h-\[34px\]/);
  assert.match(filterSheetSrc, /<FilterBottomSheetDialog/);
  assert.match(filterSheetSrc, /Kategori Sesi/);
  assert.match(filterSheetSrc, /Terapkan/);
  assert.match(globalsSrc, /dialog\.sheet-dialog\s*\{[\s\S]*?top:\s*auto;[\s\S]*?bottom:\s*0;[\s\S]*?margin:\s*0;/);
  assert.match(globalsSrc, /dialog\.sheet-dialog-slide/);
  assert.match(globalsSrc, /@starting-style/);

  assert.match(cockpitSrc, /showBackToTerritory && \([\s\S]*?aria-label="Breadcrumb"[\s\S]*?pr-14 sm:pr-16 xl:pr-0[\s\S]*?min-h-\[38px\]/);
  assert.doesNotMatch(cockpitSrc, /roleLabel:/);
});

test('Presensi Manage Filter Helpers: 2-step region scope + unit helpers & session filtering work accurately', () => {
  const sampleOrgs: PjTerritoryOrgOption[] = [
    { id: 'org-d1', name: 'Daerah Barat', type: 'DAERAH' },
    { id: 'org-ds1', name: 'Desa Sukamaju', type: 'DESA' },
    { id: 'org-ds2', name: 'Desa Mekarjaya', type: 'DESA' },
    { id: 'org-a', name: 'Kelompok Utara', type: 'KELOMPOK' },
    { id: 'org-b', name: 'Kelompok Selatan', type: 'KELOMPOK' },
  ];

  const scopes = buildAvailableOrgScopes(sampleOrgs);
  assert.deepEqual(
    scopes.map((s) => `${s.type}:${s.label}:${s.count}`),
    ['ALL:Semua:5', 'DAERAH:Daerah:1', 'DESA:Desa:2', 'KELOMPOK:Kelompok:2']
  );

  assert.equal(filterOrganizationsByScope(sampleOrgs, 'ALL').length, 5);
  assert.equal(filterOrganizationsByScope(sampleOrgs, 'DESA').length, 2);
  assert.deepEqual(
    filterOrganizationsByScope(sampleOrgs, 'DAERAH').map((o) => o.id),
    ['org-d1']
  );

  // Orphaned orgId while hasMultiScope && scope === 'ALL' must normalize back to 'ALL'
  const orphanedMultiScope = resolveEffectiveRegionSelection(sampleOrgs, 'ALL', 'org-a');
  assert.equal(orphanedMultiScope.hasMultiScope, true);
  assert.equal(orphanedMultiScope.effectiveScopeType, 'ALL');
  assert.equal(orphanedMultiScope.effectiveOrgId, 'ALL');

  const validDesaUnit = resolveEffectiveRegionSelection(sampleOrgs, 'DESA', 'org-ds1');
  assert.equal(validDesaUnit.effectiveScopeType, 'DESA');
  assert.equal(validDesaUnit.effectiveOrgId, 'org-ds1');

  const sampleSessions = [
    {
      scheduleId: 's1',
      title: 'Subuh Remaja',
      organizationId: 'org-a',
      organizationName: 'Kelompok Utara',
      organizationType: 'KELOMPOK',
      venueName: 'Masjid Al-Ikhlas',
      teacherNames: ['Ustadz Budi'],
      status: 'ACTIVE',
      pendingLeaveCount: 2,
    },
    {
      scheduleId: 's2',
      title: 'Kajian Desa Sukamaju',
      organizationId: 'org-ds1',
      organizationName: 'Desa Sukamaju',
      organizationType: 'DESA',
      venueName: 'Musholla Baiturrahman',
      teacherNames: ['Ustadz Ahmad'],
      status: 'SCHEDULED',
      pendingLeaveCount: 0,
    },
    {
      scheduleId: 's3',
      title: 'Isya Pra-Nikah',
      organizationId: 'org-a',
      organizationName: 'Kelompok Utara',
      organizationType: 'KELOMPOK',
      venueName: 'Aula Barat',
      teacherNames: ['Ustadzah Siti'],
      status: 'COMPLETED',
      pendingLeaveCount: 0,
    },
  ] as unknown as PjTerritorySessionItem[];

  assert.equal(filterTerritorySessions(sampleSessions, 'ALL', 'ALL', '').length, 3);
  assert.equal(filterTerritorySessions(sampleSessions, 'ALL', 'ALL', '', 'DESA').length, 1);
  assert.equal(filterTerritorySessions(sampleSessions, 'ALL', 'ALL', '', 'KELOMPOK').length, 2);
  assert.equal(filterTerritorySessions(sampleSessions, 'org-a', 'ALL', '', 'KELOMPOK').length, 2);
  assert.equal(filterTerritorySessions(sampleSessions, 'org-a', 'COMPLETED', '', 'KELOMPOK').length, 1);
  assert.equal(filterTerritorySessions(sampleSessions, 'ALL', 'PENDING_LEAVE', '').length, 1);
  assert.equal(filterTerritorySessions(sampleSessions, 'ALL', 'ALL', 'ahmad').length, 1);

  const optsDesa = buildTerritoryStatusOptions(sampleSessions, 2, 'ALL', 'DESA');
  assert.equal(optsDesa.find((o) => o.k === 'ALL')?.label, 'Semua (1)');
  assert.equal(optsDesa.find((o) => o.k === 'SCHEDULED')?.label, 'Terjadwal (1)');
  assert.equal(optsDesa.find((o) => o.k === 'PENDING_LEAVE')?.label, 'Izin Pending (0)');

  const optsNoLeave = buildTerritoryStatusOptions(sampleSessions, 0, 'ALL');
  assert.equal(optsNoLeave.some((o) => o.k === 'PENDING_LEAVE'), false);
});

test('Rolling Program & Kendala Filter Helpers: 2-step scope/unit + target/status filters work accurately', () => {
  const samplePrograms = [
    {
      id: 'p1',
      name: 'Program Daerah Rutin',
      tierLevel: 'DAERAH',
      organizationId: 'org-d1',
      organization: { id: 'org-d1', name: 'Daerah Barat', type: 'DAERAH' },
      targetScope: 'WILAYAH_UMUM',
      venuePlaceName: 'Masjid Agung',
    },
    {
      id: 'p2',
      name: 'Remaja Desa Sukamaju',
      tierLevel: 'DESA',
      organizationId: 'org-ds1',
      organization: { id: 'org-ds1', name: 'Desa Sukamaju', type: 'DESA' },
      targetScope: 'GENERASI',
      venuePlaceName: 'Masjid Sukamaju',
    },
    {
      id: 'p3',
      name: 'Kelas Pra-Nikah Utara',
      tierLevel: 'KELOMPOK',
      organizationId: 'org-k1',
      organization: { id: 'org-k1', name: 'Kelompok Utara', type: 'KELOMPOK' },
      targetScope: 'KELAS',
      venuePlaceName: 'Musholla Utara',
    },
  ];

  assert.equal(filterRollingPrograms(samplePrograms, 'ALL', 'ALL', 'ALL', '').length, 3);
  assert.equal(filterRollingPrograms(samplePrograms, 'DESA', 'ALL', 'ALL', '').length, 1);
  assert.equal(filterRollingPrograms(samplePrograms, 'KELOMPOK', 'org-k1', 'KELAS', '').length, 1);
  assert.equal(filterRollingPrograms(samplePrograms, 'ALL', 'ALL', 'ALL', 'sukamaju').length, 1);

  const progScopes = buildRollingTargetScopeOptions(samplePrograms, 'DESA', 'ALL');
  assert.equal(progScopes.find((o) => o.value === 'ALL')?.count, 1);
  assert.equal(progScopes.find((o) => o.value === 'GENERASI')?.count, 1);
  assert.equal(progScopes.find((o) => o.value === 'KELAS')?.count, 0);

  const sampleReports = [
    {
      id: 'r1',
      status: 'PENDING',
      description: 'Ustadz berhalangan',
      reporter: { id: 'u1', fullName: 'Budi Santoso' },
      schedule: {
        id: 's1',
        title: 'Kajian Subuh',
        venuePlaceName: 'Masjid Agung',
        organization: { id: 'org-d1', name: 'Daerah Barat', type: 'DAERAH' },
      },
    },
    {
      id: 'r2',
      status: 'RESOLVED',
      description: 'Listrik padam',
      reporter: { id: 'u2', fullName: 'Ahmad Fauzi' },
      schedule: {
        id: 's2',
        title: 'Maghrib Remaja',
        venuePlaceName: 'Masjid Desa',
        organization: { id: 'org-ds1', name: 'Desa Sukamaju', type: 'DESA' },
      },
    },
  ] as any[];

  assert.equal(filterKendalaReports(sampleReports, 'ALL', 'ALL', 'ACTIVE', '').length, 1);
  assert.equal(filterKendalaReports(sampleReports, 'DESA', 'ALL', 'RESOLVED', '').length, 1);
  assert.equal(filterKendalaReports(sampleReports, 'DAERAH', 'org-d1', 'ALL', 'budi').length, 1);

  const kendalaOpts = buildKendalaStatusOptions(sampleReports, 'DESA', 'ALL');
  assert.equal(kendalaOpts.find((o) => o.id === 'ACTIVE')?.count, 0);
  assert.equal(kendalaOpts.find((o) => o.id === 'RESOLVED')?.count, 1);
  assert.equal(kendalaOpts.find((o) => o.id === 'ALL')?.count, 1);

  const derivedOrgs = deriveFallbackOrgsFromReports(sampleReports);
  assert.equal(derivedOrgs.length, 2);
});

test('Pengajar Hero CTA & Tab Catatan helpers + UI contracts', () => {
  assert.equal(
    resolveSchedulePrimaryCtaLabel({
      isStudentMode: false,
      isParentMode: false,
      hasActiveSession: true,
      isScheduleCompleted: false,
    }),
    'Presensi Aktif'
  );
  assert.equal(
    resolveSchedulePrimaryCtaLabel({
      isStudentMode: false,
      isParentMode: false,
      hasActiveSession: false,
      isScheduleCompleted: true,
    }),
    'Lihat Presensi'
  );
  assert.equal(
    resolveSchedulePrimaryCtaLabel({
      isStudentMode: false,
      isParentMode: false,
      hasActiveSession: false,
      isScheduleCompleted: false,
    }),
    'Buka Presensi'
  );
  assert.equal(
    resolveSchedulePrimaryCtaLabel({
      isStudentMode: true,
      isParentMode: false,
      hasActiveSession: true,
      isScheduleCompleted: false,
    }),
    'Scan Presensi QR'
  );

  // Whitespace-only schedule.notes is treated as empty; teacherBroadcastNote still surfaces
  const broadcastOnly = resolveSessionNotesSummary({
    notes: '   \n  ',
    teacherBroadcastNote: 'Bawa kitab hadits & pulpen',
    teachingSummaryNotes: 'Estafet: ulangi bab ikhlas',
    isPersonal: false,
    isPreviewMode: false,
  });
  assert.equal(broadcastOnly.scheduleNotes, null);
  assert.equal(broadcastOnly.teacherBroadcastNote, 'Bawa kitab hadits & pulpen');
  assert.equal(broadcastOnly.teachingSummaryNotes, 'Estafet: ulangi bab ikhlas');
  assert.equal(broadcastOnly.hasAnyNote, true);

  // Santri / Orang Tua must NOT see internal teachingSummaryNotes
  const personalSummary = resolveSessionNotesSummary({
    notes: 'Bawa kartu',
    teacherBroadcastNote: 'Siapkan hafalan',
    teachingSummaryNotes: 'Catatan internal guru',
    isPersonal: true,
    isPreviewMode: false,
  });
  assert.equal(personalSummary.scheduleNotes, 'Bawa kartu');
  assert.equal(personalSummary.teacherBroadcastNote, 'Siapkan hafalan');
  assert.equal(personalSummary.teachingSummaryNotes, null);
  assert.equal(personalSummary.hasAnyNote, true);

  const detailSrc = readRepoFile('src/components/jadwal/detail/ScheduleDetailView.tsx');
  assert.match(detailSrc, /resolveSchedulePrimaryCtaLabel/);
  assert.match(detailSrc, /resolveSessionNotesSummary/);
  assert.match(detailSrc, />Persiapan Ajar</);
  assert.match(detailSrc, />Ajukan Badal</);
  assert.match(detailSrc, /grid-cols-2/);
  assert.doesNotMatch(detailSrc, />Portal Persiapan Ajar Sesi</);
  assert.doesNotMatch(detailSrc, /'Cockpit Presensi \(Aktif\)'/);
  assert.match(detailSrc, /sessionNotesSummary\.teacherBroadcastNote/);
  assert.match(detailSrc, /break-words/);
});

test('Presensi ClassroomCockpit <-> Modul Ajar navigation & clean layout contracts', () => {
  const hrefFromEvalManage = buildModulHrefFromPresensi({
    scheduleId: 'sch-123',
    activeTab: 'EVALUATION',
    viewerRoleTheme: 'sky',
  });
  assert.equal(
    hrefFromEvalManage,
    '/jadwal/sch-123/modul?from=presensi&tab=EVALUATION&role=manage'
  );

  const hrefFromQrTeacher = buildModulHrefFromPresensi({
    scheduleId: 'sch-123',
    activeTab: 'DYNAMIC_QR',
    viewerRoleTheme: 'teal',
  });
  assert.equal(hrefFromQrTeacher, '/jadwal/sch-123/modul?from=presensi&tab=DYNAMIC_QR');

  const navFromPresensi = resolveModulNavigationTargets({
    scheduleId: 'sch-123',
    from: 'presensi',
    tab: 'EVALUATION',
    role: 'manage',
  });
  assert.equal(navFromPresensi.backHref, '/presensi?scheduleId=sch-123&role=manage&tab=EVALUATION');
  assert.equal(navFromPresensi.jurnalHref, '/presensi?scheduleId=sch-123&role=manage&tab=EVALUATION');

  const navDefault = resolveModulNavigationTargets({ scheduleId: 'sch-123' });
  assert.equal(navDefault.backHref, '/jadwal/sch-123');
  assert.equal(navDefault.jurnalHref, '/presensi?scheduleId=sch-123&tab=EVALUATION');

  // Guard against arbitrary invalid query values in tab/role
  const navSanitized = resolveModulNavigationTargets({
    scheduleId: 'sch-123',
    from: 'presensi',
    tab: 'EVIL_TAB',
    role: 'admin_hack',
  });
  assert.equal(navSanitized.backHref, '/presensi?scheduleId=sch-123');

  const cockpitSrc = readRepoFile('src/components/presensi/ClassroomCockpit.tsx');
  assert.match(cockpitSrc, /buildModulHrefFromPresensi/);
  assert.match(cockpitSrc, />Modul Ajar</);
  assert.match(cockpitSrc, /min-h-\[38px\]/);

  const modulPageSrc = readRepoFile('src/app/(fullscreen)/jadwal/[id]/modul/page.tsx');
  const modulViewSrc = readRepoFile(
    'src/app/(fullscreen)/jadwal/[id]/modul/ScheduleDailyModuleView.tsx'
  );
  assert.match(modulPageSrc, /resolveModulNavigationTargets/);
  assert.match(modulViewSrc, /backHref/);
  assert.match(modulViewSrc, /jurnalHref/);
});
