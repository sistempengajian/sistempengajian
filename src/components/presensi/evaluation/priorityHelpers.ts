import {
  ChecklistItemData,
  MaterialFilterScope,
  MaterialWithChecklists,
  StudentItem,
} from './types';
import { getDisplayName } from '@/lib/student-name';

export interface CrossGenLockInfo {
  isLocked: boolean;
  reason: 'NONE' | 'SINGLE_MISMATCH' | 'BULK_NO_MATCH' | 'BULK_MIXED_GENERATIONS';
  materialGenId: string | null;
  materialGenName: string;
  currentStudentName?: string;
  currentStudentGenName?: string;
  matchingBulkCount: number;
  totalBulkCount: number;
  presentMatchingStudentIds: string[];
}

export interface DisplayedChecklistResult {
  items: ChecklistItemData[];
  totalCount: number;
  hiddenNonPriorityCount: number;
}

/**
 * Mengecek apakah sebuah materi memiliki minimal satu butir capaian prioritas sesi ini.
 */
export function hasMaterialPlannedItems(
  mat: Pick<MaterialWithChecklists, 'checklistItems'>,
  plannedChecklistItemIds: string[]
): boolean {
  if (!plannedChecklistItemIds || plannedChecklistItemIds.length === 0) return false;
  const plannedSet = new Set(plannedChecklistItemIds);
  return mat.checklistItems.some((item) => plannedSet.has(item.id));
}

/**
 * Mengembalikan himpunan ID jenjang dari materi prioritas sesi,
 * serta flag apakah terdapat materi prioritas bersifat umum (lintas semua jenjang).
 */
export function extractPriorityGenerationScope(
  materials: MaterialWithChecklists[],
  plannedChecklistItemIds: string[]
): {
  hasPriorityPlan: boolean;
  hasGeneralPriority: boolean;
  priorityGenerationIds: Set<string>;
} {
  const plannedSet = new Set(plannedChecklistItemIds || []);
  const priorityMaterials =
    plannedSet.size > 0
      ? materials.filter((m) => m.checklistItems.some((item) => plannedSet.has(item.id)))
      : [];

  const hasPriorityPlan = priorityMaterials.length > 0;
  const hasGeneralPriority = priorityMaterials.some((m) => !m.targetGenerationId);
  const priorityGenerationIds = new Set<string>();
  priorityMaterials.forEach((m) => {
    if (m.targetGenerationId) {
      priorityGenerationIds.add(m.targetGenerationId);
    }
  });

  return { hasPriorityPlan, hasGeneralPriority, priorityGenerationIds };
}

/**
 * Memilih santri mandiri default pertama yang hadir sesuai jenjang materi prioritas.
 * Jika ada materi prioritas umum atau tidak ada santri hadir pada jenjang prioritas, fallback ke santri hadir pertama.
 */
export function resolveDefaultStudentForPriority(params: {
  students: StudentItem[];
  materials: MaterialWithChecklists[];
  plannedChecklistItemIds: string[];
}): string {
  const { students, materials, plannedChecklistItemIds } = params;
  if (!students || students.length === 0) return '';

  const { hasPriorityPlan, hasGeneralPriority, priorityGenerationIds } =
    extractPriorityGenerationScope(materials, plannedChecklistItemIds);

  if (!hasPriorityPlan || hasGeneralPriority || priorityGenerationIds.size === 0) {
    return students[0].id;
  }

  const matchedStudent = students.find(
    (s) => Boolean(s.generationId && priorityGenerationIds.has(s.generationId))
  );
  return matchedStudent?.id || students[0].id;
}

/**
 * Menentukan apakah sebuah kartu materi harus diblokir & di-blur karena ketidakcocokan jenjang
 * pada cakupan `PRIORITY` (baik pada mode Per Santri maupun mode Massal).
 *
 * Aturan Mode Massal:
 * - Jika `!applyToAllGenerations` dan materi memiliki `targetGenerationId`,
 *   kartu HANYA terbuka bila ada minimal 1 santri terpilih dan SELURUH santri terpilih
 *   berasal dari `mat.targetGenerationId` (tidak kosong dan tidak bercampur jenjang lain).
 */
export function getMaterialCrossGenLockInfo(params: {
  mat: MaterialWithChecklists;
  scope: MaterialFilterScope;
  isBulkMode: boolean;
  currentStudent?: StudentItem;
  students: StudentItem[];
  bulkSelectedStudentIds: string[];
  applyToAllGenerations: boolean;
}): CrossGenLockInfo {
  const {
    mat,
    scope,
    isBulkMode,
    currentStudent,
    students,
    bulkSelectedStudentIds,
    applyToAllGenerations,
  } = params;

  const materialGenId = mat.targetGenerationId || null;
  const materialGenName = mat.targetGeneration?.name || 'Jenjang Khusus';
  const presentMatchingStudentIds = materialGenId
    ? students.filter((s) => s.generationId === materialGenId).map((s) => s.id)
    : students.map((s) => s.id);

  if (scope !== 'PRIORITY' || !materialGenId || applyToAllGenerations) {
    return {
      isLocked: false,
      reason: 'NONE',
      materialGenId,
      materialGenName,
      currentStudentName: currentStudent ? getDisplayName(currentStudent) : undefined,
      currentStudentGenName: currentStudent?.generationName,
      matchingBulkCount: presentMatchingStudentIds.length,
      totalBulkCount: bulkSelectedStudentIds.length,
      presentMatchingStudentIds,
    };
  }

  if (!isBulkMode) {
    const isMatched = Boolean(
      currentStudent?.generationId && currentStudent.generationId === materialGenId
    );
    return {
      isLocked: !isMatched,
      reason: isMatched ? 'NONE' : 'SINGLE_MISMATCH',
      materialGenId,
      materialGenName,
      currentStudentName: currentStudent ? getDisplayName(currentStudent) : undefined,
      currentStudentGenName: currentStudent?.generationName || 'Umum',
      matchingBulkCount: isMatched ? 1 : 0,
      totalBulkCount: currentStudent ? 1 : 0,
      presentMatchingStudentIds,
    };
  }

  const bulkSet = new Set(bulkSelectedStudentIds);
  const selectedBulkStudents = students.filter((s) => bulkSet.has(s.id));
  const matchingBulkCount = selectedBulkStudents.filter(
    (s) => s.generationId === materialGenId
  ).length;
  const totalBulkCount = selectedBulkStudents.length;

  const isStrictlyMatchingAllSelected =
    totalBulkCount > 0 && matchingBulkCount === totalBulkCount;

  if (isStrictlyMatchingAllSelected) {
    return {
      isLocked: false,
      reason: 'NONE',
      materialGenId,
      materialGenName,
      matchingBulkCount,
      totalBulkCount,
      presentMatchingStudentIds,
    };
  }

  return {
    isLocked: true,
    reason: matchingBulkCount === 0 ? 'BULK_NO_MATCH' : 'BULK_MIXED_GENERATIONS',
    materialGenId,
    materialGenName,
    matchingBulkCount,
    totalBulkCount,
    presentMatchingStudentIds,
  };
}

/**
 * Mengembalikan daftar butir capaian yang ditampilkan dalam kartu materi.
 * Pada mode `PRIORITY` (Opsi A), hanya menampilkan butir bertanda prioritas kecuali
 * pengajar membuka seluruh butir di bab tersebut lewat `showAllItems`.
 */
export function getDisplayedChecklistItemsForMaterial(params: {
  mat: MaterialWithChecklists;
  scope: MaterialFilterScope;
  plannedChecklistItemIds: string[];
  showAllItems?: boolean;
}): DisplayedChecklistResult {
  const { mat, scope, plannedChecklistItemIds, showAllItems = false } = params;
  const plannedSet = new Set(plannedChecklistItemIds || []);

  const sorted = [...mat.checklistItems].sort((a, b) => {
    const aPlanned = plannedSet.has(a.id) ? 1 : 0;
    const bPlanned = plannedSet.has(b.id) ? 1 : 0;
    return aPlanned !== bPlanned ? bPlanned - aPlanned : a.orderIndex - b.orderIndex;
  });

  if (scope === 'PRIORITY' && !showAllItems && plannedSet.size > 0) {
    const priorityItems = sorted.filter((item) => plannedSet.has(item.id));
    if (priorityItems.length > 0) {
      return {
        items: priorityItems,
        totalCount: sorted.length,
        hiddenNonPriorityCount: sorted.length - priorityItems.length,
      };
    }
  }

  return {
    items: sorted,
    totalCount: sorted.length,
    hiddenNonPriorityCount: 0,
  };
}
