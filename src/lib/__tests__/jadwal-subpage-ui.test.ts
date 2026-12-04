import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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
  assert.match(src, /<header\b[^>]*pr-14 sm:pr-16 xl:pr-4/);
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
  const panelSrc = readRepoFile('src/components/jadwal/kendala/IssueResolutionPanel.tsx');

  assert.match(pageSrc, /<PageContainer[^>]*variant="medium"/);
  assert.doesNotMatch(pageSrc, /variant="standard"/);

  assert.match(loadingSrc, /<PageContainer[^>]*variant="medium"/);
  assert.match(loadingSrc, /pr-14 sm:pr-16 xl:pr-4/);

  assert.match(inboxSrc, /import JadwalSubpageHeader/);
  assert.match(inboxSrc, /JADWAL_SUBPAGE_TOOLBAR_CLASS/);
  assert.match(inboxSrc, /JADWAL_SUBPAGE_EMPTY_CLASS/);
  assert.match(inboxSrc, /<JadwalSubpageHeader/);
  assert.match(inboxSrc, /aria-label="Filter status laporan kendala"/);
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

test('Final fix pass: mobile UnifiedRollingHub tabs fit 360px grid without overflow and PjIssueInboxClient keeps >=38px touch targets without clipping', () => {
  const hubSrc = readRepoFile('src/components/jadwal/rolling-pengajian/UnifiedRollingHub.tsx');
  const inboxSrc = readRepoFile('src/components/jadwal/kendala/PjIssueInboxClient.tsx');

  // Finding #1: tabs keep min-w-0, mobile-compact px-1.5, >=40px mobile touch height, and hide decorative icons on <640px
  assert.match(hubSrc, /role="tab"[\s\S]*?min-h-\[40px\] sm:min-h-\[38px\][\s\S]*?min-w-0 overflow-hidden/);
  assert.match(hubSrc, /className="hidden sm:inline w-3\.5 h-3\.5 shrink-0"/);

  // Finding #2: no sub-38px filter controls on kendala inbox + compact non-clipping mobile select + >=38px desktop pills
  assert.doesNotMatch(inboxSrc, /min-h-\[30px\]/);
  assert.match(inboxSrc, /<select[\s\S]*?aria-label="Filter status laporan kendala"[\s\S]*?min-h-\[40px\]/);
  assert.match(inboxSrc, /hidden sm:inline-flex/);
  assert.match(inboxSrc, /min-h-\[38px\][^"]*rounded-full/);
});

test('Presensi Manage Alignment: /presensi?role=manage aligns to medium container, boxless JadwalSubpageHeader, split elevated cards, non-clipping mobile filter, and Cockpit breadcrumb', () => {
  const serverSrc = readRepoFile('src/app/(protected)/presensi/views/PjMonitorServer.tsx');
  const monitorSrc = readRepoFile('src/components/presensi/PjTerritoryMonitor.tsx');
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
  assert.match(monitorSrc, /<select[\s\S]*?aria-label="Filter unit organisasi"[\s\S]*?w-full min-w-0 min-h-\[40px\]/);
  assert.match(monitorSrc, /aria-label="Hapus pencarian pengajian"[\s\S]*?min-w-\[40px\] min-h-\[40px\]/);
  assert.match(monitorSrc, /effectiveStatusTab/);
  assert.match(monitorSrc, /<select[\s\S]*?aria-label="Filter status sesi wilayah"[\s\S]*?min-h-\[40px\]/);
  assert.match(monitorSrc, /hidden sm:inline-flex/);
  assert.doesNotMatch(monitorSrc, /overflow-x-auto hide-scrollbar/);

  assert.match(cockpitSrc, /showBackToTerritory && \([\s\S]*?aria-label="Breadcrumb"[\s\S]*?pr-14 sm:pr-16 xl:pr-0[\s\S]*?min-h-\[38px\]/);
  assert.doesNotMatch(cockpitSrc, /roleLabel:/);
});
