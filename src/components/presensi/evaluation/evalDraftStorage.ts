import {
  DRAFT_TTL_MS,
  clearDraftsByPrefix,
  listDraftScopesByPrefix,
  readDraft,
  removeDraft,
  writeDraft,
} from '@/lib/draft-storage';
import type { StudentEvaluationStatus, TargetProgressDraftEntry } from './types';

export interface EvalChecklistOverride {
  status?: StudentEvaluationStatus;
  isCompleted: boolean;
  score: number;
  teacherFeedback: string;
}

export interface EvalContextDraft {
  adabScore: number;
  keaktifanScore: number;
  selectedTags: string[];
  teacherNote: string;
  checklistOverrides: Record<string, EvalChecklistOverride>;
  bulkSelectedStudentIds?: string[];
  applyToAllGenerations?: boolean;
  updatedAt: number;
}

export interface EvalHandoverDraft {
  teachingSummaryNotes: string;
  updatedAt: number;
}

export function getEvalStudentDraftScope(scheduleId: string, studentId: string): string {
  return `eval:${scheduleId}:student:${studentId}`;
}

export function getEvalBulkDraftScope(scheduleId: string): string {
  return `eval:${scheduleId}:bulk`;
}

export function getEvalHandoverDraftScope(scheduleId: string): string {
  return `eval:${scheduleId}:handover`;
}

export function extractChecklistOverrides(
  targetProgressMap: Record<string, TargetProgressDraftEntry>
): Record<string, EvalChecklistOverride> {
  const overrides: Record<string, EvalChecklistOverride> = {};
  for (const [itemId, entry] of Object.entries(targetProgressMap)) {
    if (!entry?.isModifiedSession) continue;
    overrides[itemId] = {
      status: entry.status,
      isCompleted: Boolean(entry.isCompleted),
      score: typeof entry.score === 'number' ? entry.score : 85,
      teacherFeedback: entry.teacherFeedback || '',
    };
  }
  return overrides;
}

export function readEvalContextDraft(
  scopeKey: string,
  userId?: string | null
): EvalContextDraft | null {
  return readDraft<EvalContextDraft>(
    scopeKey,
    userId,
    undefined,
    DRAFT_TTL_MS.EVALUATION_SESSION
  );
}

export function readEvalHandoverDraft(
  scheduleId: string,
  userId?: string | null
): EvalHandoverDraft | null {
  return readDraft<EvalHandoverDraft>(
    getEvalHandoverDraftScope(scheduleId),
    userId,
    undefined,
    DRAFT_TTL_MS.EVALUATION_SESSION
  );
}

export function listStudentIdsWithEvalDraft(
  scheduleId: string,
  userId?: string | null
): string[] {
  const prefix = `eval:${scheduleId}:student:`;
  return listDraftScopesByPrefix(prefix, userId)
    .filter((scope) => Boolean(readEvalContextDraft(scope, userId)))
    .map((scope) => scope.slice(prefix.length))
    .filter((id) => id.length > 0);
}

export function hasBulkEvalDraft(scheduleId: string, userId?: string | null): boolean {
  return Boolean(readEvalContextDraft(getEvalBulkDraftScope(scheduleId), userId));
}

export function hasHandoverEvalDraft(scheduleId: string, userId?: string | null): boolean {
  return Boolean(readEvalHandoverDraft(scheduleId, userId));
}

export function hasAnyScheduleEvalDraft(scheduleId: string, userId?: string | null): boolean {
  return (
    listStudentIdsWithEvalDraft(scheduleId, userId).length > 0 ||
    hasBulkEvalDraft(scheduleId, userId) ||
    hasHandoverEvalDraft(scheduleId, userId)
  );
}

export function saveEvalContextDraft(
  scopeKey: string,
  draft: EvalContextDraft,
  userId?: string | null
): boolean {
  return writeDraft<EvalContextDraft>(scopeKey, draft, userId).ok;
}

export function saveEvalHandoverDraft(
  scheduleId: string,
  teachingSummaryNotes: string,
  userId?: string | null
): boolean {
  return writeDraft<EvalHandoverDraft>(
    getEvalHandoverDraftScope(scheduleId),
    { teachingSummaryNotes, updatedAt: Date.now() },
    userId
  ).ok;
}

export function clearEvalContextDraft(scopeKey: string, userId?: string | null): void {
  removeDraft(scopeKey, userId);
}

export function clearEvalHandoverDraft(scheduleId: string, userId?: string | null): void {
  removeDraft(getEvalHandoverDraftScope(scheduleId), userId);
}

export function clearAllScheduleEvalDrafts(scheduleId: string, userId?: string | null): void {
  clearDraftsByPrefix(`eval:${scheduleId}:`, userId);
}
