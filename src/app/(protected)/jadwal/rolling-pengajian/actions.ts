'use server';

import prisma from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import {
  RollingIntervalType,
  RollingTargetScope,
  TierLevel,
  UserRole,
} from '@prisma/client';
import {
  requireRollingActionContext,
  resolveTargetOrganizationId,
  buildOrgWhereFilter,
  isOrgAllowed,
  getInclusiveOrgFilter,
} from '../lib/rolling-auth';

export interface RollingPengajianInput {
  name: string;
  description?: string | null;
  targetScope: RollingTargetScope;
  organizationId?: string | null;
  classIds?: string[];
  generationIds?: string[];
  materialRollingId?: string | null;
  teacherRollingId: string;
  venuePlaceName: string;
  venueType?: string | null;
}

export interface UnifiedProgramInput {
  programId?: string | null;
  name: string;
  description?: string | null;
  organizationId?: string | null;
  targetScope: RollingTargetScope;
  classIds?: string[];
  generationIds?: string[];
  venuePlaceName: string;
  venueType?: string | null;
  teacherSourceMode: 'INLINE' | 'TEMPLATE';
  teacherRollingId?: string | null;
  inlineTeacherConfig?: {
    rollingType: RollingIntervalType;
    teachersPerSession: number;
    queues: {
      title?: string | null;
      items: {
        slotIndex: number;
        teacherId: string;
        substituteTeacherId?: string | null;
      }[];
    }[];
  };
  materialSourceMode: 'MONTHLY_CURRICULUM' | 'INLINE' | 'TEMPLATE';
  materialRollingId?: string | null;
  inlineMaterialConfig?: {
    rollingType: RollingIntervalType;
    itemsPerSession: number;
    queues: {
      title?: string | null;
      items: {
        slotIndex: number;
        materialId: string;
      }[];
    }[];
  };
}

export interface ServerUserContext {
  userId: string;
  organizationId?: string | null;
  roleCodes: UserRole[];
}

async function validateTargetScopeAndRelations(params: {
  targetScope: RollingTargetScope;
  targetOrgId: string;
  scopedOrgIds: string[] | null;
  classIds: string[];
  generationIds: string[];
}): Promise<
  | { error: string }
  | { finalClassIds: string[]; finalGenerationIds: string[] }
> {
  const { targetScope, targetOrgId, scopedOrgIds, classIds, generationIds } = params;
  const cleanClassIds = Array.from(new Set(classIds.filter(Boolean)));
  const cleanGenIds = Array.from(new Set(generationIds.filter(Boolean)));

  if (targetScope === RollingTargetScope.KELAS) {
    if (cleanClassIds.length === 0) {
      return { error: 'Pilih minimal satu kelas sasaran.' };
    }

    const [orgTree, classes] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: targetOrgId },
        select: {
          id: true,
          children: {
            select: {
              id: true,
              children: { select: { id: true } },
            },
          },
        },
      }),
      prisma.class.findMany({
        where: { id: { in: cleanClassIds } },
        select: { id: true, organizationId: true },
      }),
    ]);

    if (classes.length !== cleanClassIds.length) {
      return { error: 'Sebagian kelas sasaran tidak ditemukan.' };
    }

    const allowedTargetOrgSet = new Set<string>([targetOrgId]);
    if (orgTree) {
      for (const child of orgTree.children) {
        allowedTargetOrgSet.add(child.id);
        for (const grand of child.children) {
          allowedTargetOrgSet.add(grand.id);
        }
      }
    }

    const outOfScope = classes.some(
      (c) =>
        !allowedTargetOrgSet.has(c.organizationId) ||
        !isOrgAllowed(c.organizationId, scopedOrgIds)
    );
    if (outOfScope) {
      return { error: 'Terdapat kelas sasaran yang berada di luar cakupan wilayah terpilih.' };
    }

    return { finalClassIds: cleanClassIds, finalGenerationIds: [] };
  }

  if (targetScope === RollingTargetScope.GENERASI) {
    if (cleanGenIds.length === 0) {
      return { error: 'Pilih minimal satu jenjang santri sasaran.' };
    }

    const genCount = await prisma.generation.count({
      where: { id: { in: cleanGenIds } },
    });
    if (genCount !== cleanGenIds.length) {
      return { error: 'Sebagian jenjang usia yang dipilih tidak ditemukan.' };
    }

    return { finalClassIds: [], finalGenerationIds: cleanGenIds };
  }

  return { finalClassIds: [], finalGenerationIds: [] };
}

/**
 * Mengambil daftar data referensi lengkap untuk Hub 1-Pintu & Form Program Rolling
 * termasuk jumlah santri aktif tiap kelas, daftar pengajar, materi, serta pustaka template.
 */
export async function getRollingReferenceData(_userCtx?: ServerUserContext) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error, data: null };
  }

  const orgWhere = buildOrgWhereFilter(ctx.scopedOrgIds);
  const inclusiveOrgFilter = await getInclusiveOrgFilter(ctx);

  try {
    const [rawClasses, generations, materialRollings, teacherRollings, teachers, materials] =
      await Promise.all([
        prisma.class.findMany({
          where: orgWhere ? { organizationId: orgWhere } : {},
          select: {
            id: true,
            name: true,
            tierLevel: true,
            organizationId: true,
            generationId: true,
            academicYear: true,
            generation: { select: { id: true, name: true, code: true } },
            organization: { select: { id: true, name: true, type: true } },
          },
          orderBy: { name: 'asc' },
        }),
        prisma.generation.findMany({
          select: {
            id: true,
            name: true,
            code: true,
            color: true,
            minAge: true,
            maxAge: true,
          },
          orderBy: { minAge: 'asc' },
        }),
        prisma.materialRolling.findMany({
          where: {
            isActive: true,
            ...(inclusiveOrgFilter ? { organizationId: inclusiveOrgFilter } : {}),
          },
          include: {
            targetGeneration: { select: { id: true, name: true, code: true } },
            organization: { select: { id: true, name: true, type: true } },
            queues: {
              orderBy: { stepOrder: 'asc' },
              include: {
                items: {
                  orderBy: { slotIndex: 'asc' },
                  include: {
                    material: { select: { id: true, title: true, creatorTierLevel: true } },
                  },
                },
              },
            },
          },
          orderBy: { name: 'asc' },
        }),
        prisma.teacherRolling.findMany({
          where: {
            isActive: true,
            ...(inclusiveOrgFilter ? { organizationId: inclusiveOrgFilter } : {}),
          },
          include: {
            organization: { select: { id: true, name: true, type: true } },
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
                        organizationId: true,
                        organization: { select: { id: true, name: true, type: true } },
                      },
                    },
                    substituteTeacher: {
                      select: {
                        id: true,
                        fullName: true,
                        nickname: true,
                        avatarUrl: true,
                        organizationId: true,
                        organization: { select: { id: true, name: true, type: true } },
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { name: 'asc' },
        }),
        prisma.user.findMany({
          where: {
            status: 'ACTIVE',
            ...(inclusiveOrgFilter ? { organizationId: inclusiveOrgFilter } : {}),
            roles: {
              some: {
                role: {
                  in: [
                    'PENGAJAR',
                    'WALI_KELAS',
                    'PJ_KELOMPOK',
                    'PJ_DESA',
                    'PJ_DAERAH',
                    'ADMIN_MASTER',
                  ],
                },
              },
            },
          },
          select: {
            id: true,
            fullName: true,
            nickname: true,
            avatarUrl: true,
            organizationId: true,
            organization: { select: { id: true, name: true, type: true } },
            roles: { select: { role: true } },
          },
          orderBy: { fullName: 'asc' },
        }),
        prisma.material.findMany({
          where: {
            isActive: true,
            ...(inclusiveOrgFilter
              ? {
                  OR: [
                    { organizationId: null },
                    { organizationId: inclusiveOrgFilter },
                  ],
                }
              : {}),
          },
          select: {
            id: true,
            title: true,
            creatorTierLevel: true,
            targetGeneration: { select: { id: true, name: true, code: true } },
          },
          orderBy: [{ creatorTierLevel: 'asc' }, { title: 'asc' }],
        }),
      ]);

    // Hitung jumlah santri aktif tiap kelas dalam 1 query agregasi
    const studentCountMap = new Map<string, number>();
    if (rawClasses.length > 0) {
      const uniqueOrgIds = Array.from(new Set(rawClasses.map((c) => c.organizationId)));
      const uniqueGenIds = Array.from(new Set(rawClasses.map((c) => c.generationId)));
      const counts = await prisma.user.groupBy({
        by: ['organizationId', 'generationId'],
        where: {
          status: 'ACTIVE',
          organizationId: { in: uniqueOrgIds },
          generationId: { in: uniqueGenIds },
          roles: { some: { role: 'SANTRI' } },
        },
        _count: { _all: true },
      });

      for (const row of counts) {
        if (row.organizationId && row.generationId) {
          studentCountMap.set(`${row.organizationId}:${row.generationId}`, row._count._all);
        }
      }
    }

    const classes = rawClasses.map((c) => ({
      ...c,
      studentCount: studentCountMap.get(`${c.organizationId}:${c.generationId}`) ?? 0,
    }));

    return {
      data: {
        classes,
        generations,
        materialRollings,
        teacherRollings,
        teachers,
        materials,
      },
    };
  } catch (err: any) {
    console.error('Error fetching rolling reference data:', err);
    return { error: err.message || 'Gagal memuat data referensi.', data: null };
  }
}

/**
 * Mengambil daftar Program / Pengajian Rolling dalam lingkup organisasi pengelola
 * beserta ringkasan jadwal terakhir untuk mendukung status Auto-Resume di Hub 1-Pintu.
 */
export async function getRollingPengajianList(_userCtx?: ServerUserContext) {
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
    const list = await prisma.rollingPengajian.findMany({
      where: whereClause,
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            type: true,
          },
        },
        materialRolling: {
          include: {
            targetGeneration: { select: { id: true, name: true } },
            queues: {
              orderBy: { stepOrder: 'asc' },
              include: {
                items: {
                  orderBy: { slotIndex: 'asc' },
                  include: {
                    material: { select: { id: true, title: true, creatorTierLevel: true } },
                  },
                },
              },
            },
          },
        },
        teacherRolling: {
          include: {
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
                        organizationId: true,
                        organization: { select: { id: true, name: true, type: true } },
                      },
                    },
                    substituteTeacher: {
                      select: {
                        id: true,
                        fullName: true,
                        nickname: true,
                        avatarUrl: true,
                        organizationId: true,
                        organization: { select: { id: true, name: true, type: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        targetClasses: {
          include: {
            class: {
              select: {
                id: true,
                name: true,
                organizationId: true,
                generation: { select: { id: true, name: true } },
              },
            },
          },
        },
        targetGenerations: {
          include: {
            generation: {
              select: {
                id: true,
                name: true,
                code: true,
                color: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Ambil ringkasan sesi terakhir tiap program secara ringan dalam 1 query
    const programIds = list.map((item) => item.id);
    const latestScheduleMap = new Map<
      string,
      {
        startTime: Date;
        endTime: Date;
        rollingTeacherStepOrder: number | null;
        rollingMaterialStepOrder: number | null;
      }
    >();

    if (programIds.length > 0) {
      const latestRows = await prisma.schedule.findMany({
        where: { rollingPengajianId: { in: programIds } },
        select: {
          rollingPengajianId: true,
          startTime: true,
          endTime: true,
          rollingTeacherStepOrder: true,
          rollingMaterialStepOrder: true,
        },
        orderBy: { startTime: 'desc' },
      });

      for (const row of latestRows) {
        if (row.rollingPengajianId && !latestScheduleMap.has(row.rollingPengajianId)) {
          latestScheduleMap.set(row.rollingPengajianId, row);
        }
      }
    }

    const enrichedList = list.map((item) => {
      const latest = latestScheduleMap.get(item.id);
      const tchLen = item.teacherRolling?.queues?.length || 1;
      const matLen = item.materialRolling?.queues?.length || 0;
      const nextTeacherStepIndex = latest?.rollingTeacherStepOrder
        ? latest.rollingTeacherStepOrder % tchLen
        : 0;
      const nextMaterialStepIndex =
        matLen > 0 && latest?.rollingMaterialStepOrder
          ? latest.rollingMaterialStepOrder % matLen
          : 0;

      return {
        ...item,
        lastGeneratedSummary: latest
          ? {
              lastStartTime: latest.startTime.toISOString(),
              lastTeacherStepOrder: latest.rollingTeacherStepOrder ?? 1,
              lastMaterialStepOrder: latest.rollingMaterialStepOrder ?? 0,
              nextTeacherStepIndex,
              nextMaterialStepIndex,
            }
          : null,
      };
    });

    return { data: enrichedList };
  } catch (err: any) {
    console.error('Error fetching rolling pengajian list:', err);
    return { error: err.message || 'Gagal memuat daftar pengajian rolling.', data: [] };
  }
}

/**
 * Menyimpan Program Pengajian Rolling Terpadu (1-Pintu):
 * Dalam satu transaksi atomik menyusun/menautkan Rotasi Ustadz, Opsional Rotasi Materi
 * (default Kurikulum Bulanan), serta Sasaran Peserta Multi-Kelas / Multi-Jenjang.
 */
export async function saveUnifiedRollingProgram(input: UnifiedProgramInput) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const name = input.name?.trim();
  if (!name) {
    return { error: 'Nama program pengajian wajib diisi.' };
  }

  const venuePlaceName = input.venuePlaceName?.trim();
  if (!venuePlaceName) {
    return { error: 'Nama tempat/masjid pelaksanaan wajib diisi.' };
  }

  const isEdit = Boolean(input.programId);
  let existingProgram: {
    id: string;
    organizationId: string;
    teacherRollingId: string;
    materialRollingId: string | null;
  } | null = null;

  if (input.programId) {
    existingProgram = await prisma.rollingPengajian.findUnique({
      where: { id: input.programId },
      select: {
        id: true,
        organizationId: true,
        teacherRollingId: true,
        materialRollingId: true,
      },
    });
    if (!existingProgram) {
      return { error: 'Program pengajian rolling tidak ditemukan.' };
    }
    if (!isOrgAllowed(existingProgram.organizationId, ctx.scopedOrgIds)) {
      return { error: 'Anda tidak memiliki izin mengubah program dari unit wilayah lain.' };
    }
  }

  const targetOrg = await resolveTargetOrganizationId(
    input.organizationId || existingProgram?.organizationId,
    ctx
  );
  if ('error' in targetOrg) {
    return { error: targetOrg.error };
  }

  const scopeValidation = await validateTargetScopeAndRelations({
    targetScope: input.targetScope,
    targetOrgId: targetOrg.organizationId,
    scopedOrgIds: ctx.scopedOrgIds,
    classIds: input.classIds || [],
    generationIds: input.generationIds || [],
  });
  if ('error' in scopeValidation) {
    return { error: scopeValidation.error };
  }

  const inclusiveOrgFilter = await getInclusiveOrgFilter(ctx);

  // Validasi Pengajar
  if (input.teacherSourceMode === 'TEMPLATE') {
    if (!input.teacherRollingId) {
      return { error: 'Pilih salah satu template rotasi Ustadz.' };
    }
    const tpl = await prisma.teacherRolling.findFirst({
      where: {
        id: input.teacherRollingId,
        ...(inclusiveOrgFilter ? { organizationId: inclusiveOrgFilter } : {}),
      },
      select: { id: true },
    });
    if (!tpl) {
      return { error: 'Template rotasi Ustadz tidak ditemukan atau berada di luar wilayah Anda.' };
    }
  } else {
    const cfg = input.inlineTeacherConfig;
    if (!cfg || !cfg.queues || cfg.queues.length < 2) {
      return { error: 'Rotasi Ustadz minimal harus memiliki 2 antrean giliran.' };
    }
    if (cfg.teachersPerSession < 1 || cfg.teachersPerSession > 4) {
      return { error: 'Jumlah pengajar per sesi harus antara 1 sampai 4.' };
    }
    const userIds = new Set<string>();
    for (let i = 0; i < cfg.queues.length; i++) {
      const q = cfg.queues[i];
      if (!q.items || q.items.length === 0) {
        return { error: `Antrean Ustadz #${i + 1} belum memiliki pengajar.` };
      }
      const seenInStep = new Set<string>();
      for (let s = 0; s < q.items.length; s++) {
        const it = q.items[s];
        if (!it.teacherId) {
          return { error: `Antrean Ustadz #${i + 1} Slot ${s + 1} belum dipilih.` };
        }
        if (seenInStep.has(it.teacherId)) {
          return { error: `Antrean Ustadz #${i + 1} tidak boleh memilih Ustadz yang sama dua kali.` };
        }
        if (it.substituteTeacherId && it.substituteTeacherId === it.teacherId) {
          return { error: `Antrean #${i + 1}: Badal tidak boleh sama dengan pengajar utama.` };
        }
        seenInStep.add(it.teacherId);
        userIds.add(it.teacherId);
        if (it.substituteTeacherId) userIds.add(it.substituteTeacherId);
      }
    }
    const activeTeachers = await prisma.user.count({
      where: { id: { in: Array.from(userIds) }, status: 'ACTIVE' },
    });
    if (activeTeachers !== userIds.size) {
      return { error: 'Sebagian Ustadz/Badal yang dipilih sudah tidak aktif.' };
    }
  }

  // Validasi Materi (Opsional: Kurikulum Bulanan vs Inline vs Template)
  if (input.materialSourceMode === 'TEMPLATE') {
    if (!input.materialRollingId) {
      return { error: 'Pilih salah satu template silabus materi.' };
    }
    const matTpl = await prisma.materialRolling.findFirst({
      where: {
        id: input.materialRollingId,
        ...(inclusiveOrgFilter ? { organizationId: inclusiveOrgFilter } : {}),
      },
      select: { id: true },
    });
    if (!matTpl) {
      return { error: 'Template materi tidak ditemukan atau di luar wilayah Anda.' };
    }
  } else if (input.materialSourceMode === 'INLINE') {
    const cfg = input.inlineMaterialConfig;
    if (!cfg || !cfg.queues || cfg.queues.length < 2) {
      return { error: 'Silabus materi khusus minimal harus memiliki 2 antrean.' };
    }
    const matIds = new Set<string>();
    for (let i = 0; i < cfg.queues.length; i++) {
      const q = cfg.queues[i];
      if (!q.items || q.items.length === 0) {
        return { error: `Antrean materi #${i + 1} belum dipilih.` };
      }
      const seen = new Set<string>();
      for (const it of q.items) {
        if (!it.materialId) {
          return { error: `Slot materi pada Antrean #${i + 1} masih kosong.` };
        }
        if (seen.has(it.materialId)) {
          return { error: `Antrean materi #${i + 1} memilih materi yang sama lebih dari satu kali.` };
        }
        seen.add(it.materialId);
        matIds.add(it.materialId);
      }
    }
    const validMats = await prisma.material.count({
      where: { id: { in: Array.from(matIds) } },
    });
    if (validMats !== matIds.size) {
      return { error: 'Sebagian materi yang dipilih tidak ditemukan.' };
    }
  }

  try {
    const saved = await prisma.$transaction(
      async (tx) => {
        // 1. Selesaikan teacherRollingId
        let finalTeacherRollingId = input.teacherRollingId || '';
        if (input.teacherSourceMode === 'INLINE' && input.inlineTeacherConfig) {
          const cfg = input.inlineTeacherConfig;
          const canUpdateInPlace =
            Boolean(isEdit && existingProgram?.teacherRollingId) &&
            (await tx.rollingPengajian.count({
              where: {
                teacherRollingId: existingProgram!.teacherRollingId,
                id: { not: existingProgram!.id },
              },
            })) === 0;

          if (canUpdateInPlace && existingProgram) {
            finalTeacherRollingId = existingProgram.teacherRollingId;
            await tx.teacherRolling.update({
              where: { id: finalTeacherRollingId },
              data: {
                name: `Rotasi Ustadz — ${name}`,
                rollingType: cfg.rollingType,
                teachersPerSession: cfg.teachersPerSession,
                tierLevel: targetOrg.tierLevel,
                organizationId: targetOrg.organizationId,
              },
            });
            await tx.teacherRollingQueue.deleteMany({
              where: { rollingId: finalTeacherRollingId },
            });
          } else {
            const createdTr = await tx.teacherRolling.create({
              data: {
                name: `Rotasi Ustadz — ${name}`,
                rollingType: cfg.rollingType,
                teachersPerSession: cfg.teachersPerSession,
                tierLevel: targetOrg.tierLevel,
                organizationId: targetOrg.organizationId,
              },
            });
            finalTeacherRollingId = createdTr.id;
          }

          for (let qIdx = 0; qIdx < cfg.queues.length; qIdx++) {
            const q = cfg.queues[qIdx];
            const createdQueue = await tx.teacherRollingQueue.create({
              data: {
                rollingId: finalTeacherRollingId,
                stepOrder: qIdx + 1,
                title: q.title?.trim() || `Antrean #${qIdx + 1}`,
              },
            });
            const itemsData = q.items
              .filter((it) => Boolean(it.teacherId))
              .map((it, sIdx) => ({
                queueId: createdQueue.id,
                slotIndex: sIdx,
                teacherId: it.teacherId,
                substituteTeacherId: it.substituteTeacherId || null,
              }));
            if (itemsData.length > 0) {
              await tx.teacherRollingQueueItem.createMany({ data: itemsData });
            }
          }
        }

        // 2. Selesaikan materialRollingId (null bila Kurikulum Bulanan Otomatis)
        let finalMaterialRollingId: string | null = null;
        if (input.materialSourceMode === 'TEMPLATE') {
          finalMaterialRollingId = input.materialRollingId || null;
        } else if (input.materialSourceMode === 'INLINE' && input.inlineMaterialConfig) {
          const cfg = input.inlineMaterialConfig;
          const canUpdateInPlace =
            Boolean(isEdit && existingProgram?.materialRollingId) &&
            (await tx.rollingPengajian.count({
              where: {
                materialRollingId: existingProgram!.materialRollingId,
                id: { not: existingProgram!.id },
              },
            })) === 0;

          if (canUpdateInPlace && existingProgram?.materialRollingId) {
            finalMaterialRollingId = existingProgram.materialRollingId;
            await tx.materialRolling.update({
              where: { id: finalMaterialRollingId },
              data: {
                name: `Silabus — ${name}`,
                rollingType: cfg.rollingType,
                itemsPerSession: cfg.itemsPerSession,
                tierLevel: targetOrg.tierLevel,
                organizationId: targetOrg.organizationId,
              },
            });
            await tx.materialRollingQueue.deleteMany({
              where: { rollingId: finalMaterialRollingId },
            });
          } else {
            const createdMr = await tx.materialRolling.create({
              data: {
                name: `Silabus — ${name}`,
                rollingType: cfg.rollingType,
                itemsPerSession: cfg.itemsPerSession,
                tierLevel: targetOrg.tierLevel,
                organizationId: targetOrg.organizationId,
              },
            });
            finalMaterialRollingId = createdMr.id;
          }

          for (let qIdx = 0; qIdx < cfg.queues.length; qIdx++) {
            const q = cfg.queues[qIdx];
            const createdQueue = await tx.materialRollingQueue.create({
              data: {
                rollingId: finalMaterialRollingId,
                stepOrder: qIdx + 1,
                title: q.title?.trim() || `Antrean #${qIdx + 1}`,
              },
            });
            const itemsData = q.items
              .filter((it) => Boolean(it.materialId))
              .map((it, sIdx) => ({
                queueId: createdQueue.id,
                slotIndex: sIdx,
                materialId: it.materialId,
              }));
            if (itemsData.length > 0) {
              await tx.materialRollingQueueItem.createMany({ data: itemsData });
            }
          }
        }

        // 3. Simpan / Update master RollingPengajian
        let programRecord;
        if (isEdit && existingProgram) {
          programRecord = await tx.rollingPengajian.update({
            where: { id: existingProgram.id },
            data: {
              name,
              description: input.description?.trim() || null,
              targetScope: input.targetScope,
              tierLevel: targetOrg.tierLevel,
              organizationId: targetOrg.organizationId,
              materialRollingId: finalMaterialRollingId,
              teacherRollingId: finalTeacherRollingId,
              venuePlaceName,
              venueType: input.venueType || 'MASJID',
            },
          });

          await tx.rollingPengajianClass.deleteMany({
            where: { rollingPengajianId: programRecord.id },
          });
          await tx.rollingPengajianGeneration.deleteMany({
            where: { rollingPengajianId: programRecord.id },
          });
        } else {
          programRecord = await tx.rollingPengajian.create({
            data: {
              name,
              description: input.description?.trim() || null,
              targetScope: input.targetScope,
              tierLevel: targetOrg.tierLevel,
              organizationId: targetOrg.organizationId,
              materialRollingId: finalMaterialRollingId,
              teacherRollingId: finalTeacherRollingId,
              venuePlaceName,
              venueType: input.venueType || 'MASJID',
            },
          });
        }

        if (scopeValidation.finalClassIds.length > 0) {
          await tx.rollingPengajianClass.createMany({
            data: scopeValidation.finalClassIds.map((cId) => ({
              rollingPengajianId: programRecord.id,
              classId: cId,
            })),
            skipDuplicates: true,
          });
        }

        if (scopeValidation.finalGenerationIds.length > 0) {
          await tx.rollingPengajianGeneration.createMany({
            data: scopeValidation.finalGenerationIds.map((gId) => ({
              rollingPengajianId: programRecord.id,
              generationId: gId,
            })),
            skipDuplicates: true,
          });
        }

        return programRecord;
      },
      { maxWait: 20000, timeout: 45000 }
    );

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-pengajian');
    revalidatePath('/jadwal/rolling-pengajar');
    revalidatePath('/jadwal/rolling-materi');
    revalidatePath('/jadwal/rolling-jadwal');

    return { success: true, data: saved };
  } catch (err: any) {
    console.error('Error in saveUnifiedRollingProgram:', err);
    return { error: err.message || 'Gagal menyimpan program rolling.' };
  }
}

/**
 * Legacy-compatible wrapper untuk createRollingPengajian (dengan validasi scope + opsional materi).
 */
export async function createRollingPengajian(input: RollingPengajianInput) {
  return saveUnifiedRollingProgram({
    name: input.name,
    description: input.description,
    organizationId: input.organizationId,
    targetScope: input.targetScope,
    classIds: input.classIds,
    generationIds: input.generationIds,
    venuePlaceName: input.venuePlaceName,
    venueType: input.venueType,
    teacherSourceMode: 'TEMPLATE',
    teacherRollingId: input.teacherRollingId,
    materialSourceMode: input.materialRollingId ? 'TEMPLATE' : 'MONTHLY_CURRICULUM',
    materialRollingId: input.materialRollingId || null,
  });
}

/**
 * Legacy-compatible wrapper untuk updateRollingPengajian (dengan validasi scope + opsional materi).
 */
export async function updateRollingPengajian(id: string, input: RollingPengajianInput) {
  return saveUnifiedRollingProgram({
    programId: id,
    name: input.name,
    description: input.description,
    organizationId: input.organizationId,
    targetScope: input.targetScope,
    classIds: input.classIds,
    generationIds: input.generationIds,
    venuePlaceName: input.venuePlaceName,
    venueType: input.venueType,
    teacherSourceMode: 'TEMPLATE',
    teacherRollingId: input.teacherRollingId,
    materialSourceMode: input.materialRollingId ? 'TEMPLATE' : 'MONTHLY_CURRICULUM',
    materialRollingId: input.materialRollingId || null,
  });
}

/**
 * Menggandakan Program Pengajian Rolling dalam 1 klik untuk unit atau variasi jadwal baru.
 */
export async function duplicateRollingPengajian(id: string) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const source = await prisma.rollingPengajian.findUnique({
    where: { id },
    include: {
      targetClasses: { select: { classId: true } },
      targetGenerations: { select: { generationId: true } },
    },
  });

  if (!source) {
    return { error: 'Program pengajian tidak ditemukan.' };
  }
  if (!isOrgAllowed(source.organizationId, ctx.scopedOrgIds)) {
    return { error: 'Anda tidak memiliki izin menduplikat program dari unit wilayah lain.' };
  }

  try {
    const duplicated = await prisma.$transaction(async (tx) => {
      const created = await tx.rollingPengajian.create({
        data: {
          name: `${source.name} (Salinan)`,
          description: source.description,
          targetScope: source.targetScope,
          tierLevel: source.tierLevel,
          organizationId: source.organizationId,
          materialRollingId: source.materialRollingId,
          teacherRollingId: source.teacherRollingId,
          venuePlaceName: source.venuePlaceName,
          venueType: source.venueType,
        },
      });

      if (source.targetClasses.length > 0) {
        await tx.rollingPengajianClass.createMany({
          data: source.targetClasses.map((tc) => ({
            rollingPengajianId: created.id,
            classId: tc.classId,
          })),
        });
      }

      if (source.targetGenerations.length > 0) {
        await tx.rollingPengajianGeneration.createMany({
          data: source.targetGenerations.map((tg) => ({
            rollingPengajianId: created.id,
            generationId: tg.generationId,
          })),
        });
      }

      return created;
    });

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-pengajian');
    revalidatePath('/jadwal/rolling-jadwal');
    return { success: true, data: duplicated };
  } catch (err: any) {
    console.error('Error duplicating rolling pengajian:', err);
    return { error: err.message || 'Gagal menduplikat program pengajian rolling.' };
  }
}

/**
 * Menghapus Program Pengajian Rolling (divalidasi terhadap scope wilayah).
 */
export async function deleteRollingPengajian(id: string) {
  const ctx = await requireRollingActionContext();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const existing = await prisma.rollingPengajian.findUnique({
    where: { id },
    select: { id: true, organizationId: true },
  });
  if (!existing) {
    return { error: 'Program pengajian tidak ditemukan.' };
  }
  if (!isOrgAllowed(existing.organizationId, ctx.scopedOrgIds)) {
    return { error: 'Anda tidak memiliki izin menghapus program dari unit wilayah lain.' };
  }

  try {
    await prisma.rollingPengajian.delete({
      where: { id },
    });

    revalidatePath('/jadwal');
    revalidatePath('/jadwal/rolling-pengajian');
    revalidatePath('/jadwal/rolling-jadwal');
    return { success: true };
  } catch (err: any) {
    console.error('Error deleting rolling pengajian:', err);
    return { error: err.message || 'Gagal menghapus pengajian rolling.' };
  }
}
