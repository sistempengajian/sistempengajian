'use client';

import React, { useEffect, useRef } from 'react';

interface SheetDialogProps {
  isOpen: boolean;
  preventClose?: boolean;
  onClose: () => void;
  ariaLabelledBy: string;
  children: React.ReactNode;
}

/**
 * Pembungkus `<dialog>` native responsif (bottom sheet di mobile, modal di desktop)
 * dengan light-dismiss `closedby="any"`, penguncian aman saat proses simpan (`preventClose`),
 * serta sinkronisasi state agar React dan DOM `<dialog>` tidak pernah desinkronisasi.
 */
export function SheetDialog({
  isOpen,
  preventClose = false,
  onClose,
  ariaLabelledBy,
  children,
}: SheetDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  const preventCloseRef = useRef(preventClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    preventCloseRef.current = preventClose;
  }, [preventClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      document.body.classList.add('modal-open');
    } else {
      if (dialog.open) {
        dialog.close();
      }
      document.body.classList.remove('modal-open');
    }

    return () => {
      document.body.classList.remove('modal-open');
    };
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCancel = (e: Event) => {
      if (preventCloseRef.current) {
        e.preventDefault();
      }
    };

    const handleClose = () => {
      dialog.returnValue = '';
      document.body.classList.remove('modal-open');
      onCloseRef.current();
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);

    // Fallback light-dismiss untuk browser tanpa dukungan `closedby` (mis. Safari)
    let cleanupOutsideClick: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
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
        pressedOutside = !preventCloseRef.current && isOutside(e);
      };
      const handlePointerUp = (e: PointerEvent) => {
        if (
          !preventCloseRef.current &&
          pressedOutside &&
          isOutside(e) &&
          dialog.open
        ) {
          dialog.close();
        }
        pressedOutside = false;
      };

      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
      cleanupOutsideClick = () => {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
      cleanupOutsideClick?.();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: preventClose ? 'none' : 'any' } as Record<string, string>)}
      aria-labelledby={ariaLabelledBy}
      className="sheet-dialog outline-none"
    >
      {isOpen && (
        <div className="bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200/90 shadow-2xl overflow-hidden flex flex-col max-h-[85dvh] text-slate-900">
          {children}
        </div>
      )}
    </dialog>
  );
}
