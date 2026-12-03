/**
 * Utilitas persistensi filter berbasis `sessionStorage` (scoped per user & halaman/peran).
 * - Aman untuk SSR (never accesses window during server render; hydrate inside useEffect).
 * - Aman terhadap SecurityError / QuotaExceededError / JSON rusak.
 * - Tidak menggunakan 'use client' agar juga dapat diuji langsung di environment Node.
 */

export const FILTER_STORAGE_PREFIX = 'sipanji_filters_v1:';

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveSessionStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) return override;
  try {
    if (typeof window === 'undefined') return null;
    return window.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function buildFilterStorageKey(scopeKey: string, userId?: string | null): string {
  const normalizedUser = userId && userId.trim() ? userId.trim() : 'anon';
  return `${FILTER_STORAGE_PREFIX}${normalizedUser}:${scopeKey}`;
}

export function readSessionFilter<T extends Record<string, unknown>>(
  scopeKey: string,
  userId?: string | null,
  storageOverride?: StorageLike | null
): Partial<T> | null {
  const storage = resolveSessionStorage(storageOverride);
  if (!storage) return null;

  const key = buildFilterStorageKey(scopeKey, userId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      storage.removeItem(key);
      return null;
    }

    return parsed as Partial<T>;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Abaikan jika storage read-only
    }
    return null;
  }
}

export function writeSessionFilter<T extends Record<string, unknown>>(
  scopeKey: string,
  value: T,
  userId?: string | null,
  storageOverride?: StorageLike | null
): void {
  const storage = resolveSessionStorage(storageOverride);
  if (!storage) return;

  const key = buildFilterStorageKey(scopeKey, userId);
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Abaikan jika quota penuh atau private mode memblokir sessionStorage
  }
}

export function clearSessionFilter(
  scopeKey: string,
  userId?: string | null,
  storageOverride?: StorageLike | null
): void {
  const storage = resolveSessionStorage(storageOverride);
  if (!storage) return;

  try {
    storage.removeItem(buildFilterStorageKey(scopeKey, userId));
  } catch {
    // Abaikan
  }
}

export function clearAllSessionFilters(storageOverride?: StorageLike | null): void {
  const storage = resolveSessionStorage(storageOverride);
  if (!storage) return;

  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (k && k.startsWith(FILTER_STORAGE_PREFIX)) {
        storage.removeItem(k);
      }
    }
  } catch {
    // Abaikan
  }
}

export function isOneOf<T extends string>(
  value: unknown,
  allowedValues: readonly T[]
): value is T {
  return typeof value === 'string' && (allowedValues as readonly string[]).includes(value);
}

export function isValidIdInList(
  id: unknown,
  allowedIds: readonly string[]
): id is string {
  return typeof id === 'string' && id.length > 0 && allowedIds.includes(id);
}

export function filterValidIds(
  ids: unknown,
  allowedIds: readonly string[]
): string[] {
  if (!Array.isArray(ids)) return [];
  const allowedSet = new Set(allowedIds);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of ids) {
    if (typeof item === 'string' && allowedSet.has(item) && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}
