'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  UserCheck,
  XCircle,
  Send,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import CustomSelect from '@/components/ui/CustomSelect';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import type { AvailableTeacher } from '../InteractiveCalendar';
import { getBaseDisplayName } from '@/lib/student-name';
import {
  DETAIL_SHORT_DATE_FORMATTER,
  DETAIL_TIME_FORMATTER,
} from './scheduleDetailTypes';

interface BadalDelegationModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableTeachers: AvailableTeacher[];
  assignedTeacherIds: string[];
  selectedSubstituteId: string;
  onSelectSubstitute: (teacherId: string) => void;
  onConfirm: () => void;
  isPending: boolean;
}

export function BadalDelegationModal({
  isOpen,
  onClose,
  availableTeachers,
  assignedTeacherIds,
  selectedSubstituteId,
  onSelectSubstitute,
  onConfirm,
  isPending,
}: BadalDelegationModalProps) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isOpen && mounted);
  useFocusTrap(isOpen && mounted, panelRef, isPending ? undefined : onClose);

  const options = useMemo(
    () =>
      availableTeachers
        .filter((t) => !assignedTeacherIds.includes(t.id))
        .map((t) => ({
          value: t.id,
          label: getBaseDisplayName(t),
        })),
    [availableTeachers, assignedTeacherIds]
  );

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Delegasikan Ustadz Badal"
      className="fixed inset-0 z-[75] bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200/90 p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 max-w-md w-full space-y-4 shadow-modal animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
      >
        <div className="sm:hidden flex justify-center -mt-2 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-200/80 flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4" />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              Delegasikan Ustadz Badal
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            aria-label="Tutup modal delegasi badal"
            className="min-w-[38px] min-h-[38px] -mr-1.5 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <CustomSelect
            label="Pilih Ustadz Pengganti"
            value={selectedSubstituteId}
            onChange={(val) =>
              onSelectSubstitute((Array.isArray(val) ? val[0] : val) || '')
            }
            options={options}
            placeholder="-- Pilih Ustadz Pengganti --"
            searchable={options.length > 5}
            searchPlaceholder="Cari nama ustadz..."
            clearable={true}
            disabled={isPending}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!selectedSubstituteId || isPending}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
              !selectedSubstituteId || isPending
                ? 'bg-slate-200 text-slate-500 border-slate-300/80 cursor-not-allowed'
                : 'bg-amber-600 hover:bg-amber-700 text-white border-transparent shadow-sm cursor-pointer active:scale-95'
            }`}
          >
            {isPending ? 'Menyimpan...' : 'Simpan Badal'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface RejectProposalModalProps {
  isOpen: boolean;
  onClose: () => void;
  rejectionReason: string;
  onChangeReason: (reason: string) => void;
  onConfirm: () => void;
  isPending: boolean;
}

export function RejectProposalModal({
  isOpen,
  onClose,
  rejectionReason,
  onChangeReason,
  onConfirm,
  isPending,
}: RejectProposalModalProps) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isOpen && mounted);
  useFocusTrap(isOpen && mounted, panelRef, isPending ? undefined : onClose);

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tolak Pengajuan Jadwal"
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200/90 p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 w-full max-w-md shadow-modal space-y-4 animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
      >
        <div className="sm:hidden flex justify-center -mt-2 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200 shrink-0">
              <XCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">
                Tolak Pengajuan Jadwal
              </h3>
              <p className="text-xs text-slate-500">
                Berikan alasan penolakan agar pengajar dapat memperbaikinya
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            aria-label="Tutup modal penolakan"
            className="min-w-[38px] min-h-[38px] -mr-1.5 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-700">
            Alasan Penolakan <span className="text-rose-500">*</span>
          </label>
          <textarea
            value={rejectionReason}
            onChange={(e) => onChangeReason(e.target.value)}
            placeholder="Contoh: Jam pelaksanaan bentrok dengan pengajian umum desa / Mohon sesuaikan materi..."
            rows={3}
            className="w-full p-3 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all font-medium resize-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-xl transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending || !rejectionReason.trim()}
            className={`min-h-[42px] px-4 py-2 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 border ${
              isPending || !rejectionReason.trim()
                ? 'bg-slate-200 text-slate-500 border-slate-300/80 cursor-not-allowed'
                : 'text-white bg-rose-600 hover:bg-rose-700 border-transparent shadow-xs active:scale-95 cursor-pointer'
            }`}
          >
            {isPending ? 'Menolak...' : 'Konfirmasi Tolak'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface BroadcastReminderModalProps {
  isOpen: boolean;
  onClose: () => void;
  scheduleTitle: string;
  startTime: Date;
  teacherNamesText: string;
  broadcastStatus: { success?: boolean; message?: string } | null;
  onConfirm: () => void;
  isPending: boolean;
}

export function BroadcastReminderModal({
  isOpen,
  onClose,
  scheduleTitle,
  startTime,
  teacherNamesText,
  broadcastStatus,
  onConfirm,
  isPending,
}: BroadcastReminderModalProps) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isOpen && mounted);
  useFocusTrap(isOpen && mounted, panelRef, isPending ? undefined : onClose);

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Siaran Pengingat WhatsApp"
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200/90 p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 w-full max-w-lg shadow-modal space-y-4 animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
      >
        <div className="sm:hidden flex justify-center -mt-2 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200 shrink-0">
              <Send className="w-5 h-5 text-emerald-600" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">
                Siaran Pengingat WhatsApp
              </h3>
              <p className="text-xs text-slate-500">
                Kirim notifikasi pesan jadwal otomatis ke Ustadz, Santri, dan Orang Tua
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            aria-label="Tutup modal siaran pengingat"
            className="min-w-[38px] min-h-[38px] -mr-1.5 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Ringkasan Target Broadcast */}
        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
          <div className="flex justify-between items-center gap-3 text-slate-700">
            <span className="font-semibold text-slate-500 shrink-0">Judul Sesi:</span>
            <span className="font-bold text-slate-900 text-right truncate">
              {scheduleTitle}
            </span>
          </div>
          <div className="flex justify-between items-center gap-3 text-slate-700">
            <span className="font-semibold text-slate-500 shrink-0">
              Waktu Pelaksanaan:
            </span>
            <span className="font-medium text-slate-900 text-right">
              {DETAIL_SHORT_DATE_FORMATTER.format(startTime)},{' '}
              {DETAIL_TIME_FORMATTER.format(startTime)} WIB
            </span>
          </div>
          <div className="flex justify-between items-start gap-3 text-slate-700">
            <span className="font-semibold text-slate-500 shrink-0">
              Ustadz Pengampu:
            </span>
            <span className="font-medium text-slate-900 text-right">
              {teacherNamesText || 'Belum Ditentukan'}
            </span>
          </div>
          <div className="flex justify-between items-center gap-3 text-slate-700 pt-1 border-t border-slate-200/60">
            <span className="font-semibold text-slate-500 shrink-0">Target Audiens:</span>
            <span className="font-bold text-emerald-700 text-right">
              Dewan Pengajar, Orang Tua, &amp; Santri
            </span>
          </div>
        </div>

        {broadcastStatus && (
          <div
            className={`p-3.5 rounded-2xl text-xs flex items-start gap-2.5 ${
              broadcastStatus.success
                ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                : 'bg-rose-50 text-rose-900 border border-rose-200'
            }`}
          >
            {broadcastStatus.success ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <p className="leading-relaxed">{broadcastStatus.message}</p>
          </div>
        )}

        <p className="text-xs leading-relaxed bg-amber-50/70 text-amber-900 p-3 rounded-xl border border-amber-200/60">
          <strong>Catatan:</strong> Pesan dilengkapi tautan izin otomatis (magic link) untuk santri yang berhalangan serta tautan pengajuan badal untuk Ustadz. Pengiriman menggunakan jeda anti-spam.
        </p>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-xl transition-colors cursor-pointer"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className="min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-all shadow-xs active:scale-95 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
          >
            {isPending ? (
              <>
                <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Mengirim Pesan...</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>Kirim Sekarang</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
