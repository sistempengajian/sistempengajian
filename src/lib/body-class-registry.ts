'use client';

/**
 * Reference-counted registry for toggling CSS classes on `document.body`.
 * Prevents premature class removal when multiple sticky accordion instances
 * or route transitions overlap.
 */
const counts = new Map<string, number>();

export function acquireBodyClass(className: string): void {
  if (!className || typeof document === 'undefined' || !document.body) {
    return;
  }
  const current = counts.get(className) ?? 0;
  counts.set(className, current + 1);
  if (current === 0) {
    document.body.classList.add(className);
  }
}

export function releaseBodyClass(className: string): void {
  if (!className || typeof document === 'undefined' || !document.body) {
    return;
  }
  const current = counts.get(className) ?? 0;
  if (current <= 0) {
    return;
  }
  const next = current - 1;
  if (next === 0) {
    counts.delete(className);
    document.body.classList.remove(className);
  } else {
    counts.set(className, next);
  }
}

export function getBodyClassRefCount(className: string): number {
  return counts.get(className) ?? 0;
}

export function resetBodyClassRegistryForTest(): void {
  if (typeof document !== 'undefined' && document.body?.classList) {
    for (const className of counts.keys()) {
      document.body.classList.remove(className);
    }
  }
  counts.clear();
}
