'use client';

import React, { useEffect, useId, useRef, useState, useTransition } from 'react';
import {
  AlertTriangle,
  Calendar,
  Clock,
  Info,
  Loader2,
  MapPin,
  Send,
  X,
} from 'lucide-react';
import {
  ScheduleIssueCategory,
  ScheduleIssueSuggestedAction,
} from '@prisma/client';
import { submitScheduleIssueReport } from '@/app/kendala/actions';
import {
  SCHEDULE_ISSUE_CATEGORY_OPTIONS,
  SCHEDULE_ISSUE_SUGGESTED_ACTION_OPTIONS,
} from '@/lib/kendala-utils';
import { formatWibDateInput, formatWibTimeInput } from '@/lib/schedule-wib';
import { useToast } from '@/components/ui/Toast';

export interface IssueReportScheduleSummary {
  id: string;
  title: string;
  startTime: string | Date;
  endTime: string | Date;
  venuePlaceName: string;
}

interface ReportScheduleIssueModalProps {
  isOpen: boolean;
  schedule: IssueReportScheduleSummary | null;
  activeRoleHint?: 'manage' | 'teacher' | 'parent' | 'student';
  onClose: () => void;
  onSubmitted?: () => void;
}

const DATE_DISPLAY_FMT = new Intl.DateTimeFormat('id-ID', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Jakarta',
});

export default function ReportScheduleIssueModal({
  isOpen,
  schedule,
  activeRoleHint,
  onClose,
  onSubmitted,
}: ReportScheduleIssueModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const toast = useToast();
  const [isPending, startTransition] = useTransition();

  const [category, setCategory] = useState<ScheduleIssueCategory>(
    ScheduleIssueCategory.VENUE_FACILITY
  );
  const [suggestedAction, setSuggestedAction] =
    useState<ScheduleIssueSuggestedAction>(
      ScheduleIssueSuggestedAction.CHANGE_VENUE
    );
  const [description, setDescription] = useState('');
  const [proposedVenue, setProposedVenue] = useState('');
  const [proposedDateStr, setProposedDateStr] = useState('');
  const [proposedStartTimeStr, setProposedStartTimeStr] = useState('');
  const [proposedEndTimeStr, setProposedEndTimeStr] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && schedule) {
      setCategory(ScheduleIssueCategory.VENUE_FACILITY);
      setSuggestedAction(ScheduleIssueSuggestedAction.CHANGE_VENUE);
      setDescription('');
      setProposedVenue('');
      setProposedDateStr(formatWibDateInput(schedule.startTime));
      setProposedStartTimeStr(formatWibTimeInput(schedule.startTime));
      setProposedEndTimeStr(formatWibTimeInput(schedule.endTime));
      setErrorMsg(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen, schedule]);

  if (!schedule) {
    return (
      <dialog
        ref={dialogRef}
        aria-hidden="true"
        className="hidden"
      />
    );
  }

  const handleClose = () => {
    if (isPending) return;
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedDesc = description.trim();
    if (trimmedDesc.length < 5) {
      setErrorMsg('Tuliskan deskripsi kendala minimal 5 karakter.');
      return;
    }

    startTransition(async () => {
      const res = await submitScheduleIssueReport({
        scheduleId: schedule.id,
        category,
        suggestedAction,
        description: trimmedDesc,
        proposedVenue:
          suggestedAction === ScheduleIssueSuggestedAction.CHANGE_VENUE
            ? proposedVenue.trim() || null
            : null,
        proposedDateStr:
          suggestedAction === ScheduleIssueSuggestedAction.RESCHEDULE_TIME
            ? proposedDateStr
            : null,
        proposedStartTimeStr:
          suggestedAction === ScheduleIssueSuggestedAction.RESCHEDULE_TIME
            ? proposedStartTimeStr
            : null,
        proposedEndTimeStr:
          suggestedAction === ScheduleIssueSuggestedAction.RESCHEDULE_TIME
            ? proposedEndTimeStr
            : null,
        activeRoleHint,
      });

      if (!res.success) {
        setErrorMsg(res.error || 'Gagal mengirim laporan kendala.');
        return;
      }

      toast.success(res.message || 'Laporan kendala berhasil dikirim ke PJ.');
      onClose();
      onSubmitted?.();
    });
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(e) => {
        if (isPending) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !isPending) {
          onClose();
        }
      }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-3xl bg-white p-0 text-slate-900 shadow-2xl border border-slate-200/90 backdrop:bg-slate-900/60 backdrop:backdrop-blur-xs open:animate-in open:fade-in open:zoom-in-95 max-h-[90dvh] overflow-hidden"
    >
      <div className="flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0 bg-gradient-to-r from-amber-50/70 via-white to-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 border border-amber-200/80 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1
                id={titleId}
                className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight"
              >
                Laporkan Kendala Sesi
              </h1>
              <p id={descId} className="text-xs text-slate-500 mt-0.5 truncate">
                Diteruskan ke PJ Wilayah untuk ditindaklanjuti
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isPending}
            aria-label="Tutup form laporan kendala"
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4"
        >
          {/* Ringkasan Jadwal */}
          <div className="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3.5 space-y-1.5">
            <p className="text-xs font-extrabold text-slate-900 leading-snug">
              {schedule.title}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{DATE_DISPLAY_FMT.format(new Date(schedule.startTime))}</span>
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  {formatWibTimeInput(schedule.startTime)}–
                  {formatWibTimeInput(schedule.endTime)} WIB
                </span>
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{schedule.venuePlaceName}</span>
              </span>
            </div>
          </div>

          {/* Kategori Kendala */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-800">
              Jenis Kendala
            </label>
            <div className="flex flex-wrap gap-1.5">
              {SCHEDULE_ISSUE_CATEGORY_OPTIONS.map((opt) => {
                const selected = category === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCategory(opt.value)}
                    aria-pressed={selected}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer active:scale-95 ${
                      selected
                        ? 'bg-amber-50 text-amber-900 border-amber-400 ring-1 ring-amber-300/60'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/80'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dropdown Saran Tindak Lanjut */}
          <div className="space-y-1.5">
            <label
              htmlFor="issue-suggested-action"
              className="block text-xs font-bold text-slate-800"
            >
              Saran Tindak Lanjut untuk PJ
            </label>
            <select
              id="issue-suggested-action"
              value={suggestedAction}
              onChange={(e) =>
                setSuggestedAction(e.target.value as ScheduleIssueSuggestedAction)
              }
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-400/40 focus:border-amber-400"
            >
              {SCHEDULE_ISSUE_SUGGESTED_ACTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500">
              {
                SCHEDULE_ISSUE_SUGGESTED_ACTION_OPTIONS.find(
                  (o) => o.value === suggestedAction
                )?.description
              }
            </p>
          </div>

          {/* Usulan Kondisional: Tempat Pengganti */}
          {suggestedAction === ScheduleIssueSuggestedAction.CHANGE_VENUE && (
            <div className="space-y-1.5">
              <label
                htmlFor="issue-proposed-venue"
                className="block text-xs font-bold text-slate-800"
              >
                Usulan Tempat Pengganti <span className="font-normal text-slate-400">(opsional)</span>
              </label>
              <input
                id="issue-proposed-venue"
                type="text"
                value={proposedVenue}
                onChange={(e) => setProposedVenue(e.target.value)}
                placeholder="Contoh: Aula Serbaguna / Rumah Bpk. Ahmad"
                maxLength={255}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400/40 focus:border-amber-400"
              />
            </div>
          )}

          {/* Usulan Kondisional: Waktu Pengganti */}
          {suggestedAction === ScheduleIssueSuggestedAction.RESCHEDULE_TIME && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="issue-proposed-date"
                  className="block text-xs font-bold text-slate-800"
                >
                  Usulan Tanggal
                </label>
                <input
                  id="issue-proposed-date"
                  type="date"
                  value={proposedDateStr}
                  onChange={(e) => setProposedDateStr(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs font-medium text-slate-800"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="issue-proposed-start"
                  className="block text-xs font-bold text-slate-800"
                >
                  Jam Mulai (WIB)
                </label>
                <input
                  id="issue-proposed-start"
                  type="time"
                  value={proposedStartTimeStr}
                  onChange={(e) => setProposedStartTimeStr(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs font-medium text-slate-800"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="issue-proposed-end"
                  className="block text-xs font-bold text-slate-800"
                >
                  Jam Selesai (WIB)
                </label>
                <input
                  id="issue-proposed-end"
                  type="time"
                  value={proposedEndTimeStr}
                  onChange={(e) => setProposedEndTimeStr(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs font-medium text-slate-800"
                />
              </div>
            </div>
          )}

          {/* Deskripsi Kendala */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="issue-description"
                className="block text-xs font-bold text-slate-800"
              >
                Deskripsi Kendala <span className="text-rose-600">*</span>
              </label>
              <span className="text-xs text-slate-400 tabular-nums">
                {description.length}/1000
              </span>
            </div>
            <textarea
              id="issue-description"
              autoFocus
              required
              rows={3}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan kondisi kendala di lapangan agar PJ dapat segera mengambil keputusan..."
              className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400/40 focus:border-amber-400 resize-y min-h-[92px]"
            />
          </div>

          <div className="flex items-start gap-2 rounded-2xl bg-sky-50/80 border border-sky-200/70 px-3 py-2.5 text-xs text-sky-900">
            <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Seluruh laporan tercatat di halaman Kendala PJ. Notifikasi WhatsApp ke PJ hanya dikirim satu kali per sesi untuk mencegah pesan berulang.
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* Footer */}
          <div className="pt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={isPending}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isPending || description.trim().length < 5}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-all active:scale-95 shadow-xs cursor-pointer disabled:opacity-50"
            >
              {isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Mengirim...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Kirim Laporan</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
