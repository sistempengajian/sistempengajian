'use client';

import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface AnchoredPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  /** Lebar ideal di desktop/tablet; di layar mobile otomatis menyusut mengikuti lebar viewport */
  preferredWidth?: number;
  /** Penjajaran horizontal awal terhadap tombol pemicu sebelum dikunci ke batas viewport */
  align?: 'left' | 'right';
  ariaLabel?: string;
  className?: string;
  children: React.ReactNode;
}

interface PopoverCoords {
  placement: 'bottom' | 'top';
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

const VIEWPORT_MARGIN = 12;
const TRIGGER_GAP = 6;

/**
 * Portal popover yang menghitung koordinat dari tombol pemicu dan menahannya tetap
 * di dalam batas viewport mobile/desktop (anti terpotong kiri/kanan & anti tertutup stack card).
 */
export function AnchoredPopover({
  isOpen,
  onClose,
  triggerRef,
  preferredWidth = 288,
  align = 'left',
  ariaLabel,
  className = '',
  children,
}: AnchoredPopoverProps) {
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;

    const rect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (rect.bottom < 0 || rect.top > vh) {
      onClose();
      return;
    }

    const maxAvailableWidth = Math.max(200, vw - VIEWPORT_MARGIN * 2);
    const width = Math.min(preferredWidth, maxAvailableWidth);

    const rawLeft = align === 'right' ? rect.right - width : rect.left;
    const left = Math.max(VIEWPORT_MARGIN, Math.min(rawLeft, vw - width - VIEWPORT_MARGIN));

    const spaceBelow = vh - rect.bottom - TRIGGER_GAP - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - TRIGGER_GAP - VIEWPORT_MARGIN;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;

    if (openUpward) {
      setCoords({
        placement: 'top',
        bottom: Math.max(VIEWPORT_MARGIN, vh - rect.top + TRIGGER_GAP),
        left,
        width,
        maxHeight: Math.max(150, Math.min(420, spaceAbove)),
      });
      return;
    }

    setCoords({
      placement: 'bottom',
      top: Math.max(VIEWPORT_MARGIN, rect.bottom + TRIGGER_GAP),
      left,
      width,
      maxHeight: Math.max(160, Math.min(440, spaceBelow)),
    });
  }, [triggerRef, preferredWidth, align]);

  useLayoutEffect(() => {
    if (!isOpen || !mounted) {
      setCoords(null);
      return;
    }

    updatePosition();

    let rafId = 0;
    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        updatePosition();
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('resize', scheduleUpdate, { passive: true });
    window.addEventListener('scroll', scheduleUpdate, { passive: true, capture: true });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate, { capture: true });
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, mounted, updatePosition, onClose]);

  if (!mounted || !isOpen || !coords) return null;

  return createPortal(
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-[64] bg-slate-900/15 sm:bg-transparent animate-fade-in"
      />
      <div
        role="dialog"
        aria-label={ariaLabel}
        style={{
          position: 'fixed',
          top: coords.top,
          bottom: coords.bottom,
          left: coords.left,
          width: coords.width,
          maxHeight: coords.maxHeight,
        }}
        className={`z-[65] bg-white rounded-2xl shadow-xl border border-slate-200/90 overflow-y-auto overscroll-contain animate-in fade-in zoom-in-95 duration-150 ${className}`}
      >
        {children}
      </div>
    </>,
    document.body
  );
}
