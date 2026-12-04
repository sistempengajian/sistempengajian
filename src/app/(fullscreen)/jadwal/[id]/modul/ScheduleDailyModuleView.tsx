'use client';

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Lock,
  NotebookPen,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import {
  saveModuleBulkEvaluation,
  saveModuleSingleEvaluation,
  updateTeachingSummaryNotes,
} from '@/app/(protected)/presensi/actions';
import { applyBulkGenerationFilter } from '@/lib/modul-grading-helpers';
import {
  ModuleBulkGradeSheet,
  type BulkGradeSubmitPayload,
} from './components/ModuleBulkGradeSheet';
import {
  ModuleIndividualGradeSheet,
  type IndividualGradeSubmitPayload,
} from './components/ModuleIndividualGradeSheet';
import {
  ModuleAdabSessionModal,
  ModuleHandoverModal,
} from './components/ModuleSessionModals';
import type {
  ModuleCohortStudentSummary,
  ModulePriorityItemCard,
  ModuleStudentCapsule,
  ModuleStudentSessionEval,
} from './components/types';

export type { ModulePriorityItemCard, ModuleStudentCapsule };

interface ScheduleDailyModuleViewProps {
  scheduleId: string;
  scheduleTitle: string;
  dateTimeLabel: string;
  venuePlaceName: string;
  teacherBroadcastNote: string | null;
  initialTeachingSummaryNotes: string | null;
  hasAttendanceSession: boolean;
  canEvaluate: boolean;
  canCompleteDaerah: boolean;
  canCompleteDesa: boolean;
  allowCrossGenFallback: boolean;
  cohortStudents: ModuleCohortStudentSummary[];
  initialStudentEvaluations: ModuleStudentSessionEval[];
  priorityItems: ModulePriorityItemCard[];
  lessonPlanUrl?: string;
}

type CapsuleFilterMode = 'ALL' | 'UNACHIEVED' | 'PRESENT_ONLY';

export default function ScheduleDailyModuleView({
  scheduleId,
  scheduleTitle,
  dateTimeLabel,
  venuePlaceName,
  teacherBroadcastNote,
  initialTeachingSummaryNotes,
  hasAttendanceSession,
  canEvaluate,
  allowCrossGenFallback,
  cohortStudents,
  initialStudentEvaluations,
  priorityItems,
  lessonPlanUrl,
}: ScheduleDailyModuleViewProps) {
  const router = useRouter();
  const toast = useToast();
  const [isRefreshing, startRefreshTransition] = useTransition();
  const inFlightMutationsRef = useRef<number>(0);

  const [cards, setCards] = useState<ModulePriorityItemCard[]>(priorityItems);
  const [teachingSummaryNotes, setTeachingSummaryNotes] = useState<string>(
    initialTeachingSummaryNotes || ''
  );
  const [sessionEvalMap, setSessionEvalMap] = useState<
    Record<string, ModuleStudentSessionEval>
  >(() => {
    const map: Record<string, ModuleStudentSessionEval> = {};
    for (const ev of initialStudentEvaluations) {
      map[ev.studentId] = ev;
    }
    return map;
  });

  useEffect(() => {
    if (inFlightMutationsRef.current === 0) {
      setCards(priorityItems);
    }
  }, [priorityItems]);

  useEffect(() => {
    if (inFlightMutationsRef.current === 0) {
      setTeachingSummaryNotes(initialTeachingSummaryNotes || '');
    }
  }, [initialTeachingSummaryNotes]);

  useEffect(() => {
    if (inFlightMutationsRef.current > 0) return;
    const map: Record<string, ModuleStudentSessionEval> = {};
    for (const ev of initialStudentEvaluations) {
      map[ev.studentId] = ev;
    }
    setSessionEvalMap(map);
  }, [initialStudentEvaluations]);

  const [capsuleFilter, setCapsuleFilter] = useState<CapsuleFilterMode>('ALL');
  const [selectedGenerationId, setSelectedGenerationId] = useState<'ALL' | string>('ALL');

  // Individual grading sheet state
  const [individualTarget, setIndividualTarget] = useState<{
    card: ModulePriorityItemCard;
    student: ModuleStudentCapsule;
  } | null>(null);
  const [isSavingSingle, setIsSavingSingle] = useState<boolean>(false);
  const [singleModalError, setSingleModalError] = useState<string | null>(null);

  // Batch (Nilai Banyak) state per card -> Opsi 1 (Pilih di Kartu + Bottom Sheet)
  const [bulkCardId, setBulkCardId] = useState<string | null>(null);
  const [bulkSelectedStudentIds, setBulkSelectedStudentIds] = useState<string[]>([]);
  const [isBulkSheetOpen, setIsBulkSheetOpen] = useState<boolean>(false);
  const [isSavingBulk, setIsSavingBulk] = useState<boolean>(false);
  const [bulkModalError, setBulkModalError] = useState<string | null>(null);

  // Adab Sesi & Handover modal states
  const [isAdabModalOpen, setIsAdabModalOpen] = useState<boolean>(false);
  const [isSavingAdabModal, setIsSavingAdabModal] = useState<boolean>(false);
  const [adabModalError, setAdabModalError] = useState<string | null>(null);

  const [isHandoverModalOpen, setIsHandoverModalOpen] = useState<boolean>(false);
  const [isSavingHandover, setIsSavingHandover] = useState<boolean>(false);
  const [handoverModalError, setHandoverModalError] = useState<string | null>(null);

  const generationOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const item of cards) {
      if (item.generationId && item.generationName) {
        const existing = map.get(item.generationId);
        if (existing) {
          existing.count++;
        } else {
          map.set(item.generationId, {
            id: item.generationId,
            name: item.generationName,
            count: 1,
          });
        }
      }
    }
    return Array.from(map.values());
  }, [cards]);

  const filteredCards = useMemo(() => {
    if (selectedGenerationId === 'ALL') return cards;
    return cards.filter((item) => item.generationId === selectedGenerationId);
  }, [cards, selectedGenerationId]);

  const activeBulkCard = useMemo(
    () => filteredCards.find((c) => c.checklistItemId === bulkCardId) || null,
    [filteredCards, bulkCardId]
  );

  const selectedBulkStudents = useMemo(() => {
    if (!activeBulkCard || bulkSelectedStudentIds.length === 0) return [];
    const selectedSet = new Set(bulkSelectedStudentIds);
    return activeBulkCard.students
      .filter((st) => selectedSet.has(st.studentId))
      .sort((a, b) => a.nicknameDisplay.localeCompare(b.nicknameDisplay, 'id'));
  }, [activeBulkCard, bulkSelectedStudentIds]);

  const handleRefresh = () => {
    startRefreshTransition(() => {
      router.refresh();
    });
  };

  const toggleBulkCardMode = (checklistItemId: string) => {
    setBulkModalError(null);
    setIsBulkSheetOpen(false);
    if (bulkCardId === checklistItemId) {
      setBulkCardId(null);
      setBulkSelectedStudentIds([]);
    } else {
      setBulkCardId(checklistItemId);
      setBulkSelectedStudentIds([]);
    }
  };

  const toggleStudentInBulk = (studentId: string) => {
    setBulkSelectedStudentIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const handleSingleGradeSubmit = async (payload: IndividualGradeSubmitPayload) => {
    const prevCards = cards;
    const prevEvalMap = sessionEvalMap;
    const targetName = individualTarget?.student.nicknameDisplay || 'santri';

    setSingleModalError(null);

    if (payload.checklistItemId && payload.status) {
      setCards((current) =>
        current.map((card) => {
          if (card.checklistItemId !== payload.checklistItemId) return card;
          return {
            ...card,
            students: card.students.map((st) => {
              if (st.studentId !== payload.studentId) return st;
              return {
                ...st,
                isCompleted: payload.status === 'COMPLETED',
                isInProgress: payload.status === 'IN_PROGRESS',
                score: payload.status === 'COMPLETED' ? (payload.score ?? 85) : null,
                teacherFeedback:
                  payload.status === 'NOT_STARTED' ? null : payload.teacherFeedback || null,
              };
            }),
          };
        })
      );
    }

    if (payload.adabUpdate) {
      setSessionEvalMap((prev) => ({
        ...prev,
        [payload.studentId]: {
          studentId: payload.studentId,
          adabScore: payload.adabUpdate!.adabScore,
          keaktifanScore: payload.adabUpdate!.keaktifanScore,
          teacherPrivateNote: payload.adabUpdate!.teacherPrivateNote,
        },
      }));
    }

    inFlightMutationsRef.current += 1;
    setIsSavingSingle(true);
    try {
      const res = await saveModuleSingleEvaluation({
        scheduleId,
        studentId: payload.studentId,
        targetCapaianUpdate:
          payload.checklistItemId && payload.status
            ? {
                checklistItemId: payload.checklistItemId,
                isCompleted: payload.status === 'COMPLETED',
                status: payload.status,
                score: payload.score,
                teacherFeedback: payload.teacherFeedback,
              }
            : undefined,
        studentEvaluationUpdate: payload.adabUpdate,
      });

      if (res.updatedProgress) {
        const updated = res.updatedProgress;
        setCards((current) =>
          current.map((card) => {
            if (card.checklistItemId !== updated.checklistItemId) return card;
            return {
              ...card,
              students: card.students.map((st) => {
                if (st.studentId !== payload.studentId) return st;
                return {
                  ...st,
                  isCompleted: updated.isCompleted,
                  isInProgress: updated.status === 'IN_PROGRESS',
                  score: updated.score,
                  teacherFeedback: updated.teacherFeedback,
                };
              }),
            };
          })
        );
      }

      if (res.updatedStudentEvaluation) {
        setSessionEvalMap((prev) => ({
          ...prev,
          [payload.studentId]: res.updatedStudentEvaluation!,
        }));
      }

      setIndividualTarget(null);
      toast.success(`Nilai ${targetName} tersimpan.`);
    } catch (err) {
      setCards(prevCards);
      setSessionEvalMap(prevEvalMap);
      const message =
        err instanceof Error ? err.message : 'Gagal menyimpan penilaian santri.';
      setSingleModalError(message);
    } finally {
      inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
      setIsSavingSingle(false);
    }
  };

  const handleBulkGradeSubmit = async (payload: BulkGradeSubmitPayload) => {
    if (!activeBulkCard || bulkSelectedStudentIds.length === 0) return;

    const matchingIds = bulkSelectedStudentIds.filter((sId) => {
      const st = activeBulkCard.students.find((item) => item.studentId === sId);
      return applyBulkGenerationFilter({
        applyToAllGenerations: allowCrossGenFallback,
        materialGenerationId: activeBulkCard.generationId,
        studentGenerationId: st?.generationId ?? null,
      });
    });

    if (matchingIds.length === 0) {
      setBulkModalError('Tidak ada santri terpilih yang cocok dengan jenjang capaian ini.');
      return;
    }

    const matchingSet = new Set(matchingIds);
    const prevCards = cards;
    const prevEvalMap = sessionEvalMap;
    setBulkModalError(null);

    setCards((current) =>
      current.map((card) => {
        if (card.checklistItemId !== payload.checklistItemId) return card;
        return {
          ...card,
          students: card.students.map((st) => {
            if (!matchingSet.has(st.studentId)) return st;
            return {
              ...st,
              isCompleted: payload.status === 'COMPLETED',
              isInProgress: payload.status === 'IN_PROGRESS',
              score: payload.status === 'COMPLETED' ? payload.score : null,
              teacherFeedback: payload.teacherFeedback || null,
            };
          }),
        };
      })
    );

    if (payload.adabUpdate) {
      setSessionEvalMap((prev) => {
        const next = { ...prev };
        for (const sId of matchingIds) {
          next[sId] = {
            studentId: sId,
            adabScore: payload.adabUpdate!.adabScore,
            keaktifanScore: payload.adabUpdate!.keaktifanScore,
            teacherPrivateNote: payload.adabUpdate!.teacherPrivateNote,
          };
        }
        return next;
      });
    }

    inFlightMutationsRef.current += 1;
    setIsSavingBulk(true);
    try {
      const res = await saveModuleBulkEvaluation({
        scheduleId,
        studentIds: matchingIds,
        targetCapaianUpdate: {
          checklistItemId: payload.checklistItemId,
          isCompleted: payload.status === 'COMPLETED',
          status: payload.status,
          score: payload.score,
          teacherFeedback: payload.teacherFeedback,
        },
        studentEvaluationUpdate: payload.adabUpdate,
        applyToAllGenerations: allowCrossGenFallback,
      });

      setIsBulkSheetOpen(false);
      setBulkCardId(null);
      setBulkSelectedStudentIds([]);
      toast.success(
        payload.adabUpdate
          ? `Nilai capaian & Adab tersimpan ke ${res.updatedStudentIds.length} santri.`
          : `Nilai tersimpan ke ${res.updatedStudentIds.length} santri.`
      );
    } catch (err) {
      setCards(prevCards);
      setSessionEvalMap(prevEvalMap);
      setBulkModalError(
        err instanceof Error ? err.message : 'Gagal menyimpan penilaian serentak.'
      );
    } finally {
      inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
      setIsSavingBulk(false);
    }
  };

  const handleAdabSessionSubmit = async (payload: {
    studentIds: string[];
    adabScore: number;
    keaktifanScore: number;
    teacherPrivateNote: string | null;
  }) => {
    const prevEvalMap = sessionEvalMap;
    setAdabModalError(null);

    setSessionEvalMap((prev) => {
      const next = { ...prev };
      for (const sId of payload.studentIds) {
        next[sId] = {
          studentId: sId,
          adabScore: payload.adabScore,
          keaktifanScore: payload.keaktifanScore,
          teacherPrivateNote: payload.teacherPrivateNote,
        };
      }
      return next;
    });

    inFlightMutationsRef.current += 1;
    setIsSavingAdabModal(true);
    try {
      const res = await saveModuleBulkEvaluation({
        scheduleId,
        studentIds: payload.studentIds,
        studentEvaluationUpdate: {
          adabScore: payload.adabScore,
          keaktifanScore: payload.keaktifanScore,
          teacherPrivateNote: payload.teacherPrivateNote,
        },
      });
      setIsAdabModalOpen(false);
      toast.success(`Penilaian Adab sesi tersimpan ke ${res.updatedStudentIds.length} santri.`);
    } catch (err) {
      setSessionEvalMap(prevEvalMap);
      setAdabModalError(
        err instanceof Error ? err.message : 'Gagal menyimpan penilaian Adab sesi.'
      );
    } finally {
      inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
      setIsSavingAdabModal(false);
    }
  };

  const handleHandoverSubmit = async (notes: string) => {
    setHandoverModalError(null);
    inFlightMutationsRef.current += 1;
    setIsSavingHandover(true);
    try {
      const res = await updateTeachingSummaryNotes({
        scheduleId,
        teachingSummaryNotes: notes,
      });
      setTeachingSummaryNotes(res.teachingSummaryNotes || '');
      setIsHandoverModalOpen(false);
      toast.success('Catatan estafet sesi disimpan.');
    } catch (err) {
      setHandoverModalError(
        err instanceof Error ? err.message : 'Gagal menyimpan catatan estafet.'
      );
    } finally {
      inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
      setIsSavingHandover(false);
    }
  };

  const showNotesStrip = Boolean(teacherBroadcastNote || teachingSummaryNotes.trim() || canEvaluate);

  return (
    <div className="min-h-screen bg-slate-50/75 text-slate-900 pb-8">
      {/* Header Minimalis Pengganti Navbar & AppHeader (Tetap 2 Kontrol Kanan) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-[0_6px_20px_-12px_rgba(15,23,42,0.12)]">
        <div className="max-w-6xl mx-auto px-2.5 sm:px-4 h-14 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <Link
              href={`/jadwal/${scheduleId}`}
              className="h-9 px-2.5 sm:px-3 rounded-full bg-slate-100/95 hover:bg-slate-200/85 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 active:scale-95"
              title="Kembali ke Rincian Jadwal"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Kembali</span>
            </Link>

            <div className="min-w-0 flex-1">
              <h1 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                {scheduleTitle}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                {dateTimeLabel} · {venuePlaceName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              aria-label="Segarkan data modul"
              title="Segarkan progres terbaru"
              className="w-9 h-9 rounded-full border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60 active:scale-95"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`}
              />
            </button>

            <Link
              href={`/presensi?scheduleId=${scheduleId}`}
              className="h-9 px-3 rounded-full bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-2xs active:scale-95"
              title="Buka lembar presensi & jurnal penilaian lengkap"
            >
              <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Jurnal</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Konten Utama (Luas, Ringkas, Clean, Padding Tipis) */}
      <main className="max-w-6xl mx-auto px-2.5 sm:px-4 pt-3 sm:pt-4 space-y-3">
        {/* Toolbar Ringkas Filter + Aksi Adab Sesi + Legend */}
        {cards.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <div
                role="group"
                aria-label="Filter status santri"
                className="inline-flex items-center p-0.5 rounded-full bg-white border border-slate-200/90 shadow-2xs"
              >
                <button
                  type="button"
                  onClick={() => setCapsuleFilter('ALL')}
                  className={`min-h-[30px] px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    capsuleFilter === 'ALL'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua
                </button>
                <button
                  type="button"
                  onClick={() => setCapsuleFilter('UNACHIEVED')}
                  className={`min-h-[30px] px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    capsuleFilter === 'UNACHIEVED'
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Belum
                </button>
                {hasAttendanceSession && (
                  <button
                    type="button"
                    onClick={() => setCapsuleFilter('PRESENT_ONLY')}
                    className={`min-h-[30px] px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      capsuleFilter === 'PRESENT_ONLY'
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Hadir
                  </button>
                )}
              </div>

              {generationOptions.length > 1 && (
                <div className="flex items-center gap-1 overflow-x-auto tab-scrollbar">
                  <button
                    type="button"
                    onClick={() => setSelectedGenerationId('ALL')}
                    className={`min-h-[30px] shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      selectedGenerationId === 'ALL'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Semua Jenjang
                  </button>
                  {generationOptions.map((gen) => (
                    <button
                      key={gen.id}
                      type="button"
                      onClick={() => setSelectedGenerationId(gen.id)}
                      className={`min-h-[30px] shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                        selectedGenerationId === gen.id
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {gen.name}
                    </button>
                  ))}
                </div>
              )}

              {canEvaluate && cohortStudents.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAdabModalError(null);
                    setIsAdabModalOpen(true);
                  }}
                  className="min-h-[30px] px-3 py-1 rounded-full bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer active:scale-95"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Adab Sesi</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5 text-[11px] sm:text-xs text-slate-500 px-1 shrink-0">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-200 border border-slate-300 inline-block" />
                <span>Belum</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-300 border border-amber-400 inline-block" />
                <span>Proses</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                <span>Tuntas</span>
              </span>
            </div>
          </div>
        )}

        {/* Strip Ringkas Catatan Persiapan & Estafet Mengajar */}
        {showNotesStrip && (
          <div className="rounded-xl bg-amber-50/90 border border-amber-200/80 px-3 py-2 text-xs text-amber-950 flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0">
              <FileText className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-1">
                {teacherBroadcastNote && (
                  <p className="text-amber-900 leading-relaxed whitespace-pre-line">
                    <strong className="text-amber-950">Catatan Persiapan:</strong>{' '}
                    {teacherBroadcastNote}
                  </p>
                )}
                {teachingSummaryNotes.trim() ? (
                  <p className="text-teal-900 leading-relaxed whitespace-pre-line">
                    <strong className="text-teal-950">Estafet Sesi:</strong>{' '}
                    {teachingSummaryNotes}
                  </p>
                ) : (
                  !teacherBroadcastNote &&
                  canEvaluate && (
                    <p className="text-amber-900/85">
                      Catatan estafet mengajar untuk pengajar berikutnya belum diisi.
                    </p>
                  )
                )}
              </div>
            </div>

            {canEvaluate && (
              <button
                type="button"
                onClick={() => {
                  setHandoverModalError(null);
                  setIsHandoverModalOpen(true);
                }}
                className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white/95 hover:bg-white border border-amber-200 text-amber-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
              >
                <NotebookPen className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>{teachingSummaryNotes.trim() ? 'Ubah Estafet' : '+ Estafet'}</span>
              </button>
            )}
          </div>
        )}

        {/* Daftar Capaian Prioritas Hari Ini */}
        {filteredCards.length > 0 ? (
          <div className="space-y-3">
            {filteredCards.map((card, index) => {
              const totalStudents = card.students.length;
              const achievedCount = card.students.filter((s) => s.isCompleted).length;
              const pct =
                totalStudents > 0 ? Math.round((achievedCount / totalStudents) * 100) : 0;

              const visibleStudents = card.students
                .filter((st) => {
                  if (capsuleFilter === 'UNACHIEVED' && st.isCompleted) return false;
                  if (
                    capsuleFilter === 'PRESENT_ONLY' &&
                    st.attendanceStatus !== 'HADIR' &&
                    st.attendanceStatus !== 'TERLAMBAT'
                  ) {
                    return false;
                  }
                  return true;
                })
                .sort((a, b) => {
                  if (a.isCompleted !== b.isCompleted) {
                    return a.isCompleted ? 1 : -1;
                  }
                  return a.nicknameDisplay.localeCompare(b.nicknameDisplay, 'id');
                });

              const isBulkModeForCard = canEvaluate && bulkCardId === card.checklistItemId;
              const presentUnachievedVisibleIds = visibleStudents
                .filter(
                  (st) =>
                    !st.isCompleted &&
                    (st.attendanceStatus === 'HADIR' || st.attendanceStatus === 'TERLAMBAT')
                )
                .map((st) => st.studentId);

              return (
                <article
                  key={card.checklistItemId}
                  className={`bg-white rounded-2xl border shadow-2xs overflow-hidden transition-colors ${
                    isBulkModeForCard
                      ? 'border-teal-500 ring-2 ring-teal-500/20'
                      : 'border-slate-200/85'
                  }`}
                >
                  {/* Informasi Materi, Capaian & Deskripsi */}
                  <div className="p-3.5 sm:p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200/70 text-[11px] font-bold shrink-0 tabular-nums">
                          #{index + 1}
                        </span>
                        <span className="font-semibold text-slate-700 truncate">
                          {card.materialTitle}
                        </span>
                        {card.generationName && (
                          <span className="text-slate-400 shrink-0 hidden sm:inline">
                            · {card.generationName}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {card.materialFileUrl && (
                          <a
                            href={card.materialFileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline shrink-0"
                          >
                            <span>E-Kitab</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        )}
                        {totalStudents > 0 && (
                          <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md tabular-nums">
                            {achievedCount}/{totalStudents}
                          </span>
                        )}
                        {canEvaluate && totalStudents > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleBulkCardMode(card.checklistItemId)}
                            className={`min-h-[30px] px-2.5 py-1 rounded-full text-xs font-bold border inline-flex items-center gap-1 transition-colors cursor-pointer active:scale-95 ${
                              isBulkModeForCard
                                ? 'bg-teal-600 text-white border-teal-600'
                                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                            <span>{isBulkModeForCard ? 'Tutup Pilih' : 'Nilai Banyak'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                          {card.itemTitle}
                        </h2>
                        {card.isTierLockedForTeacher && card.tierRestrictionLabel && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-xs font-semibold">
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>{card.tierRestrictionLabel}</span>
                          </span>
                        )}
                      </div>
                      {(card.description || card.materialDescription) && (
                        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                          {card.description || card.materialDescription}
                        </p>
                      )}
                      {card.materialNotes && (
                        <p className="text-xs text-amber-800 bg-amber-50/75 border border-amber-200/70 rounded-lg px-2.5 py-1.5 leading-relaxed whitespace-pre-line">
                          <strong>Catatan Materi:</strong> {card.materialNotes}
                        </p>
                      )}
                    </div>

                    {totalStudents > 0 && (
                      <div className="w-full h-1 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Strip Pintasan Pilih Cepat saat Mode Nilai Banyak Aktif */}
                  {isBulkModeForCard && (
                    <div className="px-3.5 py-2 sm:px-4 bg-teal-50/85 border-t border-teal-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-teal-950 tabular-nums">
                        Ketuk nama santri untuk memilih serentak ({bulkSelectedStudentIds.length} dipilih)
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {hasAttendanceSession && presentUnachievedVisibleIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setBulkSelectedStudentIds(presentUnachievedVisibleIds)}
                            className="px-2.5 py-1 rounded-full bg-teal-600 hover:bg-teal-700 text-white font-semibold cursor-pointer"
                          >
                            Pilih Hadir &amp; Belum ({presentUnachievedVisibleIds.length})
                          </button>
                        )}
                        {visibleStudents.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setBulkSelectedStudentIds(visibleStudents.map((st) => st.studentId))
                            }
                            className="px-2.5 py-1 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold cursor-pointer"
                          >
                            Semua Tampil ({visibleStudents.length})
                          </button>
                        )}
                        {bulkSelectedStudentIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setBulkSelectedStudentIds([])}
                            className="px-2.5 py-1 rounded-full bg-white hover:bg-slate-50 text-slate-500 border border-slate-200 font-semibold cursor-pointer"
                          >
                            Kosongkan
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Kapsul Nama Panggilan Santri Target */}
                  <div className="px-3.5 py-3 sm:px-4 bg-slate-50/45 border-t border-slate-100">
                    {totalStudents === 0 ? (
                      <p className="text-xs text-slate-500">
                        Tidak ada santri aktif pada jenjang sasaran capaian ini.
                      </p>
                    ) : visibleStudents.length === 0 ? (
                      <p className="text-xs text-emerald-700 font-semibold inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          {capsuleFilter === 'UNACHIEVED'
                            ? 'Semua santri sasaran sudah mencapai target ini.'
                            : 'Tidak ada santri hadir yang sesuai filter pada capaian ini.'}
                        </span>
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {visibleStudents.map((st) => {
                          const isPresent =
                            st.attendanceStatus === 'HADIR' ||
                            st.attendanceStatus === 'TERLAMBAT';
                          const isBulkSelected =
                            isBulkModeForCard && bulkSelectedStudentIds.includes(st.studentId);

                          const capsuleClasses = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs sm:text-sm font-medium border transition-colors ${
                            isBulkSelected
                              ? 'bg-teal-600 text-white border-teal-700 shadow-2xs'
                              : st.isCompleted
                                ? 'bg-emerald-100/85 text-emerald-900 border-emerald-200/90'
                                : st.isInProgress
                                  ? 'bg-amber-50 text-amber-950 border-amber-300'
                                  : 'bg-white text-slate-800 border-slate-200/90'
                          }`;

                          const innerContent = (
                            <>
                              {isBulkSelected ? (
                                <Check className="w-3.5 h-3.5 text-white shrink-0" />
                              ) : st.isCompleted ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              ) : st.isInProgress ? (
                                <span
                                  className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                                  aria-label="Dalam proses"
                                />
                              ) : null}

                              <span>{st.nicknameDisplay}</span>

                              {!isBulkSelected && st.isCompleted && st.score !== null && (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-200/80 text-emerald-950 text-[11px] font-bold leading-none tabular-nums">
                                  {st.score}
                                </span>
                              )}

                              {!isBulkSelected && hasAttendanceSession && isPresent && !st.isCompleted && (
                                <span
                                  className="w-1.5 h-1.5 rounded-full bg-teal-500 shrink-0"
                                  aria-label="Hadir di sesi"
                                />
                              )}
                            </>
                          );

                          if (!canEvaluate) {
                            return (
                              <span
                                key={st.studentId}
                                title={`${st.fullName}${st.className ? ` · ${st.className}` : ''}`}
                                className={capsuleClasses}
                              >
                                {innerContent}
                              </span>
                            );
                          }

                          return (
                            <button
                              key={st.studentId}
                              type="button"
                              onClick={() => {
                                if (isBulkModeForCard) {
                                  toggleStudentInBulk(st.studentId);
                                } else {
                                  setSingleModalError(null);
                                  setIndividualTarget({ card, student: st });
                                }
                              }}
                              title={`${st.fullName}${st.className ? ` · ${st.className}` : ''}`}
                              className={`${capsuleClasses} cursor-pointer active:scale-95 ${
                                !isBulkSelected
                                  ? st.isCompleted
                                    ? 'hover:bg-emerald-200/70'
                                    : st.isInProgress
                                      ? 'hover:bg-amber-100/80'
                                      : 'hover:bg-slate-100'
                                  : ''
                              }`}
                            >
                              {innerContent}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Footer Aksi Kartu untuk Mode Nilai Banyak (Opsi 1 -> Lanjut ke Bottom Sheet) */}
                  {isBulkModeForCard && (
                    <div className="px-3.5 py-2.5 sm:px-4 bg-white border-t border-slate-200/85 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBulkModalError(null);
                          setIsBulkSheetOpen(false);
                          setBulkCardId(null);
                          setBulkSelectedStudentIds([]);
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                      >
                        Batal
                      </button>

                      <button
                        type="button"
                        disabled={bulkSelectedStudentIds.length === 0}
                        onClick={() => {
                          setBulkModalError(null);
                          setIsBulkSheetOpen(true);
                        }}
                        className="flex-1 sm:flex-none min-h-[38px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all shadow-2xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
                      >
                        <span>Lanjut Nilai ({bulkSelectedStudentIds.length})</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/85 p-6 sm:p-10 text-center space-y-3 shadow-2xs">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-200/80 flex items-center justify-center mx-auto">
              <Sparkles className="w-5 h-5" />
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Belum Ada Capaian Prioritas Terpilih
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              Pilih capaian prioritas sesi ini di Portal Persiapan Mengajar agar daftar target dan kapsul santri tampil di layar ini.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {lessonPlanUrl && (
                <Link
                  href={lessonPlanUrl}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors shadow-2xs"
                >
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>Pilih di Portal Persiapan Ajar</span>
                </Link>
              )}
              <Link
                href={`/jadwal/${scheduleId}`}
                className="h-9 inline-flex items-center gap-1.5 px-4 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Kembali ke Detail Jadwal</span>
              </Link>
            </div>
          </div>
        )}
      </main>

      {/* Sheet Penilaian Individu (1 Santri × 1 Capaian + Opsional Adab Sesi) */}
      {canEvaluate && (
        <ModuleIndividualGradeSheet
          target={individualTarget}
          existingSessionEval={
            individualTarget ? sessionEvalMap[individualTarget.student.studentId] : undefined
          }
          isSubmitting={isSavingSingle}
          errorMessage={singleModalError}
          onClose={() => {
            setSingleModalError(null);
            setIndividualTarget(null);
          }}
          onSubmit={handleSingleGradeSubmit}
        />
      )}

      {/* Sheet Penilaian Mode Nilai Banyak (Opsi 1: Pilih di Kartu -> Isi Nilai di Sheet) */}
      {canEvaluate && (
        <ModuleBulkGradeSheet
          isOpen={isBulkSheetOpen}
          card={activeBulkCard}
          selectedStudents={selectedBulkStudents}
          isSubmitting={isSavingBulk}
          errorMessage={bulkModalError}
          onClose={() => {
            setBulkModalError(null);
            setIsBulkSheetOpen(false);
          }}
          onSubmit={handleBulkGradeSubmit}
        />
      )}

      {/* Modal Penilaian Adab Sesi (Massal / Selektif) & Catatan Estafet */}
      {canEvaluate && (
        <>
          <ModuleAdabSessionModal
            isOpen={isAdabModalOpen}
            students={cohortStudents}
            hasAttendanceSession={hasAttendanceSession}
            isSubmitting={isSavingAdabModal}
            errorMessage={adabModalError}
            onClose={() => {
              setAdabModalError(null);
              setIsAdabModalOpen(false);
            }}
            onSubmit={handleAdabSessionSubmit}
          />
          <ModuleHandoverModal
            isOpen={isHandoverModalOpen}
            initialNotes={teachingSummaryNotes}
            isSubmitting={isSavingHandover}
            errorMessage={handoverModalError}
            onClose={() => {
              setHandoverModalError(null);
              setIsHandoverModalOpen(false);
            }}
            onSubmit={handleHandoverSubmit}
          />
        </>
      )}
    </div>
  );
}
