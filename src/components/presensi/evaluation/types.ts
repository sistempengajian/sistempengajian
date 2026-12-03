export interface StudentItem {
  id: string;
  fullName: string;
  nickname?: string | null;
  displayName?: string;
  generationId?: string;
  generationName?: string;
  classId?: string;
  className?: string;
  checkInTime?: string | null;
  method?: string;
}

export interface ChecklistItemData {
  id: string;
  materialId: string;
  itemTitle: string;
  description: string | null;
  completionTierLevel: string; // 'ANY_TIER' | 'DESA_AND_ABOVE' | 'DAERAH_ONLY'
  pointsWeight: number;
  orderIndex: number;
  isOverridden?: boolean;
  overriddenBy?: 'DESA' | 'KELOMPOK';
  isNewLocal?: boolean;
  addedBy?: 'DESA' | 'KELOMPOK';
}

export interface MaterialWithChecklists {
  id: string;
  title: string;
  description: string | null;
  fileUrl?: string | null;
  targetGenerationId: string;
  targetGeneration?: {
    id: string;
    name: string;
    code: string;
  };
  isMandatoryForTarget: boolean;
  activeVersion?: 'ASLI' | 'DESA' | 'KELOMPOK';
  versionLabel?: string;
  isCustomized?: boolean;
  isScheduled?: boolean;
  isMonthlyTarget?: boolean;
  slotIndex?: number;
  monthlyTargets?: Array<{ month: number; year: number; generationId?: string }>;
  checklistItems: ChecklistItemData[];
}

export interface StudentProgressData {
  checklistItemId: string;
  studentId: string;
  score: number | null;
  isCompleted: boolean;
  status?: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  teacherFeedback: string | null;
  evaluatedAt: string;
}

export interface SessionStudentEvaluationData {
  studentId: string;
  adabScore: number;
  keaktifanScore: number;
  teacherPrivateNote: string | null;
}

export type MaterialFilterScope = 'PRIORITY' | 'SCHEDULED' | 'MONTHLY' | 'ADDITIONAL' | 'GENERATION' | 'ALL';
export type MaterialFilterMode = MaterialFilterScope;
export type StudentEvaluationStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

export interface TargetProgressDraftEntry {
  isCompleted: boolean;
  score: number;
  teacherFeedback: string;
  pointsWeight: number;
  status?: StudentEvaluationStatus;
  isModifiedSession?: boolean;
}

export interface PresensiMaterialsCacheEntry {
  items: MaterialWithChecklists[];
  progress: StudentProgressData[];
  total: number;
  hasMore: boolean;
  page: number;
  timestamp: number;
  counts?: Record<MaterialFilterScope, number>;
}

export interface EvaluationExitGuardHandle {
  requestExit: (proceed: () => void) => boolean;
}

export interface RealtimeEvaluationSheetProps {
  scheduleId: string;
  scheduleTierLevel?: 'KELOMPOK' | 'DESA' | 'DAERAH' | string;
  organizationName?: string;
  sessionMonth?: number;
  sessionYear?: number;
  initialScopeCounts?: Record<MaterialFilterScope, number>;
  students: StudentItem[];
  materials?: MaterialWithChecklists[];
  initialProgress?: StudentProgressData[];
  initialEvaluatedStudentIds?: string[];
  initialSessionEvaluations?: SessionStudentEvaluationData[];
  canCompleteDaerah?: boolean;
  canCompleteDesa?: boolean;
  initialTotalMaterials?: number;
  initialHasMore?: boolean;
  generations?: Array<{ id: string; name: string; code: string }>;
  currentTeachingSummaryNotes?: string | null;
  plannedChecklistItemIds?: string[];
  previousSessionNotes?: {
    scheduleTitle: string;
    date: string;
    notes: string;
  } | null;
  onGoToAttendance?: () => void;
  onExitToPresensi?: () => void;
  exitGuardRef?: React.MutableRefObject<EvaluationExitGuardHandle | null>;
}

export const QUICK_TAGS = [
  '✓ Makhraj Sempurna',
  '✓ Tajwid Fasih',
  '✓ Adab & Khidmat',
  '✓ Hafalan Lancar',
  'Tajwid Perlu Latihan',
  'Butuh Bimbingan Tambahan',
];

export const SCORE_PILLS = [75, 80, 85, 90, 95, 100];

export const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export const MONTH_CODES = [
  { code: 'JAN', month: 1 },
  { code: 'FEB', month: 2 },
  { code: 'MAR', month: 3 },
  { code: 'APR', month: 4 },
  { code: 'MEI', month: 5 },
  { code: 'JUN', month: 6 },
  { code: 'JUL', month: 7 },
  { code: 'AGS', month: 8 },
  { code: 'SEP', month: 9 },
  { code: 'OKT', month: 10 },
  { code: 'NOV', month: 11 },
  { code: 'DES', month: 12 },
];

export const CACHE_TTL_MS = 5 * 60 * 1000;

export function deriveProgressItemStatus(
  prog?: Pick<StudentProgressData, 'isCompleted' | 'status' | 'teacherFeedback'>
): StudentEvaluationStatus {
  if (!prog) return 'NOT_STARTED';
  if (prog.isCompleted || prog.status === 'COMPLETED') return 'COMPLETED';
  if (
    prog.status === 'IN_PROGRESS' ||
    Boolean(prog.teacherFeedback && prog.teacherFeedback.trim() !== '')
  ) {
    return 'IN_PROGRESS';
  }
  return 'NOT_STARTED';
}

export function parseTagsAndNote(rawNote: string | null | undefined): {
  tags: string[];
  note: string;
} {
  if (!rawNote) return { tags: [], note: '' };
  const match = rawNote.match(/^\[Tags:\s*([^\]]+)\]\s*(.*)$/s);
  if (!match) {
    return { tags: [], note: rawNote };
  }
  const tags = match[1]
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  return { tags, note: (match[2] || '').trim() };
}

export function formatTagsAndNote(selectedTags: string[], teacherNote: string): string {
  const cleanNote = teacherNote.trim();
  if (selectedTags.length === 0) return cleanNote;
  return cleanNote ? `[Tags: ${selectedTags.join(', ')}] ${cleanNote}` : `[Tags: ${selectedTags.join(', ')}]`;
}

export function getMaterialMonths(mat: MaterialWithChecklists): number[] {
  const months = new Set<number>();
  if (mat.monthlyTargets && mat.monthlyTargets.length > 0) {
    mat.monthlyTargets.forEach((t) => {
      if (t.month >= 1 && t.month <= 12) months.add(t.month);
    });
  }
  const upper = mat.title.toUpperCase();
  MONTH_CODES.forEach(({ code, month }) => {
    if (new RegExp(`\\b${code}\\b`).test(upper)) {
      months.add(month);
    }
  });
  return Array.from(months);
}

export function getMaterialStudentStatus(
  mat: MaterialWithChecklists,
  progressMap: Record<
    string,
    {
      isCompleted: boolean;
      status?: StudentEvaluationStatus;
      score?: number | null;
      teacherFeedback?: string | null;
      isModifiedSession?: boolean;
    }
  >
): StudentEvaluationStatus {
  const items = mat.checklistItems;
  if (!items || items.length === 0) return 'NOT_STARTED';

  let completedCount = 0;
  let hasTouched = false;

  items.forEach((it) => {
    const p = progressMap[it.id];
    if (p?.isCompleted || p?.status === 'COMPLETED') {
      completedCount++;
      hasTouched = true;
    } else if (
      p?.status === 'IN_PROGRESS' ||
      (p?.teacherFeedback && p.teacherFeedback.trim() !== '') ||
      p?.isModifiedSession
    ) {
      hasTouched = true;
    }
  });

  if (completedCount === items.length) return 'COMPLETED';
  if (completedCount > 0 || hasTouched) return 'IN_PROGRESS';
  return 'NOT_STARTED';
}

export function buildMaterialsCacheKey(params: {
  scheduleId: string;
  scope: MaterialFilterScope | string;
  genId?: string | null;
  studentId?: string | null;
  isBulk?: boolean;
  search?: string;
}): string {
  const cleanSearch = (params.search || '').trim().toLowerCase();
  const stuKey = params.isBulk ? 'BULK' : params.studentId || 'ALL_STU';
  const base = `${params.scheduleId}_${params.scope}_${params.genId || 'ALL'}_${stuKey}`;
  return cleanSearch ? `${base}_SEARCH_${cleanSearch}` : base;
}
