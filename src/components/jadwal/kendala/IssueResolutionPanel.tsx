'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  MessageSquare,
  User,
  XCircle,
} from 'lucide-react';
import type {
  ScheduleIssueCategory,
  ScheduleIssueReportStatus,
  ScheduleIssueSuggestedAction,
} from '@prisma/client';
import {
  resolveScheduleIssueReport,
  type ResolveIssueDecision,
} from '@/app/kendala/actions';
import {
  getIssueCategoryLabel,
  getIssueStatusMeta,
  getIssueSuggestedActionLabel,
} from '@/lib/kendala-utils';
import { formatWibDateInput, formatWibTimeInput } from '@/lib/schedule-wib';
import { useToast } from '@/components/ui/Toast';
import { getBaseDisplayName } from '@/lib/student-name';
import { JADWAL_SUBPAGE_CARD_CLASS } from '@/components/jadwal/shared/JadwalSubpageHeader';

export interface IssueReportRecordForPj {
  id: string;
  scheduleId: string;
  reporterRole: string;
  category: ScheduleIssueCategory;
  suggestedAction: ScheduleIssueSuggestedAction;
  description: string;
  proposedVenue: string | null;
  proposedStartTime: string | Date | null;
  proposedEndTime: string | Date | null;
  status: ScheduleIssueReportStatus;
  pjActionTaken: string | null;
  resolutionNotes: string | null;
  handledAt: string | Date | null;
  createdAt: string | Date;
  reporter: {
    id: string;
    fullName: string;
    nickname?: string | null;
  };
  handledByPj?: {
    id: string;
    fullName: string;
    nickname?: string | null;
  } | null;
  schedule: {
    id: string;
    title: string;
    status: string;
    startTime: string | Date;
    endTime: string | Date;
    venuePlaceName: string;
    organization?: { id: string; name: string; type: string } | null;
  };
}

interface IssueResolutionPanelProps {
  report: IssueReportRecordForPj;
  confirmToken?: string | null;
  onResolved?: () => void;
}

const DATE_FMT = new Intl.DateTimeFormat('id-ID', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Jakarta',
});

const ROLE_DISPLAY: Record<string, string> = {
  PENGAJAR: 'Pengajar',
  WALI_KELAS: 'Wali Kelas',
  SANTRI: 'Santri',
  ORANG_TUA: 'Orang Tua',
  PJ: 'PJ Wilayah',
};

function mapSuggestedToDefaultDecision(
  suggested: ScheduleIssueSuggestedAction
): ResolveIssueDecision {
  switch (suggested) {
    case 'CANCEL_SESSION':
      return 'APPLY_CANCEL';
    case 'CHANGE_VENUE':
      return 'APPLY_CHANGE_VENUE';
    case 'RESCHEDULE_TIME':
      return 'APPLY_RESCHEDULE';
    case 'ASSIGN_BADAL':
    case 'NOTE_ONLY':
    default:
      return 'RESOLVE_NO_CHANGE';
  }
}

export default function IssueResolutionPanel({
  report,
  confirmToken = null,
  onResolved,
}: IssueResolutionPanelProps) {
  const toast = useToast();
  const [isPending, startTransition] = useTransition();

  const initialDecision = mapSuggestedToDefaultDecision(report.suggestedAction);
  const [decision, setDecision] = useState<ResolveIssueDecision>(initialDecision);
  const [resolutionNotes, setResolutionNotes] = useState(
    report.resolutionNotes || ''
  );
  const [newVenue, setNewVenue] = useState(
    report.proposedVenue || report.schedule.venuePlaceName || ''
  );
  const [newDateStr, setNewDateStr] = useState(
    formatWibDateInput(report.proposedStartTime || report.schedule.startTime)
  );
  const [newStartTimeStr, setNewStartTimeStr] = useState(
    formatWibTimeInput(report.proposedStartTime || report.schedule.startTime)
  );
  const [newEndTimeStr, setNewEndTimeStr] = useState(
    formatWibTimeInput(report.proposedEndTime || report.schedule.endTime)
  );
  const [broadcastWa, setBroadcastWa] = useState(true);
  const [notifyReporter, setNotifyReporter] = useState(true);
  const [localDoneMessage, setLocalDoneMessage] = useState<string | null>(null);

  const statusMeta = getIssueStatusMeta(report.status);
  const isAlreadyHandled =
    report.status === 'RESOLVED' || report.status === 'REJECTED';
  const isScheduleMutating =
    decision === 'APPLY_CANCEL' ||
    decision === 'APPLY_CHANGE_VENUE' ||
    decision === 'APPLY_RESCHEDULE';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await resolveScheduleIssueReport({
        reportId: report.id,
        token: confirmToken,
        decision,
        resolutionNotes: resolutionNotes.trim() || null,
        newVenue: decision === 'APPLY_CHANGE_VENUE' ? newVenue.trim() : null,
        newDateStr: decision === 'APPLY_RESCHEDULE' ? newDateStr : null,
        newStartTimeStr: decision === 'APPLY_RESCHEDULE' ? newStartTimeStr : null,
        newEndTimeStr: decision === 'APPLY_RESCHEDULE' ? newEndTimeStr : null,
        broadcastWhatsappToParticipants: isScheduleMutating ? broadcastWa : false,
        notifyReporter,
      });

      if (!res.success) {
        toast.error(res.error || 'Gagal memproses tindak lanjut kendala.');
        return;
      }

      const msg = res.message || 'Tindak lanjut kendala berhasil disimpan.';
      toast.success(msg);
      setLocalDoneMessage(msg);
      onResolved?.();
    });
  };

  return (
    <div className={`${JADWAL_SUBPAGE_CARD_CLASS} p-4 sm:p-5 space-y-4`}>
      {/* Header Status & Sesi */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200/80">
              {getIssueCategoryLabel(report.category)}
            </span>
            {report.schedule.organization?.name && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200/80">
                {report.schedule.organization.name}
              </span>
            )}
          </div>
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
            {report.schedule.title}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span>{DATE_FMT.format(new Date(report.schedule.startTime))}</span>
            </span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                {formatWibTimeInput(report.schedule.startTime)}–
                {formatWibTimeInput(report.schedule.endTime)} WIB
              </span>
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span>{report.schedule.venuePlaceName}</span>
            </span>
          </div>
        </div>

        <Link
          href={`/jadwal/${report.scheduleId}`}
          className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold shrink-0 transition-colors"
        >
          <span>Detail Sesi</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Isi Laporan Kendala */}
      <div className="rounded-2xl bg-amber-50/75 border border-amber-200/80 p-3.5 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
            <User className="w-3.5 h-3.5 text-amber-700" />
            <span>
              {getBaseDisplayName(report.reporter)} (
              {ROLE_DISPLAY[report.reporterRole] || report.reporterRole})
            </span>
          </span>
          <span className="text-slate-500">
            {DATE_FMT.format(new Date(report.createdAt))} ·{' '}
            {formatWibTimeInput(report.createdAt)} WIB
          </span>
        </div>

        <p className="text-slate-800 leading-relaxed whitespace-pre-wrap font-medium">
          {report.description}
        </p>

        <div className="pt-1 border-t border-amber-200/70 flex flex-wrap items-center gap-2 text-amber-950">
          <span className="font-bold">Saran Pelapor:</span>
          <span className="px-2 py-0.5 rounded-lg bg-white/90 border border-amber-200 font-bold">
            {getIssueSuggestedActionLabel(report.suggestedAction)}
          </span>
          {report.proposedVenue && (
            <span className="font-medium">
              (Usulan Tempat: {report.proposedVenue})
            </span>
          )}
          {report.proposedStartTime && report.proposedEndTime && (
            <span className="font-medium tabular-nums">
              (Usulan Waktu: {DATE_FMT.format(new Date(report.proposedStartTime))},{' '}
              {formatWibTimeInput(report.proposedStartTime)}–
              {formatWibTimeInput(report.proposedEndTime)} WIB)
            </span>
          )}
        </div>
      </div>

      {report.suggestedAction === 'ASSIGN_BADAL' && !isAlreadyHandled && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-indigo-50 border border-indigo-200 px-3.5 py-2.5 text-xs text-indigo-900">
          <span>
            Pelapor menyarankan penggantian pengajar (Badal). Anda dapat mendelegasikan badal langsung dari halaman Detail Sesi.
          </span>
          <Link
            href={`/jadwal/${report.scheduleId}`}
            className="font-bold text-indigo-700 hover:underline inline-flex items-center gap-1"
          >
            <span>Buka Delegasi Badal</span>
            <ExternalLink className="w-3 h-3" />
          </Link>
        </div>
      )}

      {localDoneMessage && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{localDoneMessage}</span>
        </div>
      )}

      {isAlreadyHandled && !localDoneMessage ? (
        <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3.5 text-xs space-y-1">
          <p className="font-bold text-slate-800 flex items-center gap-1.5">
            {report.status === 'REJECTED' ? (
              <XCircle className="w-4 h-4 text-rose-600" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            )}
            <span>
              Keputusan PJ: {report.pjActionTaken || statusMeta.label}
            </span>
          </p>
          {report.handledByPj && (
            <p className="text-slate-600">
              Ditangani oleh {getBaseDisplayName(report.handledByPj)}
              {report.handledAt
                ? ` pada ${DATE_FMT.format(new Date(report.handledAt))} ${formatWibTimeInput(report.handledAt)} WIB`
                : ''}
            </p>
          )}
          {report.resolutionNotes && (
            <p className="text-slate-700 pt-1">Catatan: {report.resolutionNotes}</p>
          )}
        </div>
      ) : !isAlreadyHandled ? (
        <form onSubmit={handleSubmit} className="space-y-3 pt-1 border-t border-slate-100">
          <div className="space-y-1.5">
            <label
              htmlFor={`decision-${report.id}`}
              className="block text-xs font-bold text-slate-800"
            >
              Tindakan Konfirmasi PJ
            </label>
            <select
              id={`decision-${report.id}`}
              value={decision}
              onChange={(e) => setDecision(e.target.value as ResolveIssueDecision)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-800"
            >
              <option value="APPLY_CHANGE_VENUE">
                Setujui &amp; Ganti Tempat Sesi
              </option>
              <option value="APPLY_RESCHEDULE">
                Setujui &amp; Ubah Waktu / Tanggal Sesi
              </option>
              <option value="APPLY_CANCEL">
                Setujui &amp; Liburkan Sesi Ini
              </option>
              <option value="RESOLVE_NO_CHANGE">
                Selesai Ditangani (Jadwal Tetap Berjalan)
              </option>
              <option value="MARK_ACKNOWLEDGED">
                Tandai Sedang Ditinjau PJ
              </option>
              <option value="REJECT">
                Tolak / Tidak Perlu Perubahan Jadwal
              </option>
            </select>
          </div>

          {decision === 'APPLY_CHANGE_VENUE' && (
            <div className="space-y-1">
              <label
                htmlFor={`new-venue-${report.id}`}
                className="block text-xs font-bold text-slate-800"
              >
                Tempat Pelaksanaan Baru <span className="text-rose-600">*</span>
              </label>
              <input
                id={`new-venue-${report.id}`}
                type="text"
                required
                value={newVenue}
                onChange={(e) => setNewVenue(e.target.value)}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs sm:text-sm text-slate-800"
              />
            </div>
          )}

          {decision === 'APPLY_RESCHEDULE' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-800">
                  Tanggal Baru
                </label>
                <input
                  type="date"
                  required
                  value={newDateStr}
                  onChange={(e) => setNewDateStr(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-800"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-800">
                  Jam Mulai (WIB)
                </label>
                <input
                  type="time"
                  required
                  value={newStartTimeStr}
                  onChange={(e) => setNewStartTimeStr(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-800"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-800">
                  Jam Selesai (WIB)
                </label>
                <input
                  type="time"
                  required
                  value={newEndTimeStr}
                  onChange={(e) => setNewEndTimeStr(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-800"
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor={`notes-${report.id}`}
              className="block text-xs font-bold text-slate-800"
            >
              Catatan Keputusan PJ <span className="font-normal text-slate-400">(opsional)</span>
            </label>
            <textarea
              id={`notes-${report.id}`}
              rows={2}
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
              placeholder="Contoh: Dipindah ke Aula Barat karena masjid dipakai pengajian bapak-bapak..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs sm:text-sm text-slate-800"
            />
          </div>

          <div className="space-y-2 text-xs text-slate-700">
            {isScheduleMutating && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={broadcastWa}
                  onChange={(e) => setBroadcastWa(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="font-medium">
                  Siarkan perubahan jadwal ke seluruh peserta via WhatsApp
                </span>
              </label>
            )}

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyReporter}
                onChange={(e) => setNotifyReporter(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="inline-flex items-center gap-1 font-medium">
                <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                <span>Kirim notifikasi hasil tindak lanjut ke WA pelapor</span>
              </span>
            </label>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={isPending}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
            >
              {isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memproses...</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span>Konfirmasi &amp; Simpan</span>
                </>
              )}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
