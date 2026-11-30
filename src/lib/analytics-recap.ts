import type {
  TeachingRecapAuthority,
  TeachingRecapData,
  TeachingRecapItem,
  TeachingRecapSource,
  TeachingRecapStudentRecord,
} from '@/app/(protected)/analisis/types';

export interface RecapStudentInput {
  id: string;
  organizationId: string | null;
  generationId: string | null;
  generationName: string;
}

export interface RecapChecklistItemMeta {
  id: string;
  itemTitle: string;
  description?: string | null;
  orderIndex: number;
  materialId: string;
  materialTitle: string;
  targetGenerationId: string;
  targetGenerationName: string;
}

export interface RecapConductedScheduleInput {
  id: string;
  classId: string | null;
  organizationId: string;
  plannedChecklistItemIds: string[];
  teachers: Array<{ teacherId: string; isSubstitute: boolean }>;
  targetClasses: Array<{ classId: string }>;
  targetGenerations: Array<{ generationId: string }>;
  scheduleMaterials: Array<{
    materialId: string;
    material: {
      id: string;
      title: string;
      targetGenerationId: string;
      targetGeneration?: { id: string; name: string } | null;
      checklistItems: Array<{
        id: string;
        itemTitle: string;
        description?: string | null;
        orderIndex: number;
      }>;
    };
  }>;
}

export interface RecapMonthlyTargetInput {
  materialId: string;
  generationId: string;
  material?: {
    id: string;
    title: string;
    targetGenerationId: string;
    targetGeneration?: { id: string; name: string } | null;
    checklistItems: Array<{
      id: string;
      itemTitle: string;
      description?: string | null;
      orderIndex: number;
    }>;
  } | null;
}

export interface RecapProgressInput {
  studentId: string;
  checklistItemId: string;
  scheduleId: string | null;
  isCompleted: boolean;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  teacherFeedback: string | null;
  evaluatedAt: Date | string;
  checklistItem?: {
    id: string;
    itemTitle: string;
    description?: string | null;
    orderIndex?: number;
    material: {
      id: string;
      title: string;
      targetGenerationId: string;
      targetGeneration?: { id: string; name: string } | null;
    };
  } | null;
}

export interface BuildTeachingRecapParams {
  students: RecapStudentInput[];
  progressRecords: RecapProgressInput[];
  conductedSchedules: RecapConductedScheduleInput[];
  monthlyTargets: RecapMonthlyTargetInput[];
  plannedChecklistItemsMeta?: RecapChecklistItemMeta[];
  startDate?: Date | null;
  endDate?: Date | null;
  isManagerFullScope: boolean;
  teacherUserId: string;
  homeroomClassIds: Set<string>;
  homeroomClassPairs: Set<string>;
}

function getEmptyRecap(authorityMode: TeachingRecapAuthority, authorityLabel: string): TeachingRecapData {
  return {
    authorityMode,
    authorityLabel,
    items: [],
    totals: {
      taughtItems: 0,
      untaughtPlannedOrMonthlyItems: 0,
      totalUmum: 0,
      totalBulanan: 0,
      totalLintasJenjang: 0,
    },
  };
}

/**
 * Membangun rekap capaian yang telah diajarkan serta daftar santri sudah vs belum diajarkan
 * sesuai cakupan pengajar (jadwal sendiri untuk pengajar bergilir/badal, penuh kelas untuk wali kelas,
 * atau penuh unit untuk pengurus wilayah) dan rentang periode analitika.
 */
export function buildTeachingAchievementRecap(
  params: BuildTeachingRecapParams
): TeachingRecapData {
  const {
    students,
    progressRecords,
    conductedSchedules,
    monthlyTargets,
    plannedChecklistItemsMeta = [],
    startDate,
    endDate,
    isManagerFullScope,
    teacherUserId,
    homeroomClassIds,
    homeroomClassPairs,
  } = params;

  const studentById = new Map(students.map((s) => [s.id, s]));

  // Identifikasi jadwal yang diajarkan langsung oleh user serta jadwal kelas binaan wali kelas
  const teacherOwnScheduleIds = new Set<string>();
  const accessibleScheduleIds = new Set<string>();

  conductedSchedules.forEach((sched) => {
    const isOwnTaught = sched.teachers.some((t) => t.teacherId === teacherUserId);
    if (isOwnTaught) {
      teacherOwnScheduleIds.add(sched.id);
    }

    const targetsHomeroomClass =
      (sched.classId ? homeroomClassIds.has(sched.classId) : false) ||
      sched.targetClasses.some((tc) => homeroomClassIds.has(tc.classId)) ||
      sched.targetGenerations.some((tg) =>
        homeroomClassPairs.has(`${sched.organizationId}:${tg.generationId}`)
      );

    if (isManagerFullScope || isOwnTaught || targetsHomeroomClass) {
      accessibleScheduleIds.add(sched.id);
    }
  });

  // Tentukan label & mode otoritas cakupan ajar
  const homeroomStudentsCount = students.filter(
    (s) =>
      Boolean(s.organizationId && s.generationId) &&
      homeroomClassPairs.has(`${s.organizationId}:${s.generationId}`)
  ).length;

  let authorityMode: TeachingRecapAuthority = 'TEACHER_SESSIONS_ONLY';
  let authorityLabel = 'Khusus Jadwal Mengajar Sendiri / Badal';

  if (isManagerFullScope) {
    authorityMode = 'MANAGER_UNIT';
    authorityLabel = 'Seluruh Sesi dalam Unit Terpilih';
  } else if (students.length > 0 && homeroomStudentsCount === students.length) {
    authorityMode = 'HOMEROOM';
    authorityLabel = 'Wali Kelas (Seluruh Sesi Kelas Binaan)';
  } else if (homeroomStudentsCount > 0) {
    authorityMode = 'MIXED_TEACHER';
    authorityLabel = 'Wali Kelas & Sesi Mengajar Sendiri';
  }

  if (students.length === 0) {
    return getEmptyRecap(authorityMode, authorityLabel);
  }

  const startMs = startDate ? startDate.getTime() : null;
  const endMs = endDate ? endDate.getTime() : null;
  const isInSelectedPeriod = (rawDate: Date | string): boolean => {
    if (startMs === null || endMs === null) return true;
    const ms = rawDate instanceof Date ? rawDate.getTime() : new Date(rawDate).getTime();
    return ms >= startMs && ms <= endMs;
  };

  // Kumpulkan metadata seluruh butir capaian & sumber kategori (Bulanan / Umum / Prioritas)
  const itemMetaById = new Map<string, RecapChecklistItemMeta>();
  const monthlyMaterialIds = new Set<string>();
  const scheduleMaterialIds = new Set<string>();
  const plannedCrossGenItemIds = new Set<string>();

  const upsertMeta = (meta: RecapChecklistItemMeta) => {
    const existing = itemMetaById.get(meta.id);
    if (!existing) {
      itemMetaById.set(meta.id, meta);
    } else if (!existing.description && meta.description) {
      existing.description = meta.description;
    }
  };

  monthlyTargets.forEach((mt) => {
    monthlyMaterialIds.add(mt.materialId);
    const mat = mt.material;
    if (!mat) return;
    mat.checklistItems.forEach((ci) => {
      upsertMeta({
        id: ci.id,
        itemTitle: ci.itemTitle,
        description: ci.description ?? null,
        orderIndex: ci.orderIndex,
        materialId: mat.id,
        materialTitle: mat.title,
        targetGenerationId: mat.targetGenerationId,
        targetGenerationName: mat.targetGeneration?.name || 'Jenjang',
      });
    });
  });

  const plannedMetaById = new Map(plannedChecklistItemsMeta.map((p) => [p.id, p]));
  plannedChecklistItemsMeta.forEach(upsertMeta);

  const scopeGenIds = new Set(
    students.map((s) => s.generationId).filter((g): g is string => Boolean(g))
  );
  const homeroomGenIds = new Set(
    students
      .filter(
        (s) =>
          Boolean(s.organizationId && s.generationId) &&
          homeroomClassPairs.has(`${s.organizationId}:${s.generationId}`)
      )
      .map((s) => s.generationId!)
  );
  const eligibleMonthlyGenIds = isManagerFullScope
    ? scopeGenIds
    : authorityMode === 'HOMEROOM' || authorityMode === 'MIXED_TEACHER'
    ? homeroomGenIds
    : new Set<string>();

  // Kumpulkan materi umum & capaian prioritas dari jadwal yang dapat diakses caller
  const accessibleScheduleMaterialItemIds = new Set<string>();
  const accessiblePlannedItemIds = new Set<string>();

  conductedSchedules.forEach((sched) => {
    if (!accessibleScheduleIds.has(sched.id)) return;

    sched.scheduleMaterials.forEach((sm) => {
      scheduleMaterialIds.add(sm.materialId);
      const mat = sm.material;
      if (!mat) return;
      mat.checklistItems.forEach((ci) => {
        accessibleScheduleMaterialItemIds.add(ci.id);
        upsertMeta({
          id: ci.id,
          itemTitle: ci.itemTitle,
          description: ci.description ?? null,
          orderIndex: ci.orderIndex,
          materialId: mat.id,
          materialTitle: mat.title,
          targetGenerationId: mat.targetGenerationId,
          targetGenerationName: mat.targetGeneration?.name || 'Jenjang',
        });
      });
    });

    (sched.plannedChecklistItemIds || []).forEach((itemId) => {
      accessiblePlannedItemIds.add(itemId);
      const meta = itemMetaById.get(itemId) || plannedMetaById.get(itemId);
      if (meta) {
        const isDifferentGen =
          scopeGenIds.size > 0 && !scopeGenIds.has(meta.targetGenerationId);
        if (isDifferentGen) {
          plannedCrossGenItemIds.add(itemId);
        }
      }
    });
  });

  // Daftarkan juga item apa pun yang pernah muncul pada progressRecords (mis. lintas jenjang di luar silabus bulan ini)
  progressRecords.forEach((prog) => {
    const ci = prog.checklistItem;
    if (!ci?.material) return;
    upsertMeta({
      id: ci.id,
      itemTitle: ci.itemTitle,
      description: ci.description ?? null,
      orderIndex: ci.orderIndex ?? 0,
      materialId: ci.material.id,
      materialTitle: ci.material.title,
      targetGenerationId: ci.material.targetGenerationId,
      targetGenerationName: ci.material.targetGeneration?.name || 'Jenjang',
    });
  });

  // Kelompokkan seluruh rekaman progress berdasarkan checklistItemId
  const progressByItemId = new Map<string, RecapProgressInput[]>();
  progressRecords.forEach((p) => {
    if (!studentById.has(p.studentId)) return;
    if (!progressByItemId.has(p.checklistItemId)) {
      progressByItemId.set(p.checklistItemId, []);
    }
    progressByItemId.get(p.checklistItemId)!.push(p);
  });

  // Kelompokkan santri aktif per generationId untuk perhitungan "Belum Diajarkan sesuai jenjang capaian"
  const studentsByGenId = new Map<string, RecapStudentInput[]>();
  students.forEach((s) => {
    if (!s.generationId) return;
    if (!studentsByGenId.has(s.generationId)) {
      studentsByGenId.set(s.generationId, []);
    }
    studentsByGenId.get(s.generationId)!.push(s);
  });

  const canAccessStudentProgress = (
    student: RecapStudentInput,
    scheduleId: string | null
  ): boolean => {
    if (isManagerFullScope) return true;
    const isHomeroomStudent = Boolean(
      student.organizationId &&
        student.generationId &&
        homeroomClassPairs.has(`${student.organizationId}:${student.generationId}`)
    );
    if (isHomeroomStudent) return true;
    return Boolean(scheduleId && teacherOwnScheduleIds.has(scheduleId));
  };

  // Hanya pertimbangkan item yang relevan dalam cakupan:
  // (a) pernah diajarkan / dinilai oleh cakupan user pada periode ini, ATAU
  // (b) direncanakan di jadwal user / target bulanan / materi umum jadwal user
  const candidateItemIds = new Set<string>();
  progressByItemId.forEach((_, itemId) => candidateItemIds.add(itemId));
  accessiblePlannedItemIds.forEach((itemId) => candidateItemIds.add(itemId));
  accessibleScheduleMaterialItemIds.forEach((itemId) => candidateItemIds.add(itemId));
  if (eligibleMonthlyGenIds.size > 0) {
    monthlyTargets.forEach((mt) => {
      const targetGenId = mt.material?.targetGenerationId || mt.generationId;
      if (!eligibleMonthlyGenIds.has(targetGenId)) return;
      mt.material?.checklistItems.forEach((ci) => candidateItemIds.add(ci.id));
    });
  }

  const recapItems: TeachingRecapItem[] = [];

  candidateItemIds.forEach((itemId) => {
    const meta = itemMetaById.get(itemId);
    if (!meta) return;

    const itemProgs = progressByItemId.get(itemId) || [];
    const completedEntries: TeachingRecapStudentRecord[] = [];
    const inProgressEntries: TeachingRecapStudentRecord[] = [];
    const priorStudentIdSet = new Set<string>();
    const taughtStudentIdSet = new Set<string>();
    let hasCrossGenTaught = false;

    for (const prog of itemProgs) {
      const student = studentById.get(prog.studentId);
      if (!student) continue;

      const isCompletedRow = prog.isCompleted || prog.status === 'COMPLETED';
      const isInProgressRow = !isCompletedRow && prog.status === 'IN_PROGRESS';
      if (!isCompletedRow && !isInProgressRow) continue;

      const inPeriod = isInSelectedPeriod(prog.evaluatedAt);
      const allowedByTeacherScope = canAccessStudentProgress(student, prog.scheduleId);
      const isCrossGen = Boolean(
        student.generationId &&
          meta.targetGenerationId &&
          student.generationId !== meta.targetGenerationId
      );

      if (inPeriod && allowedByTeacherScope) {
        const evalIso =
          prog.evaluatedAt instanceof Date
            ? prog.evaluatedAt.toISOString()
            : new Date(prog.evaluatedAt).toISOString();

        taughtStudentIdSet.add(student.id);
        if (isCrossGen) hasCrossGenTaught = true;

        if (isCompletedRow) {
          completedEntries.push({
            studentId: student.id,
            isCrossGen,
            evaluatedAt: evalIso,
          });
        } else if (isInProgressRow) {
          inProgressEntries.push({
            studentId: student.id,
            isCrossGen,
            evaluatedAt: evalIso,
            feedback: prog.teacherFeedback,
          });
        }
      } else if (isCompletedRow) {
        // Sudah tuntas sebelum periode ini ATAU dituntaskan di sesi pengajar lain
        priorStudentIdSet.add(student.id);
      }
    }

    const isPlannedOrScheduledByUser =
      accessiblePlannedItemIds.has(itemId) || accessibleScheduleMaterialItemIds.has(itemId);
    const isMonthlyForScope =
      eligibleMonthlyGenIds.has(meta.targetGenerationId) &&
      monthlyMaterialIds.has(meta.materialId);

    // Abaikan item yang sama sekali tidak diajarkan di periode ini dan bukan bagian rencana/target cakupan
    const taughtCount = completedEntries.length + inProgressEntries.length;
    if (taughtCount === 0 && !isPlannedOrScheduledByUser && !isMonthlyForScope) {
      return;
    }

    // Santri belum diajarkan = santri sesuai jenjang capaian materi yang tidak ada di taught maupun priorCompleted
    const genStudents = studentsByGenId.get(meta.targetGenerationId) || [];
    const untaughtStudentIds = genStudents
      .filter((s) => !taughtStudentIdSet.has(s.id) && !priorStudentIdSet.has(s.id))
      .map((s) => s.id);

    const priorVisibleIds = genStudents
      .filter((s) => priorStudentIdSet.has(s.id) && !taughtStudentIdSet.has(s.id))
      .map((s) => s.id);

    // Klasifikasi sumber tanpa duplikasi
    const sourceSet = new Set<TeachingRecapSource>();
    const isMonthly = monthlyMaterialIds.has(meta.materialId);
    const isScheduleMaterial =
      scheduleMaterialIds.has(meta.materialId) || accessibleScheduleMaterialItemIds.has(itemId);
    const isCrossGenSource = hasCrossGenTaught || plannedCrossGenItemIds.has(itemId);

    if (isMonthly) {
      sourceSet.add('BULANAN');
    }
    if (isScheduleMaterial || (!isMonthly && !isCrossGenSource)) {
      sourceSet.add('UMUM');
    }
    if (isCrossGenSource) {
      sourceSet.add('LINTAS_JENJANG');
    }

    recapItems.push({
      checklistItemId: meta.id,
      itemTitle: meta.itemTitle,
      itemDescription: meta.description ?? null,
      orderIndex: meta.orderIndex,
      materialId: meta.materialId,
      materialTitle: meta.materialTitle,
      targetGenerationId: meta.targetGenerationId,
      targetGenerationName: meta.targetGenerationName,
      sources: Array.from(sourceSet),
      taughtCount,
      completedCount: completedEntries.length,
      inProgressCount: inProgressEntries.length,
      crossGenCount:
        completedEntries.filter((e) => e.isCrossGen).length +
        inProgressEntries.filter((e) => e.isCrossGen).length,
      priorCount: priorVisibleIds.length,
      untaughtCount: untaughtStudentIds.length,
      targetGenStudentCount: genStudents.length,
      completedEntries,
      inProgressEntries,
      priorStudentIds: priorVisibleIds,
      untaughtStudentIds,
    });
  });

  // Urutkan: Capaian yang paling banyak diajarkan di periode ini paling atas, lalu lintas jenjang & judul materi
  recapItems.sort((a, b) => {
    if (a.taughtCount > 0 && b.taughtCount === 0) return -1;
    if (a.taughtCount === 0 && b.taughtCount > 0) return 1;
    if (b.taughtCount !== a.taughtCount) return b.taughtCount - a.taughtCount;
    const matCmp = a.materialTitle.localeCompare(b.materialTitle);
    if (matCmp !== 0) return matCmp;
    return a.itemTitle.localeCompare(b.itemTitle);
  });

  const taughtItemsList = recapItems.filter((i) => i.taughtCount > 0);
  const untaughtPlannedOrMonthlyItems = recapItems.length - taughtItemsList.length;

  return {
    authorityMode,
    authorityLabel,
    items: recapItems,
    totals: {
      taughtItems: taughtItemsList.length,
      untaughtPlannedOrMonthlyItems,
      totalUmum: taughtItemsList.filter((i) => i.sources.includes('UMUM')).length,
      totalBulanan: taughtItemsList.filter((i) => i.sources.includes('BULANAN')).length,
      totalLintasJenjang: taughtItemsList.filter((i) => i.sources.includes('LINTAS_JENJANG')).length,
    },
  };
}
