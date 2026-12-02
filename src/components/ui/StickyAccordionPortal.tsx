'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronUp } from 'lucide-react';
import type { PageContainerVariant } from '@/components/ui/PageContainer';
import { TOUCH_TARGET } from '@/lib/design-tokens';

export type StickyAccordionAccent =
  | 'teal'
  | 'indigo'
  | 'sky'
  | 'purple'
  | 'emerald';

const ACCENT_STYLES: Record<
  StickyAccordionAccent,
  { bar: string; icon: string }
> = {
  teal: { bar: 'bg-teal-500', icon: 'text-teal-300' },
  indigo: { bar: 'bg-indigo-500', icon: 'text-indigo-300' },
  sky: { bar: 'bg-sky-500', icon: 'text-sky-300' },
  purple: { bar: 'bg-purple-500', icon: 'text-purple-300' },
  emerald: { bar: 'bg-emerald-500', icon: 'text-emerald-300' },
};

const CONTAINER_WIDTH_CLASSES: Record<PageContainerVariant, string> = {
  standard: 'max-w-4xl mx-auto px-3 sm:px-6',
  medium: 'max-w-5xl mx-auto px-3 sm:px-6',
  wide: 'max-w-7xl mx-auto px-3 sm:px-6 lg:px-8',
};

export function getStickyContainerWidthClass(
  variant: PageContainerVariant = 'standard'
): string {
  return CONTAINER_WIDTH_CLASSES[variant];
}

export function getBottomPillPositioning(options: {
  footerDockHeightPx?: number;
  hasBottomNav?: boolean;
  viewportHeight?: number;
}): { className: string; style?: React.CSSProperties } {
  const {
    footerDockHeightPx = 0,
    hasBottomNav = true,
    viewportHeight = 800,
  } = options;

  if (footerDockHeightPx > 0) {
    const bottomPx = Math.min(
      footerDockHeightPx + 10,
      Math.max(84, viewportHeight - 52)
    );
    return {
      className: '',
      style: { bottom: `${bottomPx}px` },
    };
  }

  if (!hasBottomNav) {
    return {
      className:
        'bottom-[calc(1rem+env(safe-area-inset-bottom)+var(--pwa-banner-clearance,0px))]',
    };
  }

  return {
    className:
      'bottom-[calc(5.5rem+env(safe-area-inset-bottom)+var(--pwa-banner-clearance,0px))]',
  };
}

export interface StickyAccordionPortalProps {
  /** Whether an accordion item is currently expanded */
  isExpanded: boolean;
  /** Whether dual-sentinel threshold is met to show the top sticky header */
  isStickyHeaderVisible: boolean;
  /** Hides the bottom shortcut pill while a text input is focused */
  isInputFocused?: boolean;
  /** Width alignment matching the page's PageContainer variant (default `'standard'`) */
  containerVariant?: PageContainerVariant;
  /** Primary title shown in the sticky header */
  title: React.ReactNode;
  /** Secondary metadata line shown below the title in the sticky header */
  subtitle?: React.ReactNode;
  /** Optional 0-100 hairline progress indicator along the bottom edge of the sticky header */
  progressPercent?: number;
  /** Optional action buttons rendered immediately before the close button in the sticky header */
  headerActions?: React.ReactNode;
  /** Close button label in the sticky header (default `'Tutup'`) */
  headerCloseLabel?: string;
  /** Close shortcut label in the sticky bottom pill (default `'Tutup'`) */
  pillLabel?: string;
  /** Accessible title/tooltip for the close buttons (defaults to pillLabel) */
  closeAriaLabel?: string;
  /** Callback invoked when either sticky close button is clicked (typically `accordion.closeAndScroll`) */
  onClose: () => void;
  /** Render the top sticky header when scrolled past sentinel (default `true`) */
  showStickyHeader?: boolean;
  /** Render the bottom sticky shortcut pill while expanded (default `true`) */
  showBottomPill?: boolean;
  /** True on `(protected)` routes with `BottomNav`; false on public token routes like `/pengajar/sesi/[token]` (default `true`) */
  hasBottomNav?: boolean;
  /** Height in px of an active bottom dock (e.g. `CharacterNotesFooter` in `/presensi`), overriding BottomNav offset when > 0 */
  footerDockHeightPx?: number;
  /** Accent color for hairline progress bar & chevron icon highlight (default `'teal'`) */
  accent?: StickyAccordionAccent;
}

export function StickyAccordionPortal({
  isExpanded,
  isStickyHeaderVisible,
  isInputFocused = false,
  containerVariant = 'standard',
  title,
  subtitle,
  progressPercent,
  headerActions,
  headerCloseLabel = 'Tutup',
  pillLabel = 'Tutup',
  closeAriaLabel,
  onClose,
  showStickyHeader = true,
  showBottomPill = true,
  hasBottomNav = true,
  footerDockHeightPx = 0,
  accent = 'teal',
}: StickyAccordionPortalProps): React.ReactPortal | null {
  const [mounted, setMounted] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(800);

  useEffect(() => {
    setMounted(true);
    const updateViewportHeight = () => {
      setViewportHeight(window.innerHeight);
    };
    updateViewportHeight();
    window.addEventListener('resize', updateViewportHeight, { passive: true });
    return () => {
      window.removeEventListener('resize', updateViewportHeight);
    };
  }, []);

  if (!mounted || typeof document === 'undefined') {
    return null;
  }

  const renderHeader = showStickyHeader && isExpanded && isStickyHeaderVisible;
  const renderPill = showBottomPill && isExpanded && !isInputFocused;

  if (!renderHeader && !renderPill) {
    return null;
  }

  const containerClass = getStickyContainerWidthClass(containerVariant);
  const accentStyles = ACCENT_STYLES[accent];
  const resolvedCloseLabel = closeAriaLabel || pillLabel;
  const clampedProgress =
    typeof progressPercent === 'number'
      ? Math.max(0, Math.min(100, progressPercent))
      : null;

  const pillPosition = getBottomPillPositioning({
    footerDockHeightPx,
    hasBottomNav,
    viewportHeight,
  });

  return createPortal(
    <>
      {renderHeader && (
        <div
          data-sticky-accordion-portal="true"
          className="fixed top-0 inset-x-0 z-[55] bg-white/95 backdrop-blur-md border-b border-slate-200/90 shadow-sm animate-fade-in"
        >
          <div
            className={`${containerClass} min-h-[3.5rem] py-1.5 flex items-center justify-between gap-2 relative`}
          >
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                {title}
              </p>
              {subtitle !== undefined && subtitle !== null && (
                <div className="text-xs text-slate-500 truncate">
                  {subtitle}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {headerActions}
              <button
                type="button"
                onClick={onClose}
                aria-label={resolvedCloseLabel}
                title={resolvedCloseLabel}
                className={`${TOUCH_TARGET.minButton} px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer active:scale-95 transition-all inline-flex items-center gap-1`}
              >
                <ChevronUp className={`w-3.5 h-3.5 ${accentStyles.icon}`} />
                <span>{headerCloseLabel}</span>
              </button>
            </div>

            {clampedProgress !== null && (
              <div className="absolute bottom-0 inset-x-0 h-[2px] bg-slate-100">
                <div
                  className={`h-full ${accentStyles.bar} transition-all duration-300`}
                  style={{ width: `${clampedProgress}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {renderPill && (
        <div
          data-sticky-accordion-portal="true"
          style={pillPosition.style}
          className={`fixed inset-x-0 z-[59] pointer-events-none transition-[bottom] duration-150 ease-out ${pillPosition.className}`}
        >
          <div className={`${containerClass} flex justify-end`}>
            <button
              type="button"
              onClick={onClose}
              aria-label={resolvedCloseLabel}
              title={resolvedCloseLabel}
              className={`pointer-events-auto inline-flex items-center gap-1.5 ${TOUCH_TARGET.minButton} px-3.5 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-lg border border-slate-700/70 active:scale-95 transition-all cursor-pointer`}
            >
              <ChevronUp className={`w-3.5 h-3.5 ${accentStyles.icon}`} />
              <span>{pillLabel}</span>
            </button>
          </div>
        </div>
      )}
    </>,
    document.body
  );
}
