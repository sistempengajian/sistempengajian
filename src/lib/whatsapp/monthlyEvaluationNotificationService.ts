import prisma from '@/lib/prisma';
import { whatsAppClient } from './WhatsAppClient';
import { createEvaluationToken } from '@/lib/studentEvaluationToken';
import { SendMessageResult } from './types';
import {
  formatParentSalutation,
  resolveParentSalutationRelation,
  normalizePhoneNumber,
  getBaseAppUrl,
} from './utils';
import { sleepWithJitter } from './pacingUtils';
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
import {
  computeStudentMaterialProgressBreakdown,
  type ExportRecapProgressEntry,
} from '@/lib/curriculumClassification';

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

export type EvaluationReportStatusCode = 'TOP' | 'STABLE' | 'AT_RISK';

export interface EvaluationReportMessageChild {
  studentId?: string;
  studentName: string;
  className?: string | null;
  status: EvaluationReportStatusCode;
}

export interface BuildEvaluationReportMessageParams {
  parentName: string;
  parentGender?: string | null;
  relationshipType?: string | null;
  month: number;
  year: number;
  evaluationUrl: string;
  children: EvaluationReportMessageChild[];
}

export interface BulkEvaluationChildItem {
  studentId: string;
  fullName: string;
  className: string;
  generationName: string;
  organizationName: string;
  attendanceRate: number;
  curriculumRate: number;
  characterScore: number;
  status: EvaluationReportStatusCode;
  statusLabel: 'Unggul' | 'Stabil' | 'Perlu Dibina';
  isInSelectedScope: boolean;
}

export interface BulkEvaluationRecipientPreview {
  recipientKey: string;
  parentUserIds: string[];
  parentName: string;
  parentSalutation: string;
  parentPhone: string | null;
  relationshipType: 'AYAH' | 'IBU' | 'WALI' | null;
  hasPhone: boolean;
  alreadySent: boolean;
  lastSentAt?: string;
  lastSendStatus?: string;
  evaluationUrl: string;
  messageText: string;
  children: BulkEvaluationChildItem[];
}

export interface SendEvaluationNotificationParams {
  parentPhone: string;
  parentName: string;
  parentGender?: string | null;
  relationshipType?: string | null;
  parentUserId?: string;
  studentIds: string[];
  month: number;
  year: number;
  allowResend?: boolean;
  studentsSummary: Array<{
    studentName: string;
    className?: string | null;
    status?: EvaluationReportStatusCode;
    attendanceRate?: number;
    attendedSessions?: number;
    totalSessions?: number;
    masteryPercentage?: number;
    adabScore?: number;
  }>;
}

export function resolveEvaluationStatusLabel(
  status: EvaluationReportStatusCode
): 'Unggul' | 'Stabil' | 'Perlu Dibina' {
  if (status === 'TOP') return 'Unggul';
  if (status === 'STABLE') return 'Stabil';
  return 'Perlu Dibina';
}

export function buildEvaluationPeriodTemplateCode(month: number, year: number): string {
  return `EVAL_REPORT_${year}_${String(month).padStart(2, '0')}`;
}

export function buildEvaluationPeriodMagicToken(
  month: number,
  year: number,
  normalizedPhone: string,
  allowResend = false,
  batchId?: string,
  senderUserId?: string
): string {
  const base = `EVAL_REPORT:${year}-${String(month).padStart(2, '0')}:${normalizedPhone}`;
  const withResend = allowResend ? `${base}:resend:${Date.now()}` : base;
  const tags: string[] = [];
  if (batchId) tags.push(`b:${batchId}`);
  if (senderUserId) tags.push(`u:${senderUserId}`);
  return tags.length > 0 ? `${withResend}|${tags.join('|')}` : withResend;
}

export function parseEvaluationMagicTokenMeta(token?: string | null): {
  periodKey?: string;
  phone?: string;
  batchId?: string;
  senderUserId?: string;
} {
  if (!token || !token.startsWith('EVAL_REPORT:')) return {};
  const [mainPart, ...tagParts] = token.split('|');
  const colonParts = mainPart.split(':');
  const periodKey = colonParts[1];
  const phone = colonParts[2];
  let batchId: string | undefined;
  let senderUserId: string | undefined;
  for (const tag of tagParts) {
    if (tag.startsWith('b:')) batchId = tag.slice(2);
    else if (tag.startsWith('u:')) senderUserId = tag.slice(2);
  }
  return { periodKey, phone, batchId, senderUserId };
}

export function formatPeriodLabelFromTemplateCode(templateCode?: string | null): string {
  if (!templateCode) return '';
  const match = templateCode.match(/^EVAL_REPORT_(\d{4})_(\d{2})$/);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!year || month < 1 || month > 12) return '';
  return `${MONTH_NAMES_ID[month - 1]} ${year}`;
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
 * 2. Menyusun format pesan WA ringkas untuk Lembar Evaluasi Bulanan Santri:
 * - Salam & sapaan dinamis orang tua (`Bapak` / `Ibu` / `Bp./Ibu`)
 * - Daftar nama lengkap santri + kelas singkat & status rapor bold di baris terpisah
 * - 1 tautan evaluasi digital terpadu (multi-anak dapat di-switch pada 1 halaman)
 */
export function buildEvaluationReportWhatsAppMessage(
  params: BuildEvaluationReportMessageParams
): string {
  const {
    parentName,
    parentGender,
    relationshipType,
    month,
    year,
    evaluationUrl,
    children,
  } = params;

  const monthLabel = `${MONTH_NAMES_ID[month - 1]} ${year}`;
  const sapaanOrtu = formatParentSalutation(parentName, parentGender, relationshipType);
  const safeChildren =
    children.length > 0
      ? children
      : [{ studentName: 'Ananda', className: null, status: 'STABLE' as const }];

  const childrenTextBlocks = safeChildren
    .map((child, idx) => {
      const classSuffix = child.className ? ` (${child.className})` : '';
      const statusLabel = resolveEvaluationStatusLabel(child.status);
      const nameLine =
        safeChildren.length > 1
          ? `${idx + 1}. *${child.studentName}*${classSuffix}`
          : `*${child.studentName}*${classSuffix}`;
      return `${nameLine}\n— Status: *${statusLabel}*`;
    })
    .join('\n\n');

  const introLine =
    safeChildren.length > 1
      ? `Berikut kami sampaikan link Lembar Evaluasi Mengaji periode *${monthLabel}* atas nama ananda:`
      : `Berikut kami sampaikan link Lembar Evaluasi Mengaji periode *${monthLabel}* atas nama:`;

  const linkLine =
    safeChildren.length > 1
      ? `Buka seluruh rapor ananda pada 1 tautan berikut (dapat berpindah tab ananda):`
      : `Buka rapor lengkap pada tautan berikut (tanpa login):`;

  return `Assalamu'alaikum Warahmatullahi Wabarakatuh,
Yth. ${sapaanOrtu},

${introLine}
${childrenTextBlocks}

${linkLine}
${evaluationUrl}

Alhamdulillah Jazakumullahu Khairan.
— *Pengurus & Ustadz Pembina Pengajian*`;
}

/**
 * Mengirimkan 1 pesan Notifikasi Lembar Evaluasi Bulanan Santri ke WhatsApp Orang Tua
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
    allowResend = false,
    studentsSummary,
  } = params;

  const normalizedPhone = normalizePhoneNumber(parentPhone) || parentPhone.replace(/[^0-9]/g, '');
  const evaluationUrl = generateEvaluationUrl(studentIds, month, year);
  const messageText = buildEvaluationReportWhatsAppMessage({
    parentName,
    parentGender,
    relationshipType,
    month,
    year,
    evaluationUrl,
    children: studentsSummary.map((s) => ({
      studentName: s.studentName,
      className: s.className,
      status: s.status || 'STABLE',
    })),
  });

  return whatsAppClient.sendMessage({
    to: normalizedPhone,
    recipientName: parentName,
    recipientUserId: parentUserId,
    messageType: 'REPORT_CARD',
    templateCode: buildEvaluationPeriodTemplateCode(month, year),
    magicToken: buildEvaluationPeriodMagicToken(month, year, normalizedPhone, allowResend),
    message: messageText,
    referenceId: studentIds.join(',').slice(0, 250),
  });
}

function getOrgAncestorsFromMap(
  orgId: string | null | undefined,
  orgParentById: Map<string, string | null>
): string[] {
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
}

/**
 * SSOT Pengelompokan Orang Tua & Kalkulasi Metrik Bulanan Seluruh Anak Keluarga (Opsi A + Opsi B):
 * - Opsi A: Hormati preferensi `waPreferredParent`; Ayah & Ibu berbeda nomor menerima pesan terpisah,
 *   sedangkan relasi WALI atau nomor sama digabung memakai title `Bp./Ibu`.
 * - Opsi B: Tarik seluruh anak aktif milik orang tua yang terhubung di lembaga ke dalam 1 pesan & 1 link.
 * - Cek `WhatsAppMessageLog` periode terpilih agar tidak terjadi kirim dobel.
 */
async function resolveEvaluationRecipientGroups({
  seedStudentIds,
  month,
  year,
}: {
  seedStudentIds: string[];
  month: number;
  year: number;
}): Promise<BulkEvaluationRecipientPreview[]> {
  const uniqueSeedIds = Array.from(new Set(seedStudentIds.filter(Boolean)));
  if (uniqueSeedIds.length === 0) return [];

  const seedStudentSet = new Set(uniqueSeedIds);

  // 1. Ambil santri awal & relasi orang tuanya
  const seedStudentsRaw = await prisma.user.findMany({
    where: { id: { in: uniqueSeedIds } },
    select: {
      id: true,
      fullName: true,
      phoneNumber: true,
      waPreferredParent: true,
      organizationId: true,
      generationId: true,
      organization: { select: { name: true } },
      generation: { select: { name: true, minAge: true } },
      parents: {
        select: {
          relationshipType: true,
          parent: {
            select: {
              id: true,
              fullName: true,
              phoneNumber: true,
              gender: true,
              waPreferredParent: true,
            },
          },
        },
      },
    },
    orderBy: { fullName: 'asc' },
  });

  // 2. Terapkan Opsi A (`waPreferredParent`) untuk memilih akun orang tua yang sah
  const retainedParentIds = new Set<string>();
  const seedFallbackStudents: typeof seedStudentsRaw = [];

  interface ParentBucketBuilder {
    recipientKey: string;
    normalizedPhone: string | null;
    parentUserIds: Set<string>;
    parentNames: string[];
    parentGenders: Set<string>;
    relationTypes: Array<'AYAH' | 'IBU' | 'WALI'>;
    childrenById: Map<
      string,
      {
        id: string;
        fullName: string;
        organizationId: string | null;
        generationId: string | null;
        organizationName: string;
        generationName: string;
        generationMinAge: number;
        isInSelectedScope: boolean;
      }
    >;
  }

  const bucketsMap = new Map<string, ParentBucketBuilder>();

  const ensureBucket = (
    recipientKey: string,
    normalizedPhone: string | null,
    parentInfo: {
      userId?: string;
      fullName: string;
      gender?: string | null;
      relationshipType?: 'AYAH' | 'IBU' | 'WALI' | null;
    }
  ): ParentBucketBuilder => {
    let bucket = bucketsMap.get(recipientKey);
    if (!bucket) {
      bucket = {
        recipientKey,
        normalizedPhone,
        parentUserIds: new Set<string>(),
        parentNames: [],
        parentGenders: new Set<string>(),
        relationTypes: [],
        childrenById: new Map(),
      };
      bucketsMap.set(recipientKey, bucket);
    }
    if (parentInfo.userId) bucket.parentUserIds.add(parentInfo.userId);
    if (parentInfo.fullName && !bucket.parentNames.includes(parentInfo.fullName)) {
      bucket.parentNames.push(parentInfo.fullName);
    }
    if (parentInfo.gender) bucket.parentGenders.add(parentInfo.gender);
    if (parentInfo.relationshipType) bucket.relationTypes.push(parentInfo.relationshipType);
    return bucket;
  };

  for (const st of seedStudentsRaw) {
    let parentsToNotify = st.parents || [];
    if (st.waPreferredParent === 'AYAH') {
      const filtered = parentsToNotify.filter(
        (rel) => rel.relationshipType === 'AYAH' || rel.parent?.gender === 'MALE'
      );
      if (filtered.length > 0) parentsToNotify = filtered;
    } else if (st.waPreferredParent === 'IBU') {
      const filtered = parentsToNotify.filter(
        (rel) => rel.relationshipType === 'IBU' || rel.parent?.gender === 'FEMALE'
      );
      if (filtered.length > 0) parentsToNotify = filtered;
    }

    const retainedForStudent = parentsToNotify.filter((rel) => {
      const p = rel.parent;
      if (!p) return false;
      if (p.waPreferredParent === 'AYAH') {
        return rel.relationshipType === 'AYAH' || p.gender === 'MALE';
      }
      if (p.waPreferredParent === 'IBU') {
        return rel.relationshipType === 'IBU' || p.gender === 'FEMALE';
      }
      return true;
    });

    const chosenRelations = retainedForStudent.length > 0 ? retainedForStudent : parentsToNotify;

    if (chosenRelations.length === 0) {
      seedFallbackStudents.push(st);
      continue;
    }

    for (const rel of chosenRelations) {
      const p = rel.parent;
      if (!p) continue;
      retainedParentIds.add(p.id);

      const cleanPhone = normalizePhoneNumber(p.phoneNumber);
      const recipientKey = cleanPhone || `no-phone:${p.id}`;
      const bucket = ensureBucket(recipientKey, cleanPhone, {
        userId: p.id,
        fullName: p.fullName.trim(),
        gender: p.gender,
        relationshipType: rel.relationshipType,
      });

      bucket.childrenById.set(st.id, {
        id: st.id,
        fullName: st.fullName.trim(),
        organizationId: st.organizationId,
        generationId: st.generationId,
        organizationName: st.organization?.name || 'Kelompok',
        generationName: st.generation?.name || 'Santri',
        generationMinAge: st.generation?.minAge ?? 0,
        isInSelectedScope: true,
      });
    }
  }

  // 3. Opsi B: Tarik seluruh anak aktif milik orang tua yang terhubung (termasuk dari kelas lain di lembaga)
  if (retainedParentIds.size > 0) {
    const allFamilyRelations = await prisma.studentParentRelation.findMany({
      where: {
        parentUserId: { in: Array.from(retainedParentIds) },
        student: {
          status: 'ACTIVE',
          roles: { some: { role: 'SANTRI' } },
        },
      },
      include: {
        parent: {
          select: {
            id: true,
            fullName: true,
            phoneNumber: true,
            gender: true,
          },
        },
        student: {
          select: {
            id: true,
            fullName: true,
            waPreferredParent: true,
            organizationId: true,
            generationId: true,
            organization: { select: { name: true } },
            generation: { select: { name: true, minAge: true } },
          },
        },
      },
    });

    for (const rel of allFamilyRelations) {
      const p = rel.parent;
      const st = rel.student;
      if (!p || !st) continue;

      // Hormati preferensi anak saudara jika dia secara khusus memblokir Ayah/Ibu
      if (st.waPreferredParent === 'AYAH') {
        const matchesAyah = rel.relationshipType === 'AYAH' || p.gender === 'MALE';
        if (!matchesAyah) continue;
      } else if (st.waPreferredParent === 'IBU') {
        const matchesIbu = rel.relationshipType === 'IBU' || p.gender === 'FEMALE';
        if (!matchesIbu) continue;
      }

      const cleanPhone = normalizePhoneNumber(p.phoneNumber);
      const recipientKey = cleanPhone || `no-phone:${p.id}`;
      const bucket = ensureBucket(recipientKey, cleanPhone, {
        userId: p.id,
        fullName: p.fullName.trim(),
        gender: p.gender,
        relationshipType: rel.relationshipType,
      });

      if (!bucket.childrenById.has(st.id)) {
        bucket.childrenById.set(st.id, {
          id: st.id,
          fullName: st.fullName.trim(),
          organizationId: st.organizationId,
          generationId: st.generationId,
          organizationName: st.organization?.name || 'Kelompok',
          generationName: st.generation?.name || 'Santri',
          generationMinAge: st.generation?.minAge ?? 0,
          isInSelectedScope: seedStudentSet.has(st.id),
        });
      }
    }
  }

  // Fallback jika ada santri tanpa relasi StudentParentRelation sama sekali
  for (const st of seedFallbackStudents) {
    const cleanPhone = normalizePhoneNumber(st.phoneNumber);
    const recipientKey = cleanPhone || `no-phone:student:${st.id}`;
    const bucket = ensureBucket(recipientKey, cleanPhone, {
      fullName: `Wali ${st.fullName.trim()}`,
      relationshipType: 'WALI',
    });
    if (!bucket.childrenById.has(st.id)) {
      bucket.childrenById.set(st.id, {
        id: st.id,
        fullName: st.fullName.trim(),
        organizationId: st.organizationId,
        generationId: st.generationId,
        organizationName: st.organization?.name || 'Kelompok',
        generationName: st.generation?.name || 'Santri',
        generationMinAge: st.generation?.minAge ?? 0,
        isInSelectedScope: true,
      });
    }
  }

  // 4. Hitung status rapor bulanan (TOP / STABLE / AT_RISK) untuk seluruh anak pada bulan & tahun terpilih
  const allChildIds = Array.from(
    new Set(Array.from(bucketsMap.values()).flatMap((b) => Array.from(b.childrenById.keys())))
  );
  if (allChildIds.length === 0) return [];

  const startDate = makeJakartaDayStart(year, month, 1);
  const lastDayOfMonth = getMonthDaysCount(year, month);
  const endDate = makeJakartaDayEnd(year, month, lastDayOfMonth);
  const now = new Date();
  const monthLabel = `${MONTH_NAMES_ID[month - 1]} ${year}`;
  const periodTemplateCode = buildEvaluationPeriodTemplateCode(month, year);
  const periodMagicPrefix = `EVAL_REPORT:${year}-${String(month).padStart(2, '0')}:`;

  const [studentsMeta, allOrgsRaw] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: allChildIds } },
      select: { id: true, organizationId: true, generationId: true },
    }),
    prisma.organization.findMany({ select: { id: true, parentId: true } }),
  ]);

  const orgParentById = new Map(allOrgsRaw.map((o) => [o.id, o.parentId]));
  const studentMetaMap = new Map(studentsMeta.map((s) => [s.id, s]));
  const metaOrgIds = Array.from(
    new Set(studentsMeta.map((s) => s.organizationId).filter(Boolean))
  ) as string[];
  const metaGenIds = Array.from(
    new Set(studentsMeta.map((s) => s.generationId).filter(Boolean))
  ) as string[];
  const ancestorOrgIds = Array.from(
    new Set(metaOrgIds.flatMap((id) => getOrgAncestorsFromMap(id, orgParentById)))
  );

  const matchingClasses =
    metaOrgIds.length > 0 && metaGenIds.length > 0
      ? await prisma.class.findMany({
          where: { organizationId: { in: metaOrgIds }, generationId: { in: metaGenIds } },
          select: { id: true, name: true, organizationId: true, generationId: true },
        })
      : [];

  const studentClassIdsMap = new Map<string, string[]>();
  const studentClassNameMap = new Map<string, string>();
  studentsMeta.forEach((s) => {
    const matched = matchingClasses.filter(
      (c) => c.organizationId === s.organizationId && c.generationId === s.generationId
    );
    studentClassIdsMap.set(
      s.id,
      matched.map((c) => c.id)
    );
    if (matched[0]?.name) {
      studentClassNameMap.set(s.id, matched[0].name);
    }
  });
  const allClassIds = Array.from(new Set(matchingClasses.map((c) => c.id)));

  const monthCodeUpper = MONTH_NAMES_ID[month - 1].slice(0, 3).toUpperCase();

  const [
    conductedSchedulesRaw,
    monthlyTargetsRaw,
    allActiveMaterialsRaw,
    evaluationsRaw,
    allChecklistProgressRaw,
    sentLogsRaw,
  ] = await Promise.all([
    prisma.schedule.findMany({
      where: {
        status: { not: 'CANCELLED' },
        OR: [{ approvalStatus: null }, { approvalStatus: 'APPROVED' }],
        startTime: { gte: startDate, lte: endDate },
        AND: [
          {
            OR: [
              {
                attendanceSessions: {
                  some: { records: { some: { studentId: { in: allChildIds } } } },
                },
              },
              ...(allClassIds.length > 0
                ? [
                    { classId: { in: allClassIds } },
                    { targetClasses: { some: { classId: { in: allClassIds } } } },
                  ]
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
              where: { studentId: { in: allChildIds } },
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
              select: {
                id: true,
                title: true,
                description: true,
                targetGenerationId: true,
                isActive: true,
                checklistItems: {
                  select: { id: true, itemTitle: true, description: true },
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
          },
          orderBy: { orderIndex: 'asc' },
        })
      : Promise.resolve([]),
    prisma.material.findMany({
      where: { isActive: true },
      select: {
        id: true,
        title: true,
        description: true,
        targetGenerationId: true,
        checklistItems: {
          select: { id: true, itemTitle: true, description: true },
          orderBy: { orderIndex: 'asc' },
        },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.studentEvaluation.findMany({
      where: {
        studentId: { in: allChildIds },
        schedule: { status: { not: 'CANCELLED' }, startTime: { gte: startDate, lte: endDate } },
      },
      select: { studentId: true, adabScore: true, keaktifanScore: true },
    }),
    prisma.materialChecklistProgress.findMany({
      where: {
        studentId: { in: allChildIds },
        OR: [{ isCompleted: true }, { status: 'IN_PROGRESS' }],
      },
      select: {
        studentId: true,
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
              select: {
                id: true,
                title: true,
                description: true,
                targetGenerationId: true,
                isActive: true,
                checklistItems: {
                  select: { id: true, itemTitle: true, description: true },
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
          },
        },
      },
    }),
    prisma.whatsAppMessageLog.findMany({
      where: {
        messageType: 'REPORT_CARD',
        status: { in: ['SENT', 'DELIVERED', 'READ', 'SENDING', 'QUEUED'] },
        OR: [
          { templateCode: periodTemplateCode },
          { magicToken: { startsWith: periodMagicPrefix } },
          {
            AND: [
              { createdAt: { gte: startDate } },
              { messageBody: { contains: monthLabel } },
            ],
          },
        ],
      },
      select: {
        recipientPhone: true,
        magicToken: true,
        status: true,
        sentAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const conductedSchedules = conductedSchedulesRaw.filter(
    (s) => s.status === 'COMPLETED' || s.status === 'ACTIVE' || s.startTime <= now
  );

  // Peta log terkirim per nomor WA ternormalisasi (ambil dari magicToken jika tersedia agar akurat meski mode test override aktif)
  const sentByPhoneMap = new Map<string, { sentAt: Date; status: string }>();
  for (const log of sentLogsRaw) {
    const tokenMeta = parseEvaluationMagicTokenMeta(log.magicToken);
    const resolvedPhone = tokenMeta.phone ? normalizePhoneNumber(tokenMeta.phone) : null;
    const cleanPhone = resolvedPhone || normalizePhoneNumber(log.recipientPhone);
    if (!cleanPhone) continue;
    const prev = sentByPhoneMap.get(cleanPhone);
    const logTime = log.sentAt || log.createdAt;
    if (!prev || logTime > prev.sentAt) {
      sentByPhoneMap.set(cleanPhone, { sentAt: logTime, status: log.status });
    }
  }

  // Fallback query direct attendance jika tidak ada jadwal formal untuk santri tertentu
  const directAttendanceByStudentId = new Map<string, Array<{ status: string }>>();
  const studentsWithoutSchedules = allChildIds.filter((stId) => {
    const meta = studentMetaMap.get(stId);
    const stClassIds = studentClassIdsMap.get(stId) || [];
    const stOrgAnc = getOrgAncestorsFromMap(meta?.organizationId, orgParentById);
    return !conductedSchedules.some((sched) =>
      doesScheduleApplyToStudent(sched, {
        id: stId,
        generationId: meta?.generationId,
        classIds: stClassIds,
        orgAncestors: stOrgAnc,
      })
    );
  });
  if (studentsWithoutSchedules.length > 0) {
    const directRecs = await prisma.attendanceRecord.findMany({
      where: {
        studentId: { in: studentsWithoutSchedules },
        session: { createdAt: { gte: startDate, lte: endDate } },
      },
      select: { studentId: true, status: true },
    });
    for (const r of directRecs) {
      if (!directAttendanceByStudentId.has(r.studentId)) {
        directAttendanceByStudentId.set(r.studentId, []);
      }
      directAttendanceByStudentId.get(r.studentId)!.push({ status: r.status });
    }
  }

  // Kalkulasi status rapor tiap santri (SSOT: IN_PROGRESS = 0.5, target jenjang asli terkunci)
  const studentStatsById = new Map<
    string,
    {
      attendanceRate: number;
      curriculumRate: number;
      characterScore: number;
      status: EvaluationReportStatusCode;
      statusLabel: 'Unggul' | 'Stabil' | 'Perlu Dibina';
    }
  >();

  for (const stId of allChildIds) {
    const meta = studentMetaMap.get(stId);
    const studentClassIds = studentClassIdsMap.get(stId) || [];
    const studentOrgAncestors = getOrgAncestorsFromMap(meta?.organizationId, orgParentById);

    const applicableSchedules = conductedSchedules.filter((sched) =>
      doesScheduleApplyToStudent(sched, {
        id: stId,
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
    let totalSessions = 0;

    if (applicableSchedules.length > 0) {
      for (const sched of applicableSchedules) {
        const rec = sched.attendanceSessions
          .flatMap((s) => s.records)
          .find((r) => r.studentId === stId);
        const st = rec ? rec.status : 'ALPA';
        if (st === 'HADIR') onTime++;
        else if (st === 'TERLAMBAT') late++;
        else if (st === 'IZIN') permission++;
        else if (st === 'SAKIT') sick++;
        else if (st === 'ALPA') absent++;
      }
      totalSessions = applicableSchedules.length;
    } else {
      const directRecs = directAttendanceByStudentId.get(stId) || [];
      totalSessions = directRecs.length;
      directRecs.forEach((r) => {
        if (r.status === 'HADIR') onTime++;
        else if (r.status === 'TERLAMBAT') late++;
        else if (r.status === 'IZIN') permission++;
        else if (r.status === 'SAKIT') sick++;
        else if (r.status === 'ALPA') absent++;
      });
    }

    const attended = countEquivalentPresent({
      hadir: onTime,
      terlambat: late,
      izin: permission,
      sakit: sick,
    });
    const attendanceRate = totalSessions > 0 ? Math.round((attended / totalSessions) * 100) : 0;

    // Kurikulum SSOT
    const targetById = new Map<
      string,
      {
        id: string;
        title: string;
        description?: string | null;
        checklistItems: Array<{ id: string; itemTitle: string; description?: string | null }>;
      }
    >();

    monthlyTargetsRaw
      .filter(
        (t) =>
          (!meta?.generationId || t.generationId === meta.generationId) &&
          t.material &&
          t.material.isActive
      )
      .forEach((t) => {
        if (t.material && !targetById.has(t.material.id)) {
          targetById.set(t.material.id, t.material);
        }
      });

    const studentProgressRaw = allChecklistProgressRaw.filter((p) => p.studentId === stId);
    const progressEntries: ExportRecapProgressEntry[] = studentProgressRaw
      .filter((p) => p.checklistItem && p.checklistItem.material)
      .map((p) => {
        const isDone = p.isCompleted || p.status === 'COMPLETED';
        const normStatus: ExportRecapProgressEntry['status'] = isDone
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
          status: normStatus,
          isInSelectedPeriod,
        };
      })
      .filter((e) => e.status !== 'NOT_STARTED');

    if (targetById.size === 0) {
      const periodMats = studentProgressRaw
        .filter((p) => {
          const evalTime = p.evaluatedAt ? new Date(p.evaluatedAt).getTime() : null;
          return (
            evalTime !== null &&
            evalTime >= startDate.getTime() &&
            evalTime <= endDate.getTime() &&
            p.checklistItem?.material?.isActive
          );
        })
        .map((p) => p.checklistItem!.material!);
      const sameGenMats = meta?.generationId
        ? periodMats.filter((m) => m.targetGenerationId === meta.generationId)
        : periodMats;
      (sameGenMats.length > 0 ? sameGenMats : periodMats).forEach((m) => {
        if (!targetById.has(m.id)) targetById.set(m.id, m);
      });
    }

    if (targetById.size === 0) {
      allActiveMaterialsRaw
        .filter(
          (m) =>
            (!meta?.generationId || m.targetGenerationId === meta.generationId) &&
            new RegExp(`\\b${monthCodeUpper}`, 'i').test(m.title)
        )
        .slice(0, 4)
        .forEach((m) => {
          if (!targetById.has(m.id)) targetById.set(m.id, m);
        });
    }

    if (targetById.size === 0 && allActiveMaterialsRaw.length > 0) {
      const candidates = meta?.generationId
        ? allActiveMaterialsRaw.filter((m) => m.targetGenerationId === meta.generationId)
        : allActiveMaterialsRaw;
      const list = candidates.length > 0 ? candidates : allActiveMaterialsRaw;
      list.slice(0, Math.max(1, Math.ceil(list.length / 12))).forEach((m) => {
        if (!targetById.has(m.id)) targetById.set(m.id, m);
      });
    }

    const breakdown = computeStudentMaterialProgressBreakdown(
      Array.from(targetById.values()),
      progressEntries,
      0.5
    );

    // Karakter & Adab SSOT
    const evals = evaluationsRaw.filter((e) => e.studentId === stId);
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

    const perf = categorizeStudentPerformance({
      attendanceTotal: totalSessions,
      attendanceRate,
      attendedCount: attended,
      alpaCount: absent,
      curriculumRate: breakdown.curriculumRate,
      curriculumTargetCount: breakdown.totalTargetItems,
      curriculumCompletedCount: breakdown.completedItemsCount,
      characterScore: charScores.averageCombined,
      characterSource: charScores.source,
      evaluatedCount: evals.length,
      unitConductedSessionsCount: totalSessions,
    });

    studentStatsById.set(stId, {
      attendanceRate,
      curriculumRate: breakdown.curriculumRate,
      characterScore: charScores.averageCombined,
      status: perf.status,
      statusLabel: resolveEvaluationStatusLabel(perf.status),
    });
  }

  // 5. Susun daftar penerima terkelompok per orang tua / nomor WA tujuan
  const previews: BulkEvaluationRecipientPreview[] = [];

  for (const bucket of bucketsMap.values()) {
    const childrenArr = Array.from(bucket.childrenById.values()).sort((a, b) => {
      if (a.isInSelectedScope !== b.isInSelectedScope) {
        return a.isInSelectedScope ? -1 : 1;
      }
      if (a.generationMinAge !== b.generationMinAge) {
        return a.generationMinAge - b.generationMinAge;
      }
      return a.fullName.localeCompare(b.fullName);
    });

    const orderedChildIds = childrenArr.map((c) => c.id);
    const effectiveRelation = resolveParentSalutationRelation(
      bucket.relationTypes.map((r) => ({ relationshipType: r }))
    );
    const parentNameJoined =
      bucket.parentNames.length > 1
        ? bucket.parentNames.join(' & ')
        : bucket.parentNames[0] || 'Wali Santri';
    const parentGender =
      bucket.parentGenders.size === 1 ? Array.from(bucket.parentGenders)[0] : null;
    const parentSalutation = formatParentSalutation(
      parentNameJoined,
      parentGender,
      effectiveRelation
    );

    const evaluationUrl = generateEvaluationUrl(orderedChildIds, month, year);
    const childrenItems: BulkEvaluationChildItem[] = childrenArr.map((c) => {
      const stats = studentStatsById.get(c.id) || {
        attendanceRate: 0,
        curriculumRate: 0,
        characterScore: 0,
        status: 'STABLE' as const,
        statusLabel: 'Stabil' as const,
      };
      const shortClassLabel = studentClassNameMap.get(c.id) || c.generationName;
      return {
        studentId: c.id,
        fullName: c.fullName,
        className: shortClassLabel,
        generationName: c.generationName,
        organizationName: c.organizationName,
        attendanceRate: stats.attendanceRate,
        curriculumRate: stats.curriculumRate,
        characterScore: stats.characterScore,
        status: stats.status,
        statusLabel: stats.statusLabel,
        isInSelectedScope: c.isInSelectedScope,
      };
    });

    const messageText = buildEvaluationReportWhatsAppMessage({
      parentName: parentNameJoined,
      parentGender,
      relationshipType: effectiveRelation,
      month,
      year,
      evaluationUrl,
      children: childrenItems.map((c) => ({
        studentName: c.fullName,
        className: c.className,
        status: c.status,
      })),
    });

    const sentLog = bucket.normalizedPhone ? sentByPhoneMap.get(bucket.normalizedPhone) : undefined;

    previews.push({
      recipientKey: bucket.recipientKey,
      parentUserIds: Array.from(bucket.parentUserIds),
      parentName: parentNameJoined,
      parentSalutation,
      parentPhone: bucket.normalizedPhone,
      relationshipType: effectiveRelation,
      hasPhone: Boolean(bucket.normalizedPhone),
      alreadySent: Boolean(sentLog),
      lastSentAt: sentLog?.sentAt.toISOString(),
      lastSendStatus: sentLog?.status,
      evaluationUrl,
      messageText,
      children: childrenItems,
    });
  }

  // Urutkan: belum terkirim & punya WA dahulu -> sudah terkirim -> tanpa WA, lalu alfabetis ortu
  return previews.sort((a, b) => {
    const rank = (item: BulkEvaluationRecipientPreview) =>
      !item.hasPhone ? 2 : item.alreadySent ? 1 : 0;
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    return a.parentName.localeCompare(b.parentName);
  });
}

/**
 * 3. Preview Daftar Penerima Kirim Banyak Link Rapor (Dipisahkan per Orang Tua + Info Anak & Status Terkirim)
 */
export async function getBulkEvaluationSharePreview({
  studentIds,
  month,
  year,
}: {
  studentIds: string[];
  month: number;
  year: number;
}) {
  const monthLabel = `${MONTH_NAMES_ID[month - 1]} ${year}`;
  const recipients = await resolveEvaluationRecipientGroups({
    seedStudentIds: studentIds,
    month,
    year,
  });

  return {
    success: true as const,
    month,
    year,
    monthLabel,
    recipients,
  };
}

/**
 * 4. Dispatch Evaluasi Bulanan dengan Konsolidasi Multi-Anak & Anti Kirim Double
 */
export async function dispatchMonthlyEvaluationsForStudents({
  studentIds,
  selectedRecipientKeys,
  allowResend = false,
  month,
  year,
}: {
  studentIds: string[];
  selectedRecipientKeys?: string[];
  allowResend?: boolean;
  month: number;
  year: number;
}) {
  if (!studentIds || studentIds.length === 0) {
    return { success: false as const, error: 'Tidak ada santri yang dipilih.' };
  }

  const allGroups = await resolveEvaluationRecipientGroups({
    seedStudentIds: studentIds,
    month,
    year,
  });

  const targetKeySet =
    selectedRecipientKeys && selectedRecipientKeys.length > 0
      ? new Set(selectedRecipientKeys)
      : null;

  const targetGroups = allGroups.filter(
    (g) => g.hasPhone && g.parentPhone && (!targetKeySet || targetKeySet.has(g.recipientKey))
  );

  const results: Array<{
    recipientKey: string;
    parentPhone: string;
    parentName: string;
    studentCount: number;
    studentNames: string[];
    success: boolean;
    skippedAlreadySent?: boolean;
    gatewayMessageId?: string;
    error?: string;
  }> = [];

  for (let i = 0; i < targetGroups.length; i++) {
    const group = targetGroups[i];
    if (!group.parentPhone) continue;

    if (group.alreadySent && !allowResend) {
      results.push({
        recipientKey: group.recipientKey,
        parentPhone: group.parentPhone,
        parentName: group.parentName,
        studentCount: group.children.length,
        studentNames: group.children.map((c) => c.fullName),
        success: false,
        skippedAlreadySent: true,
        error: 'Sudah terkirim pada periode ini (dilewati untuk mencegah kirim ganda).',
      });
      continue;
    }

    const sendRes = await sendMonthlyEvaluationNotification({
      parentPhone: group.parentPhone,
      parentName: group.parentName,
      relationshipType: group.relationshipType,
      parentUserId: group.parentUserIds[0],
      studentIds: group.children.map((c) => c.studentId),
      month,
      year,
      allowResend,
      studentsSummary: group.children.map((c) => ({
        studentName: c.fullName,
        className: c.className,
        status: c.status,
      })),
    });

    results.push({
      recipientKey: group.recipientKey,
      parentPhone: group.parentPhone,
      parentName: group.parentName,
      studentCount: group.children.length,
      studentNames: group.children.map((c) => c.fullName),
      success: sendRes.success,
      gatewayMessageId: sendRes.gatewayMessageId,
      error: sendRes.error,
    });

    if (i < targetGroups.length - 1) {
      await sleepWithJitter(900, 1600);
    }
  }

  return {
    success: true as const,
    totalParents: targetGroups.length,
    results,
  };
}

/**
 * 5. Helper untuk UI Kirim Satuan: Menghasilkan Link, Status Terkirim & Teks WA Ringkas
 */
export async function getSingleStudentEvaluationShareData(
  studentId: string,
  targetMonth?: number,
  targetYear?: number
) {
  const jakartaNow = getJakartaDateParts(new Date());
  const month = targetMonth || jakartaNow.month;
  const year = targetYear || jakartaNow.year;
  const monthLabel = `${MONTH_NAMES_ID[month - 1]} ${year}`;

  const groups = await resolveEvaluationRecipientGroups({
    seedStudentIds: [studentId],
    month,
    year,
  });

  if (groups.length === 0) {
    return { success: false as const, error: 'Data santri tidak ditemukan.' };
  }

  const primaryGroup = groups.find((g) => g.hasPhone) || groups[0];
  const seedChild =
    primaryGroup.children.find((c) => c.studentId === studentId) || primaryGroup.children[0];

  return {
    success: true as const,
    url: primaryGroup.evaluationUrl,
    messageText: primaryGroup.messageText,
    parentPhone: primaryGroup.parentPhone,
    parentName: primaryGroup.parentSalutation,
    studentName: seedChild?.fullName || 'Santri',
    monthLabel,
    alreadySent: primaryGroup.alreadySent,
    lastSentAt: primaryGroup.lastSentAt,
    recipients: groups,
  };
}

export interface ReportCardQueueItemSummary {
  id: string;
  recipientName: string;
  recipientPhone: string;
  status: 'QUEUED' | 'SENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  errorMessage?: string | null;
  sentAt?: string | null;
  createdAt: string;
  childrenNames: string[];
}

export interface ReportCardQueueSummary {
  hasBatch: boolean;
  batchId: string;
  monthLabel: string;
  total: number;
  queuedCount: number;
  sendingCount: number;
  sentCount: number;
  failedCount: number;
  isRunning: boolean;
  items: ReportCardQueueItemSummary[];
}

/**
 * 6. Enqueue Massal Antrean Link Rapor ke WhatsAppMessageLog (Status QUEUED)
 * Mengembalikan respons < 1 detik agar user bebas berpindah halaman sementara worker mengirim bertahap.
 */
export async function enqueueMonthlyEvaluationReports({
  studentIds,
  selectedRecipientKeys,
  allowResend = false,
  month,
  year,
  senderUserId,
}: {
  studentIds: string[];
  selectedRecipientKeys?: string[];
  allowResend?: boolean;
  month: number;
  year: number;
  senderUserId: string;
}) {
  if (!studentIds || studentIds.length === 0) {
    return { success: false as const, error: 'Tidak ada santri yang dipilih.' };
  }

  const allGroups = await resolveEvaluationRecipientGroups({
    seedStudentIds: studentIds,
    month,
    year,
  });

  const targetKeySet =
    selectedRecipientKeys && selectedRecipientKeys.length > 0
      ? new Set(selectedRecipientKeys)
      : null;

  const targetGroups = allGroups.filter(
    (g) => g.hasPhone && g.parentPhone && (!targetKeySet || targetKeySet.has(g.recipientKey))
  );

  const batchId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date();
  const periodTemplateCode = buildEvaluationPeriodTemplateCode(month, year);
  const toQueueRows: Array<{
    recipientPhone: string;
    recipientName: string;
    recipientUserId: string | null;
    messageType: 'REPORT_CARD';
    templateCode: string;
    messageBody: string;
    status: 'QUEUED';
    magicToken: string;
    referenceId: string;
    scheduledFor: Date;
  }> = [];
  const skippedNames: string[] = [];

  for (const group of targetGroups) {
    if (!group.parentPhone) continue;
    if (group.alreadySent && !allowResend) {
      skippedNames.push(group.parentSalutation);
      continue;
    }

    toQueueRows.push({
      recipientPhone: group.parentPhone,
      recipientName: group.parentSalutation,
      recipientUserId: group.parentUserIds[0] || null,
      messageType: 'REPORT_CARD',
      templateCode: periodTemplateCode,
      messageBody: group.messageText,
      status: 'QUEUED',
      magicToken: buildEvaluationPeriodMagicToken(
        month,
        year,
        group.parentPhone,
        allowResend,
        batchId,
        senderUserId
      ),
      referenceId: group.children.map((c) => c.studentId).join(',').slice(0, 250),
      scheduledFor: now,
    });
  }

  if (toQueueRows.length > 0) {
    await prisma.whatsAppMessageLog.createMany({
      data: toQueueRows,
    });
  }

  return {
    success: true as const,
    batchId,
    enqueuedCount: toQueueRows.length,
    skippedCount: skippedNames.length,
    skippedNames,
    monthLabel: `${MONTH_NAMES_ID[month - 1]} ${year}`,
  };
}

/**
 * 7. Eksekutor Antrean Bertahap Server (Pilihan B):
 * Mengirim pesan QUEUED satu per satu dengan jeda acak (6-12 detik antar pesan) dan batas waktu batch 22 detik.
 * Tidak pernah menembakkan beberapa pesan sekaligus agar aman dari deteksi spam WhatsApp.
 */
export async function processQueuedReportCardBatch(options?: {
  maxDurationMs?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
  maxMessagesPerRun?: number;
}) {
  const maxDurationMs = options?.maxDurationMs ?? 22000;
  const minDelayMs = options?.minDelayMs ?? 6000;
  const maxDelayMs = options?.maxDelayMs ?? 12000;
  const maxMessagesPerRun = options?.maxMessagesPerRun ?? 5;
  const startTimeMs = Date.now();

  // Pulihkan baris SENDING yang menggantung > 2 menit (mis. karena serverless cutoff mendadak)
  const staleThreshold = new Date(Date.now() - 2 * 60 * 1000);
  await prisma.whatsAppMessageLog.updateMany({
    where: {
      messageType: 'REPORT_CARD',
      status: 'SENDING',
      sentAt: null,
      createdAt: { lt: staleThreshold },
      retryCount: { lt: 2 },
    },
    data: {
      status: 'QUEUED',
      retryCount: { increment: 1 },
    },
  });

  const queuedRows = await prisma.whatsAppMessageLog.findMany({
    where: {
      messageType: 'REPORT_CARD',
      status: 'QUEUED',
    },
    orderBy: [{ scheduledFor: 'asc' }, { createdAt: 'asc' }],
    take: maxMessagesPerRun,
    select: { id: true, recipientName: true, recipientPhone: true },
  });

  let processedCount = 0;
  let sentCount = 0;
  let failedCount = 0;
  let consecutiveErrors = 0;
  let circuitBreakerTripped = false;
  let cutoffReason: string | null = null;

  for (let i = 0; i < queuedRows.length; i++) {
    const elapsed = Date.now() - startTimeMs;
    if (elapsed >= maxDurationMs) {
      cutoffReason = 'TIME_BUDGET_REACHED';
      break;
    }

    if (consecutiveErrors >= 3) {
      circuitBreakerTripped = true;
      cutoffReason = 'CIRCUIT_BREAKER_TRIPPED';
      break;
    }

    const row = queuedRows[i];
    const res = await whatsAppClient.dispatchQueuedMessageLog(row.id);

    if (!res.skipped) {
      processedCount++;
      if (res.success) {
        sentCount++;
        consecutiveErrors = 0;
      } else {
        failedCount++;
        consecutiveErrors++;
      }
    }

    // Jeda acak 6-12 detik HANYA jika masih ada pesan berikutnya DAN sisa budget waktu cukup
    if (i < queuedRows.length - 1 && consecutiveErrors < 3) {
      const randomDelay =
        Math.floor(Math.random() * (maxDelayMs - minDelayMs + 1)) + minDelayMs;
      const currentElapsed = Date.now() - startTimeMs;
      if (currentElapsed + randomDelay > maxDurationMs) {
        cutoffReason = 'DELAY_WOULD_EXCEED_BUDGET';
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, randomDelay));
    }
  }

  const remainingQueuedCount = await prisma.whatsAppMessageLog.count({
    where: {
      messageType: 'REPORT_CARD',
      status: 'QUEUED',
    },
  });

  return {
    success: true as const,
    processedCount,
    sentCount,
    failedCount,
    remainingQueuedCount,
    circuitBreakerTripped,
    cutoffReason,
    elapsedMs: Date.now() - startTimeMs,
  };
}

/**
 * 8. Mengambil ringkasan antrean terbaru milik pengguna (untuk Mini Header Widget + Panel Detail)
 */
export async function getReportCardQueueSummaryForUser(
  userId: string
): Promise<ReportCardQueueSummary> {
  const emptySummary: ReportCardQueueSummary = {
    hasBatch: false,
    batchId: '',
    monthLabel: '',
    total: 0,
    queuedCount: 0,
    sendingCount: 0,
    sentCount: 0,
    failedCount: 0,
    isRunning: false,
    items: [],
  };

  const recentLogs = await prisma.whatsAppMessageLog.findMany({
    where: {
      messageType: 'REPORT_CARD',
      magicToken: { contains: `|u:${userId}` },
      OR: [
        { status: { in: ['QUEUED', 'SENDING'] } },
        { createdAt: { gte: new Date(Date.now() - 48 * 60 * 60 * 1000) } },
      ],
    },
    select: {
      id: true,
      recipientName: true,
      recipientPhone: true,
      status: true,
      errorMessage: true,
      sentAt: true,
      createdAt: true,
      templateCode: true,
      magicToken: true,
      referenceId: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 300,
  });

  if (recentLogs.length === 0) return emptySummary;

  // Prioritaskan batch yang masih aktif berjalan (QUEUED/SENDING), jika tidak ada ambil batch terbaru
  const activeLog = recentLogs.find((l) => l.status === 'QUEUED' || l.status === 'SENDING');
  const chosenMeta = parseEvaluationMagicTokenMeta((activeLog || recentLogs[0]).magicToken);
  const targetBatchId = chosenMeta.batchId;
  if (!targetBatchId) return emptySummary;

  const batchLogs = recentLogs
    .filter((l) => parseEvaluationMagicTokenMeta(l.magicToken).batchId === targetBatchId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  if (batchLogs.length === 0) return emptySummary;

  // Resolve nama-nama anak dari referenceId
  const allChildIds = Array.from(
    new Set(
      batchLogs.flatMap((l) =>
        (l.referenceId || '')
          .split(',')
          .map((id) => id.trim())
          .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
      )
    )
  );
  const students =
    allChildIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: allChildIds } },
          select: { id: true, fullName: true },
        })
      : [];
  const childNameById = new Map(students.map((s) => [s.id, s.fullName]));

  let queuedCount = 0;
  let sendingCount = 0;
  let sentCount = 0;
  let failedCount = 0;

  const items: ReportCardQueueItemSummary[] = batchLogs.map((l) => {
    if (l.status === 'QUEUED') queuedCount++;
    else if (l.status === 'SENDING') sendingCount++;
    else if (l.status === 'SENT' || l.status === 'DELIVERED' || l.status === 'READ') sentCount++;
    else if (l.status === 'FAILED') failedCount++;

    const childrenNames = (l.referenceId || '')
      .split(',')
      .map((id) => childNameById.get(id.trim()))
      .filter((name): name is string => Boolean(name));

    return {
      id: l.id,
      recipientName: l.recipientName || 'Orang Tua/Wali',
      recipientPhone: l.recipientPhone,
      status: l.status,
      errorMessage: l.errorMessage,
      sentAt: l.sentAt ? l.sentAt.toISOString() : null,
      createdAt: l.createdAt.toISOString(),
      childrenNames,
    };
  });

  const monthLabel =
    formatPeriodLabelFromTemplateCode(batchLogs[0]?.templateCode) || 'Periode Rapor';

  return {
    hasBatch: true,
    batchId: targetBatchId,
    monthLabel,
    total: items.length,
    queuedCount,
    sendingCount,
    sentCount,
    failedCount,
    isRunning: queuedCount > 0 || sendingCount > 0,
    items,
  };
}

/**
 * 9. Mengulang antrean yang berstatus FAILED pada batch milik user
 */
export async function retryFailedReportCardBatch(batchId: string, userId: string) {
  const result = await prisma.whatsAppMessageLog.updateMany({
    where: {
      messageType: 'REPORT_CARD',
      status: 'FAILED',
      magicToken: { contains: `|b:${batchId}|u:${userId}` },
    },
    data: {
      status: 'QUEUED',
      errorMessage: null,
      scheduledFor: new Date(),
    },
  });

  return {
    success: true as const,
    requeuedCount: result.count,
  };
}

/**
 * 10. Membatalkan sisa item yang masih QUEUED (belum sempat terkirim)
 */
export async function cancelRemainingReportCardBatch(batchId: string, userId: string) {
  const result = await prisma.whatsAppMessageLog.deleteMany({
    where: {
      messageType: 'REPORT_CARD',
      status: 'QUEUED',
      magicToken: { contains: `|b:${batchId}|u:${userId}` },
    },
  });

  return {
    success: true as const,
    cancelledCount: result.count,
  };
}
