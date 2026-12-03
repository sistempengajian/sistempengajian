import assert from 'node:assert/strict';
import {
  generateIssueConfirmToken,
  verifyIssueConfirmToken,
} from '@/lib/kendalaToken';
import {
  claimOncePerScheduleIssueWa,
  ISSUE_REPORT_GRACE_WINDOW_MS,
  isScheduleWithinIssueReportWindow,
} from '@/lib/kendala-utils';

async function runTests() {
  // 1. Magic link token generation & verification
  {
    const token = generateIssueConfirmToken('report-123', 'pj-user-1', 72);
    const verified = verifyIssueConfirmToken(token);
    assert.equal(verified.valid, true);
    assert.equal(verified.reportId, 'report-123');
    assert.equal(verified.pjUserId, 'pj-user-1');

    // Tampered token
    const tampered = `${token.slice(0, -4)}abcd`;
    assert.equal(verifyIssueConfirmToken(tampered).valid, false);

    // Expired token
    const expiredToken = generateIssueConfirmToken('report-123', 'pj-user-1', -1);
    assert.equal(verifyIssueConfirmToken(expiredToken).valid, false);
  }

  // 2. 24-hour post-session grace window
  {
    const endIso = '2026-12-03T13:00:00.000Z';
    const endMs = new Date(endIso).getTime();

    // Before session ends -> allowed
    assert.equal(
      isScheduleWithinIssueReportWindow(endIso, 'APPROVED', endMs - 30 * 60_000),
      true
    );

    // 23 hours after session ends -> allowed
    assert.equal(
      isScheduleWithinIssueReportWindow(
        endIso,
        null,
        endMs + ISSUE_REPORT_GRACE_WINDOW_MS - 60_000
      ),
      true
    );

    // Exactly 24h after session ends -> allowed
    assert.equal(
      isScheduleWithinIssueReportWindow(
        endIso,
        'APPROVED',
        endMs + ISSUE_REPORT_GRACE_WINDOW_MS
      ),
      true
    );

    // 24h + 1ms after session ends -> rejected
    assert.equal(
      isScheduleWithinIssueReportWindow(
        endIso,
        'APPROVED',
        endMs + ISSUE_REPORT_GRACE_WINDOW_MS + 1
      ),
      false
    );

    // Pending / Rejected schedule proposal -> rejected
    assert.equal(
      isScheduleWithinIssueReportWindow(endIso, 'PENDING', endMs),
      false
    );
    assert.equal(
      isScheduleWithinIssueReportWindow(endIso, 'REJECTED', endMs),
      false
    );
  }

  // 3. Concurrent atomic 1x-per-schedule WA notification guard
  {
    const notifiedSchedules = new Set<string>();
    const store = {
      async claimOneTime(scheduleId: string) {
        if (notifiedSchedules.has(scheduleId)) return false;
        notifiedSchedules.add(scheduleId);
        return true;
      },
    };

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        claimOncePerScheduleIssueWa('schedule-concurrent-1', store)
      )
    );
    const wonCount = results.filter(Boolean).length;
    assert.equal(wonCount, 1, 'Exactly one concurrent reporter should trigger PJ WA');

    // Different schedule still triggers once
    assert.equal(
      await claimOncePerScheduleIssueWa('schedule-concurrent-2', store),
      true
    );
  }

  console.log('✅ All schedule issue report backend & WA guard tests passed.');
}

runTests();
