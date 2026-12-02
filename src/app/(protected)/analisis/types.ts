import type { ExportRecapDomainKey } from '@/lib/curriculumClassification';

export type AnalyticsScopeType =
  | 'CLASS'
  | 'HOMEROOM_ALL'
  | 'GENERATION'
  | 'KELOMPOK'
  | 'DESA'
  | 'DAERAH'
  | 'CUSTOM';

export type AnalyticsPeriod =
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'THIS_SEMESTER'
  | 'ALL';

export interface ScopeFilterOption {
  id: string;
  name: string;
  type: AnalyticsScopeType;
  subtitle?: string;
  count?: number;
  isHomeroom?: boolean;
  isTeachingHistory?: boolean;
}

export interface HomeroomClassOption {
  id: string;
  name: string;
  generationName?: string;
  organizationName?: string;
  studentCount: number;
  isHomeroom?: boolean;
}

export interface StudentSelectorItem {
  id: string;
  fullName: string;
  nickname?: string | null;
  gender: 'MALE' | 'FEMALE';
  className: string;
  generationName: string;
  organizationName: string;
}

export interface AnalyticsFilterOptions {
  allowedScopeTypes: AnalyticsScopeType[];
  classes: ScopeFilterOption[];
  homeroomClasses?: HomeroomClassOption[];
  generations: ScopeFilterOption[];
  kelompoks: ScopeFilterOption[];
  desas: ScopeFilterOption[];
  daerahs: ScopeFilterOption[];
  availableStudents: StudentSelectorItem[];
  defaultScope: {
    type: AnalyticsScopeType;
    id: string;
    name: string;
    classIds?: string[];
  };
}

export interface AnalyticsSummaryKPI {
  totalStudents: number;
  activeStudentsCount: number;
  attendanceRate: number; // 0-100%
  onTimeRate: number; // 0-100%
  lateRate: number; // 0-100%
  absentRate: number; // 0-100% (alpa)
  excusedRate: number; // 0-100% (izin/sakit)
  curriculumMasteryRate: number; // 0-100%
  characterAverage: number; // 0-100
  topPerformerCount: number;
  atRiskCount: number;
  averageStreak: number;
  completedSessionsCount: number; // Total pengajian yang statusnya selesai pada periode terpilih
}

export interface AttendanceTrendItem {
  periodLabel: string; // misal: "Pekan 1 (1-7 Sep)"
  startDate?: string;
  endDate?: string;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  alpa: number;
  rate: number; // persentase hadir+terlambat+izin+sakit
  completedSessions?: number; // Total sesi pengajian selesai di pekan ini
}

export interface CurriculumCategoryMastery {
  category: string;
  masteryRate: number; // 0-100%
  completedItems: number;
  totalItems: number;
  color: string;
}

export interface CharacterDimensionScore {
  dimension: string;
  score: number; // 0-100
  benchmark: number; // target (e.g. 75)
}

export interface BenchmarkComparisonItem {
  id: string;
  name: string;
  type: 'KELAS' | 'GENERASI' | 'KELOMPOK' | 'DESA';
  studentCount: number;
  attendanceRate: number;
  curriculumRate: number;
  characterScore: number;
}

export interface StudentDomainRecapStat {
  completed: number;
  target: number;
  percentage10: number | null; // kelipatan 10 (0..100), null jika target === 0
}

export interface PerformerStudentItem {
  studentId: string;
  fullName: string;
  nickname?: string | null;
  gender: 'MALE' | 'FEMALE';
  className: string;
  generationName: string;
  generationCode?: string;
  organizationName: string;
  attendanceRate: number;
  curriculumRate: number;
  characterScore: number;
  compositeScore: number;
  reasons: string[];
  status: 'TOP' | 'STABLE' | 'AT_RISK';
  parentName?: string;
  parentPhone?: string;
  homeroomTeacherName?: string;
  recapDomains?: Record<ExportRecapDomainKey, StudentDomainRecapStat>;
}

export interface ParentVerificationItem {
  studentId: string;
  studentName: string;
  studentNickname?: string | null;
  gender: 'MALE' | 'FEMALE';
  className: string;
  parentName: string;
  parentPhone?: string;
  totalRequired: number;
  totalVerified: number;
  totalPending: number;
  verificationRate: number; // 0-100%
  lastVerifiedAt?: string;
  status: 'AKTIF' | 'SEDANG' | 'PERLU_DIPACU';
}

export interface ParentEngagementSummary {
  hasVerificationTasks: boolean;
  totalRequiredTasks: number;
  totalVerifiedTasks: number;
  totalPendingTasks: number;
  overallVerificationRate: number; // 0-100%
  parentItems: ParentVerificationItem[];
}

export type TeachingRecapSource = 'UMUM' | 'BULANAN' | 'LINTAS_JENJANG';

export type TeachingRecapAuthority =
  | 'MANAGER_UNIT'
  | 'HOMEROOM'
  | 'MIXED_TEACHER'
  | 'TEACHER_SESSIONS_ONLY';

export interface TeachingRecapStudentRecord {
  studentId: string;
  isCrossGen: boolean;
  evaluatedAt: string;
  feedback?: string | null;
}

export interface TeachingRecapItem {
  checklistItemId: string;
  itemTitle: string;
  itemDescription?: string | null;
  orderIndex?: number;
  materialId: string;
  materialTitle: string;
  targetGenerationId: string;
  targetGenerationName: string;
  sources: TeachingRecapSource[];
  taughtCount: number;
  completedCount: number;
  inProgressCount: number;
  crossGenCount: number;
  priorCount: number;
  untaughtCount: number;
  targetGenStudentCount: number;
  completedEntries: TeachingRecapStudentRecord[];
  inProgressEntries: TeachingRecapStudentRecord[];
  priorStudentIds: string[];
  untaughtStudentIds: string[];
}

export interface TeachingRecapData {
  authorityMode: TeachingRecapAuthority;
  authorityLabel: string;
  items: TeachingRecapItem[];
  totals: {
    taughtItems: number;
    untaughtPlannedOrMonthlyItems: number;
    totalUmum: number;
    totalBulanan: number;
    totalLintasJenjang: number;
  };
}

export interface AnalyticsDashboardData {
  scopeInfo: {
    type: AnalyticsScopeType;
    id: string;
    name: string;
    subtitle: string;
    periodLabel: string;
    dateRangeLabel: string;
    period?: AnalyticsPeriod;
    selectedClassIds?: string[];
  };
  summary: AnalyticsSummaryKPI;
  attendanceTrends: AttendanceTrendItem[];
  curriculumCategories: CurriculumCategoryMastery[];
  characterRadar: CharacterDimensionScore[];
  benchmarkComparison: BenchmarkComparisonItem[];
  topPerformers: PerformerStudentItem[];
  atRiskStudents: PerformerStudentItem[];
  allStudents: PerformerStudentItem[];
  parentEngagement?: ParentEngagementSummary;
  teachingRecap?: TeachingRecapData;
  generatedAt: string;
}
