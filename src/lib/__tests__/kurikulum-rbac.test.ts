import test from 'node:test';
import assert from 'node:assert/strict';
import { TierLevel } from '@prisma/client';
import {
  buildKurikulumCacheKey,
  buildYearSelectOptions,
  formatShortMonthYearLabel,
  getCurrentWibMonthYear,
  resolveKurikulumMonthParam,
} from '@/lib/kurikulum-month-helpers';
import {
  evaluateMaterialManageAccess,
  evaluateMonthlyTargetOwnership,
  resolveEffectiveMonthlyTargetOrgId,
  resolveKurikulumAccentTokens,
} from '@/lib/kurikulum-rbac';

test('kurikulum-month-helpers: WIB month resolution, dynamic years, param sanitization & cache keys', () => {
  // 2026-11-30T20:00:00Z = 2026-12-01T03:00:00+07:00 (Desember 2026 di WIB)
  const wibDec = getCurrentWibMonthYear(new Date('2026-11-30T20:00:00.000Z'));
  assert.deepEqual(wibDec, { year: 2026, month: 12 });

  // Dinamis tahun tanpa hardcode [2026, 2027]
  assert.deepEqual(buildYearSelectOptions(2026), [2025, 2026, 2027, 2028]);
  assert.deepEqual(buildYearSelectOptions(2029, [2027]), [2027, 2028, 2029, 2030, 2031]);

  // Default tanpa param -> Bulan Ini (MODE MONTH)
  const defaultResolved = resolveKurikulumMonthParam({
    rawMonth: undefined,
    rawYear: undefined,
    currentYear: 2026,
    currentMonth: 12,
  });
  assert.deepEqual(defaultResolved, {
    mode: 'MONTH',
    month: 12,
    year: 2026,
    isDefaultCurrentMonth: true,
  });

  // Eksplisit Semua Silabus
  const allResolved = resolveKurikulumMonthParam({
    rawMonth: 'all',
    rawYear: undefined,
    currentYear: 2026,
    currentMonth: 12,
  });
  assert.deepEqual(allResolved, {
    mode: 'ALL',
    month: 12,
    year: 2026,
    isDefaultCurrentMonth: false,
  });

  // Eksplisit bulan & tahun valid di luar bulan berjalan
  const customMonth = resolveKurikulumMonthParam({
    rawMonth: '4',
    rawYear: '2027',
    currentYear: 2026,
    currentMonth: 12,
  });
  assert.deepEqual(customMonth, {
    mode: 'MONTH',
    month: 4,
    year: 2027,
    isDefaultCurrentMonth: false,
  });

  // Sanitasi input tidak valid -> fallback aman bulan ini
  const invalidFallback = resolveKurikulumMonthParam({
    rawMonth: '99',
    rawYear: '1800',
    currentYear: 2026,
    currentMonth: 12,
  });
  assert.deepEqual(invalidFallback, {
    mode: 'MONTH',
    month: 12,
    year: 2026,
    isDefaultCurrentMonth: true,
  });

  assert.equal(formatShortMonthYearLabel(12, 2026), 'Des 2026');

  // Cache key berbeda per activeRole & periode bulan
  const k1 = buildKurikulumCacheKey({
    activeRole: 'manage',
    studentId: null,
    classId: null,
    filterOrgId: null,
    genCode: 'REMAJA',
    monthKey: '2026-12',
  });
  const k2 = buildKurikulumCacheKey({
    activeRole: 'teacher',
    studentId: null,
    classId: null,
    filterOrgId: null,
    genCode: 'REMAJA',
    monthKey: '2026-12',
  });
  const k3 = buildKurikulumCacheKey({
    activeRole: 'manage',
    studentId: null,
    classId: null,
    filterOrgId: null,
    genCode: 'REMAJA',
    monthKey: 'ALL',
  });
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
});

test('kurikulum-rbac: multi-tenant organization isolation for materials & checklists', () => {
  // 1. PJ Desa A tidak boleh mengedit/hapus materi Desa B meskipun tier sama-sama DESA
  const desaAOnDesaB = evaluateMaterialManageAccess({
    canManage: true,
    userTierLevel: TierLevel.DESA,
    userOrganizationId: 'desa-a',
    scopedOrgIds: ['desa-a', 'kel-a1'],
    materialCreatorTierLevel: TierLevel.DESA,
    materialOrganizationId: 'desa-b',
  });
  assert.equal(desaAOnDesaB.isOwner, false);
  assert.equal(desaAOnDesaB.canEditOriginal, false);
  assert.equal(desaAOnDesaB.canDeleteOriginal, false);
  assert.equal(desaAOnDesaB.canCustomizeLocal, false);

  // 2. PJ Desa A memiliki wewenang atas materi Desanya sendiri & Kelompok anak (kel-a1)
  const desaAOnOwn = evaluateMaterialManageAccess({
    canManage: true,
    userTierLevel: TierLevel.DESA,
    userOrganizationId: 'desa-a',
    scopedOrgIds: ['desa-a', 'kel-a1'],
    materialCreatorTierLevel: TierLevel.DESA,
    materialOrganizationId: 'desa-a',
  });
  assert.equal(desaAOnOwn.isOwner, true);
  assert.equal(desaAOnOwn.canEditOriginal, true);
  assert.equal(desaAOnOwn.canDeleteOriginal, true);

  const desaAOnChildKel = evaluateMaterialManageAccess({
    canManage: true,
    userTierLevel: TierLevel.DESA,
    userOrganizationId: 'desa-a',
    scopedOrgIds: ['desa-a', 'kel-a1'],
    materialCreatorTierLevel: TierLevel.KELOMPOK,
    materialOrganizationId: 'kel-a1',
  });
  assert.equal(desaAOnChildKel.isOwner, true);
  assert.equal(desaAOnChildKel.canEditOriginal, true);

  // 3. PJ Desa A on Kelompok B (di bawah Desa B) DITOLAK penuh
  const desaAOnUnrelatedKel = evaluateMaterialManageAccess({
    canManage: true,
    userTierLevel: TierLevel.DESA,
    userOrganizationId: 'desa-a',
    scopedOrgIds: ['desa-a', 'kel-a1'],
    materialCreatorTierLevel: TierLevel.KELOMPOK,
    materialOrganizationId: 'kel-b1',
  });
  assert.equal(desaAOnUnrelatedKel.isOwner, false);
  assert.equal(desaAOnUnrelatedKel.canEditOriginal, false);

  // 4. PJ Kelompok 1 pada materi Baku DAERAH -> hanya boleh kustomisasi lokal
  const kelOnDaerah = evaluateMaterialManageAccess({
    canManage: true,
    userTierLevel: TierLevel.KELOMPOK,
    userOrganizationId: 'kel-a1',
    scopedOrgIds: ['kel-a1'],
    materialCreatorTierLevel: TierLevel.DAERAH,
    materialOrganizationId: null,
  });
  assert.equal(kelOnDaerah.isOwner, false);
  assert.equal(kelOnDaerah.canEditOriginal, false);
  assert.equal(kelOnDaerah.canCustomizeLocal, true);

  // 5. PJ Kelompok 1 pada materi Kelompok 2 -> DITOLAK penuh
  const kel1OnKel2 = evaluateMaterialManageAccess({
    canManage: true,
    userTierLevel: TierLevel.KELOMPOK,
    userOrganizationId: 'kel-a1',
    scopedOrgIds: ['kel-a1'],
    materialCreatorTierLevel: TierLevel.KELOMPOK,
    materialOrganizationId: 'kel-a2',
  });
  assert.equal(kel1OnKel2.isOwner, false);
  assert.equal(kel1OnKel2.canEditOriginal, false);
  assert.equal(kel1OnKel2.canCustomizeLocal, false);

  // 6. PJ Daerah (scopedOrgIds = [daerah1, desa1]) on materi Daerah -> Owner penuh
  const pjDaerahOnDaerah = evaluateMaterialManageAccess({
    canManage: true,
    userTierLevel: TierLevel.DAERAH,
    userOrganizationId: 'daerah-1',
    scopedOrgIds: ['daerah-1', 'desa-a', 'kel-a1'],
    materialCreatorTierLevel: TierLevel.DAERAH,
    materialOrganizationId: null,
  });
  assert.equal(pjDaerahOnDaerah.isOwner, true);
  assert.equal(pjDaerahOnDaerah.canDeleteOriginal, true);

  // 7. Non-manager (Pengajar/Santri/Ortu) selalu read-only
  const readOnlyTeacher = evaluateMaterialManageAccess({
    canManage: false,
    userTierLevel: TierLevel.KELOMPOK,
    userOrganizationId: 'kel-a1',
    scopedOrgIds: ['kel-a1'],
    materialCreatorTierLevel: TierLevel.KELOMPOK,
    materialOrganizationId: 'kel-a1',
  });
  assert.equal(readOnlyTeacher.isOwner, false);
  assert.equal(readOnlyTeacher.canEditOriginal, false);
  assert.equal(readOnlyTeacher.canCustomizeLocal, false);
});

test('kurikulum-rbac: monthly target ownership & effective scope resolution', () => {
  // Effective write orgId: Daerah -> null; Desa/Kelompok -> userOrgId
  assert.equal(resolveEffectiveMonthlyTargetOrgId(TierLevel.DAERAH, 'daerah-1'), null);
  assert.equal(resolveEffectiveMonthlyTargetOrgId(TierLevel.DESA, 'desa-1'), 'desa-1');
  assert.equal(resolveEffectiveMonthlyTargetOrgId(TierLevel.KELOMPOK, 'kel-1'), 'kel-1');

  // Target baku Daerah terkunci bagi PJ Desa & PJ Kelompok
  assert.equal(
    evaluateMonthlyTargetOwnership({
      userTierLevel: TierLevel.DESA,
      userOrganizationId: 'desa-1',
      scopedOrgIds: ['desa-1', 'kel-1'],
      targetTierLevel: TierLevel.DAERAH,
      targetOrganizationId: null,
    }),
    false
  );
  assert.equal(
    evaluateMonthlyTargetOwnership({
      userTierLevel: TierLevel.DAERAH,
      userOrganizationId: 'daerah-1',
      scopedOrgIds: ['daerah-1', 'desa-1', 'kel-1'],
      targetTierLevel: TierLevel.DAERAH,
      targetOrganizationId: null,
    }),
    true
  );

  // PJ Desa dapat mengelola target Desanya sendiri, tapi tidak target Desa lain
  assert.equal(
    evaluateMonthlyTargetOwnership({
      userTierLevel: TierLevel.DESA,
      userOrganizationId: 'desa-1',
      scopedOrgIds: ['desa-1', 'kel-1'],
      targetTierLevel: TierLevel.DESA,
      targetOrganizationId: 'desa-1',
    }),
    true
  );
  assert.equal(
    evaluateMonthlyTargetOwnership({
      userTierLevel: TierLevel.DESA,
      userOrganizationId: 'desa-1',
      scopedOrgIds: ['desa-1', 'kel-1'],
      targetTierLevel: TierLevel.DESA,
      targetOrganizationId: 'desa-2',
    }),
    false
  );

  // Role accent palette mapping
  assert.equal(resolveKurikulumAccentTokens(['ADMIN_MASTER']).roleKey, 'ADMIN_MASTER');
  assert.equal(resolveKurikulumAccentTokens(['PJ_DESA']).roleKey, 'PJ');
  assert.equal(resolveKurikulumAccentTokens(['PENGAJAR']).roleKey, 'PENGAJAR');
  assert.equal(resolveKurikulumAccentTokens(['ORANG_TUA']).roleKey, 'ORANG_TUA');
  assert.equal(resolveKurikulumAccentTokens(['SANTRI']).roleKey, 'SANTRI');
});
