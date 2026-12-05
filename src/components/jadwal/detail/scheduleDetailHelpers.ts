export interface SchedulePrimaryCtaParams {
  isStudentMode: boolean;
  isParentMode: boolean;
  hasActiveSession: boolean;
  isScheduleCompleted: boolean;
}

/**
 * Menentukan label tombol utama Presensi pada kartu header Detail Jadwal.
 * Untuk peran kolektif (Pengajar / Wali Kelas / PJ), label dibuat ringkas agar
 * tiga tombol aksi header tetap muat dan seimbang di layar mobile.
 */
export function resolveSchedulePrimaryCtaLabel({
  isStudentMode,
  isParentMode,
  hasActiveSession,
  isScheduleCompleted,
}: SchedulePrimaryCtaParams): string {
  if (isStudentMode) {
    return isScheduleCompleted ? 'Lihat Riwayat Presensi' : 'Scan Presensi QR';
  }
  if (isParentMode) {
    return isScheduleCompleted ? 'Lihat Presensi Ananda' : 'Riwayat Presensi Anak';
  }
  if (hasActiveSession) {
    return 'Presensi Aktif';
  }
  return isScheduleCompleted ? 'Lihat Presensi' : 'Buka Presensi';
}

export interface SessionNotesSummaryInput {
  notes?: string | null;
  teacherBroadcastNote?: string | null;
  teachingSummaryNotes?: string | null;
  isPersonal: boolean;
  isPreviewMode: boolean;
}

export interface SessionNotesSummaryResult {
  scheduleNotes: string | null;
  teacherBroadcastNote: string | null;
  teachingSummaryNotes: string | null;
  hasAnyNote: boolean;
}

function normalizeOptionalNote(value?: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Menggabungkan catatan jadwal (`schedule.notes`), pesan persiapan pengajar
 * (`teacherBroadcastNote`), dan catatan estafet internal pengajar
 * (`teachingSummaryNotes`, khusus peran kolektif non-tinjau) secara aman.
 */
export function resolveSessionNotesSummary({
  notes,
  teacherBroadcastNote,
  teachingSummaryNotes,
  isPersonal,
  isPreviewMode,
}: SessionNotesSummaryInput): SessionNotesSummaryResult {
  const normalizedScheduleNotes = normalizeOptionalNote(notes);
  const normalizedBroadcastNote = normalizeOptionalNote(teacherBroadcastNote);
  const normalizedTeachingSummary =
    !isPersonal && !isPreviewMode
      ? normalizeOptionalNote(teachingSummaryNotes)
      : null;

  return {
    scheduleNotes: normalizedScheduleNotes,
    teacherBroadcastNote: normalizedBroadcastNote,
    teachingSummaryNotes: normalizedTeachingSummary,
    hasAnyNote: Boolean(
      normalizedScheduleNotes ||
        normalizedBroadcastNote ||
        normalizedTeachingSummary
    ),
  };
}
