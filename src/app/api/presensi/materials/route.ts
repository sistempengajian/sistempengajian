import { NextRequest, NextResponse } from 'next/server';
import { getEffectiveAuthUser } from '@/lib/auth';
import { getScopedOrganizationIds } from '@/lib/scoped-access';
import { parseCalendarDateInTz, WIB_TIMEZONE } from '@/lib/schedule-wib';
import prisma from '@/lib/prisma';
import { TierLevel, Prisma, UserRole, AttendanceStatus } from '@prisma/client';
import { resolveMaterialsForSchedule } from '@/lib/curriculumVersionResolver';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const scheduleId = searchParams.get('scheduleId');
    const scope = (searchParams.get('scope') || searchParams.get('mode') || 'SCHEDULED').toUpperCase();
    const generationId = searchParams.get('generationId') || undefined;
    const generationIdsParam = searchParams.get('generationIds') || undefined;
    const monthsParam = searchParams.get('months') || undefined;
    const search = searchParams.get('search') || undefined;
    const studentId = searchParams.get('studentId') || undefined;
    const studentIdsParam = searchParams.get('studentIds') || undefined;
    const includePresentProgress = searchParams.get('includePresentProgress') === 'true';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.max(1, Math.min(100, parseInt(searchParams.get('limit') || '50', 10)));

    if (!scheduleId) {
      return NextResponse.json(
        { success: false, message: 'Schedule ID diperlukan' },
        { status: 400 }
      );
    }

    const { authUser, dbUser } = await getEffectiveAuthUser();

    if (!authUser || !dbUser) {
      return NextResponse.json(
        { success: false, message: 'Tidak terautentikasi' },
        { status: 401 }
      );
    }

    // 1. Ambil konteks jadwal untuk menentukan tier, organisasi, kelas, waktu sesi, dan materi terjadwal
    const schedule = await prisma.schedule.findUnique({
      where: { id: scheduleId },
      select: {
        id: true,
        startTime: true,
        tierLevel: true,
        organizationId: true,
        classId: true,
        plannedChecklistItemIds: true,
        organization: {
          select: {
            id: true,
            name: true,
            parentId: true,
            parent: { select: { id: true, name: true } },
          },
        },
        class: {
          select: {
            id: true,
            generationId: true,
            organizationId: true,
            homeroomTeacherId: true,
          },
        },
        targetClasses: {
          select: {
            class: {
              select: {
                id: true,
                generationId: true,
                organizationId: true,
                homeroomTeacherId: true,
              },
            },
          },
        },
        teachers: {
          select: { teacherId: true },
        },
        targetGenerations: {
          select: { generationId: true },
        },
        scheduleMaterials: {
          select: {
            materialId: true,
            slotIndex: true,
            material: {
              select: {
                id: true,
                targetGenerationId: true,
                isActive: true,
              },
            },
          },
          orderBy: { slotIndex: 'asc' },
        },
        attendanceSessions: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        },
      },
    });

    if (!schedule) {
      return NextResponse.json(
        { success: false, message: 'Jadwal tidak ditemukan' },
        { status: 404 }
      );
    }

    const roleCodes = dbUser.roles.map((r) => r.role as UserRole);
    const isPjOrAdmin = roleCodes.some((rc) =>
      ['PJ_KELOMPOK', 'PJ_DESA', 'PJ_DAERAH', 'ADMIN_MASTER'].includes(rc)
    );
    let isAuthorized = false;
    if (isPjOrAdmin) {
      const scopedOrgIds = await getScopedOrganizationIds(roleCodes, dbUser.organizationId);
      isAuthorized = scopedOrgIds === null || scopedOrgIds.includes(schedule.organizationId);
    }
    if (!isAuthorized) {
      isAuthorized =
        schedule.teachers.some((t) => t.teacherId === dbUser.id) ||
        schedule.class?.homeroomTeacherId === dbUser.id ||
        schedule.targetClasses.some((tc) => tc.class?.homeroomTeacherId === dbUser.id);
    }
    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Anda tidak memiliki akses ke materi jadwal ini.' },
        { status: 403 }
      );
    }

    const sessionWibCal = parseCalendarDateInTz(schedule.startTime, WIB_TIMEZONE);
    const sessionYear = sessionWibCal.year;
    const sessionMonth = sessionWibCal.month; // 1 - 12

    const relevantOrgIds: string[] = [];
    if (schedule.organizationId) relevantOrgIds.push(schedule.organizationId);
    if (schedule.organization?.parentId) relevantOrgIds.push(schedule.organization.parentId);

    const scheduledMaterialIds = schedule.scheduleMaterials.map((sm) => sm.materialId);
    const plannedChecklistIds = schedule.plannedChecklistItemIds || [];
    const plannedChecklistMeta =
      plannedChecklistIds.length > 0
        ? await prisma.materialChecklistItem.findMany({
            where: { id: { in: plannedChecklistIds } },
            select: { materialId: true, material: { select: { isActive: true } } },
          })
        : [];
    const plannedMaterialIds = Array.from(
      new Set(
        plannedChecklistMeta
          .filter((ci) => ci.material?.isActive !== false)
          .map((ci) => ci.materialId)
      )
    );

    // Identifikasi jenjang yang relevan untuk jadwal/kelas ini
    const relevantGenerationIds = new Set<string>();
    if (schedule.targetGenerations && schedule.targetGenerations.length > 0) {
      schedule.targetGenerations.forEach((g) => relevantGenerationIds.add(g.generationId));
    }
    if (schedule.class?.generationId) {
      relevantGenerationIds.add(schedule.class.generationId);
    }
    if (schedule.targetClasses && schedule.targetClasses.length > 0) {
      schedule.targetClasses.forEach((tc: any) => {
        if (tc.class?.generationId) relevantGenerationIds.add(tc.class.generationId);
      });
    }

    // Resolusi daftar santri & validasi otorisasi cakupan jadwal (anti-IDOR)
    const explicitStudentIds = Array.from(
      new Set([
        ...(studentId ? [studentId] : []),
        ...(studentIdsParam
          ? studentIdsParam
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : []),
      ])
    );

    const latestSessionId = schedule.attendanceSessions?.[0]?.id;
    let authorizedProgressStudentIds: string[] = [];
    let studentGenId: string | undefined = undefined;

    if (explicitStudentIds.length > 0) {
      const targetClassesList: Array<{ organizationId: string; generationId: string }> = [];
      if (schedule.class) {
        targetClassesList.push({
          organizationId: schedule.class.organizationId,
          generationId: schedule.class.generationId,
        });
      }
      schedule.targetClasses?.forEach((tc: any) => {
        if (tc.class) {
          targetClassesList.push({
            organizationId: tc.class.organizationId,
            generationId: tc.class.generationId,
          });
        }
      });

      const validOrgIds = new Set<string>([schedule.organizationId]);
      if (schedule.tierLevel === 'DESA') {
        const subOrgs = await prisma.organization.findMany({
          where: { parentId: schedule.organizationId },
          select: { id: true },
        });
        subOrgs.forEach((o) => validOrgIds.add(o.id));
      } else if (schedule.tierLevel === 'DAERAH') {
        const desaOrgs = await prisma.organization.findMany({
          where: { parentId: schedule.organizationId },
          select: { id: true },
        });
        const desaIds = desaOrgs.map((o) => o.id);
        desaIds.forEach((id) => validOrgIds.add(id));
        if (desaIds.length > 0) {
          const kelompokOrgs = await prisma.organization.findMany({
            where: { parentId: { in: desaIds } },
            select: { id: true },
          });
          kelompokOrgs.forEach((o) => validOrgIds.add(o.id));
        }
      }

      const [studentUsers, sessionAttendedRecords] = await Promise.all([
        prisma.user.findMany({
          where: {
            id: { in: explicitStudentIds },
            status: 'ACTIVE',
            roles: { some: { role: UserRole.SANTRI } },
          },
          select: { id: true, organizationId: true, generationId: true },
        }),
        latestSessionId
          ? prisma.attendanceRecord.findMany({
              where: { sessionId: latestSessionId, studentId: { in: explicitStudentIds } },
              select: { studentId: true },
            })
          : Promise.resolve([]),
      ]);

      const attendedSet = new Set(sessionAttendedRecords.map((r) => r.studentId));
      const studentUserMap = new Map(studentUsers.map((s) => [s.id, s]));

      for (const reqId of explicitStudentIds) {
        const sObj = studentUserMap.get(reqId);
        if (!sObj) {
          return NextResponse.json(
            { success: false, message: 'Santri tidak valid atau tidak terdaftar dalam jadwal ini.' },
            { status: 403 }
          );
        }
        if (!attendedSet.has(reqId)) {
          if (targetClassesList.length > 0) {
            const matchesClass = targetClassesList.some(
              (c) => c.organizationId === sObj.organizationId && c.generationId === sObj.generationId
            );
            if (!matchesClass) {
              return NextResponse.json(
                { success: false, message: 'Santri berada di luar cakupan kelas jadwal ini.' },
                { status: 403 }
              );
            }
          } else if (!sObj.organizationId || !validOrgIds.has(sObj.organizationId)) {
            return NextResponse.json(
              { success: false, message: 'Santri berada di luar cakupan wilayah jadwal ini.' },
              { status: 403 }
            );
          }
        }
      }

      authorizedProgressStudentIds = explicitStudentIds;
      if (studentId) {
        studentGenId = studentUserMap.get(studentId)?.generationId || undefined;
      }
    } else if (includePresentProgress && latestSessionId) {
      const presentRecords = await prisma.attendanceRecord.findMany({
        where: {
          sessionId: latestSessionId,
          status: { in: [AttendanceStatus.HADIR, AttendanceStatus.TERLAMBAT] },
        },
        select: { studentId: true },
      });
      authorizedProgressStudentIds = Array.from(new Set(presentRecords.map((r) => r.studentId)));
    }

    const targetGenId =
      generationId && generationId !== 'ALL'
        ? generationId
        : studentGenId ||
          schedule.class?.generationId ||
          Array.from(relevantGenerationIds)[0];

    const monthlyOrgFilter = [
      { organizationId: null },
      { tierLevel: TierLevel.DAERAH },
      ...(relevantOrgIds.length > 0 ? [{ organizationId: { in: relevantOrgIds } }] : []),
    ];

    // Ambil target materi bulanan kalender sesuai bulan/tahun sesi ini
    const monthlyTargetsThisMonth = await prisma.materialMonthlyTarget.findMany({
      where: {
        year: sessionYear,
        month: sessionMonth,
        isActive: true,
        OR: monthlyOrgFilter,
      },
      select: {
        materialId: true,
        orderIndex: true,
        generationId: true,
        month: true,
      },
      orderBy: { orderIndex: 'asc' },
    });

    const monthlyTargetMaterialIds = monthlyTargetsThisMonth.map((t) => t.materialId);
    const monthlyTargetIdSet = new Set(monthlyTargetMaterialIds);
    const monthlyTargetOrderMap = new Map<string, number>();
    monthlyTargetsThisMonth.forEach((t) => monthlyTargetOrderMap.set(t.materialId, t.orderIndex));

    // Filter lanjutan multi-select jenjang dan bulan
    const filterGenIds = generationIdsParam
      ? generationIdsParam.split(',').map((id) => id.trim()).filter(Boolean)
      : generationId && generationId !== 'ALL'
        ? [generationId]
        : [];

    const filterMonths = monthsParam
      ? monthsParam
          .split(',')
          .map((m) => parseInt(m.trim(), 10))
          .filter((m) => !isNaN(m) && m >= 1 && m <= 12)
      : [];

    const isAdvancedFilterActive = filterGenIds.length > 0 || filterMonths.length > 0;

    // 2. Susun Prisma where clause
    const baseOrgFilter: Prisma.MaterialWhereInput = {
      isActive: true,
      OR: [
        { organizationId: null },
        { creatorTierLevel: TierLevel.DAERAH },
        ...(relevantOrgIds.length > 0 ? [{ organizationId: { in: relevantOrgIds } }] : []),
      ],
    };

    let whereClause: any = {
      ...baseOrgFilter,
    };

    if (isAdvancedFilterActive) {
      // Mode Filter Lanjutan: Multi-Jenjang & Multi-Bulan langsung dari seluruh kurikulum database
      if (filterGenIds.length > 0) {
        whereClause.targetGenerationId = { in: filterGenIds };
      }
      if (filterMonths.length > 0) {
        whereClause.monthlyTargets = {
          some: {
            month: { in: filterMonths },
            year: sessionYear,
            isActive: true,
            OR: monthlyOrgFilter,
          },
        };
      }
    } else if (scope === 'PRIORITY') {
      // PRIORITAS: seluruh materi yang memuat capaian prioritas sesi (tetap tampil lintas jenjang agar blok terkunci bisa dirender)
      whereClause = {
        ...baseOrgFilter,
        id: { in: plannedMaterialIds.length > 0 ? plannedMaterialIds : ['__NONE__'] },
      };
    } else if (scope === 'SCHEDULED') {
      // 4. JADWAL: materi bulanan sesuai jenjang santri (atau seluruh jenjang jadwal pada mode massal) + materi tambahan/umum aktif dalam sesi
      const multiGenSet =
        includePresentProgress && !generationId && !studentId && relevantGenerationIds.size > 0
          ? relevantGenerationIds
          : targetGenId
          ? new Set([targetGenId])
          : null;

      const genMatchingScheduledIds = schedule.scheduleMaterials
        .filter(
          (sm) =>
            sm.material?.isActive !== false &&
            (!sm.material?.targetGenerationId || !multiGenSet || multiGenSet.has(sm.material.targetGenerationId))
        )
        .map((sm) => sm.materialId);

      const genMatchingMonthlyTargetIds = multiGenSet
        ? monthlyTargetsThisMonth.filter((t) => multiGenSet.has(t.generationId)).map((t) => t.materialId)
        : monthlyTargetMaterialIds;

      const activeScheduleIds = Array.from(
        new Set([...genMatchingScheduledIds, ...genMatchingMonthlyTargetIds])
      );

      whereClause = {
        ...baseOrgFilter,
        id: { in: activeScheduleIds.length > 0 ? activeScheduleIds : ['__NONE__'] },
      };
    } else if (scope === 'MONTHLY') {
      // 3. BULANAN: semua materi yang terdaftar dalam bulan ini sesuai jenjang santri (atau seluruh jenjang jadwal pada mode massal)
      const multiGenSet =
        includePresentProgress && !generationId && !studentId && relevantGenerationIds.size > 0
          ? relevantGenerationIds
          : targetGenId
          ? new Set([targetGenId])
          : null;

      const genMatchingMonthlyTargetIds = multiGenSet
        ? monthlyTargetsThisMonth.filter((t) => multiGenSet.has(t.generationId)).map((t) => t.materialId)
        : monthlyTargetMaterialIds;

      whereClause = {
        ...baseOrgFilter,
        id: { in: genMatchingMonthlyTargetIds.length > 0 ? genMatchingMonthlyTargetIds : ['__NONE__'] },
      };
    } else if (scope === 'ADDITIONAL') {
      // 5. TAMBAHAN: materi umum sesi (!targetGenerationId) ATAU materi terjadwal yang bukan target bulanan
      const additionalIds = schedule.scheduleMaterials
        .filter((sm) => {
          if (sm.material?.isActive === false) return false;
          const isGeneral = !sm.material?.targetGenerationId;
          const isNotMonthly = !monthlyTargetIdSet.has(sm.materialId);
          return isGeneral || isNotMonthly;
        })
        .map((sm) => sm.materialId);

      whereClause = {
        ...baseOrgFilter,
        id: { in: additionalIds.length > 0 ? additionalIds : ['__NONE__'] },
      };
    } else if (scope === 'GENERATION') {
      // 2. JENJANG: semua materi kurikulum sesuai jenjang santri (tidak dibatasi target bulanan)
      whereClause = {
        ...baseOrgFilter,
        targetGenerationId: targetGenId || { in: Array.from(relevantGenerationIds) },
      };
    } else if (scope === 'ALL') {
      // 1. SEMUA: semua materi semua jenjang
      whereClause = {
        ...baseOrgFilter,
      };
    }

    if (search && search.trim()) {
      const q = search.trim();
      whereClause.AND = [
        ...(whereClause.AND || []),
        {
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
            {
              targetGeneration: {
                name: { contains: q, mode: 'insensitive' },
              },
            },
            {
              checklistItems: {
                some: {
                  itemTitle: { contains: q, mode: 'insensitive' },
                },
              },
            },
          ],
        },
      ];
    }

    // 3. Hitung total data yang cocok
    const total = await prisma.material.count({ where: whereClause });

    // Mode SCHEDULED, MONTHLY, ADDITIONAL, GENERATION, & Filter Lanjutan memuat penuh (hingga 100 materi); mode ALL paginasi
    const isFullLoadMode =
      scope !== 'ALL' || isAdvancedFilterActive || (search && search.trim().length > 0);
    const takeAmount = isFullLoadMode ? Math.max(total, 50) : limit;
    const skipAmount = isFullLoadMode ? 0 : (page - 1) * limit;

    // 4. Query materi dengan checklist items dan customizations
    const rawMaterials = await prisma.material.findMany({
      where: whereClause,
      skip: skipAmount,
      take: takeAmount,
      include: {
        targetGeneration: {
          select: { id: true, name: true, code: true },
        },
        checklistItems: {
          where: {
            OR: [
              { organizationId: null },
              { tierLevel: 'DAERAH' },
              ...(relevantOrgIds.length > 0 ? [{ organizationId: { in: relevantOrgIds } }] : []),
            ],
          },
          orderBy: { orderIndex: 'asc' },
        },
        customizations: {
          where:
            relevantOrgIds.length > 0
              ? { organizationId: { in: relevantOrgIds } }
              : undefined,
        },
        monthlyTargets: {
          where: {
            isActive: true,
            year: sessionYear,
            OR: monthlyOrgFilter,
          },
          select: { month: true, year: true, generationId: true },
        },
      },
      orderBy: [{ isMandatoryForTarget: 'desc' }, { createdAt: 'desc' }],
    });

    // 5. Terapkan resolver kustomisasi kurikulum per tingkat pengajian
    const baseResolved = resolveMaterialsForSchedule(rawMaterials as any, {
      scheduleTierLevel: schedule.tierLevel,
      scheduleOrganizationId: schedule.organizationId,
      parentOrganizationId: schedule.organization?.parentId || null,
      scheduleOrganizationName: schedule.organization?.name || '',
      parentOrganizationName: schedule.organization?.parent?.name || '',
    });

    const scheduleMaterialMap = new Map<string, number>();
    schedule.scheduleMaterials.forEach((sm) => {
      scheduleMaterialMap.set(sm.materialId, sm.slotIndex);
    });

    const items = baseResolved
      .map((m) => {
        const isMonthlyTarget = monthlyTargetIdSet.has(m.id);
        const isScheduled = scheduleMaterialMap.has(m.id) || isMonthlyTarget;
        const slotIndex = scheduleMaterialMap.get(m.id);
        return {
          ...m,
          isScheduled,
          isMonthlyTarget,
          slotIndex: isScheduled ? slotIndex : undefined,
          monthlyTargets: (m as any).monthlyTargets || [],
        };
      })
      .sort((a, b) => {
        const aMonthlyOrder = monthlyTargetOrderMap.has(a.id) ? monthlyTargetOrderMap.get(a.id)! : 999;
        const bMonthlyOrder = monthlyTargetOrderMap.has(b.id) ? monthlyTargetOrderMap.get(b.id)! : 999;
        if (aMonthlyOrder !== bMonthlyOrder) return aMonthlyOrder - bMonthlyOrder;

        if (a.isScheduled && !b.isScheduled) return -1;
        if (!a.isScheduled && b.isScheduled) return 1;
        if (a.isScheduled && b.isScheduled) {
          return (a.slotIndex ?? 0) - (b.slotIndex ?? 0);
        }
        return 0;
      });

    // 6. Ambil progres capaian santri untuk checklist yang baru dimuat
    const relevantChecklistItemIds: string[] = [];
    items.forEach((m) => {
      m.checklistItems.forEach((ci) => relevantChecklistItemIds.push(ci.id));
    });

    // Kumpulkan studentIds terotorisasi untuk query progres
    const studentIds = authorizedProgressStudentIds;

    const progress =
      relevantChecklistItemIds.length > 0 && studentIds.length > 0
        ? await prisma.materialChecklistProgress.findMany({
            where: {
              studentId: { in: studentIds },
              checklistItemId: { in: relevantChecklistItemIds },
            },
            select: {
              checklistItemId: true,
              studentId: true,
              score: true,
              isCompleted: true,
              status: true,
              teacherFeedback: true,
              evaluatedAt: true,
            },
          })
        : [];

    // 7. Agregasi hitungan akurat langsung dari database untuk 6 cakupan materi
    const [countPriority, countAll, countGeneration, countMonthly, countScheduled, countAdditional] = await Promise.all([
      // 0. PRIORITAS: Materi yang memuat capaian prioritas sesi
      plannedMaterialIds.length > 0
        ? prisma.material.count({
            where: {
              ...baseOrgFilter,
              id: { in: plannedMaterialIds },
            },
          })
        : Promise.resolve(0),
      // 1. SEMUA: Seluruh materi kurikulum aktif lembaga
      prisma.material.count({
        where: baseOrgFilter,
      }),
      // 2. JENJANG: Semua materi kurikulum jenjang santri aktif
      targetGenId
        ? prisma.material.count({
            where: {
              ...baseOrgFilter,
              targetGenerationId: targetGenId,
            },
          })
        : Promise.resolve(0),
      // 3. BULANAN: Materi target bulanan jenjang santri di bulan sesi ini
      targetGenId
        ? prisma.material.count({
            where: {
              ...baseOrgFilter,
              targetGenerationId: targetGenId,
              monthlyTargets: {
                some: {
                  month: sessionMonth,
                  year: sessionYear,
                  generationId: targetGenId,
                  isActive: true,
                  OR: monthlyOrgFilter,
                },
              },
            },
          })
        : Promise.resolve(0),
      // 4. JADWAL: Materi terjadwal + materi bulanan santri aktif
      (() => {
        const schedIds = schedule.scheduleMaterials
          .filter(
            (sm) =>
              sm.material?.isActive !== false &&
              (!sm.material?.targetGenerationId || (targetGenId && sm.material.targetGenerationId === targetGenId))
          )
          .map((sm) => sm.materialId);
        const monthIds = targetGenId
          ? monthlyTargetsThisMonth.filter((t) => t.generationId === targetGenId).map((t) => t.materialId)
          : monthlyTargetMaterialIds;
        const combined = Array.from(new Set([...schedIds, ...monthIds]));
        return Promise.resolve(combined.length);
      })(),
      // 5. TAMBAHAN: Materi umum atau materi terjadwal yang bukan target bulanan
      (() => {
        const addIds = schedule.scheduleMaterials
          .filter(
            (sm) =>
              sm.material?.isActive !== false &&
              (!sm.material?.targetGenerationId || !monthlyTargetIdSet.has(sm.materialId))
          )
          .map((sm) => sm.materialId);
        return Promise.resolve(addIds.length);
      })(),
    ]);

    const counts = {
      PRIORITY: countPriority,
      ALL: countAll,
      GENERATION: countGeneration,
      MONTHLY: countMonthly,
      SCHEDULED: countScheduled,
      ADDITIONAL: countAdditional,
    };

    const hasMore = isFullLoadMode ? false : page * limit < total;

    return NextResponse.json({
      success: true,
      items,
      progress: progress.map((p) => ({
        ...p,
        evaluatedAt: p.evaluatedAt.toISOString(),
      })),
      total,
      hasMore,
      page,
      counts,
      sessionMonth,
      sessionYear,
    });
  } catch (error: any) {
    console.error('Error fetching presensi materials:', error);
    return NextResponse.json(
      {
        success: false,
        message: error.message || 'Gagal memuat materi kurikulum presensi',
      },
      { status: 500 }
    );
  }
}
