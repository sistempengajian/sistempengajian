import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  countActivePickerFilters,
  createDefaultMaterialPickerFilter,
  filterPickerMaterials,
  formatMaterialScheduleBadge,
  formatPickerFilterSummary,
} from '@/lib/kurikulum-picker-filter';

const REPO_ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function fileExists(relPath: string): boolean {
  return fs.existsSync(path.join(REPO_ROOT, relPath));
}

test('Kurikulum Client Header matches /jadwal boxless style & role-aware accents', () => {
  const wrapperSrc = readRepoFile('src/components/kurikulum/KurikulumClientWrapper.tsx');
  const loadingSrc = readRepoFile('src/app/(protected)/kurikulum/loading.tsx');

  // Header gaya halaman jadwal (tanpa kartu, ringkas, pr-12 sm:pr-0 pl-2)
  assert.match(
    wrapperSrc,
    /<header className="pt-1 pb-0\.5 pr-12 sm:pr-0 pl-2 flex items-start justify-between gap-2">/
  );
  assert.doesNotMatch(wrapperSrc, /bg-white\/70 backdrop-blur-xl p-5 sm:p-6 rounded-2xl/);
  assert.match(wrapperSrc, /resolveKurikulumAccentTokens/);
  assert.match(wrapperSrc, /getScopedRoleCodesForTab/);

  // Loading skeleton selaras header boxless
  assert.doesNotMatch(loadingSrc, /Multi-role bar skeleton/);
  assert.doesNotMatch(loadingSrc, /Header Banner Skeleton/);
});

test('Kurikulum Toolbar removes active filter chips & inline month tabs, auto-centers generation tab, and removes teacher student perspective switcher', () => {
  const listSrc = readRepoFile('src/components/kurikulum/KurikulumInfiniteList.tsx');
  const filterSheetSrc = readRepoFile('src/components/kurikulum/KurikulumFilterSheet.tsx');
  const pageSrc = readRepoFile('src/app/(protected)/kurikulum/page.tsx');
  const actionsSrc = readRepoFile('src/app/(protected)/kurikulum/actions.ts');

  // Toolbar memakai FilterBottomSheetDialog & SearchToolbarField, TANPA chip filter aktif maupun segmented Bulan Ini | Semua Materi
  assert.match(listSrc, /buildKurikulumCacheKey/);
  assert.match(listSrc, /KurikulumFilterSheet/);
  assert.match(listSrc, /MobileFilterTriggerButton/);
  assert.match(listSrc, /SearchToolbarField/);
  assert.doesNotMatch(listSrc, /MobileActiveFilterChips/);
  assert.doesNotMatch(listSrc, /tab bulan ini/i);
  assert.doesNotMatch(listSrc, />\s*Semua Materi\s*</);

  // Tab jenjang otomatis scroll ke tengah layar saat aktif + indikator kecil jenjang binaan Wali Kelas (hanya bila memiliki santri)
  assert.match(listSrc, /tabContainerRef/);
  assert.match(listSrc, /scrollTo\(/);
  assert.match(
    listSrc,
    /homeroomGenCodes\s*=\s*new Set\([\s\S]*?\.filter\([\s\S]*?students\.length\s*>\s*0/
  );
  assert.doesNotMatch(listSrc, /handleSwitchClass/);
  assert.doesNotMatch(listSrc, /Switcher Multi-Kelas Binaan/);

  // Empty state Opsi A tetap ada (Lihat Semua Materi + tautan Atur Target Bulan Ini ke /kurikulum/kelola)
  assert.match(listSrc, /Lihat Semua Materi/);
  assert.match(listSrc, /Atur Target Bulan Ini/);
  assert.match(listSrc, /\/kurikulum\/kelola/);

  // Hapus kartu fokus jenjang, motivasi santri berulang, & fitur Sudut Pandang Santri wali kelas
  assert.doesNotMatch(listSrc, /Fokus Jenjang:/);
  assert.doesNotMatch(listSrc, /Buku Kendali Capaian Kurikulum/);
  assert.doesNotMatch(listSrc, /Sudut Pandang:/);
  assert.doesNotMatch(listSrc, /Pilih Sudut Pandang/);

  // Modal inspeksi progres santri wali kelas/pengajar terhubung
  assert.match(listSrc, /StudentProgressInspectorModal/);

  // Tidak lagi memanggil modal lama tambah/edit materi, capaian, & target bulanan
  assert.doesNotMatch(listSrc, /MaterialFormModal/);
  assert.doesNotMatch(listSrc, /ChecklistItemModal/);
  assert.doesNotMatch(listSrc, /MonthlyTargetModal/);

  // Bottom-sheet Orang Tua Ganti Anak memakai native <dialog>
  assert.match(listSrc, /<dialog[\s\S]*?sheet-dialog sheet-dialog-slide/);

  assert.match(filterSheetSrc, /<FilterBottomSheetDialog/);
  assert.match(filterSheetSrc, /Periode Materi/);
  assert.match(filterSheetSrc, /Tingkatan Materi/);

  // Page & actions support monthMode, effectiveUserId, scoped RBAC & student progress inspector actions
  assert.match(pageSrc, /getCurrentWibMonthYear/);
  assert.match(pageSrc, /resolveKurikulumMonthParam/);
  assert.match(pageSrc, /effectiveUserId \|\| userProfile\?\.id/);
  assert.match(actionsSrc, /getEffectiveAuthUser/);
  assert.match(actionsSrc, /evaluateMaterialManageAccess/);
  assert.match(actionsSrc, /evaluateMonthlyTargetOwnership/);
  assert.match(actionsSrc, /getScopedOrganizationIds/);
  assert.match(actionsSrc, /scheduleMaterials/);
  assert.match(actionsSrc, /getMaterialStudentsProgress/);
  assert.match(actionsSrc, /getChecklistItemStudentsProgress/);
});

test('MaterialCard & StudentProgressInspectorModal provide per-material and per-checklist student inspection buttons', () => {
  const cardSrc = readRepoFile('src/components/kurikulum/MaterialCard.tsx');
  const inspectorSrc = readRepoFile(
    'src/components/kurikulum/StudentProgressInspectorModal.tsx'
  );
  const custModalSrc = readRepoFile(
    'src/components/kurikulum/MaterialCustomizeModal.tsx'
  );

  // MaterialCard: >= 38px touch target, customFileUrl, monthly badge, & tombol lihat progres santri
  assert.match(cardSrc, /evaluateMaterialManageAccess/);
  assert.match(cardSrc, /min-h-\[38px\]/);
  assert.match(cardSrc, /customFileUrl/);
  assert.match(cardSrc, /onInspectMaterialStudents/);
  assert.match(cardSrc, /onInspectChecklistStudents/);

  // Modal progres santri memakai native <dialog> bottom sheet / centered modal yang aksesibel
  assert.match(inspectorSrc, /<dialog[\s\S]*?sheet-dialog sheet-dialog-slide/);
  assert.match(inspectorSrc, /getMaterialStudentsProgress/);
  assert.match(inspectorSrc, /getChecklistItemStudentsProgress/);

  // MaterialCustomizeModal: customFileUrl & kontras tombol tutup
  assert.match(custModalSrc, /customFileUrl/);
  assert.doesNotMatch(custModalSrc, /text-slate-300/);
});

test('/kurikulum/kelola subpage unifies Material, Checklist Item, and Monthly Target forms in 3 tabs', () => {
  assert.equal(fileExists('src/app/(protected)/kurikulum/kelola/page.tsx'), true);
  assert.equal(fileExists('src/app/(protected)/kurikulum/kelola/loading.tsx'), true);

  const kelolaPageSrc = readRepoFile('src/app/(protected)/kurikulum/kelola/page.tsx');
  const workspaceSrc = readRepoFile(
    'src/components/kurikulum/kelola/KurikulumManageWorkspace.tsx'
  );
  const materialTabSrc = readRepoFile(
    'src/components/kurikulum/kelola/MaterialEditorTab.tsx'
  );
  const checklistTabSrc = readRepoFile(
    'src/components/kurikulum/kelola/ChecklistManagerTab.tsx'
  );
  const targetTabSrc = readRepoFile(
    'src/components/kurikulum/kelola/MonthlyTargetTab.tsx'
  );
  const delModalSrc = readRepoFile('src/components/kurikulum/DeleteConfirmModal.tsx');

  // Guard otoritas PJ / Admin & breadcrumb kembali ke /kurikulum
  assert.match(kelolaPageSrc, /redirect\(['"]\/kurikulum['"]\)/);
  assert.match(workspaceSrc, /JadwalSubpageHeader/);
  assert.match(workspaceSrc, /role="tablist"/);
  assert.match(workspaceSrc, /Materi/);
  assert.match(workspaceSrc, /Sub-Capaian/);
  assert.match(workspaceSrc, /Target Bulanan/);

  // Tab Materi: validation limits, sub-capaian awal & target bulanan accordion, Bottom Sheet picker & sticky bar
  assert.doesNotMatch(materialTabSrc, /text-slate(?![-])/);
  assert.doesNotMatch(materialTabSrc, /CustomSelect/);
  assert.match(materialTabSrc, /maxLength=\{150\}/);
  assert.match(materialTabSrc, /maxLength=\{2000\}/);
  assert.match(materialTabSrc, /initialChecklistItems/);
  assert.match(materialTabSrc, /monthlyTarget/);
  assert.match(materialTabSrc, /MaterialPickerSheet/);
  assert.match(materialTabSrc, /KurikulumStickyActionBar/);

  // Tab Sub-Capaian: Bottom Sheet form & Material Picker Bottom Sheet, tombol >= 42px, reorder & override/lokal
  assert.doesNotMatch(checklistTabSrc, /< button/);
  assert.doesNotMatch(checklistTabSrc, /CustomSelect/);
  assert.match(checklistTabSrc, /maxLength=\{150\}/);
  assert.match(checklistTabSrc, /min-h-\[42px\]/);
  assert.match(checklistTabSrc, /KelolaBottomSheetDialog/);
  assert.match(checklistTabSrc, /MaterialPickerSheet/);
  assert.match(checklistTabSrc, /KurikulumStickyActionBar/);
  assert.match(checklistTabSrc, /createChecklistItem/);
  assert.match(checklistTabSrc, /updateChecklistItem/);
  assert.match(checklistTabSrc, /deleteChecklistItem/);
  assert.match(checklistTabSrc, /reorderChecklistItems/);

  // Tab Target Bulanan: tahun dinamis, strip bulan dengan counter, salin bulan lalu, sheet silabus & sticky bar
  assert.doesNotMatch(targetTabSrc, /\[2026,\s*2027\]/);
  assert.match(targetTabSrc, /buildYearSelectOptions/);
  assert.match(targetTabSrc, /inheritedTargets/);
  assert.match(targetTabSrc, /ownTargets/);
  assert.match(targetTabSrc, /monthCounts/);
  assert.match(targetTabSrc, /KelolaBottomSheetDialog/);
  assert.match(targetTabSrc, /KurikulumStickyActionBar/);
  assert.match(targetTabSrc, /min-h-\[38px\]/);

  // BottomNav disembunyikan di /kurikulum/kelola + isolasi action bar saat modal terbuka
  const bottomNavSrc = readRepoFile('src/components/navigation/BottomNav.tsx');
  const globalsSrc = readRepoFile('src/app/globals.css');
  const pickerSheetSrc = readRepoFile(
    'src/components/kurikulum/kelola/MaterialPickerSheet.tsx'
  );
  assert.match(bottomNavSrc, /pathname\.startsWith\(['"]\/kurikulum\/kelola['"]\)/);
  assert.match(workspaceSrc, /acquireBodyClass\(['"]jurnal-mode['"]\)/);
  assert.match(globalsSrc, /\[data-kelola-action-bar="true"\]/);
  assert.match(pickerSheetSrc, /<search/);
  assert.match(pickerSheetSrc, /SlidersHorizontal/);
  assert.match(pickerSheetSrc, /<FilterBottomSheetDialog/);
  assert.match(pickerSheetSrc, /Pilih Bulan Target/);
  assert.match(pickerSheetSrc, /checklistCount/);

  const actionsSrc = readRepoFile('src/app/(protected)/kurikulum/actions.ts');
  assert.doesNotMatch(
    actionsSrc,
    /getManageableMaterialsForWorkspace[\s\S]*?take:\s*250/
  );
  assert.doesNotMatch(
    actionsSrc,
    /getAvailableMaterialsForMonthSelection[\s\S]*?take:\s*80/
  );
  assert.match(actionsSrc, /export async function getWorkspaceMaterialChecklist/);

  // DeleteConfirmModal: aksesibel Escape & >= 42px
  assert.match(delModalSrc, /min-h-\[42px\]/);
  assert.match(delModalSrc, /Escape/);
});

test('MaterialPicker filter logic handles Jenjang, Umum (unscheduled), Target Bulanan + Bulan, and Search accurately', () => {
  const sampleMaterials = [
    {
      id: 'mat-umum-caberawit',
      title: 'Iqro Jilid 1',
      description: 'Pengenalan huruf hijaiyah dasar',
      targetGeneration: { id: 'g1', code: 'CABERAWIT', name: 'Caberawit' },
      scheduledPeriods: [],
    },
    {
      id: 'mat-des-caberawit',
      title: 'Hafalan Surat Pendek',
      description: 'An-Nas sampai Al-Lahab',
      targetGeneration: { id: 'g1', code: 'CABERAWIT', name: 'Caberawit' },
      scheduledPeriods: [{ year: 2026, month: 12 }],
    },
    {
      id: 'mat-jan-remaja',
      title: 'Fiqih Thaharah',
      description: 'Tata cara bersuci',
      targetGeneration: { id: 'g3', code: 'REMAJA', name: 'Remaja' },
      scheduledPeriods: [{ year: 2026, month: 1 }, { year: 2026, month: 6 }],
    },
  ];

  // Kategori UMUM -> hanya materi yang belum dihubungkan dengan target bulanan
  const umumOnly = filterPickerMaterials(sampleMaterials, '', {
    genCode: 'ALL',
    category: 'UMUM',
    month: 'ALL',
    year: 2026,
  });
  assert.deepEqual(
    umumOnly.map((m) => m.id),
    ['mat-umum-caberawit']
  );

  // Kategori BULANAN (Semua Bulan 2026) -> hanya yang memiliki target bulanan di 2026
  const bulananAll = filterPickerMaterials(sampleMaterials, '', {
    genCode: 'ALL',
    category: 'BULANAN',
    month: 'ALL',
    year: 2026,
  });
  assert.deepEqual(
    bulananAll.map((m) => m.id),
    ['mat-des-caberawit', 'mat-jan-remaja']
  );

  // Kategori BULANAN + Bulan spesifik (Desember 2026)
  const bulananDes = filterPickerMaterials(sampleMaterials, '', {
    genCode: 'ALL',
    category: 'BULANAN',
    month: 12,
    year: 2026,
  });
  assert.deepEqual(
    bulananDes.map((m) => m.id),
    ['mat-des-caberawit']
  );

  // Kombinasi Jenjang REMAJA + Search 'thaharah'
  const searchRemaja = filterPickerMaterials(sampleMaterials, 'thaharah', {
    genCode: 'REMAJA',
    category: 'BULANAN',
    month: 6,
    year: 2026,
  });
  assert.deepEqual(
    searchRemaja.map((m) => m.id),
    ['mat-jan-remaja']
  );

  const defaultFilter = createDefaultMaterialPickerFilter(2026);
  assert.equal(countActivePickerFilters(defaultFilter, 2026), 0);
  assert.equal(
    countActivePickerFilters(
      { genCode: 'CABERAWIT', category: 'BULANAN', month: 12, year: 2026 },
      2026
    ),
    3
  );
  assert.equal(
    formatPickerFilterSummary(
      { genCode: 'CABERAWIT', category: 'UMUM', month: 'ALL', year: 2026 },
      [{ code: 'CABERAWIT', name: 'Caberawit' }]
    ),
    'Caberawit • Umum (Belum Target Bulanan)'
  );
  assert.equal(formatMaterialScheduleBadge([], 2026), 'Umum');
  assert.equal(
    formatMaterialScheduleBadge([{ year: 2026, month: 12 }], 2026),
    'Target Des'
  );
});
