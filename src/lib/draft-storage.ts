/**
 * Utilitas penyimpanan draft lokal berbasis `localStorage` (scoped per user & konteks).
 * Aman terhadap SSR, JSON korup, mode private browser, dan QuotaExceededError.
 */

export const DRAFT_STORAGE_PREFIX = 'sipanji_draft_v1:';

/**
 * Rekomendasi batas kedaluwarsa (TTL) penyimpanan draft lokal per jenis fitur:
 * - Form Buat Jadwal Baru: 24 jam (sensitif terhadap tanggal & potensi bentrok slot)
 * - Jurnal Nilai Sesi: 48 jam (terikat sesi pengajian terdekat & mencegah penumpukan)
 * - Form Buat Tugas & Form Program Rolling: 7 hari (mengikuti siklus pengajian mingguan)
 */
export const DRAFT_TTL_MS = {
  SCHEDULE_CREATE: 24 * 60 * 60 * 1000,
  EVALUATION_SESSION: 48 * 60 * 60 * 1000,
  TASK_CREATE: 7 * 24 * 60 * 60 * 1000,
  ROLLING_PROGRAM_CREATE: 7 * 24 * 60 * 60 * 1000,
} as const;

export interface DraftStorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveLocalStorage(override?: DraftStorageLike | null): DraftStorageLike | null {
  if (override !== undefined) return override;
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function buildDraftStorageKey(scopeKey: string, userId?: string | null): string {
  const normalizedUser = userId && userId.trim() ? userId.trim() : 'anon';
  return `${DRAFT_STORAGE_PREFIX}${normalizedUser}:${scopeKey}`;
}

export function readDraft<T>(
  scopeKey: string,
  userId?: string | null,
  storageOverride?: DraftStorageLike | null,
  maxAgeMs?: number
): T | null {
  const storage = resolveLocalStorage(storageOverride);
  if (!storage) return null;

  const key = buildDraftStorageKey(scopeKey, userId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      storage.removeItem(key);
      return null;
    }

    if (typeof maxAgeMs === 'number' && maxAgeMs > 0) {
      const record = parsed as Record<string, unknown>;
      const ts =
        typeof record.savedAt === 'number'
          ? record.savedAt
          : typeof record.updatedAt === 'number'
          ? record.updatedAt
          : null;
      if (ts !== null && Number.isFinite(ts) && Date.now() - ts > maxAgeMs) {
        storage.removeItem(key);
        return null;
      }
    }

    return parsed as T;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Abaikan
    }
    return null;
  }
}

export function writeDraft<T>(
  scopeKey: string,
  value: T,
  userId?: string | null,
  storageOverride?: DraftStorageLike | null
): { ok: boolean; quotaExceeded?: boolean } {
  const storage = resolveLocalStorage(storageOverride);
  if (!storage) return { ok: false };

  const key = buildDraftStorageKey(scopeKey, userId);
  try {
    storage.setItem(key, JSON.stringify(value));
    return { ok: true };
  } catch (err) {
    const isQuota =
      err instanceof Error &&
      (err.name === 'QuotaExceededError' || /quota/i.test(err.message));
    return { ok: false, quotaExceeded: isQuota };
  }
}

export function removeDraft(
  scopeKey: string,
  userId?: string | null,
  storageOverride?: DraftStorageLike | null
): void {
  const storage = resolveLocalStorage(storageOverride);
  if (!storage) return;

  try {
    storage.removeItem(buildDraftStorageKey(scopeKey, userId));
  } catch {
    // Abaikan
  }
}

export function listDraftScopesByPrefix(
  scopePrefix: string,
  userId?: string | null,
  storageOverride?: DraftStorageLike | null
): string[] {
  const storage = resolveLocalStorage(storageOverride);
  if (!storage) return [];

  const userPrefix = buildDraftStorageKey('', userId);
  const fullPrefix = `${userPrefix}${scopePrefix}`;
  const results: string[] = [];

  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        results.push(k.slice(userPrefix.length));
      }
    }
  } catch {
    // Abaikan
  }
  return results;
}

export function clearDraftsByPrefix(
  scopePrefix: string,
  userId?: string | null,
  storageOverride?: DraftStorageLike | null
): void {
  const storage = resolveLocalStorage(storageOverride);
  if (!storage) return;

  const userPrefix = buildDraftStorageKey('', userId);
  const fullPrefix = `${userPrefix}${scopePrefix}`;

  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        storage.removeItem(k);
      }
    }
  } catch {
    // Abaikan
  }
}

export function clearAllUserDrafts(storageOverride?: DraftStorageLike | null): void {
  const storage = resolveLocalStorage(storageOverride);
  if (!storage) return;

  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (k && k.startsWith(DRAFT_STORAGE_PREFIX)) {
        storage.removeItem(k);
      }
    }
  } catch {
    // Abaikan
  }
}

export function formatDraftSavedTime(timestamp: number | null | undefined): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '';
  try {
    return new Date(timestamp).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
