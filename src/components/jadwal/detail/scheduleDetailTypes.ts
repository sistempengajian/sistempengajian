import type { RoleTheme } from '@/lib/theme';

export interface ScheduleChecklistItemProgress {
  checklistItemId: string;
  totalStudents: number;
  completedCount: number;
  percentage: number;
  averageScore: number;
}

export interface ScheduleMaterialProgress {
  materialId: string;
  totalItems: number;
  completedItemsSum: number;
  totalPossibleCompletions: number;
  percentage: number;
  averageScore: number;
  totalStudents: number;
  completedStudents: number;
  checklistItemsProgress: Record<string, ScheduleChecklistItemProgress>;
}

export interface ClassProgressBreakdown {
  classId: string;
  className: string;
  generationId?: string | null;
  totalStudents: number;
  materialsProgress: Record<string, ScheduleMaterialProgress>;
}

export interface StudentPersonalChecklistItemProgress {
  checklistItemId: string;
  isCompleted: boolean;
  score: number | null;
  teacherFeedback?: string | null;
  feedbackTags?: string[];
  evaluatedAt?: string | null;
}

export interface StudentPersonalMaterialProgress {
  materialId: string;
  totalItems: number;
  completedItems: number;
  percentage: number;
  averageScore: number;
  isCompleted: boolean;
  checklistItems: Record<string, StudentPersonalChecklistItemProgress>;
}

export interface StudentPersonalData {
  studentId: string;
  studentName: string;
  avatarUrl?: string | null;
  generationId?: string | null;
  generationName?: string | null;
  absenceRequestUrl?: string;
  materialsProgress: Record<string, StudentPersonalMaterialProgress>;
}

export interface FilteredTargetClassItem {
  classId: string;
  className: string;
  tierLevel: string;
  generationId: string;
  generationName: string | null;
  totalStudents: number;
}

export type StudentSessionAttendanceStatus =
  | 'HADIR'
  | 'TERLAMBAT'
  | 'SAKIT'
  | 'IZIN'
  | 'ALPA'
  | 'BELUM_ABSEN';

export interface ScheduleClassStudentRow {
  studentId: string;
  fullName: string;
  displayName: string;
  nickname: string | null;
  gender: 'MALE' | 'FEMALE';
  generationName: string | null;
  attendanceStatus?: StudentSessionAttendanceStatus;
  pendingAbsenceType?: 'SAKIT' | 'IZIN' | null;
  isSelfOrChild?: boolean;
}

export interface ScheduleClassStudentsResult {
  targetKey: string;
  students: ScheduleClassStudentRow[];
  canSeeAttendance: boolean;
}

export interface MaterialStudentItemStatus {
  studentId: string;
  fullName: string;
  displayName: string;
  nickname: string | null;
  className: string | null;
  generationId: string | null;
  generationName: string | null;
  attendanceStatus: StudentSessionAttendanceStatus;
  isCompleted: boolean;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  score: number | null;
  feedbackTags: string[];
  teacherFeedback: string | null;
}

export interface MaterialStudentTargetSummary {
  studentId: string;
  fullName: string;
  displayName: string;
  nickname: string | null;
  className: string | null;
  generationId: string | null;
  generationName: string | null;
  attendanceStatus: StudentSessionAttendanceStatus;
  completedCount: number;
  inProgressCount: number;
  totalCount: number;
  percentage: number;
  averageScore: number;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
}

export interface ScheduleMaterialStudentTargetsResult {
  materialId: string;
  materialTitle: string;
  totalTargetStudents: number;
  studentsSummary: MaterialStudentTargetSummary[];
  checklistStudentTargets: Record<string, MaterialStudentItemStatus[]>;
}

export interface ScheduleProgressData {
  mode: 'COLLECTIVE' | 'PERSONAL';
  totalTargetStudents?: number;
  targetStudentIds?: string[];
  combined?: {
    totalStudents: number;
    scopeLabel: string;
    materialsProgress: Record<string, ScheduleMaterialProgress>;
  };
  classesBreakdown?: ClassProgressBreakdown[];
  studentsPersonal?: StudentPersonalData[];
  activeStudentId?: string;
  userRoleCategory?: 'SANTRI' | 'ORANG_TUA' | 'TEACHER' | 'PJ';
}

export interface ScheduleRolePermissions {
  manage: {
    canManage: boolean;
    canApprove: boolean;
    canEdit: boolean;
    canDelete: boolean;
    canDelegateBadal: boolean;
    canRequestBadal: boolean;
    canBroadcast: boolean;
    canOpenPresensi: boolean;
    canOpenLessonPlan: boolean;
  };
  teacher: {
    canEdit: boolean;
    canDelete: boolean;
    canDelegateBadal: boolean;
    canRequestBadal: boolean;
    canBroadcast: boolean;
    canOpenPresensi: boolean;
    canOpenLessonPlan: boolean;
    isAssignedOrHomeroom: boolean;
  };
  parent: {
    canSubmitAbsence: boolean;
    canOpenPresensi: boolean;
    isParticipant: boolean;
  };
  student: {
    canSubmitAbsence: boolean;
    canOpenPresensi: boolean;
    isParticipant: boolean;
  };
}

export interface DetailAccentTokens {
  iconText: string;
  softBadge: string;
  activeTab: string;
  primaryButton: string;
  primaryRing: string;
  outlinePill: string;
  accordionActive: string;
  stickyAccent: 'emerald' | 'teal' | 'indigo' | 'sky' | 'purple';
}

export const DETAIL_ACCENT_MAP: Record<RoleTheme['roleKey'], DetailAccentTokens> = {
  SANTRI: {
    iconText: 'text-emerald-600',
    softBadge: 'text-emerald-800 bg-emerald-50 border-emerald-200/70',
    activeTab: 'bg-emerald-600 text-white shadow-xs',
    primaryButton: 'bg-emerald-600 hover:bg-emerald-500 text-white',
    primaryRing: 'ring-emerald-400/40',
    outlinePill: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100',
    accordionActive: 'bg-white border-emerald-200/90 shadow-2xs ring-1 ring-emerald-500/10',
    stickyAccent: 'emerald',
  },
  PENGAJAR: {
    iconText: 'text-teal-600',
    softBadge: 'text-teal-800 bg-teal-50 border-teal-200/70',
    activeTab: 'bg-teal-700 text-white shadow-xs',
    primaryButton: 'bg-teal-600 hover:bg-teal-700 text-white',
    primaryRing: 'ring-teal-400/40',
    outlinePill: 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100',
    accordionActive: 'bg-white border-teal-200/90 shadow-2xs ring-1 ring-teal-500/10',
    stickyAccent: 'teal',
  },
  ORANG_TUA: {
    iconText: 'text-indigo-600',
    softBadge: 'text-indigo-800 bg-indigo-50 border-indigo-200/70',
    activeTab: 'bg-indigo-600 text-white shadow-xs',
    primaryButton: 'bg-indigo-600 hover:bg-indigo-700 text-white',
    primaryRing: 'ring-indigo-400/40',
    outlinePill: 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100',
    accordionActive: 'bg-white border-indigo-200/90 shadow-2xs ring-1 ring-indigo-500/10',
    stickyAccent: 'indigo',
  },
  PJ: {
    iconText: 'text-blue-600',
    softBadge: 'text-blue-800 bg-sky-50 border-blue-200/70',
    activeTab: 'bg-blue-600 text-white shadow-xs',
    primaryButton: 'bg-blue-600 hover:bg-blue-700 text-white',
    primaryRing: 'ring-blue-400/40',
    outlinePill: 'bg-sky-50 text-blue-700 border-blue-200 hover:bg-sky-100',
    accordionActive: 'bg-white border-blue-200/90 shadow-2xs ring-1 ring-blue-500/10',
    stickyAccent: 'sky',
  },
  ADMIN_MASTER: {
    iconText: 'text-purple-600',
    softBadge: 'text-purple-800 bg-purple-50 border-purple-200/70',
    activeTab: 'bg-purple-600 text-white shadow-xs',
    primaryButton: 'bg-purple-600 hover:bg-purple-700 text-white',
    primaryRing: 'ring-purple-400/40',
    outlinePill: 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100',
    accordionActive: 'bg-white border-purple-200/90 shadow-2xs ring-1 ring-purple-500/10',
    stickyAccent: 'purple',
  },
};

export const DETAIL_DATE_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export const DETAIL_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
});

export const DETAIL_TIME_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Jakarta',
});
