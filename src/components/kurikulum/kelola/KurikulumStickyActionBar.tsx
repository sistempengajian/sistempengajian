'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface KurikulumStickyActionBarProps {
  leftSlot?: React.ReactNode;
  rightSlot: React.ReactNode;
}

/**
 * Sticky bottom action dock untuk sub-halaman `/kurikulum/kelola` yang menggantikan
 * `BottomNav` (disembunyikan) agar tombol aksi form selalu terjangkau satu jempol.
 * Otomatis tersembunyi melalui CSS `body.modal-open` saat dialog/bottom-sheet terbuka.
 */
export default function KurikulumStickyActionBar({
  leftSlot,
  rightSlot,
}: KurikulumStickyActionBarProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      data-kelola-action-bar="true"
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-3 sm:inset-x-6 z-30 pointer-events-none"
    >
      <div className="max-w-4xl mx-auto pointer-events-auto rounded-2xl bg-white/95 backdrop-blur-xl border border-slate-200/90 shadow-[0_12px_36px_-6px_rgba(15,23,42,0.16)] px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2.5">
        {leftSlot ? (
          <div className="min-w-0 flex-1 flex items-center gap-2">{leftSlot}</div>
        ) : (
          <div aria-hidden="true" />
        )}
        <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>
      </div>
    </div>,
    document.body
  );
}
