import prisma from '@/lib/prisma';
import { UNSELECTED_MATERIAL_LABEL } from './utils';

export { UNSELECTED_MATERIAL_LABEL };

export interface PlannedChecklistItemMeta {
  id: string;
  itemTitle: string;
  orderIndex: number;
  materialId: string;
  materialTitle: string;
  materialTargetGenerationId: string | null;
}

export interface ScheduleMaterialResolutionSource {
  id: string;
  title: string;
  plannedChecklistItemIds?: string[] | null;
  scheduleMaterials?: Array<{
    slotIndex?: number;
    material: {
      id: string;
      title: string;
      targetGenerationId?: string | null;
    };
  }>;
}

/**
 * Mengambil peta metadata seluruh butir capaian (`MaterialChecklistItem`) dari `plannedChecklistItemIds`
 * dalam 1 kueri batch (Zero N+1) untuk dipakai Cron, Broadcast Manual, dan Multi-Sesi.
 */
export async function loadPlannedChecklistItemsById(
  checklistItemIds: string[]
): Promise<Map<string, PlannedChecklistItemMeta>> {
  const uniqueIds = Array.from(new Set(checklistItemIds.filter(Boolean)));
  const map = new Map<string, PlannedChecklistItemMeta>();

  if (uniqueIds.length === 0) {
    return map;
  }

  const items = await prisma.materialChecklistItem.findMany({
    where: { id: { in: uniqueIds } },
    select: {
      id: true,
      itemTitle: true,
      orderIndex: true,
      materialId: true,
      material: {
        select: {
          id: true,
          title: true,
          targetGenerationId: true,
        },
      },
    },
  });

  for (const item of items) {
    if (!item.material) continue;
    map.set(item.id, {
      id: item.id,
      itemTitle: item.itemTitle,
      orderIndex: item.orderIndex,
      materialId: item.materialId,
      materialTitle: item.material.title,
      materialTargetGenerationId: item.material.targetGenerationId || null,
    });
  }

  return map;
}

/**
 * Menyelaraskan urutan butir capaian berdasarkan urutan materi (jika tersedia) & `orderIndex` butir capaian.
 */
function sortPlannedChecklistItems(
  items: Array<{ meta: PlannedChecklistItemMeta; selectionIndex: number }>,
  materialOrderById?: Map<string, number>
): PlannedChecklistItemMeta[] {
  return [...items]
    .sort((a, b) => {
      const matOrderA = materialOrderById?.get(a.meta.materialId) ?? Number.MAX_SAFE_INTEGER;
      const matOrderB = materialOrderById?.get(b.meta.materialId) ?? Number.MAX_SAFE_INTEGER;
      if (matOrderA !== matOrderB) return matOrderA - matOrderB;
      if (a.meta.materialId === b.meta.materialId && a.meta.orderIndex !== b.meta.orderIndex) {
        return a.meta.orderIndex - b.meta.orderIndex;
      }
      return a.selectionIndex - b.selectionIndex;
    })
    .map((entry) => entry.meta);
}

function collectUniquePlannedTitles(
  matched: Array<{ meta: PlannedChecklistItemMeta; selectionIndex: number }>,
  materialOrderById?: Map<string, number>
): string[] {
  const ordered = sortPlannedChecklistItems(matched, materialOrderById);
  const uniqueTitles: string[] = [];
  const seenTitles = new Set<string>();
  for (const item of ordered) {
    const cleanTitle = item.itemTitle.trim();
    if (cleanTitle && !seenTitles.has(cleanTitle)) {
      seenTitles.add(cleanTitle);
      uniqueTitles.push(cleanTitle);
    }
  }
  return uniqueTitles;
}

/**
 * Mengembalikan daftar judul butir capaian terpilih (`itemTitle`) untuk PENGAJAR pada sebuah jadwal.
 * Jika guru belum memilih capaian apa pun di portal persiapan ajar, mengembalikan ['Pengajar belum memilih materi'].
 */
export function getTeacherMaterialDisplayList(
  schedule: ScheduleMaterialResolutionSource,
  plannedItemsById?: Map<string, PlannedChecklistItemMeta>,
  materialOrderById?: Map<string, number>
): string[] {
  const effectiveMaterialOrder = materialOrderById ?? new Map<string, number>();
  if (!materialOrderById && schedule.scheduleMaterials) {
    schedule.scheduleMaterials.forEach((sm, idx) => {
      if (sm.material?.id && !effectiveMaterialOrder.has(sm.material.id)) {
        effectiveMaterialOrder.set(sm.material.id, sm.slotIndex ?? idx);
      }
    });
  }

  const plannedIds = schedule.plannedChecklistItemIds || [];
  if (plannedIds.length > 0 && plannedItemsById && plannedItemsById.size > 0) {
    const resolved: Array<{ meta: PlannedChecklistItemMeta; selectionIndex: number }> = [];
    const seenIds = new Set<string>();

    plannedIds.forEach((id, idx) => {
      if (seenIds.has(id)) return;
      const meta = plannedItemsById.get(id);
      if (meta) {
        seenIds.add(id);
        resolved.push({ meta, selectionIndex: idx });
      }
    });

    if (resolved.length > 0) {
      const uniqueTitles = collectUniquePlannedTitles(resolved, effectiveMaterialOrder);
      if (uniqueTitles.length > 0) {
        return uniqueTitles;
      }
    }
  }

  return [UNSELECTED_MATERIAL_LABEL];
}

/**
 * Menentukan apakah pengajar sudah memilih minimal 1 capaian yang valid pada sesi jadwal.
 */
export function hasScheduleSelectedMaterials(
  schedule: { plannedChecklistItemIds?: string[] | null },
  plannedItemsById?: Map<string, PlannedChecklistItemMeta>
): boolean {
  const plannedIds = (schedule.plannedChecklistItemIds || []).filter(Boolean);
  if (plannedIds.length === 0) return false;
  if (!plannedItemsById) return true;
  return plannedIds.some((id) => plannedItemsById.has(id));
}

/**
 * Memfilter judul butir capaian terpilih yang relevan dengan jenjang SANTRI tertentu.
 * Mengembalikan `[]` jika pengajar belum memilih capaian atau tidak ada yang cocok dengan jenjang santri tsb.
 */
export function getStudentPlannedChecklistTitles(params: {
  schedule: ScheduleMaterialResolutionSource;
  plannedItemsById?: Map<string, PlannedChecklistItemMeta>;
  studentGenerationId?: string | null;
  monthlyTargets?: Array<{
    generationId: string;
    orderIndex?: number;
    material: { id: string; title: string };
  }>;
}): string[] {
  const { schedule, plannedItemsById, studentGenerationId, monthlyTargets = [] } = params;
  const plannedIds = schedule.plannedChecklistItemIds || [];
  if (plannedIds.length === 0 || !plannedItemsById || plannedItemsById.size === 0) {
    return [];
  }

  const scheduleGeneralMaterialIds = new Set<string>();
  const materialOrderById = new Map<string, number>();

  monthlyTargets.forEach((mt, idx) => {
    if (!studentGenerationId || mt.generationId === studentGenerationId) {
      if (!materialOrderById.has(mt.material.id)) {
        materialOrderById.set(mt.material.id, mt.orderIndex ?? idx);
      }
    }
  });

  (schedule.scheduleMaterials || []).forEach((sm, idx) => {
    const mat = sm.material;
    if (!mat) return;
    if (!materialOrderById.has(mat.id)) {
      materialOrderById.set(mat.id, 1000 + (sm.slotIndex ?? idx));
    }
    if (!studentGenerationId || !mat.targetGenerationId || mat.targetGenerationId === studentGenerationId) {
      scheduleGeneralMaterialIds.add(mat.id);
    }
  });

  const monthlyMatIdsForGen = new Set(
    monthlyTargets
      .filter((mt) => !studentGenerationId || mt.generationId === studentGenerationId)
      .map((mt) => mt.material.id)
  );

  const matched: Array<{ meta: PlannedChecklistItemMeta; selectionIndex: number }> = [];
  const seenIds = new Set<string>();

  plannedIds.forEach((id, idx) => {
    if (seenIds.has(id)) return;
    const meta = plannedItemsById.get(id);
    if (!meta) return;
    seenIds.add(id);

    const matchesStudentGen =
      !studentGenerationId ||
      monthlyMatIdsForGen.has(meta.materialId) ||
      meta.materialTargetGenerationId === null ||
      meta.materialTargetGenerationId === studentGenerationId ||
      scheduleGeneralMaterialIds.has(meta.materialId);

    if (matchesStudentGen) {
      matched.push({ meta, selectionIndex: idx });
    }
  });

  if (matched.length === 0) {
    return [];
  }

  return collectUniquePlannedTitles(matched, materialOrderById);
}

/**
 * Mengembalikan daftar judul capaian terpilih untuk GRUP WhatsApp (bisa mencakup 1 atau beberapa jenjang).
 * Jika pengajar belum memilih capaian untuk jenjang grup terkait, mengembalikan ['Pengajar belum memilih materi'].
 */
export function resolveGroupSessionMaterialDisplayList(params: {
  schedule: ScheduleMaterialResolutionSource;
  plannedItemsById?: Map<string, PlannedChecklistItemMeta>;
  generationIds?: string[];
  monthlyTargets?: Array<{
    generationId: string;
    orderIndex?: number;
    material: { id: string; title: string };
  }>;
}): string[] {
  const { schedule, plannedItemsById, generationIds = [], monthlyTargets = [] } = params;
  const plannedIds = schedule.plannedChecklistItemIds || [];
  if (plannedIds.length === 0 || !plannedItemsById || plannedItemsById.size === 0) {
    return [UNSELECTED_MATERIAL_LABEL];
  }

  const genSet = new Set(generationIds.filter(Boolean));
  if (genSet.size === 0) {
    return getTeacherMaterialDisplayList(schedule, plannedItemsById);
  }

  const materialOrderById = new Map<string, number>();
  const scheduleGeneralMaterialIds = new Set<string>();
  const monthlyMatIdsForGroup = new Set<string>();

  monthlyTargets.forEach((mt, idx) => {
    if (genSet.has(mt.generationId)) {
      monthlyMatIdsForGroup.add(mt.material.id);
      if (!materialOrderById.has(mt.material.id)) {
        materialOrderById.set(mt.material.id, mt.orderIndex ?? idx);
      }
    }
  });

  (schedule.scheduleMaterials || []).forEach((sm, idx) => {
    const mat = sm.material;
    if (!mat) return;
    if (!materialOrderById.has(mat.id)) {
      materialOrderById.set(mat.id, 1000 + (sm.slotIndex ?? idx));
    }
    if (!mat.targetGenerationId || genSet.has(mat.targetGenerationId)) {
      scheduleGeneralMaterialIds.add(mat.id);
    }
  });

  const matched: Array<{ meta: PlannedChecklistItemMeta; selectionIndex: number }> = [];
  const seenIds = new Set<string>();

  plannedIds.forEach((id, idx) => {
    if (seenIds.has(id)) return;
    const meta = plannedItemsById.get(id);
    if (!meta) return;
    seenIds.add(id);

    const matchesGroupGen =
      monthlyMatIdsForGroup.has(meta.materialId) ||
      meta.materialTargetGenerationId === null ||
      genSet.has(meta.materialTargetGenerationId) ||
      scheduleGeneralMaterialIds.has(meta.materialId);

    if (matchesGroupGen) {
      matched.push({ meta, selectionIndex: idx });
    }
  });

  if (matched.length === 0) {
    return [UNSELECTED_MATERIAL_LABEL];
  }

  const uniqueTitles = collectUniquePlannedTitles(matched, materialOrderById);
  return uniqueTitles.length > 0 ? uniqueTitles : [UNSELECTED_MATERIAL_LABEL];
}
