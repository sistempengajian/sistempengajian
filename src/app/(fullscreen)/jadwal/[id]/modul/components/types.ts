import type { StudentSessionAttendanceStatus } from '@/components/jadwal/detail/scheduleDetailTypes';
import type { ModuleProgressStatus } from '@/lib/modul-grading-helpers';

export type { ModuleProgressStatus };

export interface ModuleStudentCapsule {
  studentId: string;
  nicknameDisplay: string;
  fullName: string;
  className: string | null;
  generationId: string | null;
  isCompleted: boolean;
  isInProgress: boolean;
  score: number | null;
  teacherFeedback: string | null;
  attendanceStatus: StudentSessionAttendanceStatus;
}

export interface ModulePriorityItemCard {
  checklistItemId: string;
  itemTitle: string;
  description: string | null;
  completionTierLevel: string;
  isTierLockedForTeacher: boolean;
  tierRestrictionLabel: string | null;
  pointsWeight: number;
  materialId: string;
  materialTitle: string;
  materialDescription: string | null;
  materialFileUrl: string | null;
  materialNotes: string | null;
  versionLabel: string | null;
  generationId: string | null;
  generationName: string | null;
  students: ModuleStudentCapsule[];
}

export interface ModuleStudentSessionEval {
  studentId: string;
  adabScore: number;
  keaktifanScore: number;
  teacherPrivateNote: string | null;
}

export interface ModuleCohortStudentSummary {
  studentId: string;
  nicknameDisplay: string;
  fullName: string;
  className: string | null;
  generationId: string | null;
  generationName: string | null;
  attendanceStatus: StudentSessionAttendanceStatus;
}

export const PROCESS_FEEDBACK_CHIPS = [
  'Tajwid Perlu Latihan',
  'Butuh Bimbingan Tambahan',
  'Lanjutkan Pertemuan Berikutnya',
  'Makhraj Belum Konsisten',
] as const;

export const ADAB_QUICK_PILLS = [75, 80, 85, 90, 95, 100] as const;

export function getTierRestrictionLabel(completionTierLevel: string): string | null {
  if (completionTierLevel === 'DAERAH_ONLY') {
    return 'Tuntas khusus PJ Daerah';
  }
  if (completionTierLevel === 'DESA_AND_ABOVE') {
    return 'Tuntas khusus PJ Desa';
  }
  return null;
}
