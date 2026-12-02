'use server';

import { z } from 'zod';
import { formatZodError } from '@/lib/security-utils';
import { getEffectiveAuthUser } from '@/lib/auth';
import {
  resolveCallerAnalyticsContext,
  assertAuthorizedStudents,
} from '@/lib/analytics-scope-server';
import { getJakartaDateParts } from '@/lib/analytics-ssot';
import {
  enqueueMonthlyEvaluationReports,
  getReportCardQueueSummaryForUser,
  retryFailedReportCardBatch,
  cancelRemainingReportCardBatch,
  type ReportCardQueueSummary,
} from '@/lib/whatsapp/monthlyEvaluationNotificationService';

const enqueueSchema = z.object({
  studentIds: z
    .array(z.string().uuid('ID santri tidak valid.'))
    .min(1, 'Minimal 1 santri harus dipilih.')
    .max(200, 'Maksimal 200 santri per batch antrean.'),
  selectedRecipientKeys: z.array(z.string()).min(1, 'Minimal 1 penerima harus dipilih.'),
  allowResend: z.boolean().optional(),
  targetMonth: z.number().int().min(1).max(12).optional(),
  targetYear: z.number().int().min(2020).max(2100).optional(),
});

const batchIdSchema = z.string().trim().min(3).max(64);

export async function enqueueBulkEvaluationsViaWahaAction(params: {
  studentIds: string[];
  selectedRecipientKeys: string[];
  allowResend?: boolean;
  targetMonth?: number;
  targetYear?: number;
}) {
  const parsed = enqueueSchema.safeParse(params);
  if (!parsed.success) {
    return { success: false as const, error: formatZodError(parsed.error) };
  }

  const ctx = await resolveCallerAnalyticsContext();
  if (!ctx.isManager && !ctx.isTeacher) {
    throw new Error('Forbidden: Hanya pengurus atau pengajar yang berhak mengirim rapor.');
  }

  await assertAuthorizedStudents(ctx, parsed.data.studentIds, { allowSelfAndChildren: false });

  const jakartaNow = getJakartaDateParts(new Date());
  const month = parsed.data.targetMonth || jakartaNow.month;
  const year = parsed.data.targetYear || jakartaNow.year;

  return enqueueMonthlyEvaluationReports({
    studentIds: parsed.data.studentIds,
    selectedRecipientKeys: parsed.data.selectedRecipientKeys,
    allowResend: Boolean(parsed.data.allowResend),
    month,
    year,
    senderUserId: ctx.user.id,
  });
}

export async function getReportCardQueueStatusAction(): Promise<{
  success: boolean;
  summary?: ReportCardQueueSummary;
  error?: string;
}> {
  try {
    const { authUser, dbUser, effectiveUserId } = await getEffectiveAuthUser();
    if (!authUser || !dbUser) {
      return { success: false, error: 'Unauthorized' };
    }
    const uid = effectiveUserId || dbUser.id;
    const summary = await getReportCardQueueSummaryForUser(uid);
    return { success: true, summary };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Gagal memuat status antrean WA.' };
  }
}

export async function retryFailedReportCardQueueAction(batchId: string) {
  const parsed = batchIdSchema.safeParse(batchId);
  if (!parsed.success) {
    return { success: false as const, error: 'ID batch tidak valid.' };
  }
  const { authUser, dbUser, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !dbUser) {
    return { success: false as const, error: 'Unauthorized' };
  }
  return retryFailedReportCardBatch(parsed.data, effectiveUserId || dbUser.id);
}

export async function cancelReportCardQueueAction(batchId: string) {
  const parsed = batchIdSchema.safeParse(batchId);
  if (!parsed.success) {
    return { success: false as const, error: 'ID batch tidak valid.' };
  }
  const { authUser, dbUser, effectiveUserId } = await getEffectiveAuthUser();
  if (!authUser || !dbUser) {
    return { success: false as const, error: 'Unauthorized' };
  }
  return cancelRemainingReportCardBatch(parsed.data, effectiveUserId || dbUser.id);
}
