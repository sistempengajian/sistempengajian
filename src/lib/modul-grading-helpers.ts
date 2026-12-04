export type ModuleProgressStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

export interface ResolvedChecklistPayload {
  progressStatus: ModuleProgressStatus;
  isCompleted: boolean;
  score: number | null;
  teacherFeedback: string | null;
}

export function isChecklistTierRestrictedForActor(params: {
  completionTierLevel: string;
  canCompleteDaerah: boolean;
  canCompleteDesa: boolean;
}): boolean {
  const { completionTierLevel, canCompleteDaerah, canCompleteDesa } = params;
  if (completionTierLevel === 'DAERAH_ONLY' && !canCompleteDaerah) {
    return true;
  }
  if (completionTierLevel === 'DESA_AND_ABOVE' && !canCompleteDesa) {
    return true;
  }
  return false;
}

/**
 * Memvalidasi dan menormalkan payload status target capaian sesuai aturan
 * Jurnal Nilai (catatan wajib untuk Dalam Proses, hak pengesahan tier, dan kunci item tier atas).
 */
export function resolveChecklistProgressPayload(params: {
  status: ModuleProgressStatus;
  score?: number | null;
  teacherFeedback?: string | null;
  itemTitle: string;
  completionTierLevel: string;
  canCompleteDaerah: boolean;
  canCompleteDesa: boolean;
  wasAlreadyCompleted?: boolean;
}): ResolvedChecklistPayload {
  const {
    status,
    score,
    teacherFeedback,
    itemTitle,
    completionTierLevel,
    canCompleteDaerah,
    canCompleteDesa,
    wasAlreadyCompleted = false,
  } = params;

  const isTierRestricted = isChecklistTierRestrictedForActor({
    completionTierLevel,
    canCompleteDaerah,
    canCompleteDesa,
  });

  if (wasAlreadyCompleted && isTierRestricted) {
    throw new Error(
      `Capaian "${itemTitle}" sudah disahkan oleh tingkatan berwenang dan tidak dapat diubah statusnya oleh peran Anda.`
    );
  }

  const trimmedFeedback = teacherFeedback?.trim() || '';

  if (status === 'COMPLETED') {
    if (completionTierLevel === 'DAERAH_ONLY' && !canCompleteDaerah) {
      throw new Error(
        `Anda tidak memiliki hak mengesahkan capaian tingkat Daerah ("${itemTitle}").`
      );
    }
    if (completionTierLevel === 'DESA_AND_ABOVE' && !canCompleteDesa) {
      throw new Error(
        `Anda tidak memiliki hak mengesahkan capaian tingkat Desa ("${itemTitle}").`
      );
    }

    const normalizedScore =
      typeof score === 'number' && Number.isFinite(score)
        ? Math.round(Math.max(0, Math.min(100, score)))
        : 85;

    return {
      progressStatus: 'COMPLETED',
      isCompleted: true,
      score: normalizedScore,
      teacherFeedback: trimmedFeedback || null,
    };
  }

  if (status === 'IN_PROGRESS') {
    if (!trimmedFeedback) {
      throw new Error(
        `Catatan kemajuan wajib diisi untuk target capaian berstatus Dalam Proses ("${itemTitle}").`
      );
    }
    return {
      progressStatus: 'IN_PROGRESS',
      isCompleted: false,
      score: null,
      teacherFeedback: trimmedFeedback,
    };
  }

  return {
    progressStatus: 'NOT_STARTED',
    isCompleted: false,
    score: null,
    teacherFeedback: null,
  };
}

/**
 * Menghitung selisih poin gamifikasi bersih agar koreksi skor `COMPLETED -> COMPLETED`
 * tidak menggandakan poin dan penurunan status mengurangi poin dengan aman.
 */
export function computeNetPointsDelta(params: {
  wasCompleted: boolean;
  nextCompleted: boolean;
  pointsWeight: number;
}): number {
  const { wasCompleted, nextCompleted, pointsWeight } = params;
  const weight = Number.isFinite(pointsWeight) && pointsWeight > 0 ? pointsWeight : 0;

  if (!wasCompleted && nextCompleted) {
    return weight;
  }
  if (wasCompleted && !nextCompleted) {
    return -weight;
  }
  return 0;
}

/**
 * Memeriksa kecocokan jenjang santri dengan materi sasaran pada mode Nilai Banyak.
 */
export function applyBulkGenerationFilter(params: {
  applyToAllGenerations: boolean;
  materialGenerationId: string | null;
  studentGenerationId: string | null;
}): boolean {
  const { applyToAllGenerations, materialGenerationId, studentGenerationId } = params;
  if (applyToAllGenerations || !materialGenerationId) {
    return true;
  }
  return studentGenerationId === materialGenerationId;
}

/**
 * Memformat kombinasi tag cepat & catatan pengajar sesuai standar penyimpanan `StudentEvaluation`.
 */
export function normalizeTeacherPrivateNoteForModule(params: {
  tags: string[];
  note: string;
}): string | null {
  const cleanTags = params.tags.map((t) => t.trim()).filter(Boolean);
  const cleanNote = params.note.trim();

  if (cleanTags.length === 0) {
    return cleanNote || null;
  }

  const tagPrefix = `[Tags: ${cleanTags.join(', ')}]`;
  return cleanNote ? `${tagPrefix} ${cleanNote}` : tagPrefix;
}
