'use client';

import React, {
  useState,
  useEffect,
  useTransition,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Calendar,
  Clock,
  Sparkles,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Zap,
  ChevronDown,
  ChevronRight,
  MapPin,
  Shuffle,
  ListOrdered,
  RefreshCw,
} from 'lucide-react';
import { DateRangePicker, type DateRange } from '@/components/ui/DateRangePicker';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import {
  getRollingPengajianForSchedule,
  previewRollingScheduleSessions,
  generateAndSaveRollingSchedule,
  type PreviewInput,
  type RollingBatchConflictItem,
} from '@/app/(protected)/jadwal/rolling-jadwal/actions';
import { getBaseDisplayName } from '@/lib/student-name';
import {
  addDaysToWibDateStr,
  addMinutesToWibTime,
  computeEndDateForMonthsWib,
  formatWibDateInput,
  getWibDurationMinutes,
  parseWibDateTime,
  type MonthlyWeekOrdinal,
} from '@/lib/schedule-wib';
import {
  resolveRollingUiAccent,
  ROLLING_FIELD_INPUT_CLASS,
  ROLLING_FIELD_SELECT_CLASS,
  ROLLING_FIELD_LABEL_CLASS,
  getIntervalLabel,
} from '../rolling-shared/rollingTheme';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  initialBlueprintId?: string | null;
  roleCodes?: string[];
}

type BlueprintOption = NonNullable<
  Awaited<ReturnType<typeof getRollingPengajianForSchedule>>['data']
>[number];

type PreviewData = {
  totalSessions: number;
  totalMaterialRotations: number;
  totalTeacherRotations: number;
  sessionDates: string[];
  sampleSessions: {
    date: string;
    dayName: string;
    timeRange: string;
    materialTitle: string;
    teacherName: string;
    stepOrder: number;
    teacherStepOrder: number;
  }[];
};

const DAY_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', "Jum'", 'Sab'];
const DURATION_PRESETS = [60, 90, 120] as const;
const MONTHLY_WEEK_OPTIONS: Array<{ value: MonthlyWeekOrdinal; label: string }> = [
  { value: 1, label: 'Ke-1' },
  { value: 2, label: 'Ke-2' },
  { value: 3, label: 'Ke-3' },
  { value: 4, label: 'Ke-4' },
  { value: 'LAST', label: 'Terakhir' },
];
const RANGE_MONTH_PRESETS = [1, 3, 6, 12] as const;

function parseYmdToPickerDate(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function formatShortWibDate(iso: string) {
  return new Date(iso).toLocaleDateString('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  });
}

function makeFreshSeed(): number {
  return Math.floor(Date.now() % 2147483647) || 13579;
}

export default function RollingScheduleGeneratorModal({
  isOpen,
  onClose,
  onSuccess,
  initialBlueprintId,
  roleCodes = [],
}: Props) {
  const accent = useMemo(() => resolveRollingUiAccent(roleCodes), [roleCodes]);
  const modalRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  const [blueprints, setBlueprints] = useState<BlueprintOption[]>([]);
  const [isLoadingBlueprints, setIsLoadingBlueprints] = useState(false);

  // Form state
  const [selectedBlueprintId, setSelectedBlueprintId] = useState('');
  const [selectedDays, setSelectedDays] = useState<number[]>([0]);
  const [frequencyMode, setFrequencyMode] = useState<'ALL_WEEKS' | 'MONTHLY_ORDINAL'>('ALL_WEEKS');
  const [monthlyWeeks, setMonthlyWeeks] = useState<MonthlyWeekOrdinal[]>([1]);
  const [startTime, setStartTime] = useState('19:30');
  const [endTime, setEndTime] = useState('21:00');
  const [dateRange, setDateRange] = useState<DateRange>({
    startDate: null,
    endDate: null,
  });
  const [startMaterialStep, setStartMaterialStep] = useState(0);
  const [startTeacherStep, setStartTeacherStep] = useState(0);
  const [shuffleTeachers, setShuffleTeachers] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState<number>(20261129);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Preview state
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [conflicts, setConflicts] = useState<RollingBatchConflictItem[]>([]);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isPreviewPending, startPreviewTransition] = useTransition();

  // Submit state
  const [isSubmitPending, startSubmitTransition] = useTransition();
  const [submitResult, setSubmitResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyModalLock(isOpen && mounted);
  useFocusTrap(
    isOpen && mounted,
    modalRef,
    isSubmitPending ? undefined : onClose
  );

  const applyBlueprintDefaults = useCallback((bp: BlueprintOption) => {
    const cursor = bp.resumeCursor;
    setStartMaterialStep(cursor.nextMaterialStep);
    setStartTeacherStep(cursor.nextTeacherStep);
    setStartTime(cursor.suggestedStartTime || '19:30');
    setEndTime(cursor.suggestedEndTime || '21:00');

    const startWib = parseWibDateTime(cursor.suggestedStartDate, '12:00');
    const endWibStr = addDaysToWibDateStr(cursor.suggestedStartDate, 27);
    setDateRange({
      startDate: parseYmdToPickerDate(cursor.suggestedStartDate),
      endDate: parseYmdToPickerDate(endWibStr),
    });
    setSelectedDays([startWib.getDay()]);
    setShuffleSeed(makeFreshSeed());
  }, []);

  // Selalu muat blueprint terbaru tiap modal dibuka (cegah stale cache)
  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setIsLoadingBlueprints(true);
    setPreview(null);
    setConflicts([]);
    setPreviewError(null);
    setSubmitResult(null);
    setShuffleTeachers(false);
    setFrequencyMode('ALL_WEEKS');
    setMonthlyWeeks([1]);
    setShowAdvanced(false);

    getRollingPengajianForSchedule().then((res) => {
      if (cancelled) return;
      if (res.success && res.data) {
        setBlueprints(res.data);
        const preferred =
          (initialBlueprintId &&
            res.data.find((b) => b.id === initialBlueprintId)) ||
          (res.data.length === 1 ? res.data[0] : null);
        if (preferred) {
          setSelectedBlueprintId(preferred.id);
          applyBlueprintDefaults(preferred);
        } else {
          setSelectedBlueprintId('');
        }
      } else if (res.error) {
        setPreviewError(res.error);
      }
      setIsLoadingBlueprints(false);
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialBlueprintId, applyBlueprintDefaults]);

  const selectedBlueprint = useMemo(
    () => blueprints.find((b) => b.id === selectedBlueprintId) ?? null,
    [blueprints, selectedBlueprintId]
  );

  const durationMinutes = useMemo(() => {
    const baseDate = formatWibDateInput(new Date());
    const s = parseWibDateTime(baseDate, startTime);
    const e = parseWibDateTime(baseDate, endTime);
    return getWibDurationMinutes(s, e);
  }, [startTime, endTime]);

  const isTimeValid = useMemo(() => {
    const baseDate = formatWibDateInput(new Date());
    const s = parseWibDateTime(baseDate, startTime);
    const e = parseWibDateTime(baseDate, endTime);
    return e > s;
  }, [startTime, endTime]);

  const isMonthlyOrdinalValid =
    frequencyMode === 'ALL_WEEKS' || monthlyWeeks.length > 0;

  const isFormValid =
    Boolean(selectedBlueprintId) &&
    selectedDays.length > 0 &&
    isMonthlyOrdinalValid &&
    Boolean(dateRange.startDate) &&
    Boolean(dateRange.endDate) &&
    isTimeValid;

  const buildInput = useCallback((): PreviewInput | null => {
    if (
      !selectedBlueprintId ||
      selectedDays.length === 0 ||
      !isMonthlyOrdinalValid ||
      !dateRange.startDate ||
      !dateRange.endDate ||
      !isTimeValid
    ) {
      return null;
    }

    const toYMD = (val: Date | string | null | undefined): string => {
      if (!val) return '';
      if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
      if (val instanceof Date) {
        const y = val.getFullYear();
        const m = String(val.getMonth() + 1).padStart(2, '0');
        const d = String(val.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
      return formatWibDateInput(val);
    };

    return {
      rollingPengajianId: selectedBlueprintId,
      selectedDays,
      monthlyWeeks:
        frequencyMode === 'MONTHLY_ORDINAL' ? monthlyWeeks : undefined,
      startTime,
      endTime,
      startDate: toYMD(dateRange.startDate),
      endDate: toYMD(dateRange.endDate),
      startMaterialStep,
      startTeacherStep,
      shuffleTeachers,
      shuffleSeed,
      timeZone: 'Asia/Jakarta',
    };
  }, [
    selectedBlueprintId,
    selectedDays,
    isMonthlyOrdinalValid,
    frequencyMode,
    monthlyWeeks,
    startTime,
    endTime,
    dateRange,
    startMaterialStep,
    startTeacherStep,
    shuffleTeachers,
    shuffleSeed,
    isTimeValid,
  ]);

  // Auto-Preview (debounced) setiap parameter lengkap berubah
  useEffect(() => {
    if (!isOpen || !isFormValid) {
      setPreview(null);
      setConflicts([]);
      return;
    }

    const inp = buildInput();
    if (!inp) return;

    const timer = setTimeout(() => {
      setPreviewError(null);
      startPreviewTransition(async () => {
        const res = await previewRollingScheduleSessions(inp);
        if (res.success && res.data) {
          setPreview({
            totalSessions: res.data.summary.totalSessions,
            totalMaterialRotations: res.data.summary.totalMaterialRotations,
            totalTeacherRotations: res.data.summary.totalTeacherRotations,
            sessionDates: res.data.summary.sessionDates.map((d) =>
              d instanceof Date ? d.toISOString() : String(d)
            ),
            sampleSessions: res.data.summary.sampleSessions,
          });
          setConflicts(res.conflicts || []);
        } else {
          setPreviewError(res.error ?? 'Gagal menghitung preview.');
        }
      });
    }, 220);

    return () => clearTimeout(timer);
  }, [isOpen, isFormValid, buildInput]);

  const handleApplyDuration = (mins: number) => {
    const base = formatWibDateInput(new Date());
    const next = addMinutesToWibTime(base, startTime || '19:30', mins);
    setEndTime(next.dateStr !== base ? '23:59' : next.timeStr);
  };

  const handleApplyMonthRangePreset = (months: number) => {
    const startStr = dateRange.startDate
      ? `${dateRange.startDate.getFullYear()}-${String(dateRange.startDate.getMonth() + 1).padStart(2, '0')}-${String(dateRange.startDate.getDate()).padStart(2, '0')}`
      : formatWibDateInput(new Date());
    const endStr =
      months === 1
        ? addDaysToWibDateStr(startStr, 27)
        : computeEndDateForMonthsWib(startStr, months);
    setDateRange({
      startDate: parseYmdToPickerDate(startStr),
      endDate: parseYmdToPickerDate(endStr),
    });
  };

  function handleGenerate() {
    const inp = buildInput();
    if (!inp) return;
    startSubmitTransition(async () => {
      const res = await generateAndSaveRollingSchedule(inp);
      if (res.success) {
        setSubmitResult({
          success: true,
          message: `Berhasil membuat ${res.totalCreated} sesi jadwal rolling ke kalender!`,
        });
        onSuccess?.();
      } else {
        setSubmitResult({
          success: false,
          message: res.error ?? 'Gagal menyimpan jadwal rolling.',
        });
      }
    });
  }

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="generator-modal-title"
      className="!mt-0 fixed inset-0 z-[75] bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitPending) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="w-full max-w-5xl bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200/90 flex flex-col max-h-[94dvh] sm:max-h-[90dvh] overflow-hidden outline-none animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
          <div className="min-w-0">
            <h2
              id="generator-modal-title"
              className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate"
            >
              Generate Periode Jadwal Rolling
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              Simulasi otomatis &amp; pemeriksaan bentrok jadwal sebelum masuk ke kalender.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitPending}
            aria-label="Tutup generator jadwal"
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto bg-white divide-y divide-slate-100">
          {/* Pilihan Program */}
          <div className="px-4 sm:px-6 py-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                1. Program Pengajian
              </span>
              {selectedBlueprint && (
                <span className="text-xs text-slate-500 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {selectedBlueprint.venuePlaceName}
                </span>
              )}
            </div>

            {isLoadingBlueprints ? (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200/80">
                <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                <span>Memuat program pengajian...</span>
              </div>
            ) : blueprints.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                Belum ada Program Pengajian Rolling aktif. Buat terlebih dahulu melalui tombol{' '}
                <strong>+ Buat Program</strong>.
              </div>
            ) : (
              <select
                value={selectedBlueprintId}
                onChange={(e) => {
                  const found = blueprints.find((b) => b.id === e.target.value);
                  setSelectedBlueprintId(e.target.value);
                  if (found) applyBlueprintDefaults(found);
                }}
                className={`${ROLLING_FIELD_SELECT_CLASS} font-semibold ${accent.inputFocus}`}
              >
                <option value="">-- Pilih Program Pengajian --</option>
                {blueprints.map((bp) => (
                  <option key={bp.id} value={bp.id}>
                    {bp.name} ({bp.venuePlaceName} ·{' '}
                    {bp.materialRolling ? 'Silabus Khusus' : 'Kurikulum Bulanan'})
                  </option>
                ))}
              </select>
            )}

            {/* Banner Auto-Resume */}
            {selectedBlueprint?.resumeCursor.hasPrevious && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5 text-emerald-900">
                  <p className="font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Auto-Resume Giliran Terakhir Aktif</span>
                  </p>
                  <p className="text-emerald-800">
                    Sesi lalu: {selectedBlueprint.resumeCursor.lastSessionDateLabel} (
                    {selectedBlueprint.resumeCursor.lastTeacherName || 'Ustadz'} · Antrean #
                    {selectedBlueprint.resumeCursor.lastTeacherStepOrder ?? 1}). Mulai otomatis di{' '}
                    <strong>Antrean #{selectedBlueprint.resumeCursor.nextTeacherStep + 1}</strong>.
                  </p>
                </div>
              </div>
            )}
          </div>

          {selectedBlueprint && (
            <div className="px-4 sm:px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Kiri: Parameter Jadwal */}
              <div className="lg:col-span-6 space-y-4">
                {/* Mode Rotasi Ustadz: Berurutan vs Acak Adil */}
                <div className="space-y-2">
                  <span className={ROLLING_FIELD_LABEL_CLASS}>
                    Urutan Penugasan Ustadz
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200/70">
                    <button
                      type="button"
                      onClick={() => setShuffleTeachers(false)}
                      className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        !shuffleTeachers
                          ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <ListOrdered className="w-3.5 h-3.5" />
                      <span>Berurutan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShuffleTeachers(true);
                        if (!shuffleTeachers) setShuffleSeed(makeFreshSeed());
                      }}
                      className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        shuffleTeachers
                          ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      <span>Acak Adil</span>
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">
                    {shuffleTeachers
                      ? 'Setiap putaran siklus mengundi semua ustadz secara adil 1x tanpa jadwal berurutan yang sama.'
                      : 'Mengikuti nomor antrean #1 sampai akhir secara berurutan.'}
                  </p>
                </div>

                {/* Hari Rutin & Pola Pekan dalam Bulan */}
                <div className="space-y-2.5">
                  <div>
                    <span className={ROLLING_FIELD_LABEL_CLASS}>Hari Rutin</span>
                    <div className="grid grid-cols-7 gap-1.5">
                      {DAY_LABELS.map((label, idx) => {
                        const active = selectedDays.includes(idx);
                        return (
                          <button
                            key={label}
                            type="button"
                            onClick={() =>
                              setSelectedDays((prev) =>
                                active
                                  ? prev.filter((d) => d !== idx)
                                  : [...prev, idx].sort()
                              )
                            }
                            className={`min-h-[40px] rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                              active
                                ? accent.activePill
                                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    {selectedDays.length === 0 && (
                      <p className="text-xs text-rose-600 font-medium mt-1">
                        Pilih minimal 1 hari pelaksanaan.
                      </p>
                    )}
                  </div>

                  {/* Frekuensi Pekan dalam Bulan */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-slate-600">
                        Pekan dalam Bulan
                      </span>
                      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-slate-100 border border-slate-200/70">
                        <button
                          type="button"
                          onClick={() => setFrequencyMode('ALL_WEEKS')}
                          className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            frequencyMode === 'ALL_WEEKS'
                              ? 'bg-white text-slate-900 shadow-2xs border border-slate-200/80'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Setiap Pekan
                        </button>
                        <button
                          type="button"
                          onClick={() => setFrequencyMode('MONTHLY_ORDINAL')}
                          className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            frequencyMode === 'MONTHLY_ORDINAL'
                              ? 'bg-white text-slate-900 shadow-2xs border border-slate-200/80'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Pekan Tertentu
                        </button>
                      </div>
                    </div>

                    {frequencyMode === 'MONTHLY_ORDINAL' && (
                      <div className="p-2.5 rounded-xl bg-slate-50/90 border border-slate-200/80 space-y-2">
                        <div className="grid grid-cols-5 gap-1.5">
                          {MONTHLY_WEEK_OPTIONS.map((opt) => {
                            const active = monthlyWeeks.includes(opt.value);
                            return (
                              <button
                                key={String(opt.value)}
                                type="button"
                                onClick={() =>
                                  setMonthlyWeeks((prev) =>
                                    active
                                      ? prev.filter((w) => w !== opt.value)
                                      : [...prev, opt.value]
                                  )
                                }
                                className={`min-h-[38px] px-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                                  active
                                    ? accent.activePill
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-xs text-slate-500">
                          {monthlyWeeks.length === 0 ? (
                            <span className="text-rose-600 font-medium">
                              Pilih minimal 1 pekan dalam bulan (mis. Ke-1).
                            </span>
                          ) : (
                            'Mis. pilih Sab + Ke-1 untuk tiap Sabtu pertama di bulan kalender.'
                          )}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Jam Mulai & Selesai WIB */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={ROLLING_FIELD_LABEL_CLASS}>
                      Waktu Pelaksanaan (WIB)
                    </span>
                    {durationMinutes > 0 && isTimeValid && (
                      <span className="text-xs text-slate-500 font-medium">
                        {durationMinutes} menit
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <span className="block text-xs text-slate-500 mb-1">Mulai</span>
                      <input
                        type="time"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className={`${ROLLING_FIELD_INPUT_CLASS} tabular-nums ${accent.inputFocus}`}
                      />
                    </div>
                    <div>
                      <span className="block text-xs text-slate-500 mb-1">Selesai</span>
                      <input
                        type="time"
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className={`${ROLLING_FIELD_INPUT_CLASS} tabular-nums ${accent.inputFocus}`}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs text-slate-500">Durasi:</span>
                    {DURATION_PRESETS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => handleApplyDuration(mins)}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                          isTimeValid && durationMinutes === mins
                            ? accent.softBadge
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-white'
                        }`}
                      >
                        +{mins}m
                      </button>
                    ))}
                  </div>
                  {!isTimeValid && (
                    <p className="text-xs text-rose-600 font-medium">
                      Jam selesai harus lebih lambat dari jam mulai.
                    </p>
                  )}
                </div>

                {/* Rentang Tanggal + Preset Durasi Periode */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-slate-600">
                      Rentang Periode Tanggal
                    </span>
                    <div className="flex items-center gap-1 flex-wrap">
                      {RANGE_MONTH_PRESETS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => handleApplyMonthRangePreset(m)}
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-white text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
                        >
                          +{m === 12 ? '1 Thn' : `${m} Bln`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="p-3 sm:p-4 rounded-xl bg-slate-50/70 border border-slate-200/80">
                    <DateRangePicker
                      value={dateRange}
                      onChange={setDateRange}
                    />
                  </div>
                </div>

                {/* Pengaturan Lanjutan (Override Start Cursor) */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((p) => !p)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-900 cursor-pointer"
                  >
                    {showAdvanced ? (
                      <ChevronDown className="w-4 h-4" />
                    ) : (
                      <ChevronRight className="w-4 h-4" />
                    )}
                    <span>Ubah Titik Awal Antrean Manual</span>
                  </button>

                  {showAdvanced && (
                    <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                      <div>
                        <label className={ROLLING_FIELD_LABEL_CLASS}>
                          Mulai Antrean Ustadz
                        </label>
                        <select
                          value={startTeacherStep}
                          onChange={(e) =>
                            setStartTeacherStep(Number(e.target.value))
                          }
                          className={`${ROLLING_FIELD_SELECT_CLASS} bg-white`}
                        >
                          {selectedBlueprint.teacherRolling.queues.map((q, idx) => (
                            <option key={q.stepOrder} value={idx}>
                              Antrean #{q.stepOrder} —{' '}
                              {q.items[0]?.teacher
                                ? getBaseDisplayName(q.items[0].teacher)
                                : q.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className={ROLLING_FIELD_LABEL_CLASS}>
                          Mulai Antrean Materi
                        </label>
                        <select
                          value={startMaterialStep}
                          onChange={(e) =>
                            setStartMaterialStep(Number(e.target.value))
                          }
                          disabled={!selectedBlueprint.materialRolling}
                          className={`${ROLLING_FIELD_SELECT_CLASS} bg-white disabled:opacity-60`}
                        >
                          {selectedBlueprint.materialRolling ? (
                            selectedBlueprint.materialRolling.queues.map(
                              (q, idx) => (
                                <option key={q.stepOrder} value={idx}>
                                  Antrean #{q.stepOrder} —{' '}
                                  {q.items[0]?.material?.title || q.title}
                                </option>
                              )
                            )
                          ) : (
                            <option value={0}>Kurikulum Bulanan Otomatis</option>
                          )}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Kanan: Live Auto-Preview & Peringatan Bentrok */}
              <div className="lg:col-span-6 space-y-3 lg:sticky lg:top-4">
                <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                      <Calendar className={`w-4 h-4 ${accent.iconColor}`} />
                      <span>Preview Hasil Generate</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {isPreviewPending && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" />
                      )}
                      {shuffleTeachers && (
                        <button
                          type="button"
                          onClick={() => setShuffleSeed(makeFreshSeed())}
                          disabled={isPreviewPending}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer active:scale-95"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Acak Ulang</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {previewError && (
                    <div className="p-3 m-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{previewError}</span>
                    </div>
                  )}

                  {preview && !previewError ? (
                    <div>
                      <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100 text-center py-3">
                        <div>
                          <p className="text-xl font-black text-slate-900">
                            {preview.totalSessions}
                          </p>
                          <p className="text-xs text-slate-500 font-medium">
                            Total Sesi
                          </p>
                        </div>
                        <div>
                          <p className="text-xl font-black text-slate-900">
                            {preview.totalTeacherRotations}
                          </p>
                          <p className="text-xs text-slate-500 font-medium">
                            Rotasi Ustadz
                          </p>
                        </div>
                        <div>
                          <p
                            className={`text-xl font-black ${
                              conflicts.length > 0
                                ? 'text-amber-600'
                                : 'text-emerald-600'
                            }`}
                          >
                            {conflicts.length}
                          </p>
                          <p className="text-xs text-slate-500 font-medium">
                            Bentrok
                          </p>
                        </div>
                      </div>

                      {conflicts.length > 0 && (
                        <div className="m-3 p-3 rounded-xl bg-amber-50 border border-amber-300/80 text-xs text-amber-900 space-y-1">
                          <p className="font-bold flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                            <span>
                              {conflicts.length} potensi bentrok jadwal terdeteksi (non-blokir):
                            </span>
                          </p>
                          <ul className="space-y-0.5 pl-5 max-h-24 overflow-y-auto text-amber-800">
                            {conflicts.map((c, idx) => (
                              <li key={`${c.existingScheduleId}-${idx}`}>
                                <strong>{c.generatedDate}</strong>: bentrok dengan{' '}
                                <span className="font-semibold">{c.existingTitle}</span> (
                                {c.existingTimeLabel}) — {c.reasons.join(', ')}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {preview.sampleSessions.length > 0 && (
                        <div className="p-3 space-y-1.5 max-h-64 overflow-y-auto">
                          {preview.sampleSessions.map((s, idx) => {
                            const hasConflict = conflicts.some(
                              (c) => c.generatedDate === s.date
                            );
                            return (
                              <div
                                key={`${s.date}-${idx}`}
                                className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                                  hasConflict
                                    ? 'bg-amber-50/70 border-amber-300/80'
                                    : 'bg-slate-50/70 border-slate-200/70'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 truncate">
                                    {s.dayName}, {s.date.split('-').reverse().join('/')} ·{' '}
                                    <span className="text-slate-500 font-normal">
                                      {s.timeRange}
                                    </span>
                                  </div>
                                  <div className="text-slate-600 truncate">
                                    {s.materialTitle}
                                  </div>
                                </div>
                                <span
                                  className={`shrink-0 px-2 py-0.5 rounded-lg border text-xs font-bold ${
                                    hasConflict
                                      ? 'bg-white border-amber-300 text-amber-800'
                                      : accent.softBadge
                                  }`}
                                >
                                  #{s.teacherStepOrder} {s.teacherName}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {preview.sessionDates.length > 0 && (
                        <div className="border-t border-slate-100 bg-slate-50/60">
                          <button
                            type="button"
                            onClick={() => setPreviewExpanded((p) => !p)}
                            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            <span>
                              {previewExpanded
                                ? 'Sembunyikan semua tanggal'
                                : `Lihat seluruh ${preview.sessionDates.length} tanggal sesi`}
                            </span>
                            {previewExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {previewExpanded && (
                            <div className="px-3.5 pb-3 flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                              {preview.sessionDates.map((d) => (
                                <span
                                  key={d}
                                  className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700"
                                >
                                  {formatShortWibDate(d)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    !previewError && (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Lengkapi hari, jam, dan rentang tanggal untuk melihat simulasi otomatis.
                      </div>
                    )
                  )}
                </div>

                {submitResult && (
                  <div
                    role="alert"
                    className={`p-3.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center gap-2 ${
                      submitResult.success
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {submitResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <span>{submitResult.message}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="border-t border-slate-200/80 bg-white px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span className="text-xs text-slate-500">
              {selectedBlueprint
                ? `Interval Ustadz: ${getIntervalLabel(
                    selectedBlueprint.teacherRolling.rollingType
                  )} · Materi: ${
                    selectedBlueprint.materialRolling
                      ? getIntervalLabel(selectedBlueprint.materialRolling.rollingType)
                      : 'Kurikulum Bulanan'
                  }`
                : 'Pilih program terlebih dahulu'}
            </span>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitPending}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={handleGenerate}
                disabled={
                  !isFormValid ||
                  !preview ||
                  preview.totalSessions === 0 ||
                  isSubmitPending ||
                  Boolean(submitResult?.success)
                }
                className={`min-h-[44px] px-5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all active:scale-95 disabled:opacity-50 disabled:pointer-events-none cursor-pointer flex items-center gap-2 ${
                  conflicts.length > 0
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : accent.primaryButton
                }`}
              >
                {isSubmitPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : conflicts.length > 0 ? (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      Tetap Generate {preview?.totalSessions ?? 0} Sesi ({conflicts.length}{' '}
                      Peringatan)
                    </span>
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4" />
                    <span>Generate {preview?.totalSessions ?? 0} Sesi</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
