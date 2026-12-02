'use client';

import type React from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { acquireBodyClass, releaseBodyClass } from '@/lib/body-class-registry';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'color',
]);

/**
 * Determines whether an event target / active element is a text-entry control
 * that typically summons an on-screen keyboard on mobile devices.
 */
export function isTextEntryElement(el: EventTarget | null): boolean {
  if (!el || typeof el !== 'object') return false;
  if (typeof HTMLElement !== 'undefined' && !(el instanceof HTMLElement)) {
    return false;
  }
  const candidate = el as {
    tagName?: string;
    type?: string;
    isContentEditable?: boolean;
  };
  const tagName = (candidate.tagName || '').toUpperCase();
  if (tagName === 'TEXTAREA') return true;
  if (tagName === 'SELECT') return false;
  if (tagName === 'INPUT') {
    const inputType = (candidate.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  if (candidate.isContentEditable) return true;
  return false;
}

/**
 * Evaluates dual-sentinel visibility thresholds for the top sticky header.
 */
export function computeStickyHeaderVisible(
  headTop: number,
  footBottom: number,
  stickyTopThresholdPx = 8,
  stickyBottomThresholdPx = 96
): boolean {
  return headTop < stickyTopThresholdPx && footBottom > stickyBottomThresholdPx;
}

/**
 * Computes scroll compensation delta when auto-collapsing a previously opened
 * accordion item shifts the target card vertically. Ignores <= 1px subpixel jitter.
 */
export function computeScrollAnchorDelta(
  beforeTop: number,
  afterTop: number
): number {
  const delta = afterTop - beforeTop;
  return Math.abs(delta) > 1 ? delta : 0;
}

export interface UseStickyAccordionOptions {
  /** Controlled expanded ID. Omit (undefined) for uncontrolled mode. */
  expandedId?: string | null;
  /** Controlled change handler. Required when `expandedId` is provided. */
  onExpandedIdChange?: (nextId: string | null) => void;
  /** Initial expanded ID for uncontrolled mode (defaults to `null`). */
  defaultExpandedId?: string | null;
  /** Enable dual-sentinel tracking & `body.accordion-sticky-header` toggling (default `true`). */
  enableStickyHeader?: boolean;
  /** Optional extra body class to ref-count alongside `accordion-sticky-header` (e.g. `'jurnal-sticky-material'`). */
  legacyBodyClass?: string;
  /** External input-focus override (e.g. from parent form in `RealtimeEvaluationSheet`). */
  isInputFocused?: boolean;
  /** Automatically track focus on text inputs/textareas/contenteditable in `document` (default `true`). */
  trackDocumentInputFocus?: boolean;
  /** Header sentinel `rect.top < threshold` to activate sticky header (default `8`). */
  stickyTopThresholdPx?: number;
  /** Footer sentinel `rect.bottom > threshold` to keep sticky header active (default `96`). */
  stickyBottomThresholdPx?: number;
  /** Dependency token(s) to re-evaluate sentinels when rendered list/content changes (e.g. `items.length`). */
  recheckKey?: string | number | boolean;
  /** Optional scroll container ref when accordion lives inside a modal/scrollable pane instead of `window`. */
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
}

export interface UseStickyAccordionReturn {
  expandedId: string | null;
  isExpanded: (id: string) => boolean;
  toggle: (id: string) => void;
  open: (id: string) => void;
  close: () => void;
  closeAndScroll: () => void;
  setExpandedId: (id: string | null) => void;
  isStickyHeaderVisible: boolean;
  isInputFocused: boolean;
  getCardRef: (id: string) => (el: HTMLElement | null) => void;
  activeCardRef: React.MutableRefObject<HTMLElement | null>;
  headerSentinelRef: React.RefObject<HTMLDivElement | null>;
  footerSentinelRef: React.RefObject<HTMLDivElement | null>;
}

export function useStickyAccordion(
  options?: UseStickyAccordionOptions
): UseStickyAccordionReturn {
  const isControlled = options?.expandedId !== undefined;
  const [internalExpandedId, setInternalExpandedId] = useState<string | null>(
    options?.defaultExpandedId ?? null
  );
  const expandedId = isControlled
    ? (options?.expandedId ?? null)
    : internalExpandedId;

  const [isStickyHeaderVisible, setIsStickyHeaderVisible] = useState(false);
  const [internalInputFocused, setInternalInputFocused] = useState(false);
  const [anchorAttemptTick, setAnchorAttemptTick] = useState(0);

  const activeCardRef = useRef<HTMLElement | null>(null);
  const headerSentinelRef = useRef<HTMLDivElement | null>(null);
  const footerSentinelRef = useRef<HTMLDivElement | null>(null);

  const cardElementsRef = useRef<Map<string, HTMLElement>>(new Map());
  const cardRefCallbacksRef = useRef<
    Map<string, (el: HTMLElement | null) => void>
  >(new Map());
  const pendingAnchorRef = useRef<{ id: string; beforeTop: number } | null>(
    null
  );

  // Refs for stable callback identities across renders
  const isControlledRef = useRef(isControlled);
  isControlledRef.current = isControlled;

  const expandedIdRef = useRef<string | null>(expandedId);
  expandedIdRef.current = expandedId;

  const onExpandedIdChangeRef = useRef(options?.onExpandedIdChange);
  onExpandedIdChangeRef.current = options?.onExpandedIdChange;

  const scrollContainerRefProp = options?.scrollContainerRef;
  const scrollContainerRefHolder = useRef(scrollContainerRefProp);
  scrollContainerRefHolder.current = scrollContainerRefProp;

  const commitExpandedId = useCallback((nextId: string | null) => {
    if (isControlledRef.current) {
      onExpandedIdChangeRef.current?.(nextId);
      // Force a layout-effect pass in controlled mode so rejected transitions
      // clear pendingAnchorRef before a later scroll + direct prop update.
      if (pendingAnchorRef.current) {
        setAnchorAttemptTick((t) => (t + 1) & 0xfffffff);
      }
    } else {
      setInternalExpandedId(nextId);
    }
  }, []);

  const setExpandedId = useCallback(
    (nextId: string | null) => {
      pendingAnchorRef.current = null;
      commitExpandedId(nextId);
    },
    [commitExpandedId]
  );

  const isExpanded = useCallback(
    (id: string) => expandedIdRef.current === id,
    []
  );

  const toggle = useCallback(
    (id: string) => {
      const prevId = expandedIdRef.current;
      const nextId = prevId === id ? null : id;
      if (nextId === null) {
        pendingAnchorRef.current = null;
      } else if (prevId !== null && nextId !== prevId) {
        const targetEl = cardElementsRef.current.get(nextId);
        if (targetEl) {
          pendingAnchorRef.current = {
            id: nextId,
            beforeTop: targetEl.getBoundingClientRect().top,
          };
        } else {
          pendingAnchorRef.current = null;
        }
      } else {
        pendingAnchorRef.current = null;
      }
      commitExpandedId(nextId);
    },
    [commitExpandedId]
  );

  const open = useCallback(
    (id: string) => {
      const prevId = expandedIdRef.current;
      if (prevId === id) return;
      if (prevId !== null) {
        const targetEl = cardElementsRef.current.get(id);
        if (targetEl) {
          pendingAnchorRef.current = {
            id,
            beforeTop: targetEl.getBoundingClientRect().top,
          };
        } else {
          pendingAnchorRef.current = null;
        }
      } else {
        pendingAnchorRef.current = null;
      }
      commitExpandedId(id);
    },
    [commitExpandedId]
  );

  const close = useCallback(() => {
    pendingAnchorRef.current = null;
    commitExpandedId(null);
  }, [commitExpandedId]);

  const closeAndScroll = useCallback(() => {
    const currentId = expandedIdRef.current;
    const cardEl =
      activeCardRef.current ||
      (currentId ? cardElementsRef.current.get(currentId) ?? null : null);
    pendingAnchorRef.current = null;
    commitExpandedId(null);

    if (
      typeof window !== 'undefined' &&
      typeof requestAnimationFrame !== 'undefined'
    ) {
      requestAnimationFrame(() => {
        if (cardEl && cardEl.isConnected) {
          const rect = cardEl.getBoundingClientRect();
          if (rect.top < 16 || rect.top > window.innerHeight - 100) {
            cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }
      });
    }
  }, [commitExpandedId]);

  const getCardRef = useCallback((id: string) => {
    let cb = cardRefCallbacksRef.current.get(id);
    if (!cb) {
      cb = (el: HTMLElement | null) => {
        if (el) {
          cardElementsRef.current.set(id, el);
          if (expandedIdRef.current === id) {
            activeCardRef.current = el;
          }
        } else {
          cardElementsRef.current.delete(id);
          if (expandedIdRef.current === id) {
            activeCardRef.current = null;
          }
        }
      };
      cardRefCallbacksRef.current.set(id, cb);
    }
    return cb;
  }, []);

  // Synchronize activeCardRef & apply instant scroll anchoring before paint and before useEffect observers
  useIsomorphicLayoutEffect(() => {
    activeCardRef.current = expandedId
      ? cardElementsRef.current.get(expandedId) ?? null
      : null;

    const anchor = pendingAnchorRef.current;
    pendingAnchorRef.current = null;

    if (anchor && anchor.id === expandedId && typeof window !== 'undefined') {
      const el = cardElementsRef.current.get(anchor.id);
      if (el) {
        const afterTop = el.getBoundingClientRect().top;
        const delta = computeScrollAnchorDelta(anchor.beforeTop, afterTop);
        const container = scrollContainerRefHolder.current?.current;

        if (delta !== 0) {
          if (container) {
            container.scrollTop += delta;
          } else {
            window.scrollBy({
              top: delta,
              left: 0,
              behavior: 'instant' as ScrollBehavior,
            });
          }
        }

        const finalTop = el.getBoundingClientRect().top;
        if (finalTop < 8) {
          const guardDelta = finalTop - 16;
          if (container) {
            container.scrollTop += guardDelta;
          } else {
            window.scrollBy({
              top: guardDelta,
              left: 0,
              behavior: 'instant' as ScrollBehavior,
            });
          }
        }
      }
    }
  }, [expandedId, anchorAttemptTick]);

  useEffect(() => {
    return () => {
      pendingAnchorRef.current = null;
    };
  }, []);

  const enableStickyHeader = options?.enableStickyHeader ?? true;
  const stickyTopThresholdPx = options?.stickyTopThresholdPx ?? 8;
  const stickyBottomThresholdPx = options?.stickyBottomThresholdPx ?? 96;
  const recheckKey = options?.recheckKey;
  const scrollContainerEl = scrollContainerRefProp?.current ?? null;

  // Dual-sentinel tracking with rAF-throttled scroll/resize & ResizeObserver
  useEffect(() => {
    if (!expandedId || !enableStickyHeader || typeof window === 'undefined') {
      setIsStickyHeaderVisible(false);
      return;
    }

    let rafId = 0;
    const evaluateSticky = () => {
      rafId = 0;
      const headEl = headerSentinelRef.current;
      const footEl = footerSentinelRef.current;
      if (!headEl || !footEl) {
        setIsStickyHeaderVisible(false);
        return;
      }
      const headTop = headEl.getBoundingClientRect().top;
      const footBottom = footEl.getBoundingClientRect().bottom;
      const shouldShow = computeStickyHeaderVisible(
        headTop,
        footBottom,
        stickyTopThresholdPx,
        stickyBottomThresholdPx
      );
      setIsStickyHeaderVisible((prev) =>
        prev === shouldShow ? prev : shouldShow
      );
    };

    const scheduleEval = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(evaluateSticky);
    };

    evaluateSticky();
    window.addEventListener('scroll', scheduleEval, { passive: true });
    window.addEventListener('resize', scheduleEval, { passive: true });

    const container = scrollContainerRefHolder.current?.current;
    if (container) {
      container.addEventListener('scroll', scheduleEval, { passive: true });
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && activeCardRef.current) {
      resizeObserver = new ResizeObserver(scheduleEval);
      resizeObserver.observe(activeCardRef.current);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleEval);
      window.removeEventListener('resize', scheduleEval);
      if (container) {
        container.removeEventListener('scroll', scheduleEval);
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, [
    expandedId,
    enableStickyHeader,
    stickyTopThresholdPx,
    stickyBottomThresholdPx,
    recheckKey,
    scrollContainerEl,
  ]);

  const legacyBodyClass = options?.legacyBodyClass;
  const shouldAcquireStickyBodyClass =
    isStickyHeaderVisible && Boolean(expandedId) && enableStickyHeader;

  // Ref-counted body class synchronization
  useEffect(() => {
    if (!shouldAcquireStickyBodyClass) return;

    acquireBodyClass('accordion-sticky-header');
    if (legacyBodyClass) {
      acquireBodyClass(legacyBodyClass);
    }

    return () => {
      releaseBodyClass('accordion-sticky-header');
      if (legacyBodyClass) {
        releaseBodyClass(legacyBodyClass);
      }
    };
  }, [shouldAcquireStickyBodyClass, legacyBodyClass]);

  const trackDocumentInputFocus = options?.trackDocumentInputFocus ?? true;

  useEffect(() => {
    if (!trackDocumentInputFocus || typeof document === 'undefined') {
      setInternalInputFocused(false);
      return;
    }

    let blurTimer: ReturnType<typeof setTimeout> | null = null;

    const handleFocusIn = (event: FocusEvent) => {
      if (blurTimer) {
        clearTimeout(blurTimer);
        blurTimer = null;
      }
      setInternalInputFocused(isTextEntryElement(event.target));
    };

    const handleFocusOut = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        blurTimer = null;
        if (!isTextEntryElement(document.activeElement)) {
          setInternalInputFocused(false);
        }
      }, 50);
    };

    if (isTextEntryElement(document.activeElement)) {
      setInternalInputFocused(true);
    }

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      if (blurTimer) clearTimeout(blurTimer);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, [trackDocumentInputFocus]);

  const isInputFocused = Boolean(
    options?.isInputFocused || internalInputFocused
  );

  return {
    expandedId,
    isExpanded,
    toggle,
    open,
    close,
    closeAndScroll,
    setExpandedId,
    isStickyHeaderVisible,
    isInputFocused,
    getCardRef,
    activeCardRef,
    headerSentinelRef,
    footerSentinelRef,
  };
}
