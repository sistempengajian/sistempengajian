'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback, useId } from 'react';
import {
  saveComprehensiveEvaluation,
  saveBulkComprehensiveEvaluation,
  updateTeachingSummaryNotes,
  TargetCapaianInput,
} from '@/app/(protected)/presensi/actions';
import { useToast } from '@/components/ui/Toast';
import { getDisplayName, matchesNameQuery } from '@/lib/student-name';
import DraftExitConfirmModal from '@/components/ui/DraftExitConfirmModal';
import { useActiveRole } from '@/components/navigation/ActiveRoleContext';
import { useUnsavedNavigationGuard } from '@/hooks/useUnsavedNavigationGuard';
import { BookmarkCheck, RotateCcw } from 'lucide-react';
import {
  clearAllScheduleEvalDrafts,
  clearEvalContextDraft,
  clearEvalHandoverDraft,
  extractChecklistOverrides,
  getEvalBulkDraftScope,
  getEvalHandoverDraftScope,
  getEvalStudentDraftScope,
  hasAnyScheduleEvalDraft,
  hasBulkEvalDraft,
  listStudentIdsWithEvalDraft,
  saveEvalContextDraft,
  saveEvalHandoverDraft,
  type EvalContextDraft,
  type EvalHandoverDraft,
} from './evaluation/evalDraftStorage';
import { readDraft } from '@/lib/draft-storage';
import { EvaluationBulkStudentModal } from './evaluation/EvaluationBulkStudentModal';
import { EvaluationAdvancedFilterModal } from './evaluation/EvaluationAdvancedFilterModal';
import { EvaluationAudienceModal, EvaluationItemStatusModal } from './evaluation/EvaluationInfoModals';
import {
  ChecklistItemData,
  MaterialWithChecklists,
  MONTH_NAMES,
  RealtimeEvaluationSheetProps,
  SessionStudentEvaluationData,
  StudentEvaluationStatus,
  StudentProgressData,
  TargetProgressDraftEntry,
  deriveProgressItemStatus,
  formatTagsAndNote,
  parseTagsAndNote,
} from './evaluation/types';
import { useEvaluationMaterials } from './evaluation/useEvaluationMaterials';
import {
  getDisplayedChecklistItemsForMaterial,
  getMaterialCrossGenLockInfo,
  resolveDefaultStudentForPriority,
} from './evaluation/priorityHelpers';
import {
  EmptyPresentStudentsCard,
  PreviousSessionHandoverBanner,
  StudentSelectionSection,
} from './evaluation/HandoverAndStudentSection';
import { MaterialChecklistSection } from './evaluation/MaterialChecklistSection';
import { CharacterNotesFooter } from './evaluation/CharacterNotesFooter';

export type {
  EvaluationExitGuardHandle,
  StudentItem,
  ChecklistItemData,
  MaterialWithChecklists,
  StudentProgressData,
  SessionStudentEvaluationData,
  MaterialFilterScope,
  MaterialFilterMode,
  StudentEvaluationStatus,
} from './evaluation/types';
export {
  MONTH_NAMES,
  MONTH_CODES,
  getMaterialMonths,
  getMaterialStudentStatus,
} from './evaluation/types';

function isTextEntryElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset'].includes(inputType);
  }
  return false;
}

/**
 * Orkestrator Tab Jurnal Nilai: tanpa pembungkus luar berlebih, mode switcher terpadu di atas,
 * kartu materi ramping dengan VS Code Sticky Header, serta Sticky Bottom Save Bar.
 */
export default function RealtimeEvaluationSheet({
  scheduleId,
  sessionMonth,
  initialScopeCounts,
  students,
  materials = [],
  initialProgress = [],
  initialEvaluatedStudentIds = [],
  initialSessionEvaluations = [],
  canCompleteDaerah = false,
  canCompleteDesa = false,
  initialTotalMaterials,
  initialHasMore,
  generations = [],
  currentTeachingSummaryNotes,
  plannedChecklistItemIds = [],
  previousSessionNotes,
  onGoToAttendance,
  onExitToPresensi,
  exitGuardRef,
}: RealtimeEvaluationSheetProps) {
  const toast = useToast();
  const activeRoleCtx = useActiveRole();
  const storageUserId = activeRoleCtx?.userId;

  const initialDefaultStudentId = useMemo(
    () =>
      resolveDefaultStudentForPriority({
        students,
        materials,
        plannedChecklistItemIds,
      }),
    [students, materials, plannedChecklistItemIds]
  );

  const [selectedStudentId, setSelectedStudentId] = useState<string>(() =>
    resolveDefaultStudentForPriority({
      students,
      materials,
      plannedChecklistItemIds,
    })
  );
  const [sessionEvaluationsMap, setSessionEvaluationsMap] = useState<
    Record<string, SessionStudentEvaluationData>
  >(() => {
    const map: Record<string, SessionStudentEvaluationData> = {};
    initialSessionEvaluations.forEach((ev) => {
      map[ev.studentId] = ev;
    });
    return map;
  });

  useEffect(() => {
    if (!initialSessionEvaluations || initialSessionEvaluations.length === 0) return;
    setSessionEvaluationsMap((prev) => {
      const next = { ...prev };
      initialSessionEvaluations.forEach((ev) => {
        if (!next[ev.studentId]) next[ev.studentId] = ev;
      });
      return next;
    });
  }, [initialSessionEvaluations]);

  const initialEval = initialDefaultStudentId
    ? sessionEvaluationsMap[initialDefaultStudentId]
    : undefined;
  const initialParsedNote = parseTagsAndNote(initialEval?.teacherPrivateNote);

  const [adabScore, setAdabScore] = useState<number>(initialEval?.adabScore ?? 85);
  const [keaktifanScore, setKeaktifanScore] = useState<number>(initialEval?.keaktifanScore ?? 90);
  const [selectedTags, setSelectedTags] = useState<string[]>(initialParsedNote.tags);
  const [teacherNote, setTeacherNote] = useState<string>(initialParsedNote.note);
  const [teachingSummaryNotes, setTeachingSummaryNotes] = useState<string>(
    currentTeachingSummaryNotes || ''
  );
  const [isSavingHandover, setIsSavingHandover] = useState<boolean>(false);
  const [handoverSuccessMessage, setHandoverSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [evaluatedStudentIds, setEvaluatedStudentIds] = useState<string[]>(initialEvaluatedStudentIds);
  const [showTeacherNote, setShowTeacherNote] = useState<boolean>(Boolean(initialParsedNote.note));
  const [showHandoverNote, setShowHandoverNote] = useState<boolean>(false);

  useEffect(() => {
    if (initialEvaluatedStudentIds.length > 0) {
      setEvaluatedStudentIds((prev) => Array.from(new Set([...prev, ...initialEvaluatedStudentIds])));
    }
  }, [initialEvaluatedStudentIds]);

  const [applyToAllGenerations, setApplyToAllGenerations] = useState<boolean>(false);
  const [isBulkMode, setIsBulkMode] = useState<boolean>(false);
  const [bulkSelectedStudentIds, setBulkSelectedStudentIds] = useState<string[]>([]);
  const [isBulkStudentModalOpen, setIsBulkStudentModalOpen] = useState<boolean>(false);
  const [modalSelectedStudentIds, setModalSelectedStudentIds] = useState<string[]>([]);
  const [modalStudentSearch, setModalStudentSearch] = useState<string>('');
  const [modalGenFilter, setModalGenFilter] = useState<string>('ALL');

  const [openAudienceTooltipMatId, setOpenAudienceTooltipMatId] = useState<string | null>(null);
  const [openItemDetailTooltipId, setOpenItemDetailTooltipId] = useState<string | null>(null);
  const [expandedMaterialIds, setExpandedMaterialIds] = useState<string[]>([]);
  const [showAllChecklistByMatId, setShowAllChecklistByMatId] = useState<Record<string, boolean>>({});
  const [targetProgressMap, setTargetProgressMap] = useState<Record<string, TargetProgressDraftEntry>>({});
  const [invalidInProgressItemIds, setInvalidInProgressItemIds] = useState<string[]>([]);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [footerDockHeightPx, setFooterDockHeightPx] = useState<number>(0);
  const evalFormId = useId();
  const itemFeedbackInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const savedHandoverBaselineRef = useRef<string>(currentTeachingSummaryNotes || '');
  const [hydratedContextKey, setHydratedContextKey] = useState<string>('');
  const [hydratedHandoverSchedule, setHydratedHandoverSchedule] = useState<string>('');
  const [draftStudentIds, setDraftStudentIds] = useState<string[]>([]);
  const [hasBulkDraft, setHasBulkDraft] = useState<boolean>(false);
  const [hasScheduleDrafts, setHasScheduleDrafts] = useState<boolean>(false);

  const refreshDraftIndicators = useCallback(() => {
    setDraftStudentIds(listStudentIdsWithEvalDraft(scheduleId, storageUserId));
    setHasBulkDraft(hasBulkEvalDraft(scheduleId, storageUserId));
    setHasScheduleDrafts(hasAnyScheduleEvalDraft(scheduleId, storageUserId));
  }, [scheduleId, storageUserId]);

  const currentContextKey = isBulkMode ? 'BULK' : selectedStudentId || 'NONE';
  const currentDraftScope = isBulkMode
    ? getEvalBulkDraftScope(scheduleId)
    : selectedStudentId
    ? getEvalStudentDraftScope(scheduleId, selectedStudentId)
    : null;

  const isCurrentContextDirty = useMemo(() => {
    const checklistOverrides = extractChecklistOverrides(targetProgressMap);
    const hasChecklistEdits = Object.keys(checklistOverrides).length > 0;

    if (isBulkMode) {
      return (
        adabScore !== 85 ||
        keaktifanScore !== 90 ||
        selectedTags.length > 0 ||
        teacherNote.trim().length > 0 ||
        hasChecklistEdits
      );
    }

    if (!selectedStudentId) return false;
    const savedEval = sessionEvaluationsMap[selectedStudentId];
    const parsed = parseTagsAndNote(savedEval?.teacherPrivateNote);
    const baseAdab = savedEval?.adabScore ?? 85;
    const baseAktif = savedEval?.keaktifanScore ?? 90;
    const baseTags = parsed.tags;
    const baseNote = parsed.note;

    const tagsChanged =
      selectedTags.length !== baseTags.length ||
      selectedTags.some((t) => !baseTags.includes(t)) ||
      baseTags.some((t) => !selectedTags.includes(t));

    return (
      adabScore !== baseAdab ||
      keaktifanScore !== baseAktif ||
      tagsChanged ||
      teacherNote !== baseNote ||
      hasChecklistEdits
    );
  }, [
    isBulkMode,
    selectedStudentId,
    sessionEvaluationsMap,
    adabScore,
    keaktifanScore,
    selectedTags,
    teacherNote,
    targetProgressMap,
  ]);

  const isHandoverDirty = teachingSummaryNotes !== savedHandoverBaselineRef.current;

  const flushCurrentDraftSync = useCallback(() => {
    if (currentDraftScope && hydratedContextKey === currentContextKey) {
      if (isCurrentContextDirty) {
        saveEvalContextDraft(
          currentDraftScope,
          {
            adabScore,
            keaktifanScore,
            selectedTags,
            teacherNote,
            checklistOverrides: extractChecklistOverrides(targetProgressMap),
            bulkSelectedStudentIds: isBulkMode ? bulkSelectedStudentIds : undefined,
            applyToAllGenerations: isBulkMode ? applyToAllGenerations : undefined,
            updatedAt: Date.now(),
          },
          storageUserId
        );
      } else {
        clearEvalContextDraft(currentDraftScope, storageUserId);
      }
    }

    if (hydratedHandoverSchedule === scheduleId) {
      if (isHandoverDirty) {
        saveEvalHandoverDraft(scheduleId, teachingSummaryNotes, storageUserId);
      } else {
        clearEvalHandoverDraft(scheduleId, storageUserId);
      }
    }

    refreshDraftIndicators();
  }, [
    currentDraftScope,
    hydratedContextKey,
    currentContextKey,
    isCurrentContextDirty,
    adabScore,
    keaktifanScore,
    selectedTags,
    teacherNote,
    targetProgressMap,
    isBulkMode,
    bulkSelectedStudentIds,
    applyToAllGenerations,
    storageUserId,
    hydratedHandoverSchedule,
    scheduleId,
    isHandoverDirty,
    teachingSummaryNotes,
    refreshDraftIndicators,
  ]);

  const resetUnsavedChangesToBaseline = useCallback(() => {
    clearAllScheduleEvalDrafts(scheduleId, storageUserId);
    setTeachingSummaryNotes(savedHandoverBaselineRef.current);
    setShowHandoverNote(false);

    if (!isBulkMode && selectedStudentId) {
      const savedEval = sessionEvaluationsMap[selectedStudentId];
      const parsed = parseTagsAndNote(savedEval?.teacherPrivateNote);
      setAdabScore(savedEval?.adabScore ?? 85);
      setKeaktifanScore(savedEval?.keaktifanScore ?? 90);
      setSelectedTags(parsed.tags);
      setTeacherNote(parsed.note);
      setShowTeacherNote(Boolean(parsed.note));
    } else {
      setAdabScore(85);
      setKeaktifanScore(90);
      setSelectedTags([]);
      setTeacherNote('');
      setShowTeacherNote(false);
    }

    setTargetProgressMap((prev) => {
      const next: Record<string, TargetProgressDraftEntry> = {};
      Object.entries(prev).forEach(([k, v]) => {
        next[k] = { ...v, isModifiedSession: false };
      });
      return next;
    });

    refreshDraftIndicators();
  }, [
    scheduleId,
    storageUserId,
    isBulkMode,
    selectedStudentId,
    sessionEvaluationsMap,
    refreshDraftIndicators,
  ]);

  const hasAnyUnsavedDraft =
    isCurrentContextDirty || isHandoverDirty || hasScheduleDrafts;

  const evalExitGuard = useUnsavedNavigationGuard({
    when: hasAnyUnsavedDraft && !isSubmitting && !isSavingHandover,
    onSaveDraft: () => {
      flushCurrentDraftSync();
      toast.success('Draft penilaian santri tersimpan sementara.');
    },
    onDiscard: () => {
      resetUnsavedChangesToBaseline();
      toast.info('Draft penilaian yang belum disimpan telah dihapus.');
    },
  });

  useEffect(() => {
    if (!exitGuardRef) return;
    exitGuardRef.current = {
      requestExit: evalExitGuard.requestExit,
    };
    return () => {
      exitGuardRef.current = null;
    };
  }, [exitGuardRef, evalExitGuard.requestExit]);

  useEffect(() => {
    if (!openAudienceTooltipMatId && !openItemDetailTooltipId) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('[data-tooltip-container="true"], [role="dialog"]')) return;
      setOpenAudienceTooltipMatId(null);
      setOpenItemDetailTooltipId(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openAudienceTooltipMatId, openItemDetailTooltipId]);

  useEffect(() => {
    if (students.length > 0) {
      if (!students.some((s) => s.id === selectedStudentId)) {
        setSelectedStudentId(
          resolveDefaultStudentForPriority({
            students,
            materials,
            plannedChecklistItemIds,
          })
        );
      }
    } else {
      setSelectedStudentId('');
    }
  }, [students, selectedStudentId, materials, plannedChecklistItemIds]);

  const currentStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId),
    [students, selectedStudentId]
  );

  const currentMonth = useMemo(() => sessionMonth || new Date().getMonth() + 1, [sessionMonth]);

  const materialsHook = useEvaluationMaterials({
    scheduleId,
    students,
    currentStudent,
    selectedStudentId,
    initialStudentId: initialDefaultStudentId,
    isBulkMode,
    bulkSelectedStudentIds,
    applyToAllGenerations,
    materials,
    plannedChecklistItemIds,
    initialProgress,
    initialTotalMaterials,
    initialHasMore,
    initialScopeCounts,
    generations,
    currentMonth,
    targetProgressMap,
  });

  const {
    hasPriorityPlan,
    materialFilterScope,
    loadedMaterials,
    filteredMaterials,
    allStudentProgress,
    mergeProgress,
    syncProgressToCache,
    handleSelectScope,
    syncAdvancedFiltersWithServer,
    resetPrevSelectedStudent,
  } = materialsHook;

  // Muat draft handover & indikator draft jadwal saat mount/ganti jadwal
  useEffect(() => {
    savedHandoverBaselineRef.current = currentTeachingSummaryNotes || '';
    const handoverDraft = readDraft<EvalHandoverDraft>(
      getEvalHandoverDraftScope(scheduleId),
      storageUserId
    );
    if (
      handoverDraft &&
      typeof handoverDraft.teachingSummaryNotes === 'string' &&
      handoverDraft.teachingSummaryNotes !== savedHandoverBaselineRef.current
    ) {
      setTeachingSummaryNotes(handoverDraft.teachingSummaryNotes);
      setShowHandoverNote(true);
    } else {
      setTeachingSummaryNotes(savedHandoverBaselineRef.current);
    }
    setHydratedHandoverSchedule(scheduleId);
    refreshDraftIndicators();
  }, [scheduleId, storageUserId, currentTeachingSummaryNotes, refreshDraftIndicators]);

  // Sinkronkan nilai Adab, Keaktifan, Tag & Catatan ketika berpindah santri / mode (prioritas draft lokal)
  const prevFormContextKeyRef = useRef<string>('');
  useEffect(() => {
    const contextKey = isBulkMode ? 'BULK' : selectedStudentId || 'NONE';
    const scopeId = `${scheduleId}:${storageUserId || 'anon'}:${contextKey}`;
    if (prevFormContextKeyRef.current === scopeId) return;
    prevFormContextKeyRef.current = scopeId;

    setInvalidInProgressItemIds([]);

    const savedDraft = currentDraftScope
      ? readDraft<EvalContextDraft>(currentDraftScope, storageUserId)
      : null;

    if (savedDraft) {
      setAdabScore(typeof savedDraft.adabScore === 'number' ? savedDraft.adabScore : 85);
      setKeaktifanScore(
        typeof savedDraft.keaktifanScore === 'number' ? savedDraft.keaktifanScore : 90
      );
      setSelectedTags(Array.isArray(savedDraft.selectedTags) ? savedDraft.selectedTags : []);
      const noteText = typeof savedDraft.teacherNote === 'string' ? savedDraft.teacherNote : '';
      setTeacherNote(noteText);
      setShowTeacherNote(Boolean(noteText));
      if (isBulkMode && Array.isArray(savedDraft.bulkSelectedStudentIds)) {
        const validBulkIds = savedDraft.bulkSelectedStudentIds.filter((id) =>
          students.some((s) => s.id === id)
        );
        if (validBulkIds.length > 0 && bulkSelectedStudentIds.length === 0) {
          setBulkSelectedStudentIds(validBulkIds);
        }
        if (typeof savedDraft.applyToAllGenerations === 'boolean') {
          setApplyToAllGenerations(savedDraft.applyToAllGenerations);
        }
      }
      setHydratedContextKey(contextKey);
      return;
    }

    if (!isBulkMode && selectedStudentId) {
      const savedEval = sessionEvaluationsMap[selectedStudentId];
      if (savedEval) {
        const parsed = parseTagsAndNote(savedEval.teacherPrivateNote);
        setAdabScore(savedEval.adabScore);
        setKeaktifanScore(savedEval.keaktifanScore);
        setSelectedTags(parsed.tags);
        setTeacherNote(parsed.note);
        setShowTeacherNote(Boolean(parsed.note));
        setHydratedContextKey(contextKey);
        return;
      }
    }

    setAdabScore(85);
    setKeaktifanScore(90);
    setSelectedTags([]);
    setTeacherNote('');
    setShowTeacherNote(false);
    setHydratedContextKey(contextKey);
  }, [
    isBulkMode,
    selectedStudentId,
    sessionEvaluationsMap,
    scheduleId,
    storageUserId,
    currentDraftScope,
    students,
    bulkSelectedStudentIds.length,
  ]);

  const bulkStudentSelectionKey = useMemo(
    () => [...bulkSelectedStudentIds].sort().join(','),
    [bulkSelectedStudentIds]
  );

  useEffect(() => {
    setInvalidInProgressItemIds([]);

    if (isBulkMode) {
      const bulkMap: Record<string, TargetProgressDraftEntry> = {};
      const selectedBulkStudents = students.filter((s) => bulkSelectedStudentIds.includes(s.id));

      loadedMaterials.forEach((mat) => {
        const relevantStudents = selectedBulkStudents.filter((s) => {
          if (applyToAllGenerations || !mat.targetGenerationId) return true;
          return s.generationId === mat.targetGenerationId;
        });

        mat.checklistItems.forEach((item) => {
          if (relevantStudents.length === 0) return;
          const pendingProgs = relevantStudents
            .map((s) =>
              allStudentProgress.find((p) => p.studentId === s.id && p.checklistItemId === item.id)
            )
            .filter((p) => !p?.isCompleted);

          const allPendingInProgress =
            pendingProgs.length > 0 &&
            pendingProgs.length === relevantStudents.length &&
            pendingProgs.every((p) => deriveProgressItemStatus(p) === 'IN_PROGRESS');

          if (allPendingInProgress) {
            const firstNote = pendingProgs.find((p) => p?.teacherFeedback?.trim())?.teacherFeedback || '';
            bulkMap[item.id] = {
              isCompleted: false,
              score: 85,
              teacherFeedback: firstNote,
              pointsWeight: item.pointsWeight || 10,
              status: 'IN_PROGRESS',
              isModifiedSession: false,
            };
          }
        });
      });

      setTargetProgressMap(() => {
        const savedDraft = currentDraftScope
          ? readDraft<EvalContextDraft>(currentDraftScope, storageUserId)
          : null;
        if (savedDraft?.checklistOverrides) {
          Object.entries(savedDraft.checklistOverrides).forEach(([itemId, ov]) => {
            const base = bulkMap[itemId] || {
              isCompleted: false,
              score: 85,
              teacherFeedback: '',
              pointsWeight: 10,
            };
            bulkMap[itemId] = {
              ...base,
              status: ov.status,
              isCompleted: ov.isCompleted,
              score: ov.score,
              teacherFeedback: ov.teacherFeedback,
              isModifiedSession: true,
            };
          });
        }
        return bulkMap;
      });
      setSuccessMessage(null);
      return;
    }

    if (!selectedStudentId) {
      setTargetProgressMap({});
      return;
    }

    const studentProg = allStudentProgress.filter((p) => p.studentId === selectedStudentId);
    const newMap: Record<string, TargetProgressDraftEntry> = {};

    loadedMaterials.forEach((mat) => {
      mat.checklistItems.forEach((item) => {
        const found = studentProg.find((p) => p.checklistItemId === item.id);
        const itemStatus = deriveProgressItemStatus(found);
        newMap[item.id] = {
          isCompleted: itemStatus === 'COMPLETED',
          score: found?.score ?? 85,
          teacherFeedback: found?.teacherFeedback || '',
          pointsWeight: item.pointsWeight || 10,
          status: itemStatus,
          isModifiedSession: false,
        };
      });
    });

    const savedDraft = currentDraftScope
      ? readDraft<EvalContextDraft>(currentDraftScope, storageUserId)
      : null;
    if (savedDraft?.checklistOverrides) {
      Object.entries(savedDraft.checklistOverrides).forEach(([itemId, ov]) => {
        const base = newMap[itemId] || {
          isCompleted: false,
          score: 85,
          teacherFeedback: '',
          pointsWeight: 10,
        };
        newMap[itemId] = {
          ...base,
          status: ov.status,
          isCompleted: ov.isCompleted,
          score: ov.score,
          teacherFeedback: ov.teacherFeedback,
          isModifiedSession: true,
        };
      });
    }

    setTargetProgressMap(newMap);
    setSuccessMessage(null);
  }, [
    selectedStudentId,
    loadedMaterials,
    isBulkMode,
    bulkStudentSelectionKey,
    applyToAllGenerations,
    students,
    bulkSelectedStudentIds,
    allStudentProgress,
    currentDraftScope,
    storageUserId,
  ]);

  useEffect(() => {
    if (isBulkMode || !selectedStudentId || loadedMaterials.length === 0) return;

    const studentProg = allStudentProgress.filter((p) => p.studentId === selectedStudentId);
    setTargetProgressMap((prev) => {
      let changed = false;
      const updated = { ...prev };
      const savedDraft = currentDraftScope
        ? readDraft<EvalContextDraft>(currentDraftScope, storageUserId)
        : null;
      loadedMaterials.forEach((mat) => {
        mat.checklistItems.forEach((item) => {
          if (updated[item.id] === undefined) {
            const ov = savedDraft?.checklistOverrides?.[item.id];
            const found = studentProg.find((p) => p.checklistItemId === item.id);
            const itemStatus = deriveProgressItemStatus(found);
            updated[item.id] = ov
              ? {
                  isCompleted: ov.isCompleted,
                  score: ov.score,
                  teacherFeedback: ov.teacherFeedback,
                  pointsWeight: item.pointsWeight || 10,
                  status: ov.status,
                  isModifiedSession: true,
                }
              : {
                  isCompleted: itemStatus === 'COMPLETED',
                  score: found?.score ?? 85,
                  teacherFeedback: found?.teacherFeedback || '',
                  pointsWeight: item.pointsWeight || 10,
                  status: itemStatus,
                  isModifiedSession: false,
                };
            changed = true;
          }
        });
      });
      return changed ? updated : prev;
    });
  }, [loadedMaterials, allStudentProgress, selectedStudentId, isBulkMode, currentDraftScope, storageUserId]);

  // Auto-save debounced (~250ms) setiap perubahan evaluasi & handover note ke localStorage
  useEffect(() => {
    if (isSubmitting || isSavingHandover) return;
    if (hydratedContextKey !== currentContextKey && hydratedHandoverSchedule !== scheduleId) {
      return;
    }

    const timer = setTimeout(() => {
      flushCurrentDraftSync();
    }, 250);

    return () => clearTimeout(timer);
  }, [
    isSubmitting,
    isSavingHandover,
    hydratedContextKey,
    currentContextKey,
    hydratedHandoverSchedule,
    scheduleId,
    flushCurrentDraftSync,
  ]);

  useEffect(() => {
    if (materialsHook.materialSearchQuery.trim() && filteredMaterials.length > 0) {
      const firstUnlocked = filteredMaterials.find(
        (m) =>
          !getMaterialCrossGenLockInfo({
            mat: m,
            scope: materialFilterScope,
            isBulkMode,
            currentStudent,
            students,
            bulkSelectedStudentIds,
            applyToAllGenerations,
          }).isLocked
      );
      if (firstUnlocked) {
        setExpandedMaterialIds([firstUnlocked.id]);
      }
    }
  }, [
    materialsHook.materialSearchQuery,
    filteredMaterials,
    materialFilterScope,
    isBulkMode,
    currentStudent,
    students,
    bulkSelectedStudentIds,
    applyToAllGenerations,
  ]);

  const modalAvailableGenerations = useMemo(() => {
    const map = new Map<string, string>();
    students.forEach((s) => {
      if (s.generationId && s.generationName) map.set(s.generationId, s.generationName);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [students]);

  const modalFilteredStudents = useMemo(() => {
    let list = students;
    if (modalGenFilter !== 'ALL') {
      list = list.filter((s) => s.generationId === modalGenFilter);
    }
    const query = modalStudentSearch.trim().toLowerCase();
    if (!query) return list;
    return list.filter(
      (s) =>
        matchesNameQuery(s, query) ||
        (s.generationName && s.generationName.toLowerCase().includes(query)) ||
        (s.className && s.className.toLowerCase().includes(query))
    );
  }, [students, modalGenFilter, modalStudentSearch]);

  const bulkGenerationQuickOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; studentIds: string[] }>();
    for (const s of students) {
      if (!s.generationId) continue;
      const genName =
        s.generationName ||
        materialsHook.availableGenerations.find((g) => g.id === s.generationId)?.name ||
        'Jenjang';
      const entry = map.get(s.generationId) || { id: s.generationId, name: genName, studentIds: [] };
      entry.studentIds.push(s.id);
      map.set(s.generationId, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [students, materialsHook.availableGenerations]);

  const activeAudienceMat = useMemo(
    () => (openAudienceTooltipMatId ? loadedMaterials.find((m) => m.id === openAudienceTooltipMatId) || null : null),
    [openAudienceTooltipMatId, loadedMaterials]
  );

  const activeItemDetail = useMemo(() => {
    if (!openItemDetailTooltipId) return null;
    for (const m of loadedMaterials) {
      const it = m.checklistItems.find((c) => c.id === openItemDetailTooltipId);
      if (it) return { mat: m, item: it };
    }
    return null;
  }, [openItemDetailTooltipId, loadedMaterials]);

  const getItemStatus = useCallback(
    (itemId: string): 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'MIXED' => {
      const local = targetProgressMap[itemId];
      if (isBulkMode) {
        const mat = loadedMaterials.find((m) => m.checklistItems.some((it) => it.id === itemId));
        const relevantStudents = students.filter(
          (s) =>
            bulkSelectedStudentIds.includes(s.id) &&
            (applyToAllGenerations || !mat?.targetGenerationId || s.generationId === mat.targetGenerationId)
        );
        if (relevantStudents.length === 0) return 'NOT_STARTED';
        if (local?.isModifiedSession && local.status) return local.status;

        let completedCount = 0;
        let inProgressCount = 0;
        let notStartedCount = 0;
        for (const s of relevantStudents) {
          const prog = allStudentProgress.find((p) => p.studentId === s.id && p.checklistItemId === itemId);
          const derived = deriveProgressItemStatus(prog);
          if (derived === 'COMPLETED') completedCount++;
          else if (derived === 'IN_PROGRESS') inProgressCount++;
          else notStartedCount++;
        }
        if (completedCount === relevantStudents.length) return 'COMPLETED';
        if (inProgressCount === relevantStudents.length) return 'IN_PROGRESS';
        if (notStartedCount === relevantStudents.length) return 'NOT_STARTED';
        return 'MIXED';
      }

      if (local?.status) return local.status;
      if (local?.isCompleted) return 'COMPLETED';
      if (local?.teacherFeedback && local.teacherFeedback.trim() !== '') return 'IN_PROGRESS';
      return 'NOT_STARTED';
    },
    [targetProgressMap, isBulkMode, loadedMaterials, students, bulkSelectedStudentIds, allStudentProgress, applyToAllGenerations]
  );

  const lockedChecklistItemIdSet = useMemo(() => {
    const set = new Set<string>();
    loadedMaterials.forEach((mat) => {
      const lockInfo = getMaterialCrossGenLockInfo({
        mat,
        scope: materialFilterScope,
        isBulkMode,
        currentStudent,
        students,
        bulkSelectedStudentIds,
        applyToAllGenerations,
      });
      if (lockInfo.isLocked) {
        mat.checklistItems.forEach((item) => set.add(item.id));
      }
    });
    return set;
  }, [
    loadedMaterials,
    materialFilterScope,
    isBulkMode,
    currentStudent,
    students,
    bulkSelectedStudentIds,
    applyToAllGenerations,
  ]);

  // Tutup accordion otomatis jika materi yang sedang dibuka menjadi terkunci setelah ganti santri/mode
  useEffect(() => {
    if (expandedMaterialIds.length === 0) return;
    const unlockedIds = expandedMaterialIds.filter((matId) => {
      const mat = loadedMaterials.find((m) => m.id === matId);
      if (!mat) return false;
      return !getMaterialCrossGenLockInfo({
        mat,
        scope: materialFilterScope,
        isBulkMode,
        currentStudent,
        students,
        bulkSelectedStudentIds,
        applyToAllGenerations,
      }).isLocked;
    });
    if (unlockedIds.length !== expandedMaterialIds.length) {
      setExpandedMaterialIds(unlockedIds);
    }
  }, [
    expandedMaterialIds,
    loadedMaterials,
    materialFilterScope,
    isBulkMode,
    currentStudent,
    students,
    bulkSelectedStudentIds,
    applyToAllGenerations,
  ]);

  const progressStats = useMemo(() => {
    let totalItems = 0;
    let completedItems = 0;
    filteredMaterials.forEach((m) => {
      const lockInfo = getMaterialCrossGenLockInfo({
        mat: m,
        scope: materialFilterScope,
        isBulkMode,
        currentStudent,
        students,
        bulkSelectedStudentIds,
        applyToAllGenerations,
      });
      if (lockInfo.isLocked) return;
      const { items } = getDisplayedChecklistItemsForMaterial({
        mat: m,
        scope: materialFilterScope,
        plannedChecklistItemIds,
        showAllItems: Boolean(showAllChecklistByMatId[m.id]),
      });
      items.forEach((item) => {
        totalItems++;
        if (isBulkMode ? getItemStatus(item.id) === 'COMPLETED' : targetProgressMap[item.id]?.isCompleted) {
          completedItems++;
        }
      });
    });
    const percentage = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;
    return { totalItems, completedItems, percentage };
  }, [
    filteredMaterials,
    materialFilterScope,
    isBulkMode,
    currentStudent,
    students,
    bulkSelectedStudentIds,
    applyToAllGenerations,
    plannedChecklistItemIds,
    showAllChecklistByMatId,
    targetProgressMap,
    getItemStatus,
  ]);

  const modifiedItemsCount = useMemo(
    () =>
      Object.entries(targetProgressMap).filter(
        ([itemId, v]) => !lockedChecklistItemIdSet.has(itemId) && v.isModifiedSession
      ).length,
    [targetProgressMap, lockedChecklistItemIdSet]
  );

  const getItemStudentStatusDetails = useCallback(
    (mat: MaterialWithChecklists, itemId: string) => {
      const targetStudentObjs = students.filter((s) =>
        isBulkMode ? bulkSelectedStudentIds.includes(s.id) : s.id === selectedStudentId
      );
      const isGeneral = !mat.targetGenerationId || applyToAllGenerations;
      const relevantStudents = targetStudentObjs.filter(
        (s) => isGeneral || s.generationId === mat.targetGenerationId
      );

      const completed: Array<{ student: typeof students[number]; score: number | null; feedback: string | null; isJustModified?: boolean }> = [];
      const inProgress: Array<{ student: typeof students[number]; feedback: string | null; isJustModified?: boolean }> = [];
      const notStarted: Array<{ student: typeof students[number] }> = [];

      const localState = targetProgressMap[itemId];
      for (const s of relevantStudents) {
        const existingProg = allStudentProgress.find((p) => p.studentId === s.id && p.checklistItemId === itemId);
        if (existingProg?.isCompleted) {
          completed.push({
            student: s,
            score: existingProg.score ?? 85,
            feedback: existingProg.teacherFeedback ?? null,
            isJustModified: false,
          });
          continue;
        }
        if (localState?.isModifiedSession) {
          if (localState.status === 'COMPLETED') {
            completed.push({
              student: s,
              score: localState.score ?? 85,
              feedback: localState.teacherFeedback || existingProg?.teacherFeedback || null,
              isJustModified: true,
            });
            continue;
          }
          if (localState.status === 'IN_PROGRESS') {
            inProgress.push({
              student: s,
              feedback: localState.teacherFeedback || existingProg?.teacherFeedback || null,
              isJustModified: true,
            });
            continue;
          }
          if (localState.status === 'NOT_STARTED') {
            notStarted.push({ student: s });
            continue;
          }
        }
        if (deriveProgressItemStatus(existingProg) === 'IN_PROGRESS') {
          inProgress.push({
            student: s,
            feedback: existingProg?.teacherFeedback || null,
            isJustModified: false,
          });
        } else {
          notStarted.push({ student: s });
        }
      }
      return { relevantStudents, completed, inProgress, notStarted };
    },
    [students, isBulkMode, bulkSelectedStudentIds, selectedStudentId, targetProgressMap, allStudentProgress, applyToAllGenerations]
  );

  const isItemInitiallyMixed = useCallback(
    (itemId: string): boolean => {
      if (!isBulkMode) return false;
      const mat = loadedMaterials.find((m) => m.checklistItems.some((it) => it.id === itemId));
      const relevantStudents = students.filter(
        (s) =>
          bulkSelectedStudentIds.includes(s.id) &&
          (applyToAllGenerations || !mat?.targetGenerationId || s.generationId === mat.targetGenerationId)
      );
      if (relevantStudents.length <= 1) return false;

      let completedCount = 0;
      let inProgressCount = 0;
      let notStartedCount = 0;
      for (const s of relevantStudents) {
        const prog = allStudentProgress.find((p) => p.studentId === s.id && p.checklistItemId === itemId);
        const derived = deriveProgressItemStatus(prog);
        if (derived === 'COMPLETED') completedCount++;
        else if (derived === 'IN_PROGRESS') inProgressCount++;
        else notStartedCount++;
      }
      return (
        completedCount !== relevantStudents.length &&
        inProgressCount !== relevantStudents.length &&
        notStartedCount !== relevantStudents.length
      );
    },
    [isBulkMode, loadedMaterials, students, bulkSelectedStudentIds, allStudentProgress, applyToAllGenerations]
  );

  const handleActivateBulkMode = useCallback(
    async (studentIds: string[]) => {
      flushCurrentDraftSync();
      setBulkSelectedStudentIds(studentIds);
      setIsBulkMode(true);
      const nextScope = materialFilterScope === 'GENERATION' ? 'ALL' : materialFilterScope;
      await handleSelectScope(nextScope, { forceBulk: true });
    },
    [flushCurrentDraftSync, materialFilterScope, handleSelectScope]
  );

  const handleDeactivateBulkMode = useCallback(
    async (targetStudentId?: string) => {
      flushCurrentDraftSync();
      setIsBulkMode(false);
      setBulkSelectedStudentIds([]);
      resetPrevSelectedStudent();
      if (targetStudentId) {
        const targetStudent = students.find((s) => s.id === targetStudentId);
        setSelectedStudentId(targetStudentId);
        toast.info(`Beralih ke mode Per Santri: ${getDisplayName(targetStudent) || 'Santri'}`, 3000);
        return;
      }
      await handleSelectScope(materialFilterScope, { forceBulk: false });
    },
    [flushCurrentDraftSync, students, materialFilterScope, handleSelectScope, resetPrevSelectedStudent, toast]
  );

  const handleSelectStudentWithFlush = useCallback(
    (nextStudentId: string) => {
      if (nextStudentId === selectedStudentId) return;
      flushCurrentDraftSync();
      setSelectedStudentId(nextStudentId);
    },
    [selectedStudentId, flushCurrentDraftSync]
  );

  const handleFocusMatchingStudents = useCallback(
    async (studentIds: string[], generationName: string) => {
      if (studentIds.length === 0) return;
      if (studentIds.length === 1) {
        await handleDeactivateBulkMode(studentIds[0]);
        return;
      }
      setBulkSelectedStudentIds(studentIds);
      setIsBulkMode(true);
      toast.info(`Menampilkan ${studentIds.length} santri jenjang ${generationName}`, 3000);
    },
    [handleDeactivateBulkMode, toast]
  );

  const handleRemoveStudentFromBulk = useCallback(
    (id: string) => {
      setBulkSelectedStudentIds((prev) => {
        const next = prev.filter((sId) => sId !== id);
        if (next.length === 0) handleDeactivateBulkMode();
        return next;
      });
    },
    [handleDeactivateBulkMode]
  );

  const handleResetItemToMixed = (itemId: string) => {
    toast.info('Perubahan dibatalkan, kembali ke kondisi bervariasi', 2500);
    setInvalidInProgressItemIds((prev) => prev.filter((id) => id !== itemId));
    setTargetProgressMap((prev) => {
      const current = prev[itemId];
      if (!current) return prev;
      return {
        ...prev,
        [itemId]: { ...current, status: undefined, isCompleted: false, teacherFeedback: '', isModifiedSession: false },
      };
    });
  };

  const handleSetItemStatusDirect = (
    itemId: string,
    targetStatus: StudentEvaluationStatus,
    mat: MaterialWithChecklists,
    completionTierLevel?: string
  ) => {
    if (targetStatus === 'COMPLETED') {
      if (completionTierLevel === 'DAERAH_ONLY' && !canCompleteDaerah) {
        toast.warning('Sub-capaian ini terkunci. Hanya dapat disahkan oleh Tim Penguji Tingkat Daerah.');
        return;
      }
      if (completionTierLevel === 'DESA_AND_ABOVE' && !canCompleteDesa && !canCompleteDaerah) {
        toast.warning('Sub-capaian ini terkunci. Hanya dapat disahkan oleh Tim Penguji Tingkat Desa atau Daerah.');
        return;
      }
    }

    if (targetStatus !== 'IN_PROGRESS') {
      setInvalidInProgressItemIds((prev) => prev.filter((id) => id !== itemId));
    }

    const details = getItemStudentStatusDetails(mat, itemId);
    const affectedCount = isBulkMode ? details.notStarted.length + details.inProgress.length : 1;

    if (targetStatus === 'IN_PROGRESS') {
      toast.info(
        isBulkMode
          ? `${affectedCount} Santri diset Dalam Proses — isi catatan kemajuan`
          : 'Status diset Dalam Proses — silakan isi catatan kemajuan',
        3000
      );
    }

    setTargetProgressMap((prev) => {
      const current = prev[itemId] || { isCompleted: false, score: 85, teacherFeedback: '', pointsWeight: 10 };
      let feedback = current.teacherFeedback;
      if (!feedback) {
        const existingWithNote = allStudentProgress.find(
          (p) => p.checklistItemId === itemId && p.teacherFeedback && p.teacherFeedback.trim() !== ''
        );
        if (existingWithNote?.teacherFeedback) feedback = existingWithNote.teacherFeedback;
      }
      return {
        ...prev,
        [itemId]: {
          ...current,
          status: targetStatus,
          isCompleted: targetStatus === 'COMPLETED',
          score: current.score ?? 85,
          teacherFeedback: targetStatus === 'NOT_STARTED' ? '' : feedback || '',
          isModifiedSession: true,
        },
      };
    });
  };

  const handleCycleItemStatus = (itemId: string, mat: MaterialWithChecklists, completionTierLevel?: string) => {
    if (completionTierLevel === 'DAERAH_ONLY' && !canCompleteDaerah) {
      toast.warning('Sub-capaian ini terkunci. Hanya dapat disahkan oleh Tim Penguji Tingkat Daerah.');
      return;
    }
    if (completionTierLevel === 'DESA_AND_ABOVE' && !canCompleteDesa && !canCompleteDaerah) {
      toast.warning('Sub-capaian ini terkunci. Hanya dapat disahkan oleh Tim Penguji Tingkat Desa atau Daerah.');
      return;
    }

    const currentStatus = getItemStatus(itemId);
    if (isBulkMode && isItemInitiallyMixed(itemId)) {
      if (currentStatus === 'MIXED') return handleSetItemStatusDirect(itemId, 'IN_PROGRESS', mat, completionTierLevel);
      if (currentStatus === 'IN_PROGRESS') return handleSetItemStatusDirect(itemId, 'COMPLETED', mat, completionTierLevel);
      if (currentStatus === 'COMPLETED') return handleSetItemStatusDirect(itemId, 'NOT_STARTED', mat, completionTierLevel);
      return handleResetItemToMixed(itemId);
    }

    const nextStatus: StudentEvaluationStatus =
      currentStatus === 'NOT_STARTED' || currentStatus === 'MIXED'
        ? 'IN_PROGRESS'
        : currentStatus === 'IN_PROGRESS'
        ? 'COMPLETED'
        : 'NOT_STARTED';
    handleSetItemStatusDirect(itemId, nextStatus, mat, completionTierLevel);
  };

  const handleBatchCompleteMaterial = useCallback(
    (mat: MaterialWithChecklists) => {
      const lockInfo = getMaterialCrossGenLockInfo({
        mat,
        scope: materialFilterScope,
        isBulkMode,
        currentStudent,
        students,
        bulkSelectedStudentIds,
        applyToAllGenerations,
      });
      if (lockInfo.isLocked) return;

      const { items: visibleItems } = getDisplayedChecklistItemsForMaterial({
        mat,
        scope: materialFilterScope,
        plannedChecklistItemIds,
        showAllItems: Boolean(showAllChecklistByMatId[mat.id]),
      });

      const targetItems = visibleItems.filter((item) => {
        const isLockedDaerah = item.completionTierLevel === 'DAERAH_ONLY' && !canCompleteDaerah;
        const isLockedDesa =
          item.completionTierLevel === 'DESA_AND_ABOVE' && !canCompleteDesa && !canCompleteDaerah;
        if (isLockedDaerah || isLockedDesa) return false;
        const status = getItemStatus(item.id);
        return status === 'NOT_STARTED' || status === 'MIXED';
      });

      if (targetItems.length === 0) return;

      const updatedIds = targetItems.map((i) => i.id);
      setInvalidInProgressItemIds((prev) => prev.filter((id) => !updatedIds.includes(id)));

      setTargetProgressMap((prev) => {
        const next = { ...prev };
        targetItems.forEach((item) => {
          const existing = next[item.id] || {
            isCompleted: false,
            score: 85,
            teacherFeedback: '',
            pointsWeight: item.pointsWeight || 10,
          };
          next[item.id] = {
            ...existing,
            status: 'COMPLETED',
            isCompleted: true,
            score: existing.score ?? 85,
            isModifiedSession: true,
          };
        });
        return next;
      });

      toast.success(`${targetItems.length} capaian pada "${mat.title}" ditandai Tuntas.`, 3000);
    },
    [
      materialFilterScope,
      isBulkMode,
      currentStudent,
      students,
      bulkSelectedStudentIds,
      applyToAllGenerations,
      plannedChecklistItemIds,
      showAllChecklistByMatId,
      canCompleteDaerah,
      canCompleteDesa,
      getItemStatus,
      toast,
    ]
  );

  const handleScoreChange = (itemId: string, newScore: number) => {
    setTargetProgressMap((prev) => {
      const current = prev[itemId] || { isCompleted: false, score: 85, teacherFeedback: '', pointsWeight: 10 };
      return { ...prev, [itemId]: { ...current, score: newScore, isModifiedSession: true } };
    });
  };

  const handleItemFeedbackChange = (itemId: string, text: string) => {
    if (text.trim() !== '') {
      setInvalidInProgressItemIds((prev) => prev.filter((id) => id !== itemId));
    }
    setTargetProgressMap((prev) => {
      const current = prev[itemId] || { isCompleted: false, score: 85, teacherFeedback: '', pointsWeight: 10 };
      return { ...prev, [itemId]: { ...current, teacherFeedback: text, isModifiedSession: true } };
    });
  };

  const validateInProgressMandatoryFeedback = useCallback((): boolean => {
    const orderedMats = [
      ...filteredMaterials,
      ...loadedMaterials.filter((m) => !filteredMaterials.some((fm) => fm.id === m.id)),
    ];
    const missingEntries: Array<{ mat: MaterialWithChecklists; item: ChecklistItemData }> = [];

    orderedMats.forEach((mat) => {
      if (
        getMaterialCrossGenLockInfo({
          mat,
          scope: materialFilterScope,
          isBulkMode,
          currentStudent,
          students,
          bulkSelectedStudentIds,
          applyToAllGenerations,
        }).isLocked
      ) {
        return;
      }

      const displayedIds = new Set(
        getDisplayedChecklistItemsForMaterial({
          mat,
          scope: materialFilterScope,
          plannedChecklistItemIds,
          showAllItems: Boolean(showAllChecklistByMatId[mat.id]),
        }).items.map((it) => it.id)
      );

      const sortedItems = [...mat.checklistItems].sort((a, b) => {
        const aPlanned = plannedChecklistItemIds.includes(a.id) ? 1 : 0;
        const bPlanned = plannedChecklistItemIds.includes(b.id) ? 1 : 0;
        return aPlanned !== bPlanned ? bPlanned - aPlanned : a.orderIndex - b.orderIndex;
      });
      sortedItems.forEach((item) => {
        const localState = targetProgressMap[item.id];
        if (!displayedIds.has(item.id) && !localState?.isModifiedSession) return;
        const status = getItemStatus(item.id);
        const isInProgress =
          status === 'IN_PROGRESS' || (!localState?.isCompleted && localState?.status === 'IN_PROGRESS');
        if (isInProgress && !(localState?.teacherFeedback || '').trim()) {
          missingEntries.push({ mat, item });
        }
      });
    });

    if (missingEntries.length === 0) {
      setInvalidInProgressItemIds([]);
      return true;
    }

    const first = missingEntries[0];
    setInvalidInProgressItemIds(missingEntries.map((m) => m.item.id));
    if (!filteredMaterials.some((m) => m.id === first.mat.id)) {
      materialsHook.setMaterialSearchQuery('');
      materialsHook.setDebouncedSearch('');
      materialsHook.setActiveStatusFilters([]);
    }

    setShowAllChecklistByMatId((prev) => ({ ...prev, [first.mat.id]: true }));
    setExpandedMaterialIds([first.mat.id]);
    toast.warning(
      `Catatan wajib diisi untuk ${missingEntries.length} ceklist berstatus Dalam Proses sebelum menyimpan (mis. "${first.item.itemTitle}").`,
      5500
    );

    requestAnimationFrame(() => {
      setTimeout(() => {
        const inputEl = itemFeedbackInputRefs.current[first.item.id];
        if (inputEl) {
          inputEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          inputEl.focus({ preventScroll: true });
        }
      }, 70);
    });

    return false;
  }, [
    filteredMaterials,
    loadedMaterials,
    materialFilterScope,
    isBulkMode,
    currentStudent,
    students,
    bulkSelectedStudentIds,
    applyToAllGenerations,
    showAllChecklistByMatId,
    plannedChecklistItemIds,
    targetProgressMap,
    getItemStatus,
    materialsHook,
    toast,
  ]);

  const handleSaveEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateInProgressMandatoryFeedback()) return;

    if (isBulkMode) {
      if (bulkSelectedStudentIds.length === 0) {
        toast.warning('Silakan pilih minimal 1 santri untuk penilaian massal.');
        return;
      }

      try {
        setIsSubmitting(true);
        const fullNote = formatTagsAndNote(selectedTags, teacherNote);
        const targetCapaianUpdates: TargetCapaianInput[] = Object.entries(targetProgressMap)
          .filter(
            ([checklistItemId, data]) =>
              !lockedChecklistItemIdSet.has(checklistItemId) &&
              (data.isCompleted ||
                data.status === 'COMPLETED' ||
                data.status === 'IN_PROGRESS' ||
                (data.teacherFeedback && data.teacherFeedback.trim() !== ''))
          )
          .map(([checklistItemId, data]) => {
            const isComp = data.isCompleted || data.status === 'COMPLETED';
            const derivedStatus: StudentEvaluationStatus = isComp
              ? 'COMPLETED'
              : data.status === 'IN_PROGRESS' || Boolean(data.teacherFeedback?.trim())
              ? 'IN_PROGRESS'
              : 'NOT_STARTED';
            return {
              checklistItemId,
              score: isComp ? data.score : null,
              isCompleted: isComp,
              status: derivedStatus,
              teacherFeedback: data.teacherFeedback?.trim() || undefined,
              pointsWeight: data.pointsWeight,
            };
          });

        const res = await saveBulkComprehensiveEvaluation({
          scheduleId,
          studentIds: bulkSelectedStudentIds,
          adabScore,
          keaktifanScore,
          teacherPrivateNote: fullNote || undefined,
          targetCapaianUpdates,
          applyToAllGenerations,
        });

        if (targetCapaianUpdates.length > 0) {
          const newEntries: StudentProgressData[] = [];
          const nowIso = new Date().toISOString();
          for (const sId of bulkSelectedStudentIds) {
            const studentObj = students.find((s) => s.id === sId);
            for (const upd of targetCapaianUpdates) {
              const mat = loadedMaterials.find((m) => m.checklistItems.some((it) => it.id === upd.checklistItemId));
              if (!applyToAllGenerations && mat?.targetGenerationId && mat.targetGenerationId !== studentObj?.generationId) {
                continue;
              }
              const existingProg = allStudentProgress.find(
                (p) => p.studentId === sId && p.checklistItemId === upd.checklistItemId
              );
              if (existingProg?.isCompleted) continue;

              newEntries.push({
                studentId: sId,
                checklistItemId: upd.checklistItemId,
                isCompleted: upd.isCompleted,
                status: upd.status,
                score: upd.score ?? null,
                teacherFeedback: upd.teacherFeedback ?? null,
                evaluatedAt: nowIso,
              });
            }
          }
          mergeProgress(newEntries);
          syncProgressToCache(scheduleId, newEntries);
        }

        setSessionEvaluationsMap((prev) => {
          const next = { ...prev };
          bulkSelectedStudentIds.forEach((sId) => {
            next[sId] = { studentId: sId, adabScore, keaktifanScore, teacherPrivateNote: fullNote || null };
          });
          return next;
        });

        const pointsText =
          res.totalPointsDistributed > 0 ? ` (+${res.totalPointsDistributed} Poin)` : '';
        clearEvalContextDraft(getEvalBulkDraftScope(scheduleId), storageUserId);
        setTargetProgressMap((prev) => {
          const next: Record<string, TargetProgressDraftEntry> = {};
          Object.entries(prev).forEach(([k, v]) => {
            next[k] = { ...v, isModifiedSession: false };
          });
          return next;
        });
        setAdabScore(85);
        setKeaktifanScore(90);
        setTeacherNote('');
        setSelectedTags([]);
        setShowTeacherNote(false);
        refreshDraftIndicators();
        setEvaluatedStudentIds((prev) => Array.from(new Set([...prev, ...bulkSelectedStudentIds])));
        setSuccessMessage(`Tersimpan untuk ${res.count} santri${pointsText}`);
        setTimeout(() => setSuccessMessage(null), 5000);
      } catch (err) {
        console.error('Failed to save bulk evaluation:', err);
        toast.error(err instanceof Error ? err.message : 'Gagal menyimpan evaluasi massal santri.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!selectedStudentId) return;

    try {
      setIsSubmitting(true);
      const fullNote = formatTagsAndNote(selectedTags, teacherNote);
      const existingProg = allStudentProgress.filter((p) => p.studentId === selectedStudentId);

      const targetCapaianUpdates: TargetCapaianInput[] = Object.entries(targetProgressMap)
        .filter(([checklistItemId, data]) => {
          if (lockedChecklistItemIdSet.has(checklistItemId)) return false;
          const existedInDb = existingProg.some((p) => p.checklistItemId === checklistItemId);
          return (
            data.isCompleted ||
            data.status === 'COMPLETED' ||
            data.status === 'IN_PROGRESS' ||
            (data.teacherFeedback && data.teacherFeedback.trim() !== '') ||
            existedInDb
          );
        })
        .map(([checklistItemId, data]) => {
          const isComp = data.isCompleted || data.status === 'COMPLETED';
          const derivedStatus: StudentEvaluationStatus = isComp
            ? 'COMPLETED'
            : data.status === 'IN_PROGRESS' || Boolean(data.teacherFeedback?.trim())
            ? 'IN_PROGRESS'
            : 'NOT_STARTED';
          return {
            checklistItemId,
            score: isComp ? data.score : null,
            isCompleted: isComp,
            status: derivedStatus,
            teacherFeedback: data.teacherFeedback?.trim() || undefined,
            pointsWeight: data.pointsWeight,
          };
        });

      const res = await saveComprehensiveEvaluation({
        scheduleId,
        studentId: selectedStudentId,
        adabScore,
        keaktifanScore,
        teacherPrivateNote: fullNote || undefined,
        targetCapaianUpdates,
      });

      if (targetCapaianUpdates.length > 0) {
        const nowIso = new Date().toISOString();
        const syncedEntries: StudentProgressData[] = targetCapaianUpdates.map((upd) => ({
          studentId: selectedStudentId,
          checklistItemId: upd.checklistItemId,
          isCompleted: upd.isCompleted,
          status: upd.status,
          score: upd.score ?? null,
          teacherFeedback: upd.status === 'NOT_STARTED' ? null : upd.teacherFeedback ?? null,
          evaluatedAt: nowIso,
        }));
        mergeProgress(syncedEntries);
        syncProgressToCache(scheduleId, syncedEntries);
      }

      setSessionEvaluationsMap((prev) => ({
        ...prev,
        [selectedStudentId]: {
          studentId: selectedStudentId,
          adabScore,
          keaktifanScore,
          teacherPrivateNote: fullNote || null,
        },
      }));

      const pointsText =
        res.pointsGained > 0
          ? ` (+${res.pointsGained} Poin)`
          : res.pointsGained < 0
          ? ` (${res.pointsGained} Poin)`
          : '';

      clearEvalContextDraft(getEvalStudentDraftScope(scheduleId, selectedStudentId), storageUserId);
      setTargetProgressMap((prev) => {
        const next: Record<string, TargetProgressDraftEntry> = {};
        Object.entries(prev).forEach(([k, v]) => {
          next[k] = { ...v, isModifiedSession: false };
        });
        return next;
      });
      refreshDraftIndicators();

      setEvaluatedStudentIds((prev) => Array.from(new Set([...prev, selectedStudentId])));
      setSuccessMessage(`Nilai ${getDisplayName(currentStudent) || 'Santri'} tersimpan${pointsText}`);
      setTimeout(() => setSuccessMessage(null), 5000);
    } catch (err) {
      console.error('Failed to save evaluation:', err);
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan evaluasi santri.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveHandoverNotes = async () => {
    try {
      setIsSavingHandover(true);
      await updateTeachingSummaryNotes({ scheduleId, teachingSummaryNotes });
      savedHandoverBaselineRef.current = teachingSummaryNotes;
      clearEvalHandoverDraft(scheduleId, storageUserId);
      refreshDraftIndicators();
      setHandoverSuccessMessage('Catatan serah-terima tersimpan!');
      setTimeout(() => setHandoverSuccessMessage(null), 4000);
    } catch (err) {
      console.error('Gagal menyimpan catatan serah-terima:', err);
      toast.error('Gagal menyimpan catatan serah-terima.');
    } finally {
      setIsSavingHandover(false);
    }
  };

  return (
    <div
      className="space-y-2.5 pb-24 sm:pb-20"
      onFocusCapture={(e) => {
        if (isTextEntryElement(e.target)) {
          setIsInputFocused(true);
        }
      }}
      onBlurCapture={() => {
        setTimeout(() => {
          if (!isTextEntryElement(document.activeElement)) {
            setIsInputFocused(false);
          }
        }, 50);
      }}
    >
      <PreviousSessionHandoverBanner previousSessionNotes={previousSessionNotes || null} />

      {hasAnyUnsavedDraft && (
        <div className="rounded-2xl bg-amber-50/90 border border-amber-200/80 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <BookmarkCheck className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="font-semibold truncate">
              Draft penilaian otomatis tersimpan lokal
              {draftStudentIds.length > 0
                ? ` (${draftStudentIds.length} santri${hasBulkDraft ? ' + massal' : ''})`
                : hasBulkDraft
                ? ' (mode massal)'
                : ''}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                resetUnsavedChangesToBaseline();
                toast.info('Draft penilaian lokal dihapus.');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Buang Draft</span>
            </button>
            {onExitToPresensi && (
              <button
                type="button"
                onClick={() => evalExitGuard.requestExit(onExitToPresensi)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs transition-colors cursor-pointer"
              >
                <span>Simpan / Keluar</span>
              </button>
            )}
          </div>
        </div>
      )}

      {students.length === 0 ? (
        <EmptyPresentStudentsCard onGoToAttendance={onGoToAttendance} />
      ) : (
        <form id={evalFormId} onSubmit={handleSaveEvaluation} noValidate className="space-y-2.5">
          <StudentSelectionSection
            students={students}
            isBulkMode={isBulkMode}
            bulkSelectedStudentIds={bulkSelectedStudentIds}
            bulkGenerationQuickOptions={bulkGenerationQuickOptions}
            onActivateBulkMode={handleActivateBulkMode}
            onSetBulkSelectedStudentIds={setBulkSelectedStudentIds}
            onRemoveStudentFromBulk={handleRemoveStudentFromBulk}
            onOpenBulkModal={() => {
              setModalSelectedStudentIds(
                isBulkMode && bulkSelectedStudentIds.length > 0 ? [...bulkSelectedStudentIds] : students.map((s) => s.id)
              );
              setIsBulkStudentModalOpen(true);
            }}
            onDeactivateBulkMode={handleDeactivateBulkMode}
            applyToAllGenerations={applyToAllGenerations}
            showCrossGenSwitch={hasPriorityPlan}
            onToggleApplyToAllGenerations={() => setApplyToAllGenerations((prev) => !prev)}
            selectedStudentId={selectedStudentId}
            currentStudent={currentStudent}
            onSelectStudentId={handleSelectStudentWithFlush}
            evaluatedStudentIds={evaluatedStudentIds}
            draftStudentIds={draftStudentIds}
            hasBulkDraft={hasBulkDraft}
            progressStats={progressStats}
          />

          <MaterialChecklistSection
            students={students}
            currentStudent={currentStudent}
            isBulkMode={isBulkMode}
            bulkSelectedStudentIds={bulkSelectedStudentIds}
            applyToAllGenerations={applyToAllGenerations}
            hasPriorityPlan={hasPriorityPlan}
            isInputFocused={isInputFocused}
            footerDockHeightPx={footerDockHeightPx}
            materialFilterScope={materialFilterScope}
            scopeCounts={materialsHook.scopeCounts}
            onSelectScope={(scope) => handleSelectScope(scope)}
            onEnableCrossGeneration={() => {
              setApplyToAllGenerations(true);
              toast.info('Mode Terapkan Lintas Jenjang diaktifkan', 3000);
            }}
            onFocusMatchingStudents={handleFocusMatchingStudents}
            materialSearchQuery={materialsHook.materialSearchQuery}
            onMaterialSearchQueryChange={materialsHook.setMaterialSearchQuery}
            onClearDebouncedSearch={() => {
              materialsHook.setMaterialSearchQuery('');
              materialsHook.setDebouncedSearch('');
            }}
            debouncedSearch={materialsHook.debouncedSearch}
            isSearching={materialsHook.isSearching}
            isLoadingMode={materialsHook.isLoadingMode}
            isLoadingMore={materialsHook.isLoadingMore}
            activeGenFilterIds={materialsHook.activeGenFilterIds}
            activeMonthFilters={materialsHook.activeMonthFilters}
            activeStatusFilters={materialsHook.activeStatusFilters}
            totalActiveAdvancedFilters={materialsHook.totalActiveAdvancedFilters}
            availableGenerations={materialsHook.availableGenerations}
            onOpenAdvancedFilterModal={materialsHook.openAdvancedFilterModal}
            onRemoveGenFilter={(genId) => {
              const nextGenIds = materialsHook.activeGenFilterIds.filter((id) => id !== genId);
              materialsHook.setActiveGenFilterIds(nextGenIds);
              syncAdvancedFiltersWithServer(nextGenIds, materialsHook.activeMonthFilters);
            }}
            onRemoveMonthFilter={(mNum) => {
              const nextMonths = materialsHook.activeMonthFilters.filter((m) => m !== mNum);
              materialsHook.setActiveMonthFilters(nextMonths);
              syncAdvancedFiltersWithServer(materialsHook.activeGenFilterIds, nextMonths);
            }}
            onRemoveStatusFilter={(st) =>
              materialsHook.setActiveStatusFilters((prev) => prev.filter((s) => s !== st))
            }
            onClearAllActiveFilters={materialsHook.handleClearAllActiveFilters}
            filteredMaterials={filteredMaterials}
            loadedMaterialsCount={loadedMaterials.length}
            totalCount={materialsHook.totalCount}
            hasMore={materialsHook.hasMore}
            onLoadMore={materialsHook.loadMore}
            sentinelRef={materialsHook.sentinelRef}
            expandedMaterialIds={expandedMaterialIds}
            onSetExpandedMaterialIds={setExpandedMaterialIds}
            onToggleMaterialAccordion={(matId) => {
              const mat = loadedMaterials.find((m) => m.id === matId);
              if (
                mat &&
                getMaterialCrossGenLockInfo({
                  mat,
                  scope: materialFilterScope,
                  isBulkMode,
                  currentStudent,
                  students,
                  bulkSelectedStudentIds,
                  applyToAllGenerations,
                }).isLocked
              ) {
                return;
              }
              setExpandedMaterialIds((prev) => (prev.includes(matId) ? [] : [matId]));
            }}
            showAllChecklistByMatId={showAllChecklistByMatId}
            onToggleShowAllChecklistForMat={(matId) =>
              setShowAllChecklistByMatId((prev) => ({ ...prev, [matId]: !prev[matId] }))
            }
            plannedChecklistItemIds={plannedChecklistItemIds}
            targetProgressMap={targetProgressMap}
            invalidInProgressItemIds={invalidInProgressItemIds}
            itemFeedbackInputRefs={itemFeedbackInputRefs}
            canCompleteDaerah={canCompleteDaerah}
            canCompleteDesa={canCompleteDesa}
            openAudienceTooltipMatId={openAudienceTooltipMatId}
            onToggleAudienceTooltip={(matId) =>
              setOpenAudienceTooltipMatId((prev) => (prev === matId ? null : matId))
            }
            openItemDetailTooltipId={openItemDetailTooltipId}
            onToggleItemDetailTooltip={(itemId) =>
              setOpenItemDetailTooltipId((prev) => (prev === itemId ? null : itemId))
            }
            getItemStatus={getItemStatus}
            getItemStudentStatusDetails={getItemStudentStatusDetails}
            isItemInitiallyMixed={isItemInitiallyMixed}
            onCycleItemStatus={handleCycleItemStatus}
            onBatchCompleteMaterial={handleBatchCompleteMaterial}
            onResetItemToMixed={handleResetItemToMixed}
            onScoreChange={handleScoreChange}
            onItemFeedbackChange={handleItemFeedbackChange}
          />

          <CharacterNotesFooter
            formId={evalFormId}
            onDockHeightChange={setFooterDockHeightPx}
            adabScore={adabScore}
            onAdabScoreChange={setAdabScore}
            keaktifanScore={keaktifanScore}
            onKeaktifanScoreChange={setKeaktifanScore}
            selectedTags={selectedTags}
            onToggleTag={(tag) =>
              setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]))
            }
            teacherNote={teacherNote}
            onTeacherNoteChange={setTeacherNote}
            showTeacherNote={showTeacherNote}
            onToggleShowTeacherNote={() => setShowTeacherNote((prev) => !prev)}
            teachingSummaryNotes={teachingSummaryNotes}
            onTeachingSummaryNotesChange={setTeachingSummaryNotes}
            showHandoverNote={showHandoverNote}
            onToggleShowHandoverNote={() => setShowHandoverNote((prev) => !prev)}
            onSaveHandoverNotes={handleSaveHandoverNotes}
            isSavingHandover={isSavingHandover}
            handoverSuccessMessage={handoverSuccessMessage}
            successMessage={successMessage}
            isSubmitting={isSubmitting}
            isBulkMode={isBulkMode}
            bulkSelectedCount={bulkSelectedStudentIds.length}
            modifiedItemsCount={modifiedItemsCount}
          />
        </form>
      )}

      <EvaluationBulkStudentModal
        isOpen={isBulkStudentModalOpen}
        students={students}
        filteredStudents={modalFilteredStudents}
        availableGenerations={modalAvailableGenerations}
        genFilter={modalGenFilter}
        onGenFilterChange={setModalGenFilter}
        searchQuery={modalStudentSearch}
        onSearchQueryChange={setModalStudentSearch}
        selectedStudentIds={modalSelectedStudentIds}
        onSelectedStudentIdsChange={setModalSelectedStudentIds}
        onClose={() => setIsBulkStudentModalOpen(false)}
        onConfirm={(selectedIds) => {
          setIsBulkStudentModalOpen(false);
          handleActivateBulkMode(selectedIds);
        }}
      />

      <EvaluationAdvancedFilterModal
        isOpen={materialsHook.isAdvancedFilterModalOpen}
        activeTab={materialsHook.advancedFilterActiveTab}
        onTabChange={materialsHook.setAdvancedFilterActiveTab}
        availableGenerations={materialsHook.availableGenerations}
        currentStudentGenerationId={currentStudent?.generationId}
        currentMonth={currentMonth}
        monthNames={MONTH_NAMES}
        draftGenFilterIds={materialsHook.draftGenFilterIds}
        onDraftGenFilterIdsChange={materialsHook.setDraftGenFilterIds}
        draftMonthFilters={materialsHook.draftMonthFilters}
        onDraftMonthFiltersChange={materialsHook.setDraftMonthFilters}
        draftStatusFilters={materialsHook.draftStatusFilters}
        onDraftStatusFiltersChange={materialsHook.setDraftStatusFilters}
        totalDraftFilters={materialsHook.totalDraftAdvancedFilters}
        onReset={materialsHook.handleResetDraftFilters}
        onClose={() => materialsHook.setIsAdvancedFilterModalOpen(false)}
        onApply={materialsHook.handleApplyAdvancedFilters}
      />

      <EvaluationAudienceModal
        material={activeAudienceMat}
        students={students}
        bulkSelectedStudentIds={bulkSelectedStudentIds}
        applyToAllGenerations={applyToAllGenerations}
        onClose={() => setOpenAudienceTooltipMatId(null)}
      />

      <EvaluationItemStatusModal
        item={activeItemDetail?.item || null}
        details={
          activeItemDetail ? getItemStudentStatusDetails(activeItemDetail.mat, activeItemDetail.item.id) : null
        }
        onClose={() => setOpenItemDetailTooltipId(null)}
      />

      <DraftExitConfirmModal
        isOpen={evalExitGuard.isExitModalOpen}
        title="Simpan penilaian sebagai draft?"
        description="Anda memiliki isian nilai atau catatan yang belum dikirim ke server. Pilih simpan draft agar bisa dilanjutkan nanti, atau hapus perubahan."
        saveDraftHint="Simpan sementara penilaian di perangkat ini sebelum keluar"
        discardHint="Hapus semua draft penilaian sesi yang belum dikirim ke server"
        continueLabel="Teruskan Mengedit"
        onSaveDraft={evalExitGuard.confirmSaveDraft}
        onDiscard={evalExitGuard.confirmDiscard}
        onContinueEditing={evalExitGuard.cancelExit}
      />
    </div>
  );
}
