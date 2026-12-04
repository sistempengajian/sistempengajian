import assert from 'node:assert/strict';
import {
  applyBulkGenerationFilter,
  computeNetPointsDelta,
  normalizeTeacherPrivateNoteForModule,
  resolveChecklistProgressPayload,
} from '@/lib/modul-grading-helpers';

function runTests() {
  // 1. IN_PROGRESS wajib menyertakan catatan kemajuan yang tidak kosong
  {
    assert.throws(
      () =>
        resolveChecklistProgressPayload({
          status: 'IN_PROGRESS',
          score: 80,
          teacherFeedback: '   ',
          itemTitle: 'Hukum Nun Mati',
          completionTierLevel: 'ANY_TIER',
          canCompleteDaerah: false,
          canCompleteDesa: false,
        }),
      (err: unknown) =>
        err instanceof Error &&
        err.message.includes('Catatan kemajuan wajib diisi') &&
        err.message.includes('Hukum Nun Mati')
    );

    const validInProgress = resolveChecklistProgressPayload({
      status: 'IN_PROGRESS',
      score: 90,
      teacherFeedback: '  Tajwid Perlu Latihan  ',
      itemTitle: 'Hukum Nun Mati',
      completionTierLevel: 'ANY_TIER',
      canCompleteDaerah: false,
      canCompleteDesa: false,
    });
    assert.deepEqual(validInProgress, {
      progressStatus: 'IN_PROGRESS',
      isCompleted: false,
      score: null,
      teacherFeedback: 'Tajwid Perlu Latihan',
    });
  }

  // 2. COMPLETED memakai default skor 85 bila tidak diisi & mempertahankan skor pilihan; NOT_STARTED membersihkan field
  {
    const completedDefault = resolveChecklistProgressPayload({
      status: 'COMPLETED',
      score: null,
      teacherFeedback: '  ',
      itemTitle: 'Setoran An-Naba',
      completionTierLevel: 'ANY_TIER',
      canCompleteDaerah: false,
      canCompleteDesa: false,
    });
    assert.deepEqual(completedDefault, {
      progressStatus: 'COMPLETED',
      isCompleted: true,
      score: 85,
      teacherFeedback: null,
    });

    const completedCustom = resolveChecklistProgressPayload({
      status: 'COMPLETED',
      score: 95,
      teacherFeedback: 'Makhraj sangat jelas',
      itemTitle: 'Setoran An-Naba',
      completionTierLevel: 'ANY_TIER',
      canCompleteDaerah: false,
      canCompleteDesa: false,
    });
    assert.deepEqual(completedCustom, {
      progressStatus: 'COMPLETED',
      isCompleted: true,
      score: 95,
      teacherFeedback: 'Makhraj sangat jelas',
    });

    const roundedScore = resolveChecklistProgressPayload({
      status: 'COMPLETED',
      score: 87.6,
      teacherFeedback: null,
      itemTitle: 'Setoran An-Naba',
      completionTierLevel: 'ANY_TIER',
      canCompleteDaerah: false,
      canCompleteDesa: false,
    });
    assert.equal(roundedScore.score, 88);

    const resetStatus = resolveChecklistProgressPayload({
      status: 'NOT_STARTED',
      score: 90,
      teacherFeedback: 'Catatan lama',
      itemTitle: 'Setoran An-Naba',
      completionTierLevel: 'ANY_TIER',
      canCompleteDaerah: false,
      canCompleteDesa: false,
    });
    assert.deepEqual(resetStatus, {
      progressStatus: 'NOT_STARTED',
      isCompleted: false,
      score: null,
      teacherFeedback: null,
    });
  }

  // 3. Otorisasi tier (DAERAH_ONLY & DESA_AND_ABOVE) menolak Tuntas tanpa hak, tetap mengizinkan Dalam Proses
  {
    assert.throws(
      () =>
        resolveChecklistProgressPayload({
          status: 'COMPLETED',
          score: 85,
          teacherFeedback: '',
          itemTitle: 'Ujian Daerah',
          completionTierLevel: 'DAERAH_ONLY',
          canCompleteDaerah: false,
          canCompleteDesa: true,
        }),
      (err: unknown) => err instanceof Error && err.message.includes('Daerah')
    );

    assert.throws(
      () =>
        resolveChecklistProgressPayload({
          status: 'COMPLETED',
          score: 85,
          teacherFeedback: '',
          itemTitle: 'Ujian Desa',
          completionTierLevel: 'DESA_AND_ABOVE',
          canCompleteDaerah: false,
          canCompleteDesa: false,
        }),
      (err: unknown) => err instanceof Error && err.message.includes('Desa')
    );

    const allowedProcessOnTier = resolveChecklistProgressPayload({
      status: 'IN_PROGRESS',
      score: null,
      teacherFeedback: 'Sudah siap ujian desa',
      itemTitle: 'Ujian Daerah',
      completionTierLevel: 'DAERAH_ONLY',
      canCompleteDaerah: false,
      canCompleteDesa: false,
    });
    assert.equal(allowedProcessOnTier.progressStatus, 'IN_PROGRESS');
    assert.equal(allowedProcessOnTier.isCompleted, false);

    const allowedCompleteDaerah = resolveChecklistProgressPayload({
      status: 'COMPLETED',
      score: 90,
      teacherFeedback: '',
      itemTitle: 'Ujian Daerah',
      completionTierLevel: 'DAERAH_ONLY',
      canCompleteDaerah: true,
      canCompleteDesa: true,
    });
    assert.equal(allowedCompleteDaerah.isCompleted, true);
    assert.equal(allowedCompleteDaerah.score, 90);

    // Mencegah guru tier lebih rendah menurunkan/mencabut status COMPLETED item tier atas
    assert.throws(
      () =>
        resolveChecklistProgressPayload({
          status: 'IN_PROGRESS',
          score: null,
          teacherFeedback: 'Perlu ulang',
          itemTitle: 'Ujian Daerah',
          completionTierLevel: 'DAERAH_ONLY',
          canCompleteDaerah: false,
          canCompleteDesa: true,
          wasAlreadyCompleted: true,
        }),
      (err: unknown) => err instanceof Error && err.message.includes('sudah disahkan')
    );

    assert.throws(
      () =>
        resolveChecklistProgressPayload({
          status: 'NOT_STARTED',
          score: null,
          teacherFeedback: null,
          itemTitle: 'Ujian Desa',
          completionTierLevel: 'DESA_AND_ABOVE',
          canCompleteDaerah: false,
          canCompleteDesa: false,
          wasAlreadyCompleted: true,
        }),
      (err: unknown) => err instanceof Error && err.message.includes('sudah disahkan')
    );

    const allowedTierDowngrade = resolveChecklistProgressPayload({
      status: 'IN_PROGRESS',
      score: null,
      teacherFeedback: 'Evaluasi ulang oleh PJ Desa',
      itemTitle: 'Ujian Desa',
      completionTierLevel: 'DESA_AND_ABOVE',
      canCompleteDaerah: false,
      canCompleteDesa: true,
      wasAlreadyCompleted: true,
    });
    assert.equal(allowedTierDowngrade.progressStatus, 'IN_PROGRESS');
  }

  // 4. Perhitungan net delta poin gamifikasi (hindari double-award dan kurangi aman saat koreksi)
  {
    assert.equal(computeNetPointsDelta({ wasCompleted: false, nextCompleted: true, pointsWeight: 15 }), 15);
    assert.equal(computeNetPointsDelta({ wasCompleted: true, nextCompleted: true, pointsWeight: 15 }), 0);
    assert.equal(computeNetPointsDelta({ wasCompleted: true, nextCompleted: false, pointsWeight: 15 }), -15);
    assert.equal(computeNetPointsDelta({ wasCompleted: false, nextCompleted: false, pointsWeight: 15 }), 0);
  }

  // 5. Filter jenjang pada penilaian Nilai Banyak
  {
    assert.equal(
      applyBulkGenerationFilter({
        applyToAllGenerations: false,
        materialGenerationId: 'gen-remaja',
        studentGenerationId: 'gen-remaja',
      }),
      true
    );
    assert.equal(
      applyBulkGenerationFilter({
        applyToAllGenerations: false,
        materialGenerationId: 'gen-remaja',
        studentGenerationId: 'gen-pra',
      }),
      false
    );
    assert.equal(
      applyBulkGenerationFilter({
        applyToAllGenerations: true,
        materialGenerationId: 'gen-remaja',
        studentGenerationId: 'gen-pra',
      }),
      true
    );
    assert.equal(
      applyBulkGenerationFilter({
        applyToAllGenerations: false,
        materialGenerationId: null,
        studentGenerationId: 'gen-pra',
      }),
      true
    );
  }

  // 6. Format catatan & tags konsisten dengan Jurnal Nilai
  {
    assert.equal(
      normalizeTeacherPrivateNoteForModule({
        tags: ['✓ Adab & Khidmat', '✓ Tajwid Fasih'],
        note: '  Fokus pertahankan murajaah  ',
      }),
      '[Tags: ✓ Adab & Khidmat, ✓ Tajwid Fasih] Fokus pertahankan murajaah'
    );
    assert.equal(
      normalizeTeacherPrivateNoteForModule({
        tags: [],
        note: '   ',
      }),
      null
    );
  }

  console.log('✅ All modul grading helper tests passed.');
}

runTests();
