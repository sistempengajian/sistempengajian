import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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
  computeStickyHeaderVisible,
  computeScrollAnchorDelta,
  useStickyAccordion,
  type UseStickyAccordionOptions,
  type UseStickyAccordionReturn,
} from '@/hooks/useStickyAccordion';
import {
  StickyAccordionPortal,
  getStickyContainerWidthClass,
  getBottomPillPositioning,
} from '@/components/ui/StickyAccordionPortal';
import { TOUCH_TARGET } from '@/lib/design-tokens';

const REPO_ROOT = process.cwd();

// ---------------------------------------------------------------------------
// Minimal deterministic DOM harness for React 19 client hook & portal tests
// ---------------------------------------------------------------------------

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
      return this.children.map(collectText).join('');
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

  setRect(partial: Partial<RectBox>): void {
    this.rectGetter = null;
    this.rect = { ...this.rect, ...partial };
  }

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

  dispatchEvent(event: { type: string; target?: unknown }): void {
    const listeners = this.eventListeners.get(event.type);
    if (!listeners) return;
    for (const fn of Array.from(listeners)) {
      if (typeof fn === 'function') {
        fn(event as unknown as Event);
      } else {
        fn.handleEvent(event as unknown as Event);
      }
    }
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

interface DomHarness {
  win: FakeWindow;
  doc: FakeDocument;
  flushRaf: () => void;
  cleanup: () => void;
}

function setupDomHarness(): DomHarness {
  const prev = {
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>)
      .IS_REACT_ACT_ENVIRONMENT,
    document: (globalThis as Record<string, unknown>).document,
    window: (globalThis as Record<string, unknown>).window,
    HTMLElement: (globalThis as Record<string, unknown>).HTMLElement,
    HTMLIFrameElement: (globalThis as Record<string, unknown>)
      .HTMLIFrameElement,
    requestAnimationFrame: (globalThis as Record<string, unknown>)
      .requestAnimationFrame,
    cancelAnimationFrame: (globalThis as Record<string, unknown>)
      .cancelAnimationFrame,
    ResizeObserver: (globalThis as Record<string, unknown>).ResizeObserver,
  };

  const win = new FakeWindow();
  const doc = new FakeDocument(win);
  win.document = doc;

  let nextRafId = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();

  class FakeResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }

  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as Record<string, unknown>).document = doc;
  (globalThis as Record<string, unknown>).window = win;
  (globalThis as Record<string, unknown>).HTMLElement = FakeElement;
  (globalThis as Record<string, unknown>).HTMLIFrameElement =
    win.HTMLIFrameElement;
  (globalThis as Record<string, unknown>).ResizeObserver = FakeResizeObserver;
  (globalThis as Record<string, unknown>).requestAnimationFrame = (
    cb: FrameRequestCallback
  ) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  (globalThis as Record<string, unknown>).cancelAnimationFrame = (
    id: number
  ) => {
    rafQueue.delete(id);
  };

  const flushRaf = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(performance.now());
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

  return { win, doc, flushRaf, cleanup };
}

function collectElements(
  root: FakeElement,
  predicate: (el: FakeElement) => boolean
): FakeElement[] {
  const out: FakeElement[] = [];
  const visit = (node: FakeElement | FakeText) => {
    if (node instanceof FakeElement) {
      if (predicate(node)) out.push(node);
      for (const child of node.children) visit(child);
    }
  };
  visit(root);
  return out;
}

function collectText(node: FakeElement | FakeText): string {
  if (node instanceof FakeElement) {
    return node.textContent;
  }
  return node.nodeType === 3 ? node.textContent : '';
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

// ---------------------------------------------------------------------------
// 1. Ref-Counted Body Class Registry (R1)
// ---------------------------------------------------------------------------

test('body-class-registry: SSR safe no-op when document is undefined', () => {
  const prevDoc = (globalThis as Record<string, unknown>).document;
  delete (globalThis as Record<string, unknown>).document;
  try {
    assert.doesNotThrow(() => {
      acquireBodyClass('accordion-sticky-header');
      releaseBodyClass('accordion-sticky-header');
    });
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 0);
  } finally {
    if (prevDoc !== undefined) {
      (globalThis as Record<string, unknown>).document = prevDoc;
    }
  }
});

test('body-class-registry: ref-counting handles overlapping acquires, idempotent releases, and independent classes', () => {
  const dom = setupDomHarness();
  try {
    resetBodyClassRegistryForTest();

    acquireBodyClass('accordion-sticky-header');
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 1);
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      true
    );

    acquireBodyClass('accordion-sticky-header');
    acquireBodyClass('jurnal-sticky-material');
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 2);
    assert.equal(getBodyClassRefCount('jurnal-sticky-material'), 1);

    // First release keeps accordion-sticky-header active
    releaseBodyClass('accordion-sticky-header');
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 1);
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      true
    );
    assert.equal(
      dom.doc.body.classList.contains('jurnal-sticky-material'),
      true
    );

    // Second release removes class cleanly
    releaseBodyClass('accordion-sticky-header');
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 0);
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      false
    );

    // Over-release at 0 is an idempotent no-op
    releaseBodyClass('accordion-sticky-header');
    assert.equal(getBodyClassRefCount('accordion-sticky-header'), 0);
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      false
    );

    // Empty class names are ignored
    acquireBodyClass('');
    releaseBodyClass('');
    assert.equal(getBodyClassRefCount(''), 0);

    // Reset clears remaining classes
    resetBodyClassRegistryForTest();
    assert.equal(getBodyClassRefCount('jurnal-sticky-material'), 0);
    assert.equal(
      dom.doc.body.classList.contains('jurnal-sticky-material'),
      false
    );
  } finally {
    dom.cleanup();
  }
});

// ---------------------------------------------------------------------------
// 2. Pure Hook Helpers: isTextEntryElement, Sentinel Thresholds, Scroll Delta
// ---------------------------------------------------------------------------

test('isTextEntryElement: discriminates text entry controls from non-text controls', () => {
  const dom = setupDomHarness();
  try {
    const textarea = dom.doc.createElement('textarea');
    assert.equal(isTextEntryElement(textarea as unknown as EventTarget), true);

    const select = dom.doc.createElement('select');
    assert.equal(isTextEntryElement(select as unknown as EventTarget), false);

    for (const textType of [
      '',
      'text',
      'search',
      'email',
      'number',
      'tel',
      'url',
      'password',
    ]) {
      const input = dom.doc.createElement('input');
      input.type = textType;
      assert.equal(
        isTextEntryElement(input as unknown as EventTarget),
        true,
        `expected input[type="${textType}"] to be text entry`
      );
    }

    for (const nonTextType of [
      'range',
      'checkbox',
      'radio',
      'button',
      'submit',
      'reset',
      'file',
      'color',
    ]) {
      const input = dom.doc.createElement('input');
      input.type = nonTextType;
      assert.equal(
        isTextEntryElement(input as unknown as EventTarget),
        false,
        `expected input[type="${nonTextType}"] NOT to be text entry`
      );
    }

    const editableDiv = dom.doc.createElement('div');
    editableDiv.isContentEditable = true;
    assert.equal(
      isTextEntryElement(editableDiv as unknown as EventTarget),
      true
    );

    const plainDiv = dom.doc.createElement('div');
    assert.equal(isTextEntryElement(plainDiv as unknown as EventTarget), false);
    assert.equal(isTextEntryElement(null), false);
    assert.equal(
      isTextEntryElement({ tagName: 'TEXTAREA' } as unknown as EventTarget),
      false
    );
  } finally {
    dom.cleanup();
  }
});

test('computeStickyHeaderVisible: enforces strict dual-sentinel boundaries', () => {
  assert.equal(computeStickyHeaderVisible(7.9, 96.1), true);
  assert.equal(computeStickyHeaderVisible(-120, 500), true);
  assert.equal(computeStickyHeaderVisible(8, 500), false);
  assert.equal(computeStickyHeaderVisible(7.9, 96), false);
  assert.equal(computeStickyHeaderVisible(20, 40), false);
  assert.equal(computeStickyHeaderVisible(11, 121, 12, 120), true);
  assert.equal(computeStickyHeaderVisible(12, 121, 12, 120), false);
});

test('computeScrollAnchorDelta: returns delta when > 1px and suppresses <= 1px jitter', () => {
  assert.equal(computeScrollAnchorDelta(300, 180), -120);
  assert.equal(computeScrollAnchorDelta(180, 240), 60);
  assert.equal(computeScrollAnchorDelta(200, 200.5), 0);
  assert.equal(computeScrollAnchorDelta(200, 201), 0);
  assert.equal(computeScrollAnchorDelta(200, 199), 0);
  assert.equal(computeScrollAnchorDelta(200, 201.5), 1.5);
});

// ---------------------------------------------------------------------------
// 3. Live Hook Behavioral Acceptance Tests (useStickyAccordion + React 19)
// ---------------------------------------------------------------------------

test('useStickyAccordion: single-open state, callback stability, dual sentinel, body class cleanup, and closeAndScroll', async () => {
  const dom = setupDomHarness();
  const container = dom.doc.createElement('div');
  let root: Root | null = null;

  try {
    let latest!: UseStickyAccordionReturn;
    let headTop = 100;
    let footBottom = 600;
    const cardTops: Record<string, number> = { a: 40, b: 300 };
    const scrollIntoViewCalls: Array<{
      id: string;
      arg?: ScrollIntoViewOptions | boolean;
    }> = [];

    function Harness(props: { opts?: UseStickyAccordionOptions }) {
      const acc = useStickyAccordion(props.opts);
      latest = acc;

      const makeCardRef = (id: string) => (el: HTMLElement | null) => {
        if (el) {
          const fake = el as unknown as FakeElement;
          fake.setRectGetter(() => ({
            top: cardTops[id] ?? 0,
            bottom: (cardTops[id] ?? 0) + 200,
            left: 0,
            right: 375,
            width: 375,
            height: 200,
          }));
          fake.onScrollIntoView = (arg) => {
            scrollIntoViewCalls.push({ id, arg });
          };
        }
        acc.getCardRef(id)(el);
      };

      const setHeadRef = (el: HTMLDivElement | null) => {
        (acc.headerSentinelRef as React.MutableRefObject<HTMLDivElement | null>).current =
          el;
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
        (acc.footerSentinelRef as React.MutableRefObject<HTMLDivElement | null>).current =
          el;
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
          acc.expandedId === 'a' &&
            React.createElement('div', { ref: setHeadRef }),
          acc.expandedId === 'a' &&
            React.createElement('div', { ref: setFootRef })
        ),
        React.createElement(
          'div',
          { ref: makeCardRef('b') },
          acc.expandedId === 'b' &&
            React.createElement('div', { ref: setHeadRef }),
          acc.expandedId === 'b' &&
            React.createElement('div', { ref: setFootRef })
        )
      );
    }

    root = createRoot(container as unknown as Element);
    await act(async () => {
      root!.render(
        React.createElement(Harness, {
          opts: { legacyBodyClass: 'jurnal-sticky-material' },
        })
      );
    });

    const initialToggle = latest.toggle;
    const initialOpen = latest.open;
    const initialClose = latest.close;
    const initialCloseAndScroll = latest.closeAndScroll;
    const initialSetExpandedId = latest.setExpandedId;
    const initialGetCardRef = latest.getCardRef;

    assert.equal(latest.expandedId, null);
    assert.equal(latest.isStickyHeaderVisible, false);

    // Open 'a'
    await act(async () => {
      latest.toggle('a');
    });
    assert.equal(latest.expandedId, 'a');
    assert.equal(latest.isExpanded('a'), true);
    assert.equal(latest.isExpanded('b'), false);
    assert.equal(latest.isStickyHeaderVisible, false);
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      false
    );

    // Callback identities remain stable across state changes
    assert.equal(latest.toggle, initialToggle);
    assert.equal(latest.open, initialOpen);
    assert.equal(latest.close, initialClose);
    assert.equal(latest.closeAndScroll, initialCloseAndScroll);
    assert.equal(latest.setExpandedId, initialSetExpandedId);
    assert.equal(latest.getCardRef, initialGetCardRef);

    // Scroll past header sentinel while footer sentinel remains below 96px
    headTop = -24;
    footBottom = 240;
    await act(async () => {
      dom.win.dispatchEvent({ type: 'scroll' });
      dom.flushRaf();
    });
    assert.equal(latest.isStickyHeaderVisible, true);
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      true
    );
    assert.equal(
      dom.doc.body.classList.contains('jurnal-sticky-material'),
      true
    );

    // Scroll until footer sentinel passes <= 96px -> sticky header hides and releases body classes
    footBottom = 96;
    await act(async () => {
      dom.win.dispatchEvent({ type: 'scroll' });
      dom.flushRaf();
    });
    assert.equal(latest.isStickyHeaderVisible, false);
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      false
    );
    assert.equal(
      dom.doc.body.classList.contains('jurnal-sticky-material'),
      false
    );

    // Bring sentinel back into sticky range, then closeAndScroll when card is scrolled above viewport
    footBottom = 300;
    await act(async () => {
      dom.win.dispatchEvent({ type: 'scroll' });
      dom.flushRaf();
    });
    assert.equal(latest.isStickyHeaderVisible, true);
    cardTops.a = -140;

    await act(async () => {
      latest.closeAndScroll();
    });
    assert.equal(latest.expandedId, null);
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      false
    );

    dom.flushRaf();
    assert.equal(scrollIntoViewCalls.length, 1);
    assert.deepEqual(scrollIntoViewCalls[0], {
      id: 'a',
      arg: { behavior: 'smooth', block: 'nearest' },
    });

    // When card is already within [16, innerHeight - 100], closeAndScroll should not scroll
    await act(async () => {
      latest.open('b');
    });
    cardTops.b = 120;
    await act(async () => {
      latest.closeAndScroll();
    });
    dom.flushRaf();
    assert.equal(scrollIntoViewCalls.length, 1);

    // Unmount cleanup releases body classes if unmounted while sticky header is visible
    headTop = -30;
    footBottom = 400;
    await act(async () => {
      latest.open('a');
    });
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      true
    );
    await act(async () => {
      root!.unmount();
      root = null;
    });
    assert.equal(
      dom.doc.body.classList.contains('accordion-sticky-header'),
      false
    );
    assert.equal(
      dom.doc.body.classList.contains('jurnal-sticky-material'),
      false
    );
  } finally {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
    }
    dom.cleanup();
  }
});

test('useStickyAccordion: scroll anchoring delta, instant viewport guard, scrollContainerRef, and stale anchor clearing', async () => {
  const dom = setupDomHarness();
  const container = dom.doc.createElement('div');
  let root: Root | null = null;

  try {
    let latest!: UseStickyAccordionReturn;
    let cardBTop = 420;
    let simulateShiftOnExpandB = true;
    const modalScrollPane = dom.doc.createElement('div');
    modalScrollPane.scrollTop = 100;
    const paneRef = {
      current: modalScrollPane as unknown as HTMLElement | null,
    };

    function AnchorHarness(props: {
      controlledExpandedId?: string | null;
      onChange?: (id: string | null) => void;
      useScrollPane?: boolean;
    }) {
      const acc = useStickyAccordion({
        expandedId: props.controlledExpandedId,
        onExpandedIdChange: props.onChange,
        defaultExpandedId: 'a',
        scrollContainerRef: props.useScrollPane ? paneRef : undefined,
      });
      latest = acc;

      const refB = (el: HTMLElement | null) => {
        if (el) {
          (el as unknown as FakeElement).setRectGetter(() => ({
            // Simulate item A collapsing above item B: B shifts up by 250px
            top:
              acc.expandedId === 'b' && simulateShiftOnExpandB
                ? cardBTop - 250
                : cardBTop,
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
      root!.render(React.createElement(AnchorHarness));
    });
    assert.equal(latest.expandedId, 'a');

    // Switch A -> B: beforeTop=420, afterTop=170 -> delta = -250 instant scroll
    await act(async () => {
      latest.toggle('b');
    });
    assert.equal(latest.expandedId, 'b');
    assert.equal(dom.win.scrollCalls.length, 1);
    assert.deepEqual(dom.win.scrollCalls[0], {
      top: -250,
      left: 0,
      behavior: 'instant',
    });

    // Viewport guard: if card ends up at finalTop < 8 (e.g. -20), adjust minimally by finalTop - 16 (-36)
    dom.win.scrollCalls.length = 0;
    cardBTop = 230; // afterTop becomes 230 - 250 = -20 (< 8)
    await act(async () => {
      latest.setExpandedId('a');
    });
    // Direct setExpandedId does NOT anchor
    assert.equal(dom.win.scrollCalls.length, 0);

    await act(async () => {
      latest.open('b');
    });
    assert.equal(dom.win.scrollCalls.length, 2);
    assert.deepEqual(dom.win.scrollCalls[0], {
      top: -250,
      left: 0,
      behavior: 'instant',
    });
    assert.deepEqual(dom.win.scrollCalls[1], {
      top: -36,
      left: 0,
      behavior: 'instant',
    });

    // scrollContainerRef mode: mutates container.scrollTop instead of window.scrollBy
    dom.win.scrollCalls.length = 0;
    cardBTop = 420;
    modalScrollPane.scrollTop = 300;
    await act(async () => {
      root!.render(
        React.createElement(AnchorHarness, {
          controlledExpandedId: 'a',
          onChange: () => {},
          useScrollPane: true,
        })
      );
    });
    await act(async () => {
      // Controlled parent ignores change from 'a' -> 'b'
      latest.toggle('b');
    });
    // Must not scroll on rejected transition AND must clear stale pendingAnchorRef
    assert.equal(modalScrollPane.scrollTop, 300);
    assert.equal(dom.win.scrollCalls.length, 0);

    // Later controlled prop update to 'b' must NOT use the stale beforeTop from rejected toggle
    simulateShiftOnExpandB = false;
    await act(async () => {
      root!.render(
        React.createElement(AnchorHarness, {
          controlledExpandedId: 'b',
          onChange: () => {},
          useScrollPane: true,
        })
      );
    });
    assert.equal(modalScrollPane.scrollTop, 300);
  } finally {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
    }
    dom.cleanup();
  }
});

test('useStickyAccordion: document focusin/focusout tracking & external isInputFocused override', async () => {
  const dom = setupDomHarness();
  const container = dom.doc.createElement('div');
  let root: Root | null = null;

  try {
    let latest!: UseStickyAccordionReturn;

    function FocusHarness(props: { externalFocused?: boolean }) {
      latest = useStickyAccordion({
        isInputFocused: props.externalFocused,
      });
      return React.createElement('div');
    }

    root = createRoot(container as unknown as Element);
    await act(async () => {
      root!.render(React.createElement(FocusHarness, { externalFocused: false }));
    });
    assert.equal(latest.isInputFocused, false);

    // Non-text input (range) does not hide bottom pill
    const rangeInput = dom.doc.createElement('input');
    rangeInput.type = 'range';
    await act(async () => {
      dom.doc.activeElement = rangeInput;
      dom.doc.dispatchEvent({ type: 'focusin', target: rangeInput });
    });
    assert.equal(latest.isInputFocused, false);

    // Textarea sets isInputFocused = true
    const textarea = dom.doc.createElement('textarea');
    await act(async () => {
      dom.doc.activeElement = textarea;
      dom.doc.dispatchEvent({ type: 'focusin', target: textarea });
    });
    assert.equal(latest.isInputFocused, true);

    // Focusout clears after 50ms debounce when activeElement is no longer text entry
    await act(async () => {
      dom.doc.activeElement = null;
      dom.doc.dispatchEvent({ type: 'focusout', target: textarea });
      await new Promise((r) => setTimeout(r, 70));
    });
    assert.equal(latest.isInputFocused, false);

    // External override forces isInputFocused = true
    await act(async () => {
      root!.render(React.createElement(FocusHarness, { externalFocused: true }));
    });
    assert.equal(latest.isInputFocused, true);
  } finally {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
    }
    dom.cleanup();
  }
});

// ---------------------------------------------------------------------------
// 4. StickyAccordionPortal Contracts & Rendering
// ---------------------------------------------------------------------------

test('StickyAccordionPortal helpers: container widths & adaptive bottom pill offset formulas', () => {
  assert.equal(
    getStickyContainerWidthClass('standard'),
    'max-w-4xl mx-auto px-3 sm:px-6'
  );
  assert.equal(
    getStickyContainerWidthClass('medium'),
    'max-w-5xl mx-auto px-3 sm:px-6'
  );
  assert.equal(
    getStickyContainerWidthClass('wide'),
    'max-w-7xl mx-auto px-3 sm:px-6 lg:px-8'
  );

  // Case A: footerDockHeightPx > 0
  assert.deepEqual(
    getBottomPillPositioning({
      footerDockHeightPx: 92,
      hasBottomNav: true,
      viewportHeight: 800,
    }),
    { className: '', style: { bottom: '102px' } }
  );
  // Case A viewport clamp on very compact viewports
  assert.deepEqual(
    getBottomPillPositioning({
      footerDockHeightPx: 600,
      hasBottomNav: true,
      viewportHeight: 400,
    }),
    { className: '', style: { bottom: '348px' } }
  );

  // Case B: Public route without BottomNav
  assert.deepEqual(
    getBottomPillPositioning({
      footerDockHeightPx: 0,
      hasBottomNav: false,
    }),
    {
      className:
        'bottom-[calc(1rem+env(safe-area-inset-bottom)+var(--pwa-banner-clearance,0px))]',
    }
  );

  // Case C: Protected route with BottomNav
  assert.deepEqual(
    getBottomPillPositioning({
      footerDockHeightPx: 0,
      hasBottomNav: true,
    }),
    {
      className:
        'bottom-[calc(5.5rem+env(safe-area-inset-bottom)+var(--pwa-banner-clearance,0px))]',
    }
  );
});

test('StickyAccordionPortal: renders portal attributes, z-index, TOUCH_TARGET, progress clamping, and focus hiding', async () => {
  const dom = setupDomHarness();
  const container = dom.doc.createElement('div');
  let root: Root | null = null;
  let closeCalls = 0;

  try {
    root = createRoot(container as unknown as Element);

    await act(async () => {
      root!.render(
        React.createElement(StickyAccordionPortal, {
          isExpanded: true,
          isStickyHeaderVisible: true,
          isInputFocused: false,
          containerVariant: 'wide',
          title: 'Materi Uji Portal',
          subtitle: '3/5 Tuntas',
          progressPercent: 145,
          headerActions: React.createElement(
            'button',
            { type: 'button', 'data-action': 'batch' },
            'Tuntaskan (2)'
          ),
          headerCloseLabel: 'Tutup',
          pillLabel: 'Tutup Materi',
          hasBottomNav: false,
          accent: 'indigo',
          onClose: () => {
            closeCalls += 1;
          },
        })
      );
    });

    const portalNodes = collectElements(
      dom.doc.body,
      (el) => el.getAttribute('data-sticky-accordion-portal') === 'true'
    );
    assert.equal(portalNodes.length, 2, 'renders header and bottom pill portals');

    const [headerPortal, pillPortal] = portalNodes;
    assert.ok(headerPortal.className.includes('z-[55]'));
    assert.ok(collectText(headerPortal).includes('Materi Uji Portal'));
    assert.ok(collectText(headerPortal).includes('3/5 Tuntas'));
    assert.ok(collectText(headerPortal).includes('Tuntaskan (2)'));

    const headerInner = headerPortal.children[0] as FakeElement;
    assert.ok(
      headerInner.className.includes('max-w-7xl mx-auto px-3 sm:px-6 lg:px-8')
    );

    // Progress bar clamped to 100%
    const progressBarFill = collectElements(
      headerPortal,
      (el) => el.style.width === '100%'
    );
    assert.equal(progressBarFill.length, 1);

    // Bottom pill uses z-[59], public route bottom offset, and TOUCH_TARGET.minButton
    assert.ok(pillPortal.className.includes('z-[59]'));
    assert.ok(
      pillPortal.className.includes(
        'bottom-[calc(1rem+env(safe-area-inset-bottom)+var(--pwa-banner-clearance,0px))]'
      )
    );
    assert.ok(collectText(pillPortal).includes('Tutup Materi'));

    const buttons = collectElements(
      dom.doc.body,
      (el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label') === 'Tutup Materi'
    );
    assert.equal(buttons.length, 2);
    for (const btn of buttons) {
      assert.ok(
        btn.className.includes(TOUCH_TARGET.minButton),
        `button missing TOUCH_TARGET.minButton: ${btn.className}`
      );
    }

    // Input focused hides bottom pill while keeping sticky header visible
    await act(async () => {
      root!.render(
        React.createElement(StickyAccordionPortal, {
          isExpanded: true,
          isStickyHeaderVisible: true,
          isInputFocused: true,
          title: 'Materi Uji Portal',
          pillLabel: 'Tutup Materi',
          onClose: () => {
            closeCalls += 1;
          },
        })
      );
    });
    const afterFocusPortals = collectElements(
      dom.doc.body,
      (el) => el.getAttribute('data-sticky-accordion-portal') === 'true'
    );
    assert.equal(afterFocusPortals.length, 1);
    assert.ok(afterFocusPortals[0].className.includes('z-[55]'));
    assert.equal(closeCalls, 0);

    // Collapsed removes both portals
    await act(async () => {
      root!.render(
        React.createElement(StickyAccordionPortal, {
          isExpanded: false,
          isStickyHeaderVisible: true,
          isInputFocused: false,
          title: 'Materi Uji Portal',
          onClose: () => {},
        })
      );
    });
    assert.equal(
      collectElements(
        dom.doc.body,
        (el) => el.getAttribute('data-sticky-accordion-portal') === 'true'
      ).length,
      0
    );
  } finally {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
    }
    dom.cleanup();
  }
});

// ---------------------------------------------------------------------------
// 5. CSS Global Rules, /presensi Reference Refactor, & R4 Exclusions
// ---------------------------------------------------------------------------

test('globals.css: generalizes sticky header hiding without layout shift and isolates portals under modals', () => {
  const css = readRepoFile('src/app/globals.css');

  // Modal isolation rules
  assert.match(css, /body\.modal-open\s+\[data-sticky-accordion-portal="true"\]/);
  assert.match(
    css,
    /body\[data-modal-open="true"\]\s+\[data-sticky-accordion-portal="true"\]/
  );

  // Unified + backwards-compatible sticky header selectors
  assert.match(
    css,
    /body\.accordion-sticky-header\s+header\[data-app-header="true"\]/
  );
  assert.match(
    css,
    /body\.accordion-sticky-header\s+\[data-floating-role-switcher="true"\]/
  );
  assert.match(
    css,
    /body\.jurnal-sticky-material\s+header\[data-app-header="true"\]/
  );
  assert.match(
    css,
    /body\.jurnal-sticky-material\s+\[data-floating-role-switcher="true"\]/
  );
  assert.match(css, /opacity:\s*0\s*!important/);
  assert.match(css, /transform:\s*translateY\(-100%\)\s*!important/);
});

test('R1 /presensi refactor: MaterialChecklistSection & ClassroomCockpit adopt shared modules and preserve UX', () => {
  const checklist = readRepoFile(
    'src/components/presensi/evaluation/MaterialChecklistSection.tsx'
  );
  const cockpit = readRepoFile(
    'src/components/presensi/ClassroomCockpit.tsx'
  );

  assert.match(checklist, /useStickyAccordion/);
  assert.match(checklist, /StickyAccordionPortal/);
  assert.match(checklist, /legacyBodyClass:\s*['"]jurnal-sticky-material['"]/);
  assert.match(checklist, /pillLabel="Tutup Bab"/);
  assert.match(checklist, /headerCloseLabel="Tutup"/);
  assert.match(checklist, /footerDockHeightPx=\{footerDockHeightPx\}/);
  assert.match(checklist, /Tuntaskan \(/);
  assert.match(checklist, /!mt-0 h-0 w-full pointer-events-none/);
  assert.doesNotMatch(checklist, /createPortal\(/);

  assert.match(cockpit, /acquireBodyClass\(['"]jurnal-mode['"]\)/);
  assert.match(cockpit, /releaseBodyClass\(['"]jurnal-mode['"]\)/);
  assert.doesNotMatch(
    cockpit,
    /document\.body\.classList\.(add|remove)\(['"]jurnal-sticky-material['"]\)/
  );
});

test('R4 exclusions: excluded components remain untouched by sticky accordion integration and git diff', () => {
  const excludedFiles = [
    'src/components/organisasi/OrganizationTreeView.tsx',
    'src/components/tugas/QuizSubmissionReview.tsx',
    'src/components/tugas/LazyAudioSection.tsx',
    'src/components/tugas/LazyPhotoSection.tsx',
    'src/app/keluarga/sesi/[token]/FamilyActionHubClientView.tsx',
    'src/components/analisis/CurriculumMasteryBreakdown.tsx',
  ];

  for (const relPath of excludedFiles) {
    const content = readRepoFile(relPath);
    assert.doesNotMatch(
      content,
      /useStickyAccordion|StickyAccordionPortal|accordion-sticky-header|data-sticky-accordion-portal/,
      `Excluded file ${relPath} must not adopt sticky accordion`
    );
  }

  const changedFiles = execFileSync(
    'git',
    ['diff', '--name-only'],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  )
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const relPath of excludedFiles) {
    assert.equal(
      changedFiles.includes(relPath),
      false,
      `R4 excluded file ${relPath} must have zero git diff`
    );
  }
});

// ---------------------------------------------------------------------------
// 6. R2 Acceptance Contracts (Kurikulum, Detail Jadwal, Laporan, Modal Analisis)
// ---------------------------------------------------------------------------

test('R2 Kurikulum: lifted single-open state, URL auto-open, modal lock isolation, and Tutup Materi pill', () => {
  const list = readRepoFile('src/components/kurikulum/KurikulumInfiniteList.tsx');
  const card = readRepoFile('src/components/kurikulum/MaterialCard.tsx');

  // Lifted single-open + StickyAccordionPortal
  assert.match(list, /useStickyAccordion\(/);
  assert.match(list, /<StickyAccordionPortal/);
  assert.match(list, /containerVariant="standard"/);
  assert.match(list, /pillLabel="Tutup Materi"/);
  assert.match(list, /headerCloseLabel="Tutup"/);
  assert.match(list, /onClose=\{accordion\.closeAndScroll\}/);

  // Preserves ?materialId= and #hash auto-open once
  assert.match(list, /params\.get\(['"]materialId['"]\)/);
  assert.match(list, /handledTargetRef/);
  assert.match(list, /#material-/);

  // Modal isolation via useBodyModalLock (no raw body overflow lock)
  assert.match(list, /useBodyModalLock\(/);
  assert.match(list, /isChildModalOpen/);
  assert.doesNotMatch(list, /document\.body\.style\.overflow\s*=\s*['"]hidden['"]/);
  assert.match(card, /useBodyModalLock\(isCustomizeModalOpen\)/);

  // MaterialCard receives controlled props + sentinel classes
  assert.match(card, /isExpandedProp\s*!==\s*undefined/);
  assert.match(card, /headerSentinelRef/);
  assert.match(card, /footerSentinelRef/);
  assert.match(card, /!mt-0 h-0 w-full pointer-events-none/);
});

test('R2 Detail Jadwal: single-open auto-collapse, Buka/Tutup Semua removed, medium sticky portal', () => {
  const schedule = readRepoFile(
    'src/components/jadwal/detail/ScheduleMaterialsSection.tsx'
  );

  assert.match(schedule, /useStickyAccordion\(/);
  assert.match(schedule, /<StickyAccordionPortal/);
  assert.match(schedule, /containerVariant="medium"/);
  assert.match(schedule, /pillLabel="Tutup Materi"/);
  assert.match(schedule, /headerCloseLabel="Tutup"/);
  assert.match(schedule, /onClose=\{accordion\.closeAndScroll\}/);
  assert.match(schedule, /!mt-0 h-0 w-full pointer-events-none/);

  // Bulk expand/collapse controls completely removed without replacement
  assert.doesNotMatch(schedule, /Buka Semua/);
  assert.doesNotMatch(schedule, /Tutup Semua/);
  assert.doesNotMatch(schedule, /areAllMaterialsExpanded/);
  assert.doesNotMatch(schedule, /toggleAllMaterials/);
});

test('R2 Laporan: single-open, activeTab reset, tooltip close on item switch, wide sticky portal', () => {
  const mastery = readRepoFile('src/components/laporan/CurriculumMasteryCard.tsx');

  assert.match(mastery, /useStickyAccordion\(/);
  assert.match(mastery, /cat_\$\{cat\.name\}::\$\{mat\.id\}/);
  assert.match(mastery, /backlog_\$\{item\.materialId\}_\$\{item\.year\}_\$\{item\.month\}/);

  // Tab switch resets expanded item and schedule tooltip
  assert.match(
    mastery,
    /handleTabChange[\s\S]*?accordion\.setExpandedId\(null\);[\s\S]*?setActiveScheduleTooltipId\(null\);/
  );
  // Item toggle and portal close also dismiss activeScheduleTooltipId
  assert.match(
    mastery,
    /toggleMaterialExpand[\s\S]*?setActiveScheduleTooltipId\(null\);[\s\S]*?accordion\.toggle\(itemKey\);/
  );
  assert.match(mastery, /<StickyAccordionPortal/);
  assert.match(mastery, /containerVariant="wide"/);
  assert.match(mastery, /pillLabel="Tutup Rincian"/);
  assert.match(mastery, /!mt-0 h-0 w-full pointer-events-none/);
});

test('R2 BulkShareEvaluationModal: single-open expandedPreviewKey inside modal only, zero sticky portal', () => {
  const modal = readRepoFile(
    'src/components/analisis/BulkShareEvaluationModal.tsx'
  );

  assert.match(modal, /useState<string \| null>\(null\)/);
  assert.match(modal, /expandedPreviewKey/);
  assert.match(modal, /useBodyModalLock\(isOpen\)/);
  assert.match(modal, /container\.scrollTop \+= delta/);
  assert.doesNotMatch(modal, /StickyAccordionPortal/);
  assert.doesNotMatch(modal, /useStickyAccordion/);
  assert.doesNotMatch(modal, /accordion-sticky-header/);
});

// ---------------------------------------------------------------------------
// 7. R3 Acceptance Contracts (Pengajar Publik & Rolling Views)
// ---------------------------------------------------------------------------

test('R3 TeacherLessonPlanClientView: public token route sticky header + Tutup Materi pill without BottomNav', () => {
  const teacher = readRepoFile(
    'src/app/pengajar/sesi/[token]/TeacherLessonPlanClientView.tsx'
  );

  assert.match(teacher, /useStickyAccordion\(/);
  assert.match(teacher, /initialTabs\[0\]\?\.materials\[0\]\?\.id \|\| null/);
  assert.match(teacher, /data-app-header="true"/);
  assert.match(teacher, /<StickyAccordionPortal/);
  assert.match(teacher, /containerVariant="standard"/);
  assert.match(teacher, /hasBottomNav=\{false\}/);
  assert.match(teacher, /accent="indigo"/);
  assert.match(teacher, /pillLabel="Tutup Materi"/);
  assert.match(teacher, /headerCloseLabel="Tutup"/);
  assert.match(teacher, /onClose=\{accordion\.closeAndScroll\}/);
  assert.match(teacher, /!mt-0 h-0 w-full pointer-events-none/);
});

test('R3 Rolling Views: all 4 views enable sticky header & bottom close pill with medium container and BottomNav', () => {
  const teacherRolling = readRepoFile(
    'src/components/jadwal/rolling-pengajar/TeacherRollingListView.tsx'
  );
  const materialRolling = readRepoFile(
    'src/components/jadwal/rolling-materi/MaterialRollingListView.tsx'
  );
  const pengajianRolling = readRepoFile(
    'src/components/jadwal/rolling-pengajian/RollingPengajianListView.tsx'
  );
  const unifiedHub = readRepoFile(
    'src/components/jadwal/rolling-pengajian/UnifiedRollingHub.tsx'
  );

  for (const [name, src, accent, pillLabel] of [
    ['TeacherRollingListView', teacherRolling, 'sky', 'Tutup Urutan'],
    ['MaterialRollingListView', materialRolling, 'teal', 'Tutup Urutan'],
    ['RollingPengajianListView', pengajianRolling, 'indigo', 'Tutup Simulasi'],
    ['UnifiedRollingHub', unifiedHub, 'indigo', 'Tutup Simulasi'],
  ] as const) {
    assert.match(src, /useStickyAccordion\(/, `${name} must use useStickyAccordion`);
    assert.match(src, /<StickyAccordionPortal/, `${name} must render StickyAccordionPortal`);
    assert.match(src, /containerVariant="medium"/, `${name} must align with medium PageContainer`);
    assert.match(src, /hasBottomNav=\{true\}/, `${name} must reserve BottomNav clearance`);
    assert.match(src, new RegExp(`accent="${accent}"`), `${name} accent mismatch`);
    assert.match(src, new RegExp(`pillLabel="${pillLabel}"`), `${name} pillLabel mismatch`);
    assert.match(src, /onClose=\{accordion\.closeAndScroll\}/, `${name} must wire closeAndScroll`);
    assert.match(src, /!mt-0 h-0 w-full pointer-events-none/, `${name} sentinel class mismatch`);
  }

  assert.match(pengajianRolling, /useBodyModalLock\(isModalOpen\)/);
  assert.match(unifiedHub, /activeTab === 'programs' && Boolean\(expandedProgram\)/);
});
