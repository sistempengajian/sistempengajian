'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { maskStudentName } from '@/components/analisis/privacyUtils';

interface FormalNameWithNicknameProps {
  fullName: string;
  nickname?: string | null;
  isPrivacyMode?: boolean;
  className?: string;
}

interface FloatingCoords {
  placement: 'top' | 'bottom';
  top?: number;
  bottom?: number;
  left: number;
}

const VIEWPORT_MARGIN = 12;
const GAP = 6;

/**
 * Menampilkan Nama Lengkap untuk area formal & admin.
 * Saat di-hover (desktop) atau diklik/tap (mobile & desktop), memunculkan
 * tooltip/popover ringkas berisi Nama Panggilan santri.
 * Nonaktif otomatis saat mode privasi (sensor nama) aktif atau saat mencetak.
 */
export function FormalNameWithNickname({
  fullName,
  nickname,
  isPrivacyMode = false,
  className = '',
}: FormalNameWithNicknameProps) {
  const cleanFull = fullName.trim();
  const cleanNick = nickname?.trim() || '';
  const hasDistinctNickname =
    !isPrivacyMode &&
    cleanNick.length > 0 &&
    cleanNick.toLowerCase() !== cleanFull.toLowerCase();

  const displayedText = isPrivacyMode
    ? maskStudentName(cleanFull, true)
    : cleanFull;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [coords, setCoords] = useState<FloatingCoords | null>(null);

  const isOpen = hasDistinctNickname && (isHovered || isPinned);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.bottom < 0 || rect.top > vh) {
      setIsPinned(false);
      setIsHovered(false);
      return;
    }

    const estimatedWidth = 220;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, vw - estimatedWidth - VIEWPORT_MARGIN)
    );
    const spaceBelow = vh - rect.bottom - GAP - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - GAP - VIEWPORT_MARGIN;

    if (spaceBelow < 64 && spaceAbove > spaceBelow) {
      setCoords({
        placement: 'top',
        bottom: Math.max(VIEWPORT_MARGIN, vh - rect.top + GAP),
        left,
      });
    } else {
      setCoords({
        placement: 'bottom',
        top: Math.max(VIEWPORT_MARGIN, rect.bottom + GAP),
        left,
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!isOpen || !mounted) {
      setCoords(null);
      return;
    }

    updateCoords();
    const onScrollOrResize = () => updateCoords();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPinned(false);
        setIsHovered(false);
      }
    };

    window.addEventListener('resize', onScrollOrResize, { passive: true });
    window.addEventListener('scroll', onScrollOrResize, { passive: true, capture: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, { capture: true });
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, mounted, updateCoords]);

  useEffect(() => {
    if (!isPinned) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (triggerRef.current && !triggerRef.current.contains(e.target as Node)) {
        setIsPinned(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isPinned]);

  if (!hasDistinctNickname) {
    return <span className={className}>{displayedText}</span>;
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsPinned((prev) => !prev);
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onFocus={() => setIsHovered(true)}
        onBlur={() => {
          setIsHovered(false);
          setIsPinned(false);
        }}
        aria-label={`${cleanFull} (Panggilan: ${cleanNick})`}
        className={`text-left inline cursor-pointer underline decoration-dotted decoration-slate-300 underline-offset-2 hover:decoration-emerald-500 print:no-underline ${className}`}
      >
        {displayedText}
      </button>

      {mounted &&
        isOpen &&
        coords &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
            }}
            className="z-[70] pointer-events-none print:hidden rounded-xl bg-slate-900 text-white px-3 py-1.5 text-xs shadow-lg border border-slate-700/80 animate-in fade-in duration-100"
          >
            <span className="text-slate-300">Panggilan:</span>{' '}
            <span className="font-bold text-emerald-300">{cleanNick}</span>
          </div>,
          document.body
        )}
    </>
  );
}
