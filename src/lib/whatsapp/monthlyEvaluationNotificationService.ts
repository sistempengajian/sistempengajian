import prisma from '@/lib/prisma';
import { whatsAppClient } from './WhatsAppClient';
import { createEvaluationToken } from '@/lib/studentEvaluationToken';
import { SendMessageResult } from './types';
import { formatParentSalutation } from './utils';
import {
  getJakartaDateParts,
  getMonthDaysCount,
  makeJakartaDayStart,
  makeJakartaDayEnd,
  getMaterialBaseKey,
  countEquivalentPresent,
  calculateCharacterScoresWithPenalty,
  doesScheduleApplyToStudent,
} from '@/lib/analytics-ssot';
import {
  buildDisambiguatedDisplayNameMap,
  getBaseDisplayName,
} from '@/lib/student-name';

function getBaseAppUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return 'http://localhost:3000';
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

export interface SendEvaluationNotificationParams {
  parentPhone: string;
  parentName: string;
  parentGender?: string | null;
  relationshipType?: string | null;
  parentUserId?: string;
  studentIds: string[];
  month: number;
  year: number;
  studentsSummary: Array<{
    studentName: string;
    className?: string | null;
    attendanceRate: number;
    attendedSessions: number;
    totalSessions: number;
    masteryPercentage: number;
    adabScore: number;
  }>;
}

/**
 * 1. Membuat URL resmi Lembar Evaluasi Bulanan Santri berbasis token zero-login
 */
export function generateEvaluationUrl(studentIds: string[], month: number, year: number): string {
  const token = createEvaluationToken({
    studentIds,
    month,
    year,
    expiresInDays: 45,
  });

  const baseUrl = getBaseAppUrl();
  return `${baseUrl}/evaluasi/${token}`;
}

/**
 * 2. Mengirimkan Notifikasi Lembar Evaluasi Bulanan Santri ke Nomor WhatsApp Orang Tua
 * Mendukung konsolidasi multi-anak dalam 1 pesan terpadu
 */
export async function sendMonthlyEvaluationNotification(
  params: SendEvaluationNotificationParams
): Promise<SendMessageResult> {
  const {
    parentPhone,
    parentName,
    parentGender,
    relationshipType,
    parentUserId,
    studentIds,
    month,
    year,
    studentsSummary,
  } = params;

  const monthLabel = `${MONTH_NAMES_ID[month - 1]} ${year}`;
  const evaluationUrl = generateEvaluationUrl(studentIds, month, year);

  // Buat ringkasan per anak
  const childrenTextBlocks = studentsSummary
    .map((s, idx) => {
      const childNum =
        studentsSummary.length > 1
          ? `*${idx + 1}. Ananda ${s.studentName}*`
          : `*Ananda ${s.studentName}*`;
      const classStr = s.className ? ` (${s.className})` : '';
      return `${childNum}${classStr}
• Kehadiran: *${s.attendanceRate}%* (${s.attendedSessions}/${s.totalSessions} Sesi)
• Capaian Materi: *${s.masteryPercentage}% Tuntas*
• Nilai Adab & Keaktifan: *${s.adabScore}/100*`;
    })
    .join('\n\n');

  const studentNamesList = studentsSummary.map((s) => s.studentName).join(' & ');
  const sapaanOrtu = formatParentSalutation(parentName, parentGender, relationshipType);

  const messageText = `Assalamu'alaikum Warahmatullahi Wabarakatuh,
Yth. *${sapaanOrtu}* - Wali dari Ananda ${studentNamesList}.

Berikut ringkasan Lembar Evaluasi & Capaian Mengaji Ananda selama bulan *${monthLabel}*:

${childrenTextBlocks}

📊 *Buka Lembar Evaluasi Digital Resmi (Tanpa Login):*
${evaluationUrl}

_Fitur: Dilengkapi grafik perkembangan adab, rincian materi, serta opsi cetak/unduh format dokumen A4 Lanskap._

Alhamdulillah Jazakumullahu Khairan atas bimbingan dan doa Bapak/Ibu di rumah.
— *Pengurus & Ustadz Pembina Pengajian*`;

  return whatsAppClient.sendMessage({
    to: parentPhone,
    recipientName: parentName,
    recipientUserId: parentUserId,
    messageType: 'REPORT_CARD',
    message: messageText,
    referenceId: studentIds[0],
  });
}

/**
 * 3. Dispatch Evaluasi Bulanan Otomatis dengan Konsolidasi Multi-Anak
 * Jika 2+ santri memiliki nomor WA orang tua yang sama, satukan ke dalam 1 token & 1 pesan WhatsApp!
 */
export async function dispatchMonthlyEvaluationsForStudents({
  studentIds,
  month,
  year,
}: {
  studentIds: string[];
  month: number;
  year: number;
}) {
  if (!studentIds || studentIds.length === 0) {
    return { success: false, error: 'Tidak ada santri yang dipilih.' };
  }

  // 1. Ambil relasi orang tua dari seluruh santri yang dipilih
  const relations = await prisma.studentParentRelation.findMany({
    where: {
      studentUserId: { in: studentIds },
    },
    include: {
      parent: {
        select: {
          id: true,
          fullName: true,
          nickname: true,
          phoneNumber: true,
          gender: true,
        },
      },
      student: {
        select: {
          id: true,
          fullName: true,
          nickname: true,
          generationId: true,
          organizationId: true,
        },
      },
    },
  });

  // Ambil kelas pembina untuk nama kelas
  const genIds = Array.from(new Set(relations.map((r) => r.student.generationId).filter(Boolean))) as string[];
  const classes = await prisma.class.findMany({
    where: {
      generationId: { in: genIds },
    },
    select: { name: true, generationId: true, organizationId: true },
  });

  const getClassName = (generationId?: string | null, organizationId?: string | null) => {
    if (!generationId) return null;
    const match = classes.find(
      (c) => c.generationId === generationId && (!organizationId || c.organizationId === organizationId)
    );
    return match?.name || null;
  };

  // 2. Petakan pengelompokan berdasarkan Nomor HP Orang Tua
  const groupedByParent = new Map<
    string,
    {
      parentPhone: string;
      parentName: string;
      parentGender?: string | null;
      parentUserId?: string;
      relationshipType?: string | null;
      students: Array<{
        id: string;
        fullName: string;
        nickname?: string | null;
        className?: string | null;
      }>;
    }
  >();

  for (const rel of relations) {
    const parentPhone = rel.parent.phoneNumber;
    if (!parentPhone || parentPhone.trim().length < 6) continue;

    const cleanPhone = parentPhone.replace(/[^0-9]/g, '');
    const existing = groupedByParent.get(cleanPhone);
    const className = getClassName(rel.student.generationId, rel.student.organizationId);

    if (existing) {
      if (!existing.students.some((s) => s.id === rel.student.id)) {
        existing.students.push({
          id: rel.student.id,
          fullName: rel.student.fullName,
          nickname: rel.student.nickname,
          className,
        });
      }
    } else {
      groupedByParent.set(cleanPhone, {
        parentPhone: cleanPhone,
        parentName: getBaseDisplayName(rel.parent),
        parentGender: rel.parent.gender,
        parentUserId: rel.parent.id,
        relationshipType: rel.relationshipType,
        students: [
          {
            id: rel.student.id,
            fullName: rel.student.fullName,
            nickname: rel.student.nickname,
            className,
          },
        ],
      });
    }
  }

  // Fallback: Jika santri belum ditautkan di StudentParentRelation, cek nomor santri/profil
  const mappedStudentIds = new Set(
    Array.from(groupedByParent.values()).flatMap((g) => g.students.map((s) => s.id))
  );

  const unlinkedStudentIds = studentIds.filter((id) => !mappedStudentIds.has(id));
  if (unlinkedStudentIds.length > 0) {
    const unlinkedStudents = await prisma.user.findMany({
      where: { id: { in: unlinkedStudentIds } },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        phoneNumber: true,
        gender: true,
        generationId: true,
        organizationId: true,
      },
    });

    for (const u of unlinkedStudents) {
      if (!u.phoneNumber || u.phoneNumber.trim().length < 6) continue;
      const cleanPhone = u.phoneNumber.replace(/[^0-9]/g, '');
      const className = getClassName(u.generationId, u.organizationId);

      if (!groupedByParent.has(cleanPhone)) {
        groupedByParent.set(cleanPhone, {
          parentPhone: cleanPhone,
          parentName: `Wali ${getBaseDisplayName(u)}`,
          students: [
            {
              id: u.id,
              fullName: u.fullName,
              nickname: u.nickname,
              className,
            },
          ],
        });
      }
    }
  }

  // 3. Eksekusi pengiriman untuk setiap orang tua (Konsolidasi Multi-Anak) dengan metrik SSOT riil
  const startDate = makeJakartaDayStart(year, month, 1);
  const lastDayOfMonth = getMonthDaysCount(year, month);
  const endDate = makeJakartaDayEnd(year, month, lastDayOfMonth);
  const now = new Date();

  const allTargetStudentIds = Array.from(
    new Set(Array.from(groupedByParent.values()).flatMap((g) => g.students.map((s) => s.id)))
  );

  // Batch lookup profil santri, organisasi induk, kelas, dan jadwal terlaksana dalam WIB
  const [studentsMeta, allOrgsRaw] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: allTargetStudentIds } },
      select: { id: true, organizationId: true, generationId: true },
    }),
    prisma.organization.findMany({ select: { id: true, parentId: true } }),
  ]);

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

  const studentMetaMap = new Map(studentsMeta.map((s) => [s.id, s]));
  const metaOrgIds = Array.from(new Set(studentsMeta.map((s) => s.organizationId).filter(Boolean))) as string[];
  const metaGenIds = Array.from(new Set(studentsMeta.map((s) => s.generationId).filter(Boolean))) as string[];
  const ancestorOrgIds = Array.from(new Set(metaOrgIds.flatMap((id) => getOrgAncestors(id))));

  const matchingClasses =
    metaOrgIds.length > 0 && metaGenIds.length > 0
      ? await prisma.class.findMany({
          where: { organizationId: { in: metaOrgIds }, generationId: { in: metaGenIds } },
          select: { id: true, organizationId: true, generationId: true },
        })
      : [];

  const studentClassIdsMap = new Map<string, string[]>();
  studentsMeta.forEach((s) => {
    const ids = matchingClasses
      .filter((c) => c.organizationId === s.organizationId && c.generationId === s.generationId)
      .map((c) => c.id);
    studentClassIdsMap.set(s.id, ids);
  });
  const allClassIds = Array.from(new Set(matchingClasses.map((c) => c.id)));

  const [conductedSchedulesRaw, monthlyTargetsRaw, evaluationsRaw, periodProgressRaw, cumulativeProgressRaw] =
    await Promise.all([
      prisma.schedule.findMany({
        where: {
          status: { not: 'CANCELLED' },
          OR: [{ approvalStatus: null }, { approvalStatus: 'APPROVED' }],
          startTime: { gte: startDate, lte: endDate },
          AND: [
            {
              OR: [
                { attendanceSessions: { some: { records: { some: { studentId: { in: allTargetStudentIds } } } } } },
                ...(allClassIds.length > 0
                  ? [{ classId: { in: allClassIds } }, { targetClasses: { some: { classId: { in: allClassIds } } } }]
                  : []),
                ...(metaGenIds.length > 0
                  ? [{ targetGenerations: { some: { generationId: { in: metaGenIds } } } }]
                  : []),
                ...(ancestorOrgIds.length > 0
                  ? [
                      {
                        classId: null,
                        targetClasses: { none: {} },
                        targetGenerations: { none: {} },
                        organizationId: { in: ancestorOrgIds },
                      },
                    ]
                  : []),
              ],
            },
          ],
        },
        select: {
          id: true,
          status: true,
          startTime: true,
          classId: true,
          organizationId: true,
          targetClasses: { select: { classId: true } },
          targetGenerations: { select: { generationId: true } },
          attendanceSessions: {
            select: {
              records: {
                where: { studentId: { in: allTargetStudentIds } },
                select: { studentId: true, status: true },
              },
            },
            orderBy: { openedAt: 'desc' },
          },
        },
      }),
      metaGenIds.length > 0
        ? prisma.materialMonthlyTarget.findMany({
            where: { generationId: { in: metaGenIds }, month, year, isActive: true },
            include: {
              material: {
                include: { checklistItems: { select: { id: true }, orderBy: { orderIndex: 'asc' } } },
              },
            },
          })
        : Promise.resolve([]),
      prisma.studentEvaluation.findMany({
        where: {
          studentId: { in: allTargetStudentIds },
          schedule: { status: { not: 'CANCELLED' }, startTime: { gte: startDate, lte: endDate } },
        },
        select: { studentId: true, adabScore: true, keaktifanScore: true },
      }),
      prisma.materialChecklistProgress.findMany({
        where: {
          studentId: { in: allTargetStudentIds },
          evaluatedAt: { gte: startDate, lte: endDate },
        },
        select: {
          studentId: true,
          checklistItem: {
            select: {
              material: {
                select: {
                  id: true,
                  title: true,
                  isActive: true,
                  checklistItems: { select: { id: true } },
                },
              },
            },
          },
        },
      }),
      prisma.materialChecklistProgress.findMany({
        where: { studentId: { in: allTargetStudentIds }, isCompleted: true },
        select: { studentId: true, checklistItemId: true },
      }),
    ]);

  const conductedSchedules = conductedSchedulesRaw.filter(
    (s) => s.status === 'COMPLETED' || s.status === 'ACTIVE' || s.startTime <= now
  );

  const results = [];
  for (const group of groupedByParent.values()) {
    const groupStudentIds = group.students.map((s) => s.id);

    const studentsSummary = await Promise.all(
      group.students.map(async (st) => {
        const meta = studentMetaMap.get(st.id);
        const studentClassIds = studentClassIdsMap.get(st.id) || [];
        const studentOrgAncestors = getOrgAncestors(meta?.organizationId);

        const applicableSchedules = conductedSchedules.filter((sched) =>
          doesScheduleApplyToStudent(sched, {
            id: st.id,
            generationId: meta?.generationId,
            classIds: studentClassIds,
            orgAncestors: studentOrgAncestors,
          })
        );

        let onTime = 0;
        let late = 0;
        let permission = 0;
        let sick = 0;
        let absent = 0;
        let totalRecordedOrMatched = 0;

        if (applicableSchedules.length > 0) {
          for (const sched of applicableSchedules) {
            const rec = sched.attendanceSessions.flatMap((s) => s.records).find((r) => r.studentId === st.id);
            const status = rec ? rec.status : 'ALPA';
            if (status === 'HADIR') onTime++;
            else if (status === 'TERLAMBAT') late++;
            else if (status === 'IZIN') permission++;
            else if (status === 'SAKIT') sick++;
            else if (status === 'ALPA') absent++;
          }
          totalRecordedOrMatched = applicableSchedules.length;
        } else {
          const directRecords = await prisma.attendanceRecord.findMany({
            where: {
              studentId: st.id,
              session: { createdAt: { gte: startDate, lte: endDate } },
            },
            select: { status: true },
          });
          totalRecordedOrMatched = directRecords.length;
          directRecords.forEach((r) => {
            if (r.status === 'HADIR') onTime++;
            else if (r.status === 'TERLAMBAT') late++;
            else if (r.status === 'IZIN') permission++;
            else if (r.status === 'SAKIT') sick++;
            else if (r.status === 'ALPA') absent++;
          });
        }

        const totalSessions = totalRecordedOrMatched;
        const attended = countEquivalentPresent({
          hadir: onTime,
          terlambat: late,
          izin: permission,
          sakit: sick,
        });
        const attendanceRate = totalSessions > 0 ? Math.round((attended / totalSessions) * 100) : 0;

        // Kurikulum riil: irisan target bulanan + materi aktif periode ini (dengan deduplikasi getMaterialBaseKey)
        const targetMatMap = new Map<string, Array<{ id: string }>>();
        periodProgressRaw
          .filter((p) => p.studentId === st.id && p.checklistItem?.material?.isActive)
          .forEach((p) => {
            const mat = p.checklistItem!.material!;
            const key = getMaterialBaseKey(mat.title);
            if (!targetMatMap.has(key)) targetMatMap.set(key, mat.checklistItems);
          });
        monthlyTargetsRaw
          .filter((t) => (!meta?.generationId || t.generationId === meta.generationId) && t.material?.isActive)
          .forEach((t) => {
            const key = getMaterialBaseKey(t.material!.title);
            if (!targetMatMap.has(key)) targetMatMap.set(key, t.material!.checklistItems);
          });

        const completedSet = new Set(
          cumulativeProgressRaw.filter((p) => p.studentId === st.id).map((p) => p.checklistItemId)
        );
        const allTargetItems = Array.from(targetMatMap.values()).flat();
        const completedTargetCount = allTargetItems.filter((i) => completedSet.has(i.id)).length;
        const masteryPercentage =
          allTargetItems.length > 0
            ? Math.min(100, Math.round((completedTargetCount / allTargetItems.length) * 100))
            : 0;

        // Adab & Keaktifan SSOT dengan penalti Alpa
        const evals = evaluationsRaw.filter((e) => e.studentId === st.id);
        const totalAdab = evals.reduce((acc, e) => acc + e.adabScore, 0);
        const totalKeaktifan = evals.reduce((acc, e) => acc + e.keaktifanScore, 0);
        const charScores = calculateCharacterScoresWithPenalty({
          totalAdab,
          totalKeaktifan,
          evaluatedCount: evals.length,
          totalSessions,
          onTimeCount: onTime,
          attendedCount: attended,
          excusedCount: permission + sick,
          absentCount: absent,
        });

        const groupStudentDisplayMap = buildDisambiguatedDisplayNameMap(group.students);
        return {
          studentName:
            groupStudentDisplayMap.get(st.id) || getBaseDisplayName(st),
          className: st.className,
          attendanceRate,
          attendedSessions: attended,
          totalSessions,
          masteryPercentage,
          adabScore: charScores.averageCombined,
        };
      })
    );

    const groupDisplayMap = buildDisambiguatedDisplayNameMap(group.students);
    const sendRes = await sendMonthlyEvaluationNotification({
      parentPhone: group.parentPhone,
      parentName: group.parentName,
      parentGender: group.parentGender,
      relationshipType: group.relationshipType,
      parentUserId: group.parentUserId,
      studentIds: groupStudentIds,
      month,
      year,
      studentsSummary,
    });

    results.push({
      parentPhone: group.parentPhone,
      parentName: group.parentName,
      studentCount: group.students.length,
      studentNames: group.students.map(
        (s) => groupDisplayMap.get(s.id) || getBaseDisplayName(s)
      ),
      success: sendRes.success,
      gatewayMessageId: sendRes.gatewayMessageId,
      error: sendRes.error,
    });
  }

  return {
    success: true,
    totalParents: groupedByParent.size,
    results,
  };
}

/**
 * 4. Helper Cepat untuk UI: Menghasilkan Link & Teks WhatsApp Siap Bagikan per Santri
 */
export async function getSingleStudentEvaluationShareData(
  studentId: string,
  targetMonth?: number,
  targetYear?: number
) {
  const jakartaNow = getJakartaDateParts(new Date());
  const month = targetMonth || jakartaNow.month;
  const year = targetYear || jakartaNow.year;

  const student = await prisma.user.findUnique({
    where: { id: studentId },
    include: {
      parents: {
        include: {
          parent: {
            select: { id: true, fullName: true, nickname: true, phoneNumber: true, gender: true },
          },
        },
      },
    },
  });

  if (!student) {
    return { success: false, error: 'Data santri tidak ditemukan.' };
  }

  // Cek apakah orang tua punya anak lain yang terdaftar
  const parentRelation = student.parents[0];
  let siblingStudentIds = [student.id];

  if (parentRelation) {
    const allChildrenOfParent = await prisma.studentParentRelation.findMany({
      where: { parentUserId: parentRelation.parent.id },
      select: { studentUserId: true },
    });
    siblingStudentIds = Array.from(new Set(allChildrenOfParent.map((c) => c.studentUserId)));
  }

  const studentDisplayName = getBaseDisplayName(student);
  const url = generateEvaluationUrl(siblingStudentIds, month, year);
  const parentPhone = parentRelation?.parent.phoneNumber || student.phoneNumber;
  const parentDisplayName = parentRelation?.parent
    ? getBaseDisplayName(parentRelation.parent)
    : null;
  const parentName = parentDisplayName || `Wali ${studentDisplayName}`;
  const monthLabel = `${MONTH_NAMES_ID[month - 1]} ${year}`;
  const sapaanOrtu = parentRelation
    ? formatParentSalutation(
        parentDisplayName || parentRelation.parent.fullName,
        parentRelation.parent.gender,
        parentRelation.relationshipType
      )
    : `Pak/Ibu ${parentName}`;

  const messageText = `Assalamu'alaikum Warahmatullahi Wabarakatuh,
Yth. ${sapaanOrtu} (Wali dari Ananda ${studentDisplayName}).

Berikut kami sampaikan Lembar Evaluasi & Capaian Belajar Mengaji ananda untuk periode *${monthLabel}*:

📊 *Buka Lembar Evaluasi Resmi (Langsung Tanpa Login):*
${url}

Alhamdulillah Jazakumullahu Khairan.
— *Pengurus Pengajian SiPanji*`;

  return {
    success: true,
    url,
    messageText,
    parentPhone: parentPhone ? parentPhone.replace(/[^0-9]/g, '') : null,
    parentName,
    studentName: studentDisplayName,
    monthLabel,
  };
}
