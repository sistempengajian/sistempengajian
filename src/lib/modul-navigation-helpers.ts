export const VALID_PRESENSI_TABS = [
  'DYNAMIC_QR',
  'MANUAL_SHEET',
  'BATCH_SCAN',
  'EVALUATION',
] as const;

export type ModulPresensiTab = (typeof VALID_PRESENSI_TABS)[number];

/**
 * Membentuk URL Modul Ajar dari halaman Cockpit Presensi dengan mempertahankan
 * konteks tab aktif dan mode peran (`manage` bila berasal dari Kendali Wilayah).
 */
export function buildModulHrefFromPresensi(params: {
  scheduleId: string;
  activeTab?: string;
  viewerRoleTheme?: 'teal' | 'sky' | 'purple';
}): string {
  const { scheduleId, activeTab, viewerRoleTheme } = params;
  const query = new URLSearchParams({ from: 'presensi' });

  if (
    activeTab &&
    (VALID_PRESENSI_TABS as readonly string[]).includes(activeTab)
  ) {
    query.set('tab', activeTab);
  }

  if (viewerRoleTheme && viewerRoleTheme !== 'teal') {
    query.set('role', 'manage');
  }

  return `/jadwal/${scheduleId}/modul?${query.toString()}`;
}

/**
 * Menentukan tautan kembali dan tautan Jurnal untuk halaman full-screen Modul Ajar
 * sesuai titik masuk pengguna (dari `/presensi` atau dari `/jadwal/[id]`).
 */
export function resolveModulNavigationTargets(params: {
  scheduleId: string;
  from?: string;
  tab?: string;
  role?: string;
}): {
  backHref: string;
  backAriaLabel: string;
  backEmptyLabel: string;
  jurnalHref: string;
} {
  const { scheduleId, from, tab, role } = params;
  const validTab = (VALID_PRESENSI_TABS as readonly string[]).find(
    (candidate) => candidate === tab
  );
  const validRole = role === 'manage' ? 'manage' : null;
  const isFromPresensi = from === 'presensi';

  let backHref = `/jadwal/${scheduleId}`;
  let backAriaLabel = 'Kembali ke Rincian Jadwal';
  let backEmptyLabel = 'Kembali ke Detail Jadwal';

  if (isFromPresensi) {
    const backQuery = new URLSearchParams({ scheduleId });
    if (validRole) {
      backQuery.set('role', validRole);
    }
    if (validTab) {
      backQuery.set('tab', validTab);
    }
    backHref = `/presensi?${backQuery.toString()}`;
    backAriaLabel = 'Kembali ke Halaman Presensi';
    backEmptyLabel = 'Kembali ke Presensi';
  }

  const jurnalQuery = new URLSearchParams({ scheduleId });
  if (validRole) {
    jurnalQuery.set('role', validRole);
  }
  jurnalQuery.set('tab', 'EVALUATION');

  return {
    backHref,
    backAriaLabel,
    backEmptyLabel,
    jurnalHref: `/presensi?${jurnalQuery.toString()}`,
  };
}
