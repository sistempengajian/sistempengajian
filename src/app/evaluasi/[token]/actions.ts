'use server';

import prisma from '@/lib/prisma';
import { verifyEvaluationToken } from '@/lib/studentEvaluationToken';
import { AttendanceStatus } from '@prisma/client';
import {
  classifyCurriculumCategory,
  computeStudentMaterialProgressBreakdown,
  type ExportRecapProgressEntry,
} from '@/lib/curriculumClassification';
import {
  getJakartaDateParts,
  getMonthDaysCount,
  makeJakartaDayStart,
  makeJakartaDayEnd,
  countEquivalentPresent,
  calculateCharacterScoresWithPenalty,
  doesScheduleApplyToStudent,
  categorizeStudentPerformance,
} from '@/lib/analytics-ssot';
import { getBaseDisplayName } from '@/lib/student-name';

export interface WeeklyTrendItem {
  weekIndex: number;
  weekLabel: string;
  dateRange: string;
  sessionsCount: number;
  attendedCount: number;
  attendanceRate: number;
  adabScore: number;
  keaktifanScore: number;
}

export interface MonthlyChecklistItem {
  id: string;
  itemTitle: string;
  pointsWeight: number;
  isCompleted: boolean;
}

export interface MonthlyMaterialItem {
  id: string;
  title: string;
  category: string;
  isCompleted: boolean;
  checklistItems: MonthlyChecklistItem[];
}

export interface ThobiatLuhurItem {
  key: string;
  label: string;
  score: number; // 0 - 100
  description: string;
}

export interface StudentEvaluationData {
  student: {
    id: string;
    fullName: string;
    nickname?: string | null;
    gender: 'MALE' | 'FEMALE';
    avatarUrl: string | null;
    organizationName: string;
    generationName: string;
    className: string | null;
    homeroomTeacher: {
      fullName: string;
      nickname?: string | null;
      phoneNumber: string | null;
    } | null;
  };
  period: {
    month: number;
    year: number;
    monthName: string;
    formattedRangeDate: string;
    issueDate: string;
  };
  attendance: {
    totalSessions: number;
    attended: number;
    onTime: number;
    late: number;
    permission: number;
    sick: number;
    absent: number;
    percentage: number;
    statusColor: 'emerald' | 'amber' | 'rose';
    streakDays: number;
    weeklyTrend: WeeklyTrendItem[];
  };
  curriculum: {
    totalTargetMaterials: number;
    completedTargetMaterials: number;
    totalChecklistItems: number;
    completedChecklistItems: number;
    masteryPercentage: number;
    predicate: string;
    materials: MonthlyMaterialItem[];
  };
  character: {
    averageAdab: number;
    averageKeaktifan: number;
    compositeScore: number;
    predicate: string;
    thobiatLuhur: ThobiatLuhurItem[];
    teacherNote: string;
  };
  gamification: {
    totalPoints: number;
    level: number;
  };
  performanceStatus: 'TOP' | 'STABLE' | 'AT_RISK';
  performanceLabel: 'Unggul' | 'Stabil' | 'Perlu Dibina';
}

export interface MonthlyEvaluationResponse {
  success: boolean;
  error?: string;
  month?: number;
  year?: number;
  studentsData?: StudentEvaluationData[];
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

/**
 * Mengambil data komprehensif evaluasi bulanan santri berbasis token zero-login
 */
export async function getMonthlyEvaluationData(token: string): Promise<MonthlyEvaluationResponse> {
  const verified = verifyEvaluationToken(token);
  if (!verified.valid || !verified.studentIds || !verified.month || !verified.year) {
    return {
      success: false,
      error: verified.error || 'Tautan lembar evaluasi tidak sah atau telah kedaluwarsa.',
    };
  }

  const { studentIds, month, year } = verified;

  try {
    // 1. Tentukan batas awal dan akhir bulan (WIB / Asia/Jakarta)
    const startDate = makeJakartaDayStart(year, month, 1);
    const lastDayOfMonth = getMonthDaysCount(year, month);
    const endDate = makeJakartaDayEnd(year, month, lastDayOfMonth);

    const monthName = `${MONTH_NAMES_ID[month - 1]} ${year}`;
    const monthCode = MONTH_NAMES_ID[month - 1].slice(0, 3).toUpperCase();
    const formattedRangeDate = `1 – ${lastDayOfMonth} ${MONTH_NAMES_ID[month - 1]} ${year}`;
    const issueDate = `${lastDayOfMonth} ${MONTH_NAMES_ID[month - 1]} ${year}`;

    // 2. Fetch data seluruh santri & peta organisasi dalam batch
    const [students, allOrgsRaw] = await Promise.all([
      prisma.user.findMany({
        where: {
          id: { in: studentIds },
        },
        include: {
          organization: true,
          generation: true,
          gamification: true,
        },
      }),
      prisma.organization.findMany({ select: { id: true, parentId: true } }),
    ]);

    if (!students || students.length === 0) {
      return {
        success: false,
        error: 'Data santri untuk tautan ini tidak ditemukan di sistem.',
      };
    }

    // Urutkan sesuai urutan studentIds di token agar urutan tab konsisten dengan pesan WA
    const orderIndex = new Map(studentIds.map((id, idx) => [id, idx]));
    students.sort((a, b) => (orderIndex.get(a.id) ?? 999) - (orderIndex.get(b.id) ?? 999));

    const orgParentById = new Map(allOrgsRaw.map((o) => [o.id, o.parentId]));
    const getOrgAncestors = (orgId?: string | null): string[] => {
      if (!orgId) return [];
      const chain: string[] = [];
      let cur: string | null | undefined = orgId;
      const seen = new Set<string>();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        chain.push(cur);
        cur = orgParentById.get(cur);
      }
      return chain;
    };

    const studentsData: StudentEvaluationData[] = [];

    for (const student of students) {
      const orgAncestors = getOrgAncestors(student.organizationId);

      // A. Cari kelas aktif & Wali Kelas santri
      const studentClass = await prisma.class.findFirst({
        where: {
          generationId: student.generationId || undefined,
          organizationId: student.organizationId || undefined,
        },
        include: {
          homeroomTeacher: {
            select: {
              fullName: true,
              nickname: true,
              phoneNumber: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      // B. Data Presensi & Kehadiran (Sesuai SSOT)
      const matchingClasses = await prisma.class.findMany({
        where: {
          OR: [
            {
              generationId: student.generationId || undefined,
              organizationId: student.organizationId || undefined,
            },
            ...(studentClass?.id ? [{ id: studentClass.id }] : []),
          ],
        },
        select: { id: true },
      });
      const studentClassIds = matchingClasses.map((c) => c.id);

      // 2. Ambil jadwal santri pada bulan ini (termasuk event WILAYAH_UMUM)
      const scheduleWhere: any = {
        AND: [
          { status: { not: 'CANCELLED' } },
          { OR: [{ approvalStatus: null }, { approvalStatus: 'APPROVED' }] },
          { startTime: { gte: startDate, lte: endDate } },
          {
            OR: [
              { attendanceSessions: { some: { records: { some: { studentId: student.id } } } } },
              ...(studentClassIds.length > 0
                ? [
                    { classId: { in: studentClassIds } },
                    { targetClasses: { some: { classId: { in: studentClassIds } } } },
                  ]
                : []),
              ...(student.generationId
                ? [{ targetGenerations: { some: { generationId: student.generationId } } }]
                : []),
              ...(orgAncestors.length > 0
                ? [
                    {
                      classId: null,
                      targetClasses: { none: {} },
                      targetGenerations: { none: {} },
                      organizationId: { in: orgAncestors },
                    },
                  ]
                : []),
            ],
          },
        ],
      };

      const relevantSchedulesRaw = await prisma.schedule.findMany({
        where: scheduleWhere,
        include: {
          targetClasses: { select: { classId: true } },
          targetGenerations: { select: { generationId: true } },
          scheduleMaterials: {
            include: {
              material: {
                include: {
                  checklistItems: {
                    orderBy: { orderIndex: 'asc' },
                  },
                },
              },
            },
            orderBy: { slotIndex: 'asc' },
          },
          attendanceSessions: {
            include: {
              records: {
                where: { studentId: student.id },
              },
            },
            orderBy: { openedAt: 'desc' },
          },
        },
        orderBy: { startTime: 'asc' },
      });

      const relevantSchedules = relevantSchedulesRaw.filter((sched) =>
        doesScheduleApplyToStudent(sched, {
          id: student.id,
          generationId: student.generationId,
          classIds: studentClassIds,
          orgAncestors,
        })
      );

      // 3. Hanya hitung sesi yang sudah terlaksana atau sedang aktif
      const now = new Date();
      const attendanceSchedules = relevantSchedules.filter((sched) => {
        return sched.status === 'COMPLETED' || sched.status === 'ACTIVE' || sched.startTime <= now;
      });

      let onTime = 0;
      let late = 0;
      let permission = 0;
      let sick = 0;
      let absent = 0;

      for (const sched of attendanceSchedules) {
        const record = sched.attendanceSessions.flatMap((s) => s.records)[0];
        const status: AttendanceStatus = record ? record.status : AttendanceStatus.ALPA;

        if (status === AttendanceStatus.HADIR) onTime++;
        else if (status === AttendanceStatus.TERLAMBAT) late++;
        else if (status === AttendanceStatus.IZIN) permission++;
        else if (status === AttendanceStatus.SAKIT) sick++;
        else if (status === AttendanceStatus.ALPA) absent++;
      }

      // Fallback jika tidak ada jadwal formal terdaftar tapi ada record presensi mandiri
      if (attendanceSchedules.length === 0) {
        const directRecords = await prisma.attendanceRecord.findMany({
          where: {
            studentId: student.id,
            session: { createdAt: { gte: startDate, lte: endDate } },
          },
          select: { status: true },
        });
        for (const r of directRecords) {
          if (r.status === AttendanceStatus.HADIR) onTime++;
          else if (r.status === AttendanceStatus.TERLAMBAT) late++;
          else if (r.status === AttendanceStatus.IZIN) permission++;
          else if (r.status === AttendanceStatus.SAKIT) sick++;
          else if (r.status === AttendanceStatus.ALPA) absent++;
        }
      }

      const totalSessions = Math.max(attendanceSchedules.length, onTime + late + permission + sick + absent);
      const attended = countEquivalentPresent({
        hadir: onTime,
        terlambat: late,
        izin: permission,
        sakit: sick,
      });
      const attendancePercentage = totalSessions > 0 ? Math.round((attended / totalSessions) * 100) : 0;

      let statusColor: 'emerald' | 'amber' | 'rose' = 'emerald';
      if (totalSessions > 0 && attendancePercentage < 70) statusColor = 'rose';
      else if (totalSessions > 0 && attendancePercentage < 85) statusColor = 'amber';

      // C. Evaluasi Karakter & Nilai Adab/Keaktifan dari Sesi Pengajian (SSOT dengan Penalti Alpa)
      const studentEvaluations = await prisma.studentEvaluation.findMany({
        where: {
          studentId: student.id,
          schedule: {
            status: { not: 'CANCELLED' },
            startTime: { gte: startDate, lte: endDate },
          },
        },
        include: {
          schedule: { select: { startTime: true } },
        },
        orderBy: { createdAt: 'asc' },
      });

      let totalAdab = 0;
      let totalKeaktifan = 0;
      const teacherNotesList: string[] = [];

      for (const ev of studentEvaluations) {
        totalAdab += ev.adabScore;
        totalKeaktifan += ev.keaktifanScore;
        if (ev.teacherPrivateNote && ev.teacherPrivateNote.trim()) {
          teacherNotesList.push(ev.teacherPrivateNote.trim());
        }
      }

      const evalCount = studentEvaluations.length;
      const charScores = calculateCharacterScoresWithPenalty({
        totalAdab,
        totalKeaktifan,
        evaluatedCount: evalCount,
        totalSessions,
        onTimeCount: onTime,
        attendedCount: attended,
        excusedCount: permission + sick,
        absentCount: absent,
      });
      const averageAdab = charScores.averageAdab;
      const averageKeaktifan = charScores.averageKeaktifan;

      // D. Pecah Tren Pekanan (WIB Asia/Jakarta) untuk Line Chart
      const weeklyTrend: WeeklyTrendItem[] = [];
      const daysInMonth = lastDayOfMonth;
      const weekIntervals = [
        { start: 1, end: 7, label: 'Pekan 1' },
        { start: 8, end: 14, label: 'Pekan 2' },
        { start: 15, end: 21, label: 'Pekan 3' },
        { start: 22, end: daysInMonth, label: 'Pekan 4' },
      ];

      weekIntervals.forEach((interval, idx) => {
        const weekScheds = attendanceSchedules.filter((sched) => {
          const day = getJakartaDateParts(sched.startTime).day;
          return day >= interval.start && day <= interval.end;
        });

        const weekEvals = studentEvaluations.filter((ev) => {
          const day = getJakartaDateParts(ev.schedule?.startTime || ev.createdAt).day;
          return day >= interval.start && day <= interval.end;
        });

        let wAttended = 0;
        for (const s of weekScheds) {
          const rec = s.attendanceSessions.flatMap((sess) => sess.records)[0];
          if (
            rec &&
            (rec.status === AttendanceStatus.HADIR ||
              rec.status === AttendanceStatus.TERLAMBAT ||
              rec.status === AttendanceStatus.IZIN ||
              rec.status === AttendanceStatus.SAKIT)
          ) {
            wAttended++;
          }
        }
        const wSessions = Math.max(1, weekScheds.length);
        const wRate = weekScheds.length > 0 ? Math.round((wAttended / wSessions) * 100) : attendancePercentage;

        let wAdab = averageAdab;
        let wKeaktifan = averageKeaktifan;

        if (weekEvals.length > 0) {
          const sumA = weekEvals.reduce((acc, curr) => acc + curr.adabScore, 0);
          const sumK = weekEvals.reduce((acc, curr) => acc + curr.keaktifanScore, 0);
          wAdab = Math.round(sumA / weekEvals.length);
          wKeaktifan = Math.round(sumK / weekEvals.length);
        }

        weeklyTrend.push({
          weekIndex: idx + 1,
          weekLabel: interval.label,
          dateRange: `${interval.start}–${interval.end} ${MONTH_NAMES_ID[month - 1].slice(0, 3)}`,
          sessionsCount: weekScheds.length,
          attendedCount: wAttended,
          attendanceRate: wRate,
          adabScore: wAdab,
          keaktifanScore: wKeaktifan,
        });
      });

      // E. Kurikulum & Target Materi Bulan Ini (SSOT Terpadu: kunci target jenjang asli + bobot IN_PROGRESS 0.5)
      const targetMaterialById = new Map<string, any>();

      // 1. Target silabus resmi jenjang santri pada bulan & tahun evaluasi
      const monthlyTargets = await prisma.materialMonthlyTarget.findMany({
        where: {
          generationId: student.generationId || undefined,
          month,
          year,
          isActive: true,
        },
        include: {
          material: {
            include: {
              checklistItems: { orderBy: { orderIndex: 'asc' } },
            },
          },
        },
        orderBy: { orderIndex: 'asc' },
      });

      for (const t of monthlyTargets) {
        if (t.material && t.material.isActive && !targetMaterialById.has(t.material.id)) {
          targetMaterialById.set(t.material.id, t.material);
        }
      }

      // Ambil seluruh progres checklist santri (COMPLETED & IN_PROGRESS) untuk pencocokan SSOT
      const studentAllProgress = await prisma.materialChecklistProgress.findMany({
        where: {
          studentId: student.id,
          OR: [{ isCompleted: true }, { status: 'IN_PROGRESS' }],
        },
        select: {
          checklistItemId: true,
          isCompleted: true,
          status: true,
          evaluatedAt: true,
          checklistItem: {
            select: {
              id: true,
              itemTitle: true,
              description: true,
              material: {
                include: {
                  checklistItems: { orderBy: { orderIndex: 'asc' } },
                },
              },
            },
          },
        },
        orderBy: { evaluatedAt: 'desc' },
      });

      // 2. Fallback jika jenjang belum memiliki MaterialMonthlyTarget resmi: ambil dari materi progres bulan ini
      if (targetMaterialById.size === 0) {
        const periodProgressMats = studentAllProgress
          .filter((pr) => {
            const evalTime = pr.evaluatedAt ? new Date(pr.evaluatedAt).getTime() : null;
            return (
              evalTime !== null &&
              evalTime >= startDate.getTime() &&
              evalTime <= endDate.getTime() &&
              pr.checklistItem?.material?.isActive
            );
          })
          .map((pr) => pr.checklistItem!.material!);
        const sameGenMats = student.generationId
          ? periodProgressMats.filter((m) => m.targetGenerationId === student.generationId)
          : periodProgressMats;
        const chosenFallback = sameGenMats.length > 0 ? sameGenMats : periodProgressMats;
        for (const mat of chosenFallback) {
          if (!targetMaterialById.has(mat.id)) {
            targetMaterialById.set(mat.id, mat);
          }
        }
      }

      // 3. Fallback jika masih kosong: cari materi dengan kode bulan untuk jenjang santri
      if (targetMaterialById.size === 0) {
        const monthMaterials = await prisma.material.findMany({
          where: {
            isActive: true,
            ...(student.generationId ? { targetGenerationId: student.generationId } : {}),
            title: { contains: monthCode },
          },
          include: {
            checklistItems: { orderBy: { orderIndex: 'asc' } },
          },
          take: 4,
          orderBy: { createdAt: 'asc' },
        });

        for (const m of monthMaterials) {
          if (!targetMaterialById.has(m.id)) {
            targetMaterialById.set(m.id, m);
          }
        }
      }

      const finalTargetMaterials = Array.from(targetMaterialById.values());
      const progressEntries: ExportRecapProgressEntry[] = studentAllProgress
        .filter((p) => p.checklistItem && p.checklistItem.material)
        .map((p) => {
          const isDone = p.isCompleted || p.status === 'COMPLETED';
          const normalizedStatus: ExportRecapProgressEntry['status'] = isDone
            ? 'COMPLETED'
            : p.status === 'IN_PROGRESS'
              ? 'IN_PROGRESS'
              : 'NOT_STARTED';
          const evalTime = p.evaluatedAt ? new Date(p.evaluatedAt).getTime() : null;
          const isInSelectedPeriod =
            evalTime !== null && evalTime >= startDate.getTime() && evalTime <= endDate.getTime();
          return {
            checklistItemId: p.checklistItemId,
            itemTitle: p.checklistItem.itemTitle,
            itemDescription: p.checklistItem.description,
            materialId: p.checklistItem.material.id,
            materialTitle: p.checklistItem.material.title,
            materialDescription: p.checklistItem.material.description,
            isCompleted: isDone,
            status: normalizedStatus,
            isInSelectedPeriod,
          };
        })
        .filter((e) => e.status !== 'NOT_STARTED');

      const ssotBreakdown = computeStudentMaterialProgressBreakdown(
        finalTargetMaterials.map((m) => ({
          id: m.id,
          title: m.title,
          description: m.description,
          checklistItems: (m.checklistItems || []).map((c: any) => ({
            id: c.id,
            itemTitle: c.itemTitle,
            description: c.description,
          })),
        })),
        progressEntries,
        0.5
      );

      const completedChecklistSet = new Set(
        progressEntries.filter((p) => p.isCompleted).map((p) => p.checklistItemId)
      );

      const materials: MonthlyMaterialItem[] = finalTargetMaterials.map((mat) => {
        const items: MonthlyChecklistItem[] = mat.checklistItems.map((chk: any) => ({
          id: chk.id,
          itemTitle: chk.itemTitle,
          pointsWeight: chk.pointsWeight,
          isCompleted: completedChecklistSet.has(chk.id),
        }));

        const isMatCompleted = items.length > 0 && items.every((i) => i.isCompleted);

        return {
          id: mat.id,
          title: mat.title,
          category: classifyCurriculumCategory('', mat.title),
          isCompleted: isMatCompleted,
          checklistItems: items,
        };
      });

      const totalTargetMaterials = materials.length;
      const completedTargetMaterials = materials.filter((m) => m.isCompleted).length;
      const totalChecklistItems = ssotBreakdown.totalTargetItems;
      const completedChecklistItems = ssotBreakdown.completedItemsCount;
      const masteryPercentage = ssotBreakdown.curriculumRate;

      const perfResult = categorizeStudentPerformance({
        attendanceTotal: totalSessions,
        attendanceRate: attendancePercentage,
        attendedCount: attended,
        alpaCount: absent,
        curriculumRate: masteryPercentage,
        curriculumTargetCount: totalChecklistItems,
        curriculumCompletedCount: completedChecklistItems,
        characterScore: charScores.averageCombined,
        characterSource: charScores.source,
        evaluatedCount: evalCount,
        unitConductedSessionsCount: totalSessions,
      });
      const performanceLabel: 'Unggul' | 'Stabil' | 'Perlu Dibina' =
        perfResult.status === 'TOP'
          ? 'Unggul'
          : perfResult.status === 'STABLE'
            ? 'Stabil'
            : 'Perlu Dibina';

      let curriculumPredicate = 'Cukup (C)';
      if (masteryPercentage >= 85) curriculumPredicate = 'Sangat Baik (A)';
      else if (masteryPercentage >= 70) curriculumPredicate = 'Baik (B)';
      else if (masteryPercentage < 50) curriculumPredicate = 'Perlu Pendampingan (D)';

      // F. 6 Thobiat Luhur (Karakter Islami Institusional - SSOT dengan Penalti Alpa)
      const scoreRukun = averageAdab;
      const scoreKompak = attendancePercentage;
      const scoreKerjasama = averageKeaktifan;
      const physicalAttended = onTime + late;
      const scoreJujur = physicalAttended > 0 ? Math.round((onTime / physicalAttended) * 100) : 0;
      const scoreAmanah = masteryPercentage;
      const scoreMujhidMuzhid = Math.round(
        scoreRukun * 0.35 + scoreKompak * 0.35 + scoreAmanah * 0.30
      );

      const thobiatLuhur: ThobiatLuhurItem[] = [
        {
          key: 'rukun',
          label: 'Rukun',
          score: scoreRukun,
          description: 'Kerukunan & budi pekerti sesama santri',
        },
        {
          key: 'kompak',
          label: 'Kompak',
          score: scoreKompak,
          description: 'Kekompakan dalam kehadiran pengajian bersama',
        },
        {
          key: 'kerjasama',
          label: 'Kerjasama Baik',
          score: scoreKerjasama,
          description: 'Keaktifan & partisipasi dalam sesi halaqoh',
        },
        {
          key: 'jujur',
          label: 'Jujur',
          score: scoreJujur,
          description: 'Kedisiplinan & kejujuran waktu presensi',
        },
        {
          key: 'amanah',
          label: 'Amanah',
          score: scoreAmanah,
          description: 'Tanggung jawab penyelesaian target materi',
        },
        {
          key: 'mujhid_muzhid',
          label: 'Mujhid-Muzhid',
          score: scoreMujhidMuzhid,
          description: 'Kesungguhan & etos belajar Al-Qur’an & Hadits',
        },
      ];

      const compositeScore = Math.round(
        scoreRukun * 0.35 + scoreKerjasama * 0.25 + scoreKompak * 0.2 + scoreAmanah * 0.2
      );

      let characterPredicate = 'B';
      if (compositeScore >= 85) characterPredicate = 'A';
      else if (compositeScore < 70) characterPredicate = 'C';

      const studentNickname = getBaseDisplayName(student);

      // Catatan apresiasi & pembinaan wali kelas
      let teacherNote = teacherNotesList[0] || '';
      if (!teacherNote) {
        if (attendancePercentage >= 85 && masteryPercentage >= 70) {
          teacherNote = `Alhamdulillah, ananda ${studentNickname} menunjukkan kedisiplinan dan capaian materi yang sangat membanggakan di bulan ${MONTH_NAMES_ID[month - 1]}. Semoga terus istiqomah dan senantiasa berakhlaqul karimah.`;
        } else if (attendancePercentage >= 70) {
          teacherNote = `Ananda ${studentNickname} mengikuti pengajian dengan baik dan tertib. Diperlukan sedikit penguatan latihan mandiri di rumah agar materi yang belum tuntas dapat segera dikuasai.`;
        } else {
          teacherNote = `Ananda ${studentNickname} memiliki potensi yang baik. Mohon pendampingan dan motivasi dari Bapak/Ibu di rumah untuk meningkatkan kehadiran mengaji secara lebih tertib dan konsisten.`;
        }
      }

      studentsData.push({
        student: {
          id: student.id,
          fullName: student.fullName,
          nickname: student.nickname,
          gender: student.gender,
          avatarUrl: student.avatarUrl,
          organizationName: student.organization?.name || 'Kelompok Pengajian',
          generationName: student.generation?.name || 'Generasi Santri',
          className: studentClass?.name || null,
          homeroomTeacher: studentClass?.homeroomTeacher
            ? {
                fullName: studentClass.homeroomTeacher.fullName,
                nickname: studentClass.homeroomTeacher.nickname,
                phoneNumber: studentClass.homeroomTeacher.phoneNumber,
              }
            : null,
        },
        period: {
          month,
          year,
          monthName,
          formattedRangeDate,
          issueDate,
        },
        attendance: {
          totalSessions,
          attended,
          onTime,
          late,
          permission,
          sick,
          absent,
          percentage: attendancePercentage,
          statusColor,
          streakDays: student.gamification?.currentStreakDays || 0,
          weeklyTrend,
        },
        curriculum: {
          totalTargetMaterials,
          completedTargetMaterials,
          totalChecklistItems,
          completedChecklistItems,
          masteryPercentage,
          predicate: curriculumPredicate,
          materials,
        },
        character: {
          averageAdab,
          averageKeaktifan,
          compositeScore,
          predicate: characterPredicate,
          thobiatLuhur,
          teacherNote,
        },
        gamification: {
          totalPoints: student.gamification?.totalPoints || 0,
          level: student.gamification?.level || 1,
        },
        performanceStatus: perfResult.status,
        performanceLabel,
      });
    }

    return {
      success: true,
      month,
      year,
      studentsData,
    };
  } catch (err: any) {
    console.error('Error fetching monthly evaluation data:', err);
    return {
      success: false,
      error: 'Terjadi kesalahan sistem saat memproses lembar evaluasi bulanan.',
    };
  }
}
