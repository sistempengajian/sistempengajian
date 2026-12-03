import { revalidatePath, revalidateTag } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache';
import { formatWibDateInput } from '@/lib/schedule-wib';

/**
 * Revalidasi Data Cache halaman `/jadwal` dan Dashboard untuk mutasi jadwal (tambah, edit, hapus, badal, rolling).
 * Opsional menyertakan daftar tanggal sesi agar tag bulan terkait ikut ter-invalidate.
 */
export function revalidateJadwalScheduleCaches(options?: {
  scheduleId?: string | null;
  dates?: Array<Date | string | null | undefined>;
  includeFormData?: boolean;
}) {
  revalidateTag(CACHE_TAGS.UPCOMING_SCHEDULE);
  revalidateTag(CACHE_TAGS.JADWAL_PAGE);

  if (options?.dates) {
    const months = Array.from(
      new Set(
        options.dates
          .filter((d): d is Date | string => Boolean(d))
          .map((d) => formatWibDateInput(d).slice(0, 7))
          .filter(Boolean)
      )
    );
    for (const ym of months) {
      revalidateTag(CACHE_TAGS.jadwalMonth(ym));
    }
  }

  if (options?.includeFormData) {
    revalidateTag(CACHE_TAGS.JADWAL_FORM_DATA);
  }

  revalidatePath('/jadwal');
  if (options?.scheduleId) {
    revalidatePath(`/jadwal/${options.scheduleId}`);
  }
  revalidatePath('/dashboard');
}

/**
 * Revalidasi cache status kehadiran / pengajuan izin santri pada kartu sesi `/jadwal`.
 */
export function revalidateJadwalAttendanceCaches(
  studentIds: Array<string | null | undefined>,
  scheduleId?: string | null
) {
  const uniqueIds = Array.from(
    new Set(
      studentIds.filter((id): id is string => Boolean(id && id.trim()))
    )
  );
  for (const id of uniqueIds) {
    revalidateTag(CACHE_TAGS.jadwalAttendanceUser(id));
  }
  revalidateTag(CACHE_TAGS.JADWAL_PAGE);
  revalidatePath('/jadwal');
  if (scheduleId) {
    revalidatePath(`/jadwal/${scheduleId}`);
  }
}

/**
 * Revalidasi cache data referensi form jadwal (daftar guru, kelas, materi, generasi).
 */
export function revalidateJadwalFormDataCache() {
  revalidateTag(CACHE_TAGS.JADWAL_FORM_DATA);
}
