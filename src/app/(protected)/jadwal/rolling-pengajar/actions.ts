'use server';

import prisma from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { RollingIntervalType, TierLevel, UserRole } from '@prisma/client';
import {
  requireRollingActionContext,
  resolveTargetOrganizationId,
  buildOrgWhereFilter,
  isOrgAllowed,
  getInclusiveOrgFilter,
} from '../lib/rolling-auth';

export interface TeacherQueueItemInput {
  slotIndex: number;
  teacherId: string;
  substituteTeacherId?: string | null;
}

export interface TeacherQueueStepInput {
  stepOrder: number;
  title?: string | null;
  items: TeacherQueueItemInput[];
}

export interface TeacherRollingInput {
  name: string;
  description?: string | null;
  rollingType: RollingIntervalType;
  teachersPerSession: number;
  organizationId?: string | null;
  queues: TeacherQueueStepInput[];
}

export interface ServerUserContext {
  userId: string;
  organizationId?: string | null;
  roleCodes: UserRole[];
}

async function validateTeacherQueues(queues: TeacherQueueStepInput[]): Promise<string | null> {
  if (!queues || queues.length < 2) {
    return 'Daftar antrean pengajar minimal harus memiliki 2 antrean.';
  }

  const allUserIds = new Set<string>();
  for (let i = 0; i < queues.length; i++) {
    const q = queues[i];
    if (!q.items || q.items.length === 0) {
      return `Antrean ke-${i + 1} belum memiliki pengajar yang dipilih.`;
    }

    const seenTeachersInStep = new Set<string>();
    for (let s = 0; s < q.items.length; s++) {
      const slot = q.items[s];
      if (!slot.teacherId) {
        return `Antrean ke-${i + 1} pada Slot ${s + 1} belum memilih pengajar.`;
      }
      if (seenTeachersInStep.has(slot.teacherId)) {
        return `Antrean ke-${i + 1} memilih Ustadz yang sama pada lebih dari satu slot.`;
      }
      if (slot.substituteTeacherId && slot.substituteTeacherId === slot.teacherId) {
        return `Antrean ke-${i + 1} (Slot ${s + 1}): Ustadz Badal tidak boleh sama dengan pengajar utama.`;
      }
      seenTeachersInStep.add(slot.teacherId);
      allUserIds.add(slot.teacherId);
      if (slot.substituteTeacherId) {
        allUserIds.add(slot.substituteTeacherId);
      }
    }
  }

  const activeUsersCount = await prisma.user.count({
    where: {
      id: { in: Array.from(allUserIds) },
      status: 'ACTIVE',
    },
  });
  if (activeUsersCount !== allUserIds.size) {
    return 'Sebagian Ustadz/Badal yang dipilih sudah tidak aktif atau tidak ditemukan.';
  }

  return null;
}

/**
 * Mengambil daftar Rolling Pengajar dalam lingkup organisasi pengelola.
 */
export async function getTeacherRollings(_userCtx?: ServerUserContext) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error, data: [] };
  }

  const orgWhere = buildOrgWhereFilter(ctx.scopedOrgIds);
  const whereClause: any = {};
  if (orgWhere) {
    whereClause.organizationId = orgWhere;
  }

  try {
    const rollings = await prisma.teacherRolling.findMany({
      where: whereClause,
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            type: true,
          },
        },
        queues: {
          orderBy: { stepOrder: 'asc' },
          include: {
            items: {
              orderBy: { slotIndex: 'asc' },
              include: {
                teacher: {
                  select: {
                    id: true,
                    fullName: true,
                    nickname: true,
                    avatarUrl: true,
                    gender: true,
                    phoneNumber: true,
                    organization: {
                      select: { id: true, name: true, type: true },
                    },
                    roles: {
                      select: { role: true },
                    },
                  },
                },
                substituteTeacher: {
                  select: {
                    id: true,
                    fullName: true,
                    nickname: true,
                    avatarUrl: true,
                    gender: true,
                    phoneNumber: true,
                    organization: {
                      select: { id: true, name: true, type: true },
                    },
                    roles: {
                      select: { role: true },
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
  } catch (err: any) {
    console.error('Error fetching teacher rollings:', err);
    return { error: err.message || 'Gagal memuat rolling pengajar.', data: [] };
  }
}

/**
 * Mengambil daftar pengajar/ustadz aktif dalam cakupan wilayah inklusif pengelola.
 */
export async function getAvailableTeachersForRolling(tierFilter?: string, roleFilter?: string) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error, data: [] };
  }

  const inclusiveOrgFilter = await getInclusiveOrgFilter(ctx);

  const allowedTeacherRoles: UserRole[] = [
    'PENGAJAR',
    'WALI_KELAS',
    'PJ_KELOMPOK',
    'PJ_DESA',
    'PJ_DAERAH',
    'ADMIN_MASTER',
  ];
  const targetRoles =
    roleFilter && allowedTeacherRoles.includes(roleFilter as UserRole)
      ? [roleFilter as UserRole]
      : allowedTeacherRoles;

  const andConditions: any[] = [
    { status: 'ACTIVE' },
    {
      roles: {
        some: {
          role: { in: targetRoles },
        },
      },
    },
  ];

  if (inclusiveOrgFilter) {
    andConditions.push({ organizationId: inclusiveOrgFilter });
  }

  if (tierFilter && tierFilter !== 'ALL') {
    andConditions.push({
      organization: {
        type: tierFilter as TierLevel,
      },
    });
  }

  try {
    const rawTeachers = await prisma.user.findMany({
      where: { AND: andConditions },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        phoneNumber: true,
        gender: true,
        avatarUrl: true,
        organizationId: true,
        organization: {
          select: {
            id: true,
            name: true,
            type: true,
          },
        },
        roles: {
          select: {
            role: true,
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    return { data: rawTeachers };
  } catch (err: any) {
    console.error('Error fetching available teachers:', err);
    return { error: err.message || 'Gagal memuat daftar pengajar.', data: [] };
  }
}

/**
 * Membuat data Rolling Pengajar baru beserta antrean dan slot pengajarnya.
 */
export async function createTeacherRolling(input: TeacherRollingInput) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const name = input.name?.trim();
  if (!name) {
    return { error: 'Nama rolling pengajar wajib diisi.' };
  }

  if (input.teachersPerSession < 1 || input.teachersPerSession > 4) {
    return { error: 'Jumlah pengajar per sesi harus antara 1 sampai 4.' };
  }

  const queueErr = await validateTeacherQueues(input.queues);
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
        const rolling = await tx.teacherRolling.create({
          data: {
            name,
            description: input.description?.trim() || null,
            rollingType: input.rollingType || RollingIntervalType.PER_PENGAJIAN,
            teachersPerSession: input.teachersPerSession,
            tierLevel: targetOrg.tierLevel,
            organizationId: targetOrg.organizationId,
          },
        });

        for (let qIdx = 0; qIdx < input.queues.length; qIdx++) {
          const qInput = input.queues[qIdx];
          const queue = await tx.teacherRollingQueue.create({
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
              teacherId: it.teacherId,
              substituteTeacherId: it.substituteTeacherId || null,
            }))
            .filter((it) => Boolean(it.teacherId));

          if (validItems.length > 0) {
            await tx.teacherRollingQueueItem.createMany({
              data: validItems,
            });
          }
        }

        return rolling;
      },
      { maxWait: 15000, timeout: 30000 }
    );

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-pengajar');
    revalidatePath('/jadwal/rolling-pengajian');
    return { success: true, data: createdRolling };
  } catch (err: any) {
    console.error('Error creating teacher rolling:', err);
    return { error: err.message || 'Gagal menyimpan rolling pengajar.' };
  }
}

/**
 * Mengedit data Rolling Pengajar beserta antrean (tervalidasi scope organisasi).
 */
export async function updateTeacherRolling(id: string, input: TeacherRollingInput) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const existing = await prisma.teacherRolling.findUnique({
    where: { id },
    select: { id: true, organizationId: true },
  });
  if (!existing) {
    return { error: 'Template rolling pengajar tidak ditemukan.' };
  }
  if (!isOrgAllowed(existing.organizationId, ctx.scopedOrgIds)) {
    return { error: 'Anda tidak memiliki izin mengubah template rolling pengajar unit wilayah lain.' };
  }

  const name = input.name?.trim();
  if (!name) {
    return { error: 'Nama rolling pengajar wajib diisi.' };
  }

  if (input.teachersPerSession < 1 || input.teachersPerSession > 4) {
    return { error: 'Jumlah pengajar per sesi harus antara 1 sampai 4.' };
  }

  const queueErr = await validateTeacherQueues(input.queues);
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
        await tx.teacherRolling.update({
          where: { id },
          data: {
            name,
            description: input.description?.trim() || null,
            rollingType: input.rollingType,
            teachersPerSession: input.teachersPerSession,
            ...orgUpdate,
          },
        });

        await tx.teacherRollingQueue.deleteMany({
          where: { rollingId: id },
        });

        for (let qIdx = 0; qIdx < input.queues.length; qIdx++) {
          const qInput = input.queues[qIdx];
          const queue = await tx.teacherRollingQueue.create({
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
              teacherId: it.teacherId,
              substituteTeacherId: it.substituteTeacherId || null,
            }))
            .filter((it) => Boolean(it.teacherId));

          if (validItems.length > 0) {
            await tx.teacherRollingQueueItem.createMany({
              data: validItems,
            });
          }
        }
      },
      { maxWait: 15000, timeout: 30000 }
    );

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-pengajar');
    revalidatePath('/jadwal/rolling-pengajian');
    return { success: true };
  } catch (err: any) {
    console.error('Error updating teacher rolling:', err);
    return { error: err.message || 'Gagal memperbarui rolling pengajar.' };
  }
}

/**
 * Menggandakan template Rolling Pengajar dalam cakupan wilayah pengguna.
 */
export async function duplicateTeacherRolling(id: string) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const source = await prisma.teacherRolling.findUnique({
    where: { id },
    include: {
      queues: {
        orderBy: { stepOrder: 'asc' },
        include: { items: { orderBy: { slotIndex: 'asc' } } },
      },
    },
  });

  if (!source) {
    return { error: 'Template rolling pengajar tidak ditemukan.' };
  }
  if (!isOrgAllowed(source.organizationId, ctx.scopedOrgIds)) {
    return { error: 'Anda tidak memiliki izin menduplikat template dari unit wilayah ini.' };
  }

  try {
    const duplicated = await prisma.$transaction(async (tx) => {
      const created = await tx.teacherRolling.create({
        data: {
          name: `${source.name} (Salinan)`,
          description: source.description,
          rollingType: source.rollingType,
          teachersPerSession: source.teachersPerSession,
          tierLevel: source.tierLevel,
          organizationId: source.organizationId,
        },
      });

      for (const q of source.queues) {
        const createdQueue = await tx.teacherRollingQueue.create({
          data: {
            rollingId: created.id,
            stepOrder: q.stepOrder,
            title: q.title,
          },
        });
        if (q.items.length > 0) {
          await tx.teacherRollingQueueItem.createMany({
            data: q.items.map((it) => ({
              queueId: createdQueue.id,
              slotIndex: it.slotIndex,
              teacherId: it.teacherId,
              substituteTeacherId: it.substituteTeacherId,
            })),
          });
        }
      }

      return created;
    });

    revalidatePath('/jadwal/rolling-pengajar');
    revalidatePath('/jadwal/rolling-pengajian');
    return { success: true, data: duplicated };
  } catch (err: any) {
    console.error('Error duplicating teacher rolling:', err);
    return { error: err.message || 'Gagal menduplikat template pengajar.' };
  }
}

/**
 * Menghapus data Rolling Pengajar (dicegah dengan pesan jelas bila masih terpasang di program).
 */
export async function deleteTeacherRolling(id: string) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const existing = await prisma.teacherRolling.findUnique({
    where: { id },
    select: { id: true, organizationId: true },
  });
  if (!existing) {
    return { error: 'Template rolling pengajar tidak ditemukan.' };
  }
  if (!isOrgAllowed(existing.organizationId, ctx.scopedOrgIds)) {
    return { error: 'Anda tidak memiliki izin menghapus template rolling pengajar dari unit lain.' };
  }

  const linkedPrograms = await prisma.rollingPengajian.findMany({
    where: { teacherRollingId: id },
    select: { id: true, name: true },
  });
  if (linkedPrograms.length > 0) {
    const names = linkedPrograms.slice(0, 3).map((p) => `"${p.name}"`).join(', ');
    return {
      error: `Template ini masih dipakai oleh program pengajian ${names}. Ganti template pengajar pada program tersebut sebelum menghapus.`,
    };
  }

  try {
    await prisma.teacherRolling.delete({
      where: { id },
    });

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-pengajar');
    revalidatePath('/jadwal/rolling-pengajian');
    return { success: true };
  } catch (err: any) {
    console.error('Error deleting teacher rolling:', err);
    return { error: err.message || 'Gagal menghapus rolling pengajar.' };
  }
}
