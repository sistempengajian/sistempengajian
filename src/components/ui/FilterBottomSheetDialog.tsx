'use client';

import React, { useEffect, useId, useRef } from 'react';
import {
  Check,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { acquireBodyClass, releaseBodyClass } from '@/lib/body-class-registry';
import {
  ORG_SCOPE_LABELS,
  type OrgScopeOption,
  type OrgScopeType,
  type ScopedOrgOption,
  type TerritoryFilterAccent,
  resolveEffectiveRegionSelection,
} from '@/lib/territoryFilterHelpers';

let cachedSupportsDisplayTransition: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedSupportsDisplayTransition !== undefined) {
    return cachedSupportsDisplayTransition;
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
  cachedSupportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedSupportsDisplayTransition;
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

interface FilterBottomSheetDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  resetDisabled: boolean;
  onReset: () => void;
  applyLabel: string;
  onApply: () => void;
  accent: TerritoryFilterAccent;
  children: React.ReactNode;
}

/**
 * Kontainer modal bottom-sheet berbasis `<dialog>` native yang terkunci rapat ke tepi bawah
 * pada viewport mobile, mendukung light-dismiss (`closedby="any"` + fallback pointer),
 * animasi slide-up top-layer, serta mengisolasi BottomNav tanpa mengunci overflow body.
 */
export function FilterBottomSheetDialog({
  isOpen,
  onClose,
  title,
  subtitle,
  resetDisabled,
  onReset,
  applyLabel,
  onApply,
  accent,
  children,
}: FilterBottomSheetDialogProps) {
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

    // Fallback light-dismiss di luar kotak konten untuk browser tanpa dukungan closedby (mis. Safari)
    let cleanupOutside: (() => void) | undefined;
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
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      void closeTopLayerDialog(dialog);
    } else {
      onClose();
    }
  };

  const handleApplyAndClose = () => {
    onApply();
    handleClose();
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      className="sheet-dialog sheet-dialog-slide outline-none"
    >
      <div className="bg-white rounded-t-3xl sm:rounded-3xl border-t border-x sm:border border-slate-200/90 shadow-2xl overflow-hidden flex flex-col max-h-[85dvh] text-slate-900">
        {/* Handle bar & Sticky Header */}
        <div className="shrink-0 bg-white border-b border-slate-100">
          <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
            <div className="w-10 h-1 rounded-full bg-slate-300" />
          </div>

          <div className="px-4 sm:px-5 pt-2 pb-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${accent.softPill}`}
              >
                <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1
                  id={titleId}
                  className="text-sm sm:text-base font-bold text-slate-900 leading-tight"
                >
                  {title}
                </h1>
                <p className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Tutup filter"
              className="min-w-[40px] min-h-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-5">
          {children}
        </div>

        {/* Sticky Footer Bar */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] bg-white border-t border-slate-100 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onReset}
            disabled={resetDisabled}
            className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={handleApplyAndClose}
            className={`flex-1 min-w-0 min-h-[46px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 ${accent.ctaBtn}`}
          >
            <span>{applyLabel}</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}

interface FilterPillOptionItem<T extends string> {
  value: T;
  label: string;
}

interface FilterPillSectionProps<T extends string> {
  title: string;
  options: readonly FilterPillOptionItem<T>[];
  selectedValue: T;
  onSelect: (value: T) => void;
  showResetBadge?: boolean;
  onClearSection?: () => void;
  clearLabel?: string;
  accent: TerritoryFilterAccent;
}

/**
 * Seksi pill pilihan seragam (minimal target sentuh 42px) di dalam body FilterBottomSheetDialog.
 */
export function FilterPillSection<T extends string>({
  title,
  options,
  selectedValue,
  onSelect,
  showResetBadge = false,
  onClearSection,
  clearLabel = 'Hapus',
  accent,
}: FilterPillSectionProps<T>) {
  const headingId = useId();

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 id={headingId} className="text-xs sm:text-sm font-bold text-slate-900">
            {title}
          </h2>
          {showResetBadge && (
            <span
              aria-hidden="true"
              className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none ${accent.countBadge}`}
            >
              1
            </span>
          )}
        </div>

        {showResetBadge && onClearSection && (
          <button
            type="button"
            onClick={onClearSection}
            className="min-h-[38px] text-xs font-semibold text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            {clearLabel}
          </button>
        )}
      </div>

      <div role="group" aria-labelledby={headingId} className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const isSelected = selectedValue === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(opt.value)}
              className={`min-h-[42px] max-w-full min-w-0 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer active:scale-95 inline-flex items-center gap-2 ${
                isSelected
                  ? accent.selectedChip
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/80'
              }`}
            >
              <span className="truncate">{opt.label}</span>
              {isSelected && (
                <span
                  aria-hidden="true"
                  className={`w-4 h-4 rounded-md inline-flex items-center justify-center shrink-0 ${accent.checkBadge}`}
                >
                  <Check className="w-3 h-3 stroke-[2.6]" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

interface RegionTwoStepFilterSectionProps {
  organizations: readonly ScopedOrgOption[];
  scopeType: OrgScopeType;
  orgId: string;
  onSelectScope: (nextScope: OrgScopeType) => void;
  onSelectOrg: (nextOrgId: string) => void;
  accent: TerritoryFilterAccent;
}

/**
 * Seksi filter wilayah 2 langkah di dalam bottom sheet:
 * Step 1 memilih pill Lingkup Wilayah (Semua, Daerah, Desa, Kelompok),
 * Step 2 memilih pill Unit berdasarkan lingkup yang dipilih.
 */
export function RegionTwoStepFilterSection({
  organizations,
  scopeType,
  orgId,
  onSelectScope,
  onSelectOrg,
  accent,
}: RegionTwoStepFilterSectionProps) {
  if (organizations.length <= 1) return null;

  const {
    availableScopes,
    hasMultiScope,
    effectiveScopeType: effectiveScope,
    scopedUnits,
    effectiveOrgId,
  } = resolveEffectiveRegionSelection(organizations, scopeType, orgId);
  const hasRegionDraft = effectiveScope !== 'ALL' || effectiveOrgId !== 'ALL';

  const scopeOptions: FilterPillOptionItem<OrgScopeType>[] = availableScopes.map((s) => ({
    value: s.type,
    label: `${s.label} (${s.count})`,
  }));

  const unitOptions: FilterPillOptionItem<string>[] = [
    {
      value: 'ALL',
      label: hasMultiScope
        ? `Semua ${ORG_SCOPE_LABELS[effectiveScope]} (${scopedUnits.length})`
        : `Semua Wilayah (${scopedUnits.length})`,
    },
    ...scopedUnits.map((org) => ({
      value: org.id,
      label: org.name,
    })),
  ];

  return (
    <>
      <div className="border-t border-slate-100" />
      <div className="space-y-4">
        {hasMultiScope && (
          <FilterPillSection
            title="Lingkup Wilayah"
            options={scopeOptions}
            selectedValue={effectiveScope}
            onSelect={(next) => onSelectScope(next)}
            showResetBadge={hasRegionDraft}
            onClearSection={() => {
              onSelectScope('ALL');
              onSelectOrg('ALL');
            }}
            accent={accent}
          />
        )}

        {!hasMultiScope || effectiveScope !== 'ALL' ? (
          <FilterPillSection
            title={
              hasMultiScope ? `Unit ${ORG_SCOPE_LABELS[effectiveScope]}` : 'Unit Wilayah'
            }
            options={unitOptions}
            selectedValue={effectiveOrgId}
            onSelect={(next) => onSelectOrg(next)}
            showResetBadge={!hasMultiScope && effectiveOrgId !== 'ALL'}
            onClearSection={!hasMultiScope ? () => onSelectOrg('ALL') : undefined}
            accent={accent}
          />
        ) : (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/75 px-3.5 py-2.5 text-xs text-slate-500">
            Pilih lingkup <strong className="font-semibold text-slate-700">Daerah</strong>,{' '}
            <strong className="font-semibold text-slate-700">Desa</strong>, atau{' '}
            <strong className="font-semibold text-slate-700">Kelompok</strong> di atas untuk
            memilih unit spesifik.
          </p>
        )}
      </div>
    </>
  );
}

interface SearchToolbarFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  clearAriaLabel: string;
  ringFocusClass: string;
  className?: string;
}

/**
 * Input pencarian toolbar seragam dengan tombol hapus `40x40px`.
 */
export function SearchToolbarField({
  value,
  onChange,
  placeholder,
  clearAriaLabel,
  ringFocusClass,
  className = 'flex-1 min-w-[200px]',
}: SearchToolbarFieldProps) {
  return (
    <div className={`relative ${className}`}>
      <Search
        className="w-4 h-4 text-slate-400 absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
        aria-hidden="true"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`w-full min-h-[40px] pl-9 sm:pl-10 pr-10 rounded-xl bg-slate-50 border border-slate-200/80 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 ${ringFocusClass}`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={clearAriaLabel}
          className="min-w-[40px] min-h-[40px] flex items-center justify-center absolute right-0 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 rounded-xl cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

interface MobileFilterTriggerButtonProps {
  isOpen: boolean;
  activeCount: number;
  ariaLabel: string;
  title?: string;
  onOpen: () => void;
  accent: TerritoryFilterAccent;
}

/**
 * Tombol tunggal gabungan ikon `SlidersHorizontal` (40x40px+) untuk membuka modal filter mobile.
 */
export function MobileFilterTriggerButton({
  isOpen,
  activeCount,
  ariaLabel,
  title = 'Filter',
  onOpen,
  accent,
}: MobileFilterTriggerButtonProps) {
  return (
    <button
      type="button"
      onClick={(e) => {
        if (
          document.activeElement instanceof HTMLElement &&
          (document.activeElement.tagName === 'INPUT' ||
            document.activeElement.tagName === 'TEXTAREA')
        ) {
          document.activeElement.blur();
        }
        e.currentTarget.focus();
        onOpen();
      }}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={
        activeCount > 0 ? `${ariaLabel} (${activeCount} filter aktif)` : ariaLabel
      }
      title={title}
      className={`min-h-[40px] min-w-[40px] sm:hidden inline-flex items-center justify-center gap-1.5 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer shrink-0 active:scale-95 ${
        activeCount > 0
          ? accent.softPill
          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/80'
      }`}
    >
      <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
      {activeCount > 0 && (
        <span
          className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none tabular-nums ${accent.countBadge}`}
        >
          {activeCount}
        </span>
      )}
    </button>
  );
}

interface DesktopScopePillsProps {
  availableScopes: readonly OrgScopeOption[];
  hasMultiScope: boolean;
  effectiveScopeType: OrgScopeType;
  onSelectScope: (nextScope: OrgScopeType) => void;
  ariaLabel: string;
  accent: TerritoryFilterAccent;
}

/**
 * Bar pill Step 1 (Lingkup Wilayah: Semua, Daerah, Desa, Kelompok) untuk desktop/tablet.
 */
export function DesktopScopePills({
  availableScopes,
  hasMultiScope,
  effectiveScopeType,
  onSelectScope,
  ariaLabel,
  accent,
}: DesktopScopePillsProps) {
  if (!hasMultiScope) return null;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="hidden sm:inline-flex flex-wrap items-center gap-1 p-0.5 rounded-2xl bg-slate-100/90 border border-slate-200/70 shrink-0"
    >
      {availableScopes.map((scope) => {
        const isAct = effectiveScopeType === scope.type;
        return (
          <button
            key={scope.type}
            type="button"
            aria-pressed={isAct}
            onClick={() => onSelectScope(scope.type)}
            className={`min-h-[38px] px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              isAct
                ? accent.activeTab
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
            }`}
          >
            {scope.label} ({scope.count})
          </button>
        );
      })}
    </div>
  );
}

interface DesktopUnitPillsRowProps {
  organizationsCount: number;
  hasMultiScope: boolean;
  effectiveScopeType: OrgScopeType;
  scopedUnits: readonly ScopedOrgOption[];
  effectiveOrgId: string;
  onSelectOrg: (nextOrgId: string) => void;
  accent: TerritoryFilterAccent;
}

/**
 * Baris pill Step 2 (Unit berdasarkan Lingkup terpilih) untuk desktop/tablet.
 */
export function DesktopUnitPillsRow({
  organizationsCount,
  hasMultiScope,
  effectiveScopeType,
  scopedUnits,
  effectiveOrgId,
  onSelectOrg,
  accent,
}: DesktopUnitPillsRowProps) {
  if (organizationsCount <= 1 || (hasMultiScope && effectiveScopeType === 'ALL')) {
    return null;
  }

  return (
    <div className="hidden sm:flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
      <span className="text-xs font-semibold text-slate-500 mr-0.5 shrink-0">
        {hasMultiScope ? `Unit ${ORG_SCOPE_LABELS[effectiveScopeType]}:` : 'Unit:'}
      </span>
      <button
        type="button"
        aria-pressed={effectiveOrgId === 'ALL'}
        onClick={() => onSelectOrg('ALL')}
        className={`min-h-[38px] px-3 py-1 rounded-xl border text-xs font-semibold transition-all cursor-pointer active:scale-95 ${
          effectiveOrgId === 'ALL'
            ? accent.selectedChip
            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/80'
        }`}
      >
        {hasMultiScope
          ? `Semua ${ORG_SCOPE_LABELS[effectiveScopeType]} (${scopedUnits.length})`
          : `Semua Wilayah (${scopedUnits.length})`}
      </button>
      {scopedUnits.map((org) => {
        const isAct = effectiveOrgId === org.id;
        return (
          <button
            key={org.id}
            type="button"
            aria-pressed={isAct}
            onClick={() => onSelectOrg(org.id)}
            className={`min-h-[38px] max-w-full min-w-0 px-3 py-1 rounded-xl border text-xs font-semibold transition-all cursor-pointer active:scale-95 ${
              isAct
                ? accent.selectedChip
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/80'
            }`}
          >
            <span className="truncate block">{org.name}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface MobileActiveFilterChipItem {
  key: string;
  label: string;
  ariaLabel: string;
  onRemove: () => void;
}

interface MobileActiveFilterChipsProps {
  chips: readonly MobileActiveFilterChipItem[];
  accent: TerritoryFilterAccent;
}

/**
 * Daftar chip filter aktif mobile (`>= 38px`) dengan tombol hapus cepat per kriteria.
 */
export function MobileActiveFilterChips({
  chips,
  accent,
}: MobileActiveFilterChipsProps) {
  if (chips.length === 0) return null;

  return (
    <div className="sm:hidden flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={chip.onRemove}
          aria-label={chip.ariaLabel}
          className={`min-h-[38px] max-w-full min-w-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-semibold cursor-pointer active:scale-95 ${accent.softPill}`}
        >
          <span className="truncate">{chip.label}</span>
          <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
