import assert from 'node:assert/strict';
import { ScheduleStatus, AttendanceStatus, StudentAbsenceType } from '@prisma/client';
import {
  resolveStudentCardAttendance,
  resolveParentCardAttendance,
  shouldWarnStudentSessionNotStarted,
} from '@/components/jadwal/scheduleAttendanceUtils';

const NOW_MS = new Date('2026-12-03T12:00:00.000Z').getTime();
const PAST_END = '2026-12-03T10:00:00.000Z';
const LIVE_END = '2026-12-03T13:30:00.000Z';
const FUTURE_END = '2026-12-04T13:30:00.000Z';

function runTests() {
  // 1. Live session + no record => Scan QR
  {
    const res = resolveStudentCardAttendance({
      scheduleStatus: ScheduleStatus.ACTIVE,
      approvalStatus: 'APPROVED',
      endTime: LIVE_END,
      hasActiveSession: true,
      studentStatus: null,
      nowMs: NOW_MS,
    });
    assert.equal(res.showScanQr, true);
    assert.equal(res.badgeStatus, null);
    assert.equal(res.showPendingAbsenceIndicator, false);
  }

  // 2. Live session + initial default ALPA (from getOrOpenSession) => STILL Scan QR, NOT Alpa!
  {
    const res = resolveStudentCardAttendance({
      scheduleStatus: ScheduleStatus.SCHEDULED,
      approvalStatus: 'APPROVED',
      endTime: LIVE_END,
      hasActiveSession: true,
      studentStatus: AttendanceStatus.ALPA,
      nowMs: NOW_MS,
    });
    assert.equal(res.showScanQr, true);
    assert.equal(res.badgeStatus, null);
  }

  // 3. Live session + recorded status (HADIR/TERLAMBAT/IZIN/SAKIT) => replace Scan QR with badge
  for (const status of [
    AttendanceStatus.HADIR,
    AttendanceStatus.TERLAMBAT,
    AttendanceStatus.IZIN,
    AttendanceStatus.SAKIT,
  ]) {
    const res = resolveStudentCardAttendance({
      scheduleStatus: ScheduleStatus.ACTIVE,
      approvalStatus: 'APPROVED',
      endTime: LIVE_END,
      hasActiveSession: true,
      studentStatus: status,
      pendingAbsenceType: StudentAbsenceType.IZIN,
      nowMs: NOW_MS,
    });
    assert.equal(res.showScanQr, false, `Should hide Scan QR when ${status}`);
    assert.equal(res.badgeStatus, status);
    assert.equal(res.showPendingAbsenceIndicator, false);
  }

  // 4. Live session + ALPA/null + PENDING izin => Scan QR + Pending Absence icon indicator
  {
    const res = resolveStudentCardAttendance({
      scheduleStatus: ScheduleStatus.ACTIVE,
      approvalStatus: 'APPROVED',
      endTime: LIVE_END,
      hasActiveSession: true,
      studentStatus: AttendanceStatus.ALPA,
      pendingAbsenceType: StudentAbsenceType.IZIN,
      nowMs: NOW_MS,
    });
    assert.equal(res.showScanQr, true);
    assert.equal(res.badgeStatus, null);
    assert.equal(res.showPendingAbsenceIndicator, true);
    assert.equal(res.pendingAbsenceType, StudentAbsenceType.IZIN);
  }

  // 5. Completed session + null (QR never opened) OR ALPA => ALPA badge
  {
    const resNull = resolveStudentCardAttendance({
      scheduleStatus: ScheduleStatus.COMPLETED,
      approvalStatus: 'APPROVED',
      endTime: PAST_END,
      hasActiveSession: false,
      studentStatus: null,
      nowMs: NOW_MS,
    });
    assert.equal(resNull.showScanQr, false);
    assert.equal(resNull.badgeStatus, AttendanceStatus.ALPA);

    const resPastSchedule = resolveStudentCardAttendance({
      scheduleStatus: ScheduleStatus.SCHEDULED,
      approvalStatus: 'APPROVED',
      endTime: PAST_END,
      hasActiveSession: false,
      studentStatus: null,
      nowMs: NOW_MS,
    });
    assert.equal(resPastSchedule.showScanQr, false);
    assert.equal(resPastSchedule.badgeStatus, AttendanceStatus.ALPA);
  }

  // 6. Future scheduled session + early approved IZIN => show IZIN badge; without record => NONE
  {
    const resApprovedEarly = resolveStudentCardAttendance({
      scheduleStatus: ScheduleStatus.SCHEDULED,
      approvalStatus: 'APPROVED',
      endTime: FUTURE_END,
      hasActiveSession: false,
      studentStatus: AttendanceStatus.IZIN,
      nowMs: NOW_MS,
    });
    assert.equal(resApprovedEarly.showScanQr, false);
    assert.equal(resApprovedEarly.badgeStatus, AttendanceStatus.IZIN);

    const resFutureBlank = resolveStudentCardAttendance({
      scheduleStatus: ScheduleStatus.SCHEDULED,
      approvalStatus: 'APPROVED',
      endTime: FUTURE_END,
      hasActiveSession: false,
      studentStatus: null,
      nowMs: NOW_MS,
    });
    assert.equal(resFutureBlank.showScanQr, false);
    assert.equal(resFutureBlank.badgeStatus, null);
    assert.equal(resFutureBlank.showPendingAbsenceIndicator, false);
  }

  // 7. Cancelled session => show nothing
  {
    const resCancelled = resolveStudentCardAttendance({
      scheduleStatus: ScheduleStatus.CANCELLED,
      approvalStatus: 'APPROVED',
      endTime: PAST_END,
      hasActiveSession: false,
      studentStatus: AttendanceStatus.ALPA,
      nowMs: NOW_MS,
    });
    assert.equal(resCancelled.showScanQr, false);
    assert.equal(resCancelled.badgeStatus, null);
  }

  // 8. Parent card resolution (single & multi-child)
  {
    const singleLiveBlank = resolveParentCardAttendance({
      scheduleStatus: ScheduleStatus.ACTIVE,
      approvalStatus: 'APPROVED',
      endTime: LIVE_END,
      hasActiveSession: true,
      childrenEntries: [{ studentId: 'c1', status: AttendanceStatus.ALPA }],
      nowMs: NOW_MS,
    });
    assert.equal(singleLiveBlank.kind, 'WAITING_SCAN');

    const singlePastNoQr = resolveParentCardAttendance({
      scheduleStatus: ScheduleStatus.COMPLETED,
      approvalStatus: 'APPROVED',
      endTime: PAST_END,
      hasActiveSession: false,
      childrenEntries: [{ studentId: 'c1', status: null }],
      nowMs: NOW_MS,
    });
    assert.equal(singlePastNoQr.kind, 'SINGLE_STATUS');
    assert.equal(singlePastNoQr.status, AttendanceStatus.ALPA);

    const multiMixed = resolveParentCardAttendance({
      scheduleStatus: ScheduleStatus.COMPLETED,
      approvalStatus: 'APPROVED',
      endTime: PAST_END,
      hasActiveSession: false,
      childrenEntries: [
        { studentId: 'c1', status: AttendanceStatus.HADIR },
        { studentId: 'c2', status: AttendanceStatus.ALPA },
      ],
      nowMs: NOW_MS,
    });
    assert.equal(multiMixed.kind, 'MULTI_SUMMARY');
    assert.equal(multiMixed.presentCount, 1);
    assert.equal(multiMixed.totalCount, 2);
  }

  // 9. Santri Scan Presensi QR guard on SCHEDULED vs ACTIVE/COMPLETED sessions
  {
    assert.equal(
      shouldWarnStudentSessionNotStarted({
        scheduleStatus: ScheduleStatus.SCHEDULED,
        hasActiveSession: false,
        isScheduleCompleted: false,
      }),
      true
    );
    assert.equal(
      shouldWarnStudentSessionNotStarted({
        scheduleStatus: ScheduleStatus.SCHEDULED,
        hasActiveSession: true,
        isScheduleCompleted: false,
      }),
      false
    );
    assert.equal(
      shouldWarnStudentSessionNotStarted({
        scheduleStatus: ScheduleStatus.ACTIVE,
        hasActiveSession: false,
        isScheduleCompleted: false,
      }),
      false
    );
    assert.equal(
      shouldWarnStudentSessionNotStarted({
        scheduleStatus: ScheduleStatus.COMPLETED,
        hasActiveSession: false,
        isScheduleCompleted: true,
      }),
      false
    );
  }

  console.log('✅ All schedule card attendance tests passed.');
}

runTests();
