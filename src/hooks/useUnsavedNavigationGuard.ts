'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

interface UseUnsavedNavigationGuardOptions {
  when: boolean;
  onSaveDraft: () => void;
  onDiscard: () => void;
}

/**
 * Menjaga perpindahan halaman (klik Link in-app maupun tombol Keluar/Batal/Tab)
 * agar menampilkan modal konfirmasi 3 opsi (Simpan Draft / Hapus / Teruskan Mengedit)
 * saat ada pengisian yang belum difinalisasi.
 */
export function useUnsavedNavigationGuard({
  when,
  onSaveDraft,
  onDiscard,
}: UseUnsavedNavigationGuardOptions) {
  const router = useRouter();
  const [isExitModalOpen, setIsExitModalOpen] = useState(false);

  const whenRef = useRef(when);
  whenRef.current = when;
  const onSaveDraftRef = useRef(onSaveDraft);
  onSaveDraftRef.current = onSaveDraft;
  const onDiscardRef = useRef(onDiscard);
  onDiscardRef.current = onDiscard;

  const pendingActionRef = useRef<(() => void) | null>(null);
  const bypassGuardRef = useRef(false);

  const runAfterBypass = useCallback((action: (() => void) | null) => {
    bypassGuardRef.current = true;
    try {
      action?.();
    } finally {
      setTimeout(() => {
        bypassGuardRef.current = false;
      }, 250);
    }
  }, []);

  const requestExit = useCallback((action: () => void): boolean => {
    if (!whenRef.current || bypassGuardRef.current) {
      action();
      return false;
    }
    pendingActionRef.current = action;
    setIsExitModalOpen(true);
    return true;
  }, []);

  const allowImmediateNavigation = useCallback(() => {
    bypassGuardRef.current = true;
  }, []);

  const confirmSaveDraft = useCallback(() => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setIsExitModalOpen(false);
    onSaveDraftRef.current();
    runAfterBypass(action);
  }, [runAfterBypass]);

  const confirmDiscard = useCallback(() => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setIsExitModalOpen(false);
    onDiscardRef.current();
    runAfterBypass(action);
  }, [runAfterBypass]);

  const cancelExit = useCallback(() => {
    pendingActionRef.current = null;
    setIsExitModalOpen(false);
  }, []);

  useEffect(() => {
    if (!when) return;

    const handleDocumentClick = (e: MouseEvent) => {
      if (e.defaultPrevented || bypassGuardRef.current) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-ignore-unsaved-guard="true"]')) return;

      const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.hasAttribute('download') || anchor.target === '_blank') return;

      const rawHref = anchor.getAttribute('href');
      if (!rawHref || rawHref.startsWith('#')) return;

      try {
        const nextUrl = new URL(anchor.href, window.location.href);
        if (nextUrl.origin !== window.location.origin) return;

        const isSamePathAndSearch =
          nextUrl.pathname === window.location.pathname &&
          nextUrl.search === window.location.search;
        if (isSamePathAndSearch) return;

        e.preventDefault();
        e.stopPropagation();

        const dest = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
        pendingActionRef.current = () => {
          router.push(dest);
        };
        setIsExitModalOpen(true);
      } catch {
        // Biarkan navigasi berjalan jika URL tidak valid
      }
    };

    document.addEventListener('click', handleDocumentClick, true);
    return () => {
      document.removeEventListener('click', handleDocumentClick, true);
    };
  }, [when, router]);

  return {
    isExitModalOpen,
    requestExit,
    allowImmediateNavigation,
    confirmSaveDraft,
    confirmDiscard,
    cancelExit,
  };
}
