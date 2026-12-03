import {
  ScheduleIssueCategory,
  ScheduleIssueReportStatus,
  ScheduleIssueSuggestedAction,
} from '@prisma/client';

/**
 * Batas waktu pelaporan kendala setelah sesi berakhir: 24 jam.
 */
export const ISSUE_REPORT_GRACE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const SCHEDULE_ISSUE_CATEGORY_OPTIONS: ReadonlyArray<{
  value: ScheduleIssueCategory;
  label: string;
  hint: string;
}> = [
  {
    value: ScheduleIssueCategory.VENUE_FACILITY,
    label: 'Tempat / Sarana',
    hint: 'Masjid terkunci, mati lampu, suara bermasalah, atau lokasi terpakai acara lain',
  },
  {
    value: ScheduleIssueCategory.SCHEDULE_CONFLICT,
    label: 'Waktu / Jadwal Bentrok',
    hint: 'Jam bentrok dengan kegiatan warga atau perlu dimundurkan/dimajukan',
  },
  {
    value: ScheduleIssueCategory.TEACHER_UNAVAILABLE,
    label: 'Pengajar Berhalangan',
    hint: 'Ustadz berhalangan hadir mendadak atau terlambat berat',
  },
  {
    value: ScheduleIssueCategory.WEATHER_EMERGENCY,
    label: 'Cuaca / Kondisi Darurat',
    hint: 'Hujan deras, banjir, atau kondisi darurat keselamatan',
  },
  {
    value: ScheduleIssueCategory.OTHER,
    label: 'Lainnya',
    hint: 'Kendala operasional lain terkait pelaksanaan sesi',
  },
];

export const SCHEDULE_ISSUE_SUGGESTED_ACTION_OPTIONS: ReadonlyArray<{
  value: ScheduleIssueSuggestedAction;
  label: string;
  description: string;
}> = [
  {
    value: ScheduleIssueSuggestedAction.CHANGE_VENUE,
    label: 'Ganti Tempat',
    description: 'Pindahkan lokasi pengajian ke tempat alternatif',
  },
  {
    value: ScheduleIssueSuggestedAction.RESCHEDULE_TIME,
    label: 'Ganti Waktu Sesi',
    description: 'Ubah tanggal atau jam pelaksanaan sesi ini',
  },
  {
    value: ScheduleIssueSuggestedAction.CANCEL_SESSION,
    label: 'Liburkan Sesi',
    description: 'Batalkan / liburkan sesi pengajian pada jadwal ini',
  },
  {
    value: ScheduleIssueSuggestedAction.ASSIGN_BADAL,
    label: 'Tugaskan Pengajar Pengganti (Badal)',
    description: 'Carikan atau delegasikan guru pengganti agar sesi tetap berjalan',
  },
  {
    value: ScheduleIssueSuggestedAction.NOTE_ONLY,
    label: 'Catatan / Penanganan Lapangan Saja',
    description: 'Sesi tetap berjalan, cukup menjadi catatan evaluasi PJ',
  },
];

const CATEGORY_LABEL_MAP: Record<ScheduleIssueCategory, string> = {
  VENUE_FACILITY: 'Tempat / Sarana',
  SCHEDULE_CONFLICT: 'Waktu / Jadwal Bentrok',
  TEACHER_UNAVAILABLE: 'Pengajar Berhalangan',
  WEATHER_EMERGENCY: 'Cuaca / Kondisi Darurat',
  OTHER: 'Lainnya',
};

const ACTION_LABEL_MAP: Record<ScheduleIssueSuggestedAction, string> = {
  CHANGE_VENUE: 'Ganti Tempat',
  RESCHEDULE_TIME: 'Ganti Waktu Sesi',
  CANCEL_SESSION: 'Liburkan Sesi',
  ASSIGN_BADAL: 'Tugaskan Badal',
  NOTE_ONLY: 'Catatan / Tanpa Ubah Jadwal',
};

const STATUS_BADGE_MAP: Record<
  ScheduleIssueReportStatus,
  { label: string; badgeClass: string }
> = {
  PENDING: {
    label: 'Menunggu PJ',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
  },
  ACKNOWLEDGED: {
    label: 'Ditinjau PJ',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
  },
  RESOLVED: {
    label: 'Selesai Ditangani',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  },
  REJECTED: {
    label: 'Ditolak / Tidak Diubah',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80',
  },
};

export function getIssueCategoryLabel(category: ScheduleIssueCategory): string {
  return CATEGORY_LABEL_MAP[category] || 'Lainnya';
}

export function getIssueSuggestedActionLabel(
  action: ScheduleIssueSuggestedAction
): string {
  return ACTION_LABEL_MAP[action] || 'Catatan Saja';
}

export function getIssueStatusMeta(status: ScheduleIssueReportStatus) {
  return STATUS_BADGE_MAP[status] || STATUS_BADGE_MAP.PENDING;
}

/**
 * Mengecek apakah jadwal masih memenuhi syarat pelaporan kendala:
 * 1. Jadwal sudah disetujui (`APPROVED` atau `null`)
 * 2. Waktu saat ini tidak melewati `endTime + 24 jam`
 */
export function isScheduleWithinIssueReportWindow(
  endTime: string | Date,
  approvalStatus?: string | null,
  nowMs = Date.now()
): boolean {
  const isApproved = !approvalStatus || approvalStatus === 'APPROVED';
  if (!isApproved) return false;

  const endMs = new Date(endTime).getTime();
  if (!Number.isFinite(endMs)) return false;

  return nowMs <= endMs + ISSUE_REPORT_GRACE_WINDOW_MS;
}

export interface IssueWaClaimStore {
  claimOneTime(scheduleId: string): Promise<boolean>;
}

/**
 * Mengklaim hak kirim WA notifikasi kendala maksimal 1 kali per `scheduleId`.
 * Membungkus logika atomik agar aman dari laporan konkuren oleh beberapa peserta.
 */
export async function claimOncePerScheduleIssueWa(
  scheduleId: string,
  store: IssueWaClaimStore
): Promise<boolean> {
  if (!scheduleId || !scheduleId.trim()) return false;
  return store.claimOneTime(scheduleId);
}
