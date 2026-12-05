'use client';

import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { acquireBodyClass, releaseBodyClass } from '@/lib/body-class-registry';

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) {
    return cachedDisplayTransitionSupport;
  }
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
    canTransitionDisplay()
  );
}

async function closeTopLayerDialog(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open || dialog.hasAttribute('data-closing')) return;

  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((resolve) => setTimeout(resolve, 350)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }

  if (dialog.open) {
    dialog.close();
  }
}

interface KelolaBottomSheetDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerIcon?: React.ReactNode;
  headerExtra?: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  closedby?: 'any' | 'closerequest' | 'none';
  closeAriaLabel?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

/**
 * Wrapper dialog bottom-sheet native `<dialog>` (top-layer, slide-up, stack-safe `modal-open`
 * reference counting, light-dismiss + Escape support) untuk modal picker dan form di `/kurikulum/kelola`.
 */
export function KelolaBottomSheetDialog({
  isOpen,
  onClose,
  title,
  subtitle,
  headerIcon,
  headerExtra,
  footer,
  maxWidthClass = 'sm:!max-w-lg',
  closedby = 'any',
  closeAriaLabel = 'Tutup panel',
  bodyClassName = 'px-4 sm:px-5 py-3.5 space-y-3',
  children,
}: KelolaBottomSheetDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!isOpen) {
      if (dialog.open) {
        void closeTopLayerDialog(dialog);
      }
      return;
    }

    dialog.removeAttribute('data-closing');
    if (!dialog.open) {
      dialog.showModal();
    }
    acquireBodyClass('modal-open');

    return () => {
      releaseBodyClass('modal-open');
    };
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCancel = (e: Event) => {
      if (!supportsTopLayerExit()) {
        e.preventDefault();
        void closeTopLayerDialog(dialog);
      }
    };

    const handleClose = () => {
      dialog.removeAttribute('data-closing');
      dialog.returnValue = '';
      onCloseRef.current();
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);

    let cleanupOutside: (() => void) | undefined;
    if (closedby === 'any' && !('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };

      let pressedOutside = false;
      const handlePointerDown = (e: PointerEvent) => {
        if (e.pointerType === 'mouse' && e.button !== 0) {
          pressedOutside = false;
          return;
        }
        pressedOutside = isOutside(e);
      };
      const handlePointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          void closeTopLayerDialog(dialog);
        }
        pressedOutside = false;
      };
      const handlePointerCancel = () => {
        pressedOutside = false;
      };

      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
      dialog.addEventListener('pointercancel', handlePointerCancel);
      cleanupOutside = () => {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
        dialog.removeEventListener('pointercancel', handlePointerCancel);
      };
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
      cleanupOutside?.();
    };
  }, [closedby]);

  const requestClose = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      void closeTopLayerDialog(dialog);
    } else {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby } as Record<string, string>)}
      aria-labelledby={titleId}
      className={`sheet-dialog sheet-dialog-slide outline-none ${maxWidthClass}`}
    >
      <div className="bg-white rounded-t-3xl sm:rounded-3xl border-t border-x sm:border border-slate-200/90 shadow-2xl overflow-hidden flex flex-col max-h-[86dvh] text-slate-900">
        {/* Handle bar & Sticky Header */}
        <div className="shrink-0 bg-white border-b border-slate-100">
          <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
            <div className="w-10 h-1 rounded-full bg-slate-300" />
          </div>

          <div className="px-4 sm:px-5 pt-2 pb-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {headerIcon}
              <div className="min-w-0">
                <h1
                  id={titleId}
                  className="text-sm sm:text-base font-bold text-slate-900 leading-tight truncate"
                >
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={requestClose}
              aria-label={closeAriaLabel}
              className="min-w-[40px] min-h-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {headerExtra && (
            <div className="px-4 sm:px-5 pb-3 pt-0.5">{headerExtra}</div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${bodyClassName}`}>
          {children}
        </div>

        {/* Optional Sticky Footer */}
        {footer && (
          <div className="shrink-0 px-4 sm:px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] bg-white border-t border-slate-100">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
