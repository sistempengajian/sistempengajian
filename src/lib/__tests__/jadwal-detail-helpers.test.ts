import assert from 'node:assert/strict';
import { AttendanceStatus, ChecklistProgressStatus } from '@prisma/client';
import {
  computeCollectiveMaterialsProgress,
  doesParticipantMatchScheduleScope,
  normalizeChecklistProgressStatus,
  resolveMaterialTargetStudentIds,
  resolveStudentSessionAttendanceStatus,
} from '@/app/(protected)/jadwal/lib/jadwal-detail-helpers';

function runTests() {
  // 1. Multi-generation combined session denominator only counts matching generation students
  {
    const genMap = new Map<string, string | null>([
      ['st-pra-1', 'gen-pra'],
      ['st-pra-2', 'gen-pra'],
      ['st-rem-1', 'gen-rem'],
      ['st-rem-2', 'gen-rem'],
      ['st-rem-3', 'gen-rem'],
    ]);

    const targetsPra = resolveMaterialTargetStudentIds({
      materialGenerationId: 'gen-pra',
      candidateStudentIds: ['st-pra-1', 'st-pra-2', 'st-rem-1', 'st-rem-2', 'st-rem-3'],
      studentGenerationMap: genMap,
      isCombinedMultiGeneration: true,
    });
    assert.deepEqual(targetsPra, ['st-pra-1', 'st-pra-2']);

    // Unused generation on combined multi-generation yields []
    const targetsCaberawit = resolveMaterialTargetStudentIds({
      materialGenerationId: 'gen-cab',
      candidateStudentIds: ['st-pra-1', 'st-rem-1'],
      studentGenerationMap: genMap,
      isCombinedMultiGeneration: true,
    });
    assert.deepEqual(targetsCaberawit, []);

    // Non-combined manual override falls back to candidate students
    const targetsSingleFallback = resolveMaterialTargetStudentIds({
      materialGenerationId: 'gen-cab',
      candidateStudentIds: ['st-pra-1', 'st-pra-2'],
      studentGenerationMap: genMap,
      isCombinedMultiGeneration: false,
    });
    assert.deepEqual(targetsSingleFallback, ['st-pra-1', 'st-pra-2']);
  }

  // 2. Collective material progress respects per-material generation scope
  {
    const materials = [
      {
        id: 'mat-pra',
        targetGeneration: { id: 'gen-pra' },
        checklistItems: [{ id: 'item-p1' }, { id: 'item-p2' }],
      },
      {
        id: 'mat-rem',
        targetGeneration: { id: 'gen-rem' },
        checklistItems: [{ id: 'item-r1' }],
      },
    ];
    const genMap = new Map<string, string | null>([
      ['st-pra-1', 'gen-pra'],
      ['st-pra-2', 'gen-pra'],
      ['st-rem-1', 'gen-rem'],
    ]);
    const progress = computeCollectiveMaterialsProgress({
      materials,
      scopedStudentIds: ['st-pra-1', 'st-pra-2', 'st-rem-1'],
      studentGenerationMap: genMap,
      isCombinedMultiGeneration: true,
      progressRecords: [
        { checklistItemId: 'item-p1', studentId: 'st-pra-1', score: 90, isCompleted: true },
        { checklistItemId: 'item-p2', studentId: 'st-pra-1', score: 80, isCompleted: true },
        { checklistItemId: 'item-r1', studentId: 'st-rem-1', score: 95, isCompleted: true },
      ],
    });

    assert.equal(progress['mat-pra'].totalStudents, 2);
    assert.equal(progress['mat-pra'].completedStudents, 1);
    assert.equal(progress['mat-pra'].percentage, 50);
    assert.equal(progress['mat-pra'].checklistItemsProgress['item-p1'].totalStudents, 2);
    assert.equal(progress['mat-pra'].checklistItemsProgress['item-p1'].completedCount, 1);

    assert.equal(progress['mat-rem'].totalStudents, 1);
    assert.equal(progress['mat-rem'].completedStudents, 1);
    assert.equal(progress['mat-rem'].percentage, 100);
  }

  // 3. Attendance resolution: ALPA during active live session displays BELUM_ABSEN, completed displays ALPA
  {
    assert.equal(
      resolveStudentSessionAttendanceStatus({
        recordStatus: AttendanceStatus.ALPA,
        hasActiveSession: true,
        isScheduleEnded: false,
        scheduleStatus: 'ACTIVE',
      }),
      'BELUM_ABSEN'
    );
    assert.equal(
      resolveStudentSessionAttendanceStatus({
        recordStatus: null,
        hasActiveSession: false,
        isScheduleEnded: true,
        scheduleStatus: 'COMPLETED',
      }),
      'ALPA'
    );
    assert.equal(
      resolveStudentSessionAttendanceStatus({
        recordStatus: AttendanceStatus.HADIR,
        hasActiveSession: true,
        isScheduleEnded: false,
        scheduleStatus: 'ACTIVE',
      }),
      'HADIR'
    );
  }

  // 4. Checklist progress normalization
  {
    assert.equal(
      normalizeChecklistProgressStatus({ isCompleted: true, status: ChecklistProgressStatus.NOT_STARTED }),
      'COMPLETED'
    );
    assert.equal(
      normalizeChecklistProgressStatus({ isCompleted: false, status: ChecklistProgressStatus.IN_PROGRESS }),
      'IN_PROGRESS'
    );
    assert.equal(
      normalizeChecklistProgressStatus({ isCompleted: false, status: ChecklistProgressStatus.NOT_STARTED }),
      'NOT_STARTED'
    );
  }

  // 5. Scope check for student/parent matching DESA-tier class or KELOMPOK class
  {
    const schedule = {
      organizationId: 'org-desa',
      targetScope: 'KELAS',
      targetClasses: [
        { class: { organizationId: 'org-kel-1', generationId: 'gen-pra' } },
      ],
      targetGenerations: [],
    };
    assert.equal(
      doesParticipantMatchScheduleScope({
        schedule,
        personOrgId: 'org-kel-1',
        personParentOrgId: 'org-desa',
        personGrandParentOrgId: 'org-daerah',
        personGenId: 'gen-pra',
      }),
      true
    );
    assert.equal(
      doesParticipantMatchScheduleScope({
        schedule,
        personOrgId: 'org-kel-1',
        personParentOrgId: 'org-desa',
        personGrandParentOrgId: 'org-daerah',
        personGenId: 'gen-rem',
      }),
      false
    );
  }

  console.log('jadwal-detail-helpers unit tests passed (5 cases).');
}

runTests();
