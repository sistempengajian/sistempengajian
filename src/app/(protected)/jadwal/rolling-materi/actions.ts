'use server';

import prisma from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { RollingIntervalType, TierLevel } from '@prisma/client';
import { resolveMaterialForSchedule } from '@/lib/curriculumVersionResolver';
import {
  requireRollingActionContext,
  resolveTargetOrganizationId,
  buildOrgWhereFilter,
  isOrgAllowed,
  getInclusiveOrgFilter,
} from '../lib/rolling-auth';

export interface QueueItemInput {
  slotIndex: number;
  materialId: string;
}

export interface QueueStepInput {
  stepOrder: number;
  title?: string | null;
  items: QueueItemInput[];
}

export interface MaterialRollingInput {
  name: string;
  rollingType: RollingIntervalType;
  itemsPerSession: number;
  organizationId?: string | null;
  targetGenerationId?: string | null;
  queues: QueueStepInput[];
}

export type { RollingManagerContext } from '../lib/rolling-auth';

export interface ServerUserContext {
  userId: string;
  organizationId?: string | null;
  roleCodes: import('@prisma/client').UserRole[];
}

async function validateMaterialQueues(queues: QueueStepInput[]): Promise<string | null> {
  if (!queues || queues.length < 2) {
    return 'Daftar antrean materi minimal harus memiliki 2 antrean.';
  }

  const allMaterialIds = new Set<string>();
  for (let i = 0; i < queues.length; i++) {
    const q = queues[i];
    if (!q.items || q.items.length === 0) {
      return `Antrean ke-${i + 1} belum memiliki materi yang dipilih.`;
    }

    const seenInQueue = new Set<string>();
    for (const it of q.items) {
      if (!it.materialId) {
        return `Antrean ke-${i + 1} masih memiliki slot materi yang kosong.`;
      }
      if (seenInQueue.has(it.materialId)) {
        return `Antrean ke-${i + 1} tidak boleh memilih materi yang sama lebih dari satu kali.`;
      }
      seenInQueue.add(it.materialId);
      allMaterialIds.add(it.materialId);
    }
  }

  const validCount = await prisma.material.count({
    where: { id: { in: Array.from(allMaterialIds) } },
  });
  if (validCount !== allMaterialIds.size) {
    return 'Sebagian materi yang dipilih tidak ditemukan di sistem.';
  }

  return null;
}

/**
 * Mengambil daftar Rolling Materi dalam lingkup organisasi pengelola.
 */
export async function getMaterialRollings(
  targetGenerationId?: string,
  _userCtx?: ServerUserContext
) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error, data: [] };
  }

  const orgWhere = buildOrgWhereFilter(ctx.scopedOrgIds);
  const whereClause: any = {};
  if (orgWhere) {
    whereClause.organizationId = orgWhere;
  }

  if (targetGenerationId && targetGenerationId !== 'ALL') {
    whereClause.targetGenerationId = targetGenerationId;
  }

  const rollings = await prisma.materialRolling.findMany({
    where: whereClause,
    include: {
      organization: {
        select: {
          id: true,
          name: true,
          type: true,
        },
      },
      targetGeneration: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
      queues: {
        orderBy: { stepOrder: 'asc' },
        include: {
          items: {
            orderBy: { slotIndex: 'asc' },
            include: {
              material: {
                select: {
                  id: true,
                  title: true,
                  creatorTierLevel: true,
                  organizationId: true,
                  targetGeneration: {
                    select: { id: true, name: true, code: true },
                  },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return { data: rollings };
}

/**
 * Mengambil daftar materi aktif yang tersedia dalam cakupan wilayah & kurikulum berjenjang.
 */
export async function getAvailableMaterialsForRolling(generationId?: string) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error, data: [] };
  }

  const inclusiveOrgFilter = await getInclusiveOrgFilter(ctx);
  const userOrg = ctx.userOrganizationId
    ? await prisma.organization.findUnique({
        where: { id: ctx.userOrganizationId },
        include: { parent: true },
      })
    : null;

  const userTierLevel = (userOrg?.type as TierLevel) || TierLevel.DAERAH;

  const whereClause: any = {
    isActive: true,
    ...(generationId && generationId !== 'ALL' ? { targetGenerationId: generationId } : {}),
    ...(inclusiveOrgFilter
      ? {
          OR: [
            { organizationId: null },
            { organizationId: inclusiveOrgFilter },
          ],
        }
      : {}),
  };

  const rawMaterials = await prisma.material.findMany({
    where: whereClause,
    include: {
      targetGeneration: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
      organization: {
        select: {
          id: true,
          name: true,
          type: true,
        },
      },
      checklistItems: true,
      customizations: inclusiveOrgFilter
        ? { where: { organizationId: inclusiveOrgFilter } }
        : true,
    },
    orderBy: [{ creatorTierLevel: 'asc' }, { title: 'asc' }],
  });

  const resolvedMaterials = rawMaterials.map((mat) => {
    const resolved = userOrg
      ? resolveMaterialForSchedule(mat as any, {
          scheduleTierLevel: userTierLevel,
          scheduleOrganizationId: userOrg.id,
          parentOrganizationId: userOrg.parentId,
          scheduleOrganizationName: userOrg.name,
          parentOrganizationName: userOrg.parent?.name,
        })
      : {
          title: mat.title,
          activeVersion: 'ASLI' as const,
          versionLabel: 'Versi Daerah / Asli',
          isCustomized: false,
        };

    return {
      id: mat.id,
      rawTitle: mat.title,
      resolvedTitle: resolved.title,
      creatorTierLevel: mat.creatorTierLevel,
      activeVersion: resolved.activeVersion,
      versionLabel: resolved.versionLabel,
      isCustomized: resolved.isCustomized,
      targetGenerationId: mat.targetGenerationId,
      targetGeneration: mat.targetGeneration,
      organization: mat.organization,
    };
  });

  return { data: resolvedMaterials };
}

/**
 * Membuat template Rolling Materi baru beserta antrean dan slot materinya.
 */
export async function createMaterialRolling(input: MaterialRollingInput) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const name = input.name?.trim();
  if (!name) {
    return { error: 'Nama rolling materi wajib diisi.' };
  }

  if (input.itemsPerSession < 1 || input.itemsPerSession > 5) {
    return { error: 'Jumlah materi per pengajian harus antara 1 sampai 5.' };
  }

  const queueErr = await validateMaterialQueues(input.queues);
  if (queueErr) {
    return { error: queueErr };
  }

  const targetOrg = await resolveTargetOrganizationId(input.organizationId, ctx);
  if ('error' in targetOrg) {
    return { error: targetOrg.error };
  }

  try {
    const createdRolling = await prisma.$transaction(
      async (tx) => {
        const rolling = await tx.materialRolling.create({
          data: {
            name,
            rollingType: input.rollingType || RollingIntervalType.PER_PENGAJIAN,
            itemsPerSession: input.itemsPerSession,
            tierLevel: targetOrg.tierLevel,
            organizationId: targetOrg.organizationId,
            targetGenerationId: input.targetGenerationId || null,
          },
        });

        for (let qIdx = 0; qIdx < input.queues.length; qIdx++) {
          const qInput = input.queues[qIdx];
          const queue = await tx.materialRollingQueue.create({
            data: {
              rollingId: rolling.id,
              stepOrder: qIdx + 1,
              title: qInput.title?.trim() || `Antrean #${qIdx + 1}`,
            },
          });

          const validItems = qInput.items
            .map((it, sIdx) => ({
              queueId: queue.id,
              slotIndex: sIdx,
              materialId: it.materialId,
            }))
            .filter((it) => Boolean(it.materialId));

          if (validItems.length > 0) {
            await tx.materialRollingQueueItem.createMany({
              data: validItems,
            });
          }
        }

        return rolling;
      },
      { maxWait: 15000, timeout: 30000 }
    );

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-materi');
    revalidatePath('/jadwal/rolling-pengajian');
    return { success: true, data: createdRolling };
  } catch (err: any) {
    console.error('Error creating material rolling:', err);
    return { error: err.message || 'Gagal menyimpan rolling materi.' };
  }
}

/**
 * Mengedit data Rolling Materi (divalidasi terhadap scope organisasi pengguna).
 */
export async function updateMaterialRolling(id: string, input: MaterialRollingInput) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const existing = await prisma.materialRolling.findUnique({
    where: { id },
    select: { id: true, organizationId: true },
  });
  if (!existing) {
    return { error: 'Template rolling materi tidak ditemukan.' };
  }
  if (!isOrgAllowed(existing.organizationId, ctx.scopedOrgIds)) {
    return { error: 'Anda tidak memiliki izin mengubah template rolling materi dari unit lain.' };
  }

  const name = input.name?.trim();
  if (!name) {
    return { error: 'Nama rolling materi wajib diisi.' };
  }

  if (input.itemsPerSession < 1 || input.itemsPerSession > 5) {
    return { error: 'Jumlah materi per pengajian harus antara 1 sampai 5.' };
  }

  const queueErr = await validateMaterialQueues(input.queues);
  if (queueErr) {
    return { error: queueErr };
  }

  let orgUpdate: { organizationId?: string; tierLevel?: TierLevel } = {};
  if (input.organizationId) {
    const targetOrg = await resolveTargetOrganizationId(input.organizationId, ctx);
    if ('error' in targetOrg) {
      return { error: targetOrg.error };
    }
    orgUpdate = {
      organizationId: targetOrg.organizationId,
      tierLevel: targetOrg.tierLevel,
    };
  }

  try {
    await prisma.$transaction(
      async (tx) => {
        await tx.materialRolling.update({
          where: { id },
          data: {
            name,
            rollingType: input.rollingType,
            itemsPerSession: input.itemsPerSession,
            targetGenerationId: input.targetGenerationId || null,
            ...orgUpdate,
          },
        });

        await tx.materialRollingQueue.deleteMany({
          where: { rollingId: id },
        });

        for (let qIdx = 0; qIdx < input.queues.length; qIdx++) {
          const qInput = input.queues[qIdx];
          const queue = await tx.materialRollingQueue.create({
            data: {
              rollingId: id,
              stepOrder: qIdx + 1,
              title: qInput.title?.trim() || `Antrean #${qIdx + 1}`,
            },
          });

          const validItems = qInput.items
            .map((it, sIdx) => ({
              queueId: queue.id,
              slotIndex: sIdx,
              materialId: it.materialId,
            }))
            .filter((it) => Boolean(it.materialId));

          if (validItems.length > 0) {
            await tx.materialRollingQueueItem.createMany({
              data: validItems,
            });
          }
        }
      },
      { maxWait: 15000, timeout: 30000 }
    );

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-materi');
    revalidatePath('/jadwal/rolling-pengajian');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating material rolling:', err);
    return { error: err.message || 'Gagal memperbarui rolling materi.' };
  }
}

/**
 * Menggandakan template Rolling Materi dalam scope pengguna.
 */
export async function duplicateMaterialRolling(id: string) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const source = await prisma.materialRolling.findUnique({
    where: { id },
    include: {
      queues: {
        orderBy: { stepOrder: 'asc' },
        include: { items: { orderBy: { slotIndex: 'asc' } } },
      },
    },
  });

  if (!source) {
    return { error: 'Template rolling materi tidak ditemukan.' };
  }
  if (!isOrgAllowed(source.organizationId, ctx.scopedOrgIds)) {
    return { error: 'Anda tidak memiliki izin menduplikat template dari unit wilayah ini.' };
  }

  try {
    const duplicated = await prisma.$transaction(async (tx) => {
      const created = await tx.materialRolling.create({
        data: {
          name: `${source.name} (Salinan)`,
          rollingType: source.rollingType,
          itemsPerSession: source.itemsPerSession,
          tierLevel: source.tierLevel,
          organizationId: source.organizationId,
          targetGenerationId: source.targetGenerationId,
        },
      });

      for (const q of source.queues) {
        const createdQueue = await tx.materialRollingQueue.create({
          data: {
            rollingId: created.id,
            stepOrder: q.stepOrder,
            title: q.title,
          },
        });
        if (q.items.length > 0) {
          await tx.materialRollingQueueItem.createMany({
            data: q.items.map((it) => ({
              queueId: createdQueue.id,
              slotIndex: it.slotIndex,
              materialId: it.materialId,
            })),
          });
        }
      }

      return created;
    });

    revalidatePath('/jadwal/rolling-materi');
    revalidatePath('/jadwal/rolling-pengajian');
    return { success: true, data: duplicated };
  } catch (err: any) {
    console.error('Error duplicating material rolling:', err);
    return { error: err.message || 'Gagal menduplikat template materi.' };
  }
}

/**
 * Menghapus data Rolling Materi (memblokir bila masih terpasang di Program Pengajian aktif).
 */
export async function deleteMaterialRolling(id: string) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const existing = await prisma.materialRolling.findUnique({
    where: { id },
    select: { id: true, organizationId: true },
  });
  if (!existing) {
    return { error: 'Template rolling materi tidak ditemukan.' };
  }
  if (!isOrgAllowed(existing.organizationId, ctx.scopedOrgIds)) {
    return { error: 'Anda tidak memiliki izin menghapus template rolling materi dari unit lain.' };
  }

  const linkedPrograms = await prisma.rollingPengajian.findMany({
    where: { materialRollingId: id },
    select: { id: true, name: true },
  });
  if (linkedPrograms.length > 0) {
    const names = linkedPrograms.slice(0, 3).map((p) => `"${p.name}"`).join(', ');
    return {
      error: `Template ini masih dipakai oleh program pengajian ${names}. Lepaskan atau ganti template pada program tersebut terlebih dahulu.`,
    };
  }

  try {
    await prisma.materialRolling.delete({
      where: { id },
    });

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-materi');
    revalidatePath('/jadwal/rolling-pengajian');
    return { success: true };
  } catch (err: any) {
    console.error('Error deleting material rolling:', err);
    return { error: err.message || 'Gagal menghapus rolling materi.' };
  }
}
