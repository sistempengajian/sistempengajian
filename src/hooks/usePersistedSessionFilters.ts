'use client';

import { useEffect, useRef, useState } from 'react';
import { useActiveRole } from '@/components/navigation/ActiveRoleContext';
import { readSessionFilter, writeSessionFilter } from '@/lib/filter-storage';

interface UsePersistedSessionFiltersOptions<T extends Record<string, unknown>> {
  scopeKey: string;
  userId?: string | null;
  currentState: T;
  onRestore: (saved: Partial<T>) => void;
  enabled?: boolean;
  pauseSave?: boolean;
}

/**
 * Custom hook aman-SSR dan aman StrictMode untuk memulihkan dan menyimpan
 * state filter halaman di `sessionStorage` scoped per user & halaman/peran.
 */
export function usePersistedSessionFilters<T extends Record<string, unknown>>({
  scopeKey,
  userId,
  currentState,
  onRestore,
  enabled = true,
  pauseSave = false,
}: UsePersistedSessionFiltersOptions<T>): {
  hydrated: boolean;
  storageUserId: string | undefined;
} {
  const activeRoleCtx = useActiveRole();
  const resolvedUserId = userId !== undefined ? userId || undefined : activeRoleCtx?.userId;
  const activeStorageId = `${resolvedUserId || 'anon'}:${scopeKey}`;

  const [hydratedStorageId, setHydratedStorageId] = useState<string | null>(null);
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;

  const serializedState = JSON.stringify(currentState);

  useEffect(() => {
    if (!enabled) return;
    if (hydratedStorageId === activeStorageId) return;

    const saved = readSessionFilter<T>(scopeKey, resolvedUserId);
    if (saved) {
      onRestoreRef.current(saved);
    }
    setHydratedStorageId(activeStorageId);
  }, [enabled, hydratedStorageId, activeStorageId, scopeKey, resolvedUserId]);

  useEffect(() => {
    if (!enabled || pauseSave) return;
    if (hydratedStorageId !== activeStorageId) return;

    try {
      const parsed = JSON.parse(serializedState) as T;
      writeSessionFilter<T>(scopeKey, parsed, resolvedUserId);
    } catch {
      // Abaikan kegagalan serialisasi
    }
  }, [
    enabled,
    pauseSave,
    hydratedStorageId,
    activeStorageId,
    scopeKey,
    resolvedUserId,
    serializedState,
  ]);

  return {
    hydrated: hydratedStorageId === activeStorageId,
    storageUserId: resolvedUserId,
  };
}
