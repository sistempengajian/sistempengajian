import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import {
  acquireBodyClass,
  releaseBodyClass,
  getBodyClassRefCount,
  resetBodyClassRegistryForTest,
} from '@/lib/body-class-registry';
import {
  isTextEntryElement,
  useStickyAccordion,
  type UseStickyAccordionOptions,
  type UseStickyAccordionReturn,
} from '@/hooks/useStickyAccordion';
import {
  StickyAccordionPortal,
  getBottomPillPositioning,
} from '@/components/ui/StickyAccordionPortal';

const REPO_ROOT = process.cwd();

interface RectBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

class FakeElement {
  tagName: string;
  nodeType = 1;
  children: Array<FakeElement | FakeText> = [];
  parentNode: FakeElement | null = null;
  style: Record<string, string> = {};
  attributes: Record<string, string> = {};
  isConnected = true;
  type = '';
  isContentEditable = false;
  scrollTop = 0;
  private rect: RectBox = {
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    width: 0,
    height: 0,
  };
  private rectGetter: (() => RectBox) | null = null;
  private classSet = new Set<string>();
  private eventListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  private docRef: FakeDocument;
  private _textContent = '';
  onScrollIntoView?: (arg?: ScrollIntoViewOptions | boolean) => void;

  constructor(tagName: string, docRef: FakeDocument) {
    this.tagName = tagName.toUpperCase();
    this.docRef = docRef;
  }

  get textContent(): string {
    if (this.children.length > 0) {
      return this.children
        .map((c) => (c instanceof FakeElement ? c.textContent : c.nodeType === 3 ? c.textContent : ''))
        .join('');
    }
    return this._textContent;
  }

  set textContent(val: string) {
    this.children = [];
    this._textContent = String(val ?? '');
  }

  get ownerDocument(): FakeDocument {
    return this.docRef;
  }

  get className(): string {
    return this.attributes.class ?? Array.from(this.classSet).join(' ');
  }

  set className(val: string) {
    this.attributes.class = val;
    this.classSet = new Set(val.split(/\s+/).filter(Boolean));
  }

  classList = {
    add: (...names: string[]) => {
      for (const n of names) {
        if (n) this.classSet.add(n);
      }
      this.attributes.class = Array.from(this.classSet).join(' ');
    },
    remove: (...names: string[]) => {
      for (const n of names) {
        this.classSet.delete(n);
      }
      this.attributes.class = Array.from(this.classSet).join(' ');
    },
    contains: (name: string) => this.classSet.has(name),
  };

  setRectGetter(fn: () => RectBox): void {
    this.rectGetter = fn;
  }

  getBoundingClientRect(): RectBox {
    return this.rectGetter ? this.rectGetter() : this.rect;
  }

  scrollIntoView(arg?: ScrollIntoViewOptions | boolean): void {
    this.onScrollIntoView?.(arg);
  }

  appendChild<T extends FakeElement | FakeText>(child: T): T {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild<T extends FakeElement | FakeText>(child: T): T {
    this.children = this.children.filter((c) => c !== child);
    child.parentNode = null;
    return child;
  }

  insertBefore<T extends FakeElement | FakeText>(
    child: T,
    ref: FakeElement | FakeText | null
  ): T {
    child.parentNode = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) {
      this.children.splice(idx, 0, child);
    } else {
      this.children.push(child);
    }
    return child;
  }

  setAttribute(name: string, value: string): void {
    const str = String(value);
    this.attributes[name] = str;
    if (name === 'class') {
      this.classSet = new Set(str.split(/\s+/).filter(Boolean));
    }
  }

  removeAttribute(name: string): void {
    delete this.attributes[name];
    if (name === 'class') {
      this.classSet.clear();
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject
  ): void {
    let set = this.eventListeners.get(type);
    if (!set) {
      set = new Set();
      this.eventListeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject
  ): void {
    this.eventListeners.get(type)?.delete(listener);
  }
}

interface FakeText {
  nodeType: number;
  textContent: string;
  parentNode: FakeElement | null;
  ownerDocument: FakeDocument;
}

class FakeDocument {
  nodeType = 9;
  defaultView: FakeWindow;
  body: FakeElement;
  documentElement: FakeElement;
  activeElement: FakeElement | null = null;
  private listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  constructor(win: FakeWindow) {
    this.defaultView = win;
    this.body = new FakeElement('body', this);
    this.documentElement = new FakeElement('html', this);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  createElementNS(_ns: string, tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  createTextNode(text: string): FakeText {
    return {
      nodeType: 3,
      textContent: text,
      parentNode: null,
      ownerDocument: this,
    };
  }

  createComment(text: string): FakeText {
    return {
      nodeType: 8,
      textContent: text,
      parentNode: null,
      ownerDocument: this,
    };
  }

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject
  ): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject
  ): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: { type: string; target?: unknown }): void {
    const set = this.listeners.get(event.type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      if (typeof fn === 'function') {
        fn(event as unknown as Event);
      } else {
        fn.handleEvent(event as unknown as Event);
      }
    }
  }
}

class FakeWindow {
  innerHeight = 800;
  innerWidth = 375;
  document!: FakeDocument;
  HTMLIFrameElement = class {};
  scrollCalls: Array<ScrollToOptions> = [];
  private listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject
  ): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject
  ): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: { type: string }): void {
    const set = this.listeners.get(event.type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      if (typeof fn === 'function') {
        fn(event as unknown as Event);
      } else {
        fn.handleEvent(event as unknown as Event);
      }
    }
  }

  scrollBy(options?: ScrollToOptions | number, y?: number): void {
    if (typeof options === 'number') {
      this.scrollCalls.push({ left: options, top: y ?? 0 });
    } else if (options) {
      this.scrollCalls.push(options);
    }
  }
}

function setupDomHarness() {
  const prev = {
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
    document: (globalThis as Record<string, unknown>).document,
    window: (globalThis as Record<string, unknown>).window,
    HTMLElement: (globalThis as Record<string, unknown>).HTMLElement,
    HTMLIFrameElement: (globalThis as Record<string, unknown>).HTMLIFrameElement,
    requestAnimationFrame: (globalThis as Record<string, unknown>).requestAnimationFrame,
    cancelAnimationFrame: (globalThis as Record<string, unknown>).cancelAnimationFrame,
    ResizeObserver: (globalThis as Record<string, unknown>).ResizeObserver,
  };

  const win = new FakeWindow();
  const doc = new FakeDocument(win);
  win.document = doc;

  let nextRafId = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();
  const resizeCallbacks = new Map<FakeElement, ResizeObserverCallback>();

  class FakeResizeObserver {
    private cb: ResizeObserverCallback;
    private observed = new Set<FakeElement>();
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb;
    }
    observe(target: Element): void {
      const el = target as unknown as FakeElement;
      this.observed.add(el);
      resizeCallbacks.set(el, this.cb);
    }
    unobserve(target: Element): void {
      const el = target as unknown as FakeElement;
      this.observed.delete(el);
      resizeCallbacks.delete(el);
    }
    disconnect(): void {
      for (const el of this.observed) {
        resizeCallbacks.delete(el);
      }
      this.observed.clear();
    }
  }

  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as Record<string, unknown>).document = doc;
  (globalThis as Record<string, unknown>).window = win;
  (globalThis as Record<string, unknown>).HTMLElement = FakeElement;
  (globalThis as Record<string, unknown>).HTMLIFrameElement = win.HTMLIFrameElement;
  (globalThis as Record<string, unknown>).ResizeObserver = FakeResizeObserver;
  (globalThis as Record<string, unknown>).requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  (globalThis as Record<string, unknown>).cancelAnimationFrame = (id: number) => {
    rafQueue.delete(id);
  };

  const flushRaf = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(performance.now());
    }
  };

  const triggerResize = (el: FakeElement) => {
    const cb = resizeCallbacks.get(el);
    if (cb) {
      cb([], {} as ResizeObserver);
    }
  };

  const cleanup = () => {
    resetBodyClassRegistryForTest();
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) {
        delete (globalThis as Record<string, unknown>)[k];
      } else {
        (globalThis as Record<string, unknown>)[k] = v;
      }
    }
  };

  return { win, doc, flushRaf, triggerResize, cleanup };
}

// ---------------------------------------------------------------------------
// 1. Concurrent overlapping mounts & unmount cleanup in body-class-registry
// ---------------------------------------------------------------------------

test('challenger: overlapping accordion mounts preserve accordion-sticky-header until last unmount', async () => {
  const dom = setupDomHarness();
  const c1 = dom.doc.createElement('div');
  const c2 = dom.doc.createElement('div');
  let root1: Root | null = null;
  let root2: Root | null = null;

  try {
    function StickyActiveHarness(props: { id: string }) {
      const acc = useStickyAccordion({ defaultExpandedId: props.id });
      const setHeadRef = (el: HTMLDivElement | null) => {
        (acc.headerSentinelRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
        if (el) {
          (el as unknown as FakeElement).setRectGetter(() => ({
            top: -50,
            bottom: -50,
            left: 0,
            right: 375,
            width: 375,
            height: 0,
          }));
        }
      };
      const setFootRef = (el: HTMLDivElement | null) => {
        (acc.footerSentinelRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
        if (el) {
          (el as unknown as FakeElement).setRectGetter(() => ({
            top: 400,
            bottom: 400,
            left: 0,
            right: 375,
            width: 375,
            height: 0,
          }));
        }
      };
      return React.createElement(
        'div',
        { ref: acc.getCardRef(props.id) },
        React.createElement('div', { ref: setHeadRef }),
        React.createElement('div', { ref: setFootRef })
      );
    }

    root1 = createRoot(c1 as unknown as Element);
    root2 = createRoot(c2 as unknown as Element);

    await act(async () => {
      root1!.render(React.createElement(StickyActiveHarness, { id: 'one' }));
    });
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 1);
    assert.equal(dom.doc.body.classList.contains('accordion-sticky-header'), true);

    await act(async () => {
      root2!.render(React.createElement(StickyActiveHarness, { id: 'two' }));
    });
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 2);
    assert.equal(dom.doc.body.classList.contains('accordion-sticky-header'), true);

    // Unmounting first instance must NOT strip class while second instance is active
    await act(async () => {
      root1!.unmount();
      root1 = null;
    });
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 1);
    assert.equal(dom.doc.body.classList.contains('accordion-sticky-header'), true);

    // Unmounting second instance releases class cleanly and guards against negative count
    await act(async () => {
      root2!.unmount();
      root2 = null;
    });
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 0);
    assert.equal(dom.doc.body.classList.contains('accordion-sticky-header'), false);
    releaseBodyClass('accordion-sticky-header');
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 0);
  } finally {
    if (root1) await act(async () => root1!.unmount());
    if (root2) await act(async () => root2!.unmount());
    dom.cleanup();
  }
});

// ---------------------------------------------------------------------------
// 2. REGRESSION BUG #1: focusout -> focusin on non-text control locks isInputFocused = true
// ---------------------------------------------------------------------------

test('BUG #1 regression: focus moving from textarea to button/select must clear isInputFocused', async () => {
  const dom = setupDomHarness();
  const container = dom.doc.createElement('div');
  let root: Root | null = null;

  try {
    let latest!: UseStickyAccordionReturn;

    function FocusHarness() {
      latest = useStickyAccordion({ defaultExpandedId: 'a' });
      return React.createElement('div');
    }

    root = createRoot(container as unknown as Element);
    await act(async () => {
      root!.render(React.createElement(FocusHarness));
    });

    const textarea = dom.doc.createElement('textarea');
    const button = dom.doc.createElement('button');

    // Step 1: User focuses textarea -> bottom pill hides
    await act(async () => {
      dom.doc.activeElement = textarea;
      dom.doc.dispatchEvent({ type: 'focusin', target: textarea });
    });
    assert.equal(latest.isInputFocused, true);

    // Step 2: User clicks a button (e.g., "Simpan Catatan" or filter button):
    // Browser fires focusout on textarea followed synchronously by focusin on button.
    await act(async () => {
      dom.doc.activeElement = button;
      dom.doc.dispatchEvent({ type: 'focusout', target: textarea });
      dom.doc.dispatchEvent({ type: 'focusin', target: button });
      await new Promise((r) => setTimeout(r, 70));
    });

    assert.equal(
      latest.isInputFocused,
      false,
      'isInputFocused must return to false after focus moves from textarea to button'
    );
  } finally {
    if (root) await act(async () => root!.unmount());
    dom.cleanup();
  }
});

// ---------------------------------------------------------------------------
// 3. REGRESSION BUG #2: Controlled rejection leaves stale pendingAnchorRef
// ---------------------------------------------------------------------------

test('BUG #2 regression: rejected controlled transition must not apply stale beforeTop on later scroll+prop change', async () => {
  const dom = setupDomHarness();
  const container = dom.doc.createElement('div');
  let root: Root | null = null;

  try {
    let latest!: UseStickyAccordionReturn;
    let cardBTop = 420;
    const modalScrollPane = dom.doc.createElement('div');
    modalScrollPane.scrollTop = 300;
    const paneRef = {
      current: modalScrollPane as unknown as HTMLElement | null,
    };

    function ControlledHarness(props: {
      expandedId: string | null;
      onChange: (id: string | null) => void;
    }) {
      const acc = useStickyAccordion({
        expandedId: props.expandedId,
        onExpandedIdChange: props.onChange,
        scrollContainerRef: paneRef,
      });
      latest = acc;

      const refB = (el: HTMLElement | null) => {
        if (el) {
          (el as unknown as FakeElement).setRectGetter(() => ({
            top: cardBTop,
            bottom: cardBTop + 120,
            left: 0,
            right: 375,
            width: 375,
            height: 120,
          }));
        }
        acc.getCardRef('b')(el);
      };

      return React.createElement(
        'div',
        null,
        React.createElement('div', { ref: acc.getCardRef('a') }),
        React.createElement('div', { ref: refB })
      );
    }

    root = createRoot(container as unknown as Element);
    await act(async () => {
      root!.render(
        React.createElement(ControlledHarness, {
          expandedId: 'a',
          onChange: () => {},
        })
      );
    });

    // Step 1: User clicks B (at top=420), but controlled parent rejects transition (stays 'a')
    await act(async () => {
      latest.toggle('b');
    });
    assert.equal(latest.expandedId, 'a');
    assert.equal(modalScrollPane.scrollTop, 300);

    // Step 2: User scrolls down so B is now at top=150 (different from old 420!)
    cardBTop = 150;

    // Step 3: Parent later updates controlled prop directly to 'b' (no toggle/open call)
    await act(async () => {
      root!.render(
        React.createElement(ControlledHarness, {
          expandedId: 'b',
          onChange: () => {},
        })
      );
    });

    // Must NOT jump scrollTop by (150 - 420 = -270) using stale anchor from rejected toggle!
    assert.equal(
      modalScrollPane.scrollTop,
      300,
      'stale pendingAnchorRef from rejected controlled toggle must not scroll later prop update'
    );
  } finally {
    if (root) await act(async () => root!.unmount());
    dom.cleanup();
  }
});

// ---------------------------------------------------------------------------
// 4. Rapid toggle A -> B -> A & ResizeObserver dynamic height growth
// ---------------------------------------------------------------------------

test('challenger: rapid toggle A -> B -> A and ResizeObserver dynamic growth re-evaluate sticky header', async () => {
  const dom = setupDomHarness();
  const container = dom.doc.createElement('div');
  let root: Root | null = null;

  try {
    let latest!: UseStickyAccordionReturn;
    let headTop = -20;
    let footBottom = 70; // initially <= 96 -> sticky header hidden
    let cardBEl: FakeElement | null = null;

    function RapidHarness() {
      const acc = useStickyAccordion({ defaultExpandedId: null });
      latest = acc;

      const makeCardRef = (id: string) => (el: HTMLElement | null) => {
        if (el && id === 'b') {
          cardBEl = el as unknown as FakeElement;
        }
        acc.getCardRef(id)(el);
      };

      const setHeadRef = (el: HTMLDivElement | null) => {
        (acc.headerSentinelRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
        if (el) {
          (el as unknown as FakeElement).setRectGetter(() => ({
            top: headTop,
            bottom: headTop,
            left: 0,
            right: 375,
            width: 375,
            height: 0,
          }));
        }
      };

      const setFootRef = (el: HTMLDivElement | null) => {
        (acc.footerSentinelRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
        if (el) {
          (el as unknown as FakeElement).setRectGetter(() => ({
            top: footBottom,
            bottom: footBottom,
            left: 0,
            right: 375,
            width: 375,
            height: 0,
          }));
        }
      };

      return React.createElement(
        'div',
        null,
        React.createElement(
          'div',
          { ref: makeCardRef('a') },
          acc.expandedId === 'a' && React.createElement('div', { ref: setHeadRef }),
          acc.expandedId === 'a' && React.createElement('div', { ref: setFootRef })
        ),
        React.createElement(
          'div',
          { ref: makeCardRef('b') },
          acc.expandedId === 'b' && React.createElement('div', { ref: setHeadRef }),
          acc.expandedId === 'b' && React.createElement('div', { ref: setFootRef })
        )
      );
    }

    root = createRoot(container as unknown as Element);
    await act(async () => {
      root!.render(React.createElement(RapidHarness));
    });

    // Rapid A -> B -> A
    await act(async () => {
      latest.toggle('a');
    });
    assert.equal(latest.expandedId, 'a');

    await act(async () => {
      latest.toggle('b');
    });
    assert.equal(latest.expandedId, 'b');
    assert.equal(latest.isStickyHeaderVisible, false);

    // Dynamic height growth in card B pushes footBottom > 96 -> ResizeObserver shows sticky header
    footBottom = 260;
    await act(async () => {
      assert.ok(cardBEl);
      dom.triggerResize(cardBEl!);
      dom.flushRaf();
    });
    assert.equal(latest.isStickyHeaderVisible, true);
    assert.equal(dom.doc.body.classList.contains('accordion-sticky-header'), true);

    await act(async () => {
      latest.toggle('a');
    });
    assert.equal(latest.expandedId, 'a');
  } finally {
    if (root) await act(async () => root!.unmount());
    dom.cleanup();
  }
});

// ---------------------------------------------------------------------------
// 5. CSS / Portal / Viewport Clearance Checks (375px & 1280px)
// ---------------------------------------------------------------------------

test('challenger: globals.css modal isolation, AppHeader zero-CLS, and BottomNav/PWA clearances', () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, 'src/app/globals.css'), 'utf8');

  // Verify modal isolation uses display: none !important and covers both modal-open & data-modal-open="true"
  assert.match(
    css,
    /body\.modal-open\s+\[data-sticky-accordion-portal="true"\][\s\S]*?display:\s*none\s*!important/
  );
  assert.match(
    css,
    /body\[data-modal-open="true"\]\s+\[data-sticky-accordion-portal="true"\][\s\S]*?display:\s*none\s*!important/
  );

  // Verify AppHeader hiding preserves document flow height (no display: none / height: 0 on header[data-app-header="true"])
  const stickyBlockMatch = css.match(
    /body\.accordion-sticky-header\s+header\[data-app-header="true"\][\s\S]*?\{([\s\S]*?)\}/
  );
  assert.ok(stickyBlockMatch, 'accordion-sticky-header rule must exist');
  assert.doesNotMatch(stickyBlockMatch[1], /display\s*:\s*none/);
  assert.doesNotMatch(stickyBlockMatch[1], /height\s*:\s*0/);

  // Mobile 375px & Desktop 1280px pill positioning
  assert.equal(
    getBottomPillPositioning({ hasBottomNav: true, footerDockHeightPx: 0 }).className,
    'bottom-[calc(5.5rem+env(safe-area-inset-bottom)+var(--pwa-banner-clearance,0px))]'
  );
  assert.equal(
    getBottomPillPositioning({ hasBottomNav: false, footerDockHeightPx: 0 }).className,
    'bottom-[calc(1rem+env(safe-area-inset-bottom)+var(--pwa-banner-clearance,0px))]'
  );
  assert.deepEqual(
    getBottomPillPositioning({ hasBottomNav: true, footerDockHeightPx: 88, viewportHeight: 667 }),
    { className: '', style: { bottom: '98px' } }
  );
});
