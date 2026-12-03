'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  BookmarkCheck,
  RotateCcw,
  Building2,
  Users,
  BookOpen,
  Search,
  Check,
  Shuffle,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  UserCheck,
  AlertCircle,
  Loader2,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import type { RollingIntervalType, RollingTargetScope } from '@prisma/client';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useBodyModalLock } from '@/hooks/useBodyModalLock';
import DraftExitConfirmModal from '@/components/ui/DraftExitConfirmModal';
import { useActiveRole } from '@/components/navigation/ActiveRoleContext';
import { useToast } from '@/components/ui/Toast';
import { useUnsavedNavigationGuard } from '@/hooks/useUnsavedNavigationGuard';
import {
  DRAFT_TTL_MS,
  formatDraftSavedTime,
  readDraft,
  removeDraft,
  writeDraft,
} from '@/lib/draft-storage';
import { filterValidIds, isOneOf, isValidIdInList } from '@/lib/filter-storage';
import {
  saveUnifiedRollingProgram,
  type UnifiedProgramInput,
} from '@/app/(protected)/jadwal/rolling-pengajian/actions';
import {
  resolveRollingUiAccent,
  ROLLING_FIELD_INPUT_CLASS,
  ROLLING_FIELD_SELECT_CLASS,
  ROLLING_FIELD_LABEL_CLASS,
  getTierLabelId,
  computeAllowedOrgSet,
  shuffleFisherYates,
  type RollingScopedOrganization,
} from '../rolling-shared/rollingTheme';
import { getBaseDisplayName, matchesNameQuery } from '@/lib/student-name';

const ROLLING_PROGRAM_DRAFT_SCOPE = 'rolling_program_create';

const VALID_PROGRAM_SCOPES: readonly RollingTargetScope[] = [
  'WILAYAH_UMUM',
  'KELAS',
  'GENERASI',
];
const VALID_TEACHER_MODES = ['INLINE', 'TEMPLATE'] as const;
const VALID_MATERIAL_MODES = ['MONTHLY_CURRICULUM', 'INLINE', 'TEMPLATE'] as const;
const VALID_INTERVAL_TYPES: readonly RollingIntervalType[] = [
  'PER_PENGAJIAN',
  'MINGGUAN',
  'BULANAN',
];

interface RollingProgramCreateDraft {
  name: string;
  description: string;
  organizationId: string;
  venuePlaceName: string;
  venueType: string;
  targetScope: RollingTargetScope;
  selectedClassIds: string[];
  selectedGenerationIds: string[];
  teacherSourceMode: 'INLINE' | 'TEMPLATE';
  teacherTemplateId: string;
  teacherRollingType: RollingIntervalType;
  teachersPerSession: number;
  teacherQueues: Array<{
    title: string;
    slots: Array<{
      teacherId: string | null;
      substituteId: string | null;
    }>;
  }>;
  materialSourceMode: 'MONTHLY_CURRICULUM' | 'INLINE' | 'TEMPLATE';
  materialTemplateId: string;
  materialRollingType: RollingIntervalType;
  itemsPerSession: number;
  materialQueues: Array<{
    title: string;
    slotIds: Array<string | null>;
  }>;
  savedAt: number;
}

interface TeacherOption {
  id: string;
  fullName: string;
  nickname?: string | null;
  avatarUrl?: string | null;
  organizationId?: string | null;
  organization?: { id: string; name: string; type: string } | null;
}

interface MaterialOption {
  id: string;
  title: string;
  creatorTierLevel: string;
  targetGeneration?: { id: string; name: string } | null;
}

interface InlineTeacherQueueState {
  title: string;
  slots: {
    teacher: TeacherOption | null;
    substitute: TeacherOption | null;
  }[];
}

interface InlineMaterialQueueState {
  title: string;
  slots: (MaterialOption | null)[];
}

interface UnifiedProgramFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  programToEdit?: any | null;
  referenceData: {
    classes: any[];
    generations: any[];
    materialRollings: any[];
    teacherRollings: any[];
    teachers?: TeacherOption[];
    materials?: MaterialOption[];
  } | null;
  scopedOrganizations?: RollingScopedOrganization[];
  userOrganizationId?: string | null;
  roleCodes?: string[];
  onSaved: (savedProgramId: string, openGeneratorAfter: boolean) => void;
}

const SCOPE_OPTIONS: { value: RollingTargetScope; label: string }[] = [
  { value: 'WILAYAH_UMUM', label: 'Umum' },
  { value: 'KELAS', label: 'Kelas' },
  { value: 'GENERASI', label: 'Jenjang' },
];

export default function UnifiedProgramFormModal({
  isOpen,
  onClose,
  programToEdit,
  referenceData,
  scopedOrganizations = [],
  userOrganizationId = null,
  roleCodes = [],
  onSaved,
}: UnifiedProgramFormModalProps) {
  const isEditMode = Boolean(programToEdit);
  const accent = useMemo(() => resolveRollingUiAccent(roleCodes), [roleCodes]);
  const modalRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Identitas & Sasaran
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [venuePlaceName, setVenuePlaceName] = useState('');
  const [venueType, setVenueType] = useState('MASJID');
  const [targetScope, setTargetScope] = useState<RollingTargetScope>('WILAYAH_UMUM');
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [selectedGenerationIds, setSelectedGenerationIds] = useState<string[]>([]);
  const [classSearch, setClassSearch] = useState('');

  // Pengajar
  const [teacherSourceMode, setTeacherSourceMode] = useState<'INLINE' | 'TEMPLATE'>('INLINE');
  const [teacherTemplateId, setTeacherTemplateId] = useState('');
  const [teacherRollingType, setTeacherRollingType] =
    useState<RollingIntervalType>('PER_PENGAJIAN');
  const [teachersPerSession, setTeachersPerSession] = useState<number>(1);
  const [teacherQueues, setTeacherQueues] = useState<InlineTeacherQueueState[]>([
    { title: 'Antrean #1', slots: [{ teacher: null, substitute: null }] },
    { title: 'Antrean #2', slots: [{ teacher: null, substitute: null }] },
  ]);

  // Materi
  const [materialSourceMode, setMaterialSourceMode] = useState<
    'MONTHLY_CURRICULUM' | 'INLINE' | 'TEMPLATE'
  >('MONTHLY_CURRICULUM');
  const [materialTemplateId, setMaterialTemplateId] = useState('');
  const [materialRollingType, setMaterialRollingType] =
    useState<RollingIntervalType>('PER_PENGAJIAN');
  const [itemsPerSession, setItemsPerSession] = useState<number>(1);
  const [materialQueues, setMaterialQueues] = useState<InlineMaterialQueueState[]>([
    { title: 'Antrean #1', slots: [null] },
    { title: 'Antrean #2', slots: [null] },
  ]);

  // Picker modal state
  const [teacherPickerTarget, setTeacherPickerTarget] = useState<{
    queueIdx: number;
    slotIdx: number;
    isSubstitute: boolean;
  } | null>(null);
  const [teacherSearchQuery, setTeacherSearchQuery] = useState('');
  const [includeAllUnitTeachers, setIncludeAllUnitTeachers] = useState(false);

  const [materialPickerTarget, setMaterialPickerTarget] = useState<{
    queueIdx: number;
    slotIdx: number;
  } | null>(null);
  const [materialSearchQuery, setMaterialSearchQuery] = useState('');

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const toast = useToast();
  const activeRoleCtx = useActiveRole();
  const storageUserId = activeRoleCtx?.userId;
  const canUseDraft = !isEditMode;

  const [hasHydratedDraft, setHasHydratedDraft] = useState(false);
  const [restoredDraftAt, setRestoredDraftAt] = useState<number | null>(null);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<number | null>(null);
  const freshBaselineRef = useRef<string>('');

  const serializeTeacherQueues = useCallback(
    (queues: InlineTeacherQueueState[]) =>
      queues.map((q) => ({
        title: q.title,
        slots: q.slots.map((sl) => ({
          teacherId: sl.teacher?.id || null,
          substituteId: sl.substitute?.id || null,
        })),
      })),
    []
  );

  const serializeMaterialQueues = useCallback(
    (queues: InlineMaterialQueueState[]) =>
      queues.map((q) => ({
        title: q.title,
        slotIds: q.slots.map((m) => m?.id || null),
      })),
    []
  );

  const buildProgramSnapshot = useCallback(
    (vals: {
      name: string;
      description: string;
      organizationId: string;
      venuePlaceName: string;
      venueType: string;
      targetScope: RollingTargetScope;
      selectedClassIds: string[];
      selectedGenerationIds: string[];
      teacherSourceMode: 'INLINE' | 'TEMPLATE';
      teacherTemplateId: string;
      teacherRollingType: RollingIntervalType;
      teachersPerSession: number;
      teacherQueues: Array<{
        title: string;
        slots: Array<{ teacherId: string | null; substituteId: string | null }>;
      }>;
      materialSourceMode: 'MONTHLY_CURRICULUM' | 'INLINE' | 'TEMPLATE';
      materialTemplateId: string;
      materialRollingType: RollingIntervalType;
      itemsPerSession: number;
      materialQueues: Array<{ title: string; slotIds: Array<string | null> }>;
    }) => JSON.stringify(vals),
    []
  );

  const isFormDirty = useMemo(() => {
    if (!isOpen || !canUseDraft || !hasHydratedDraft || !freshBaselineRef.current) {
      return false;
    }
    const currentSnapshot = buildProgramSnapshot({
      name,
      description,
      organizationId,
      venuePlaceName,
      venueType,
      targetScope,
      selectedClassIds,
      selectedGenerationIds,
      teacherSourceMode,
      teacherTemplateId,
      teacherRollingType,
      teachersPerSession,
      teacherQueues: serializeTeacherQueues(teacherQueues),
      materialSourceMode,
      materialTemplateId,
      materialRollingType,
      itemsPerSession,
      materialQueues: serializeMaterialQueues(materialQueues),
    });
    return currentSnapshot !== freshBaselineRef.current;
  }, [
    isOpen,
    canUseDraft,
    hasHydratedDraft,
    buildProgramSnapshot,
    serializeTeacherQueues,
    serializeMaterialQueues,
    name,
    description,
    organizationId,
    venuePlaceName,
    venueType,
    targetScope,
    selectedClassIds,
    selectedGenerationIds,
    teacherSourceMode,
    teacherTemplateId,
    teacherRollingType,
    teachersPerSession,
    teacherQueues,
    materialSourceMode,
    materialTemplateId,
    materialRollingType,
    itemsPerSession,
    materialQueues,
  ]);

  const persistDraftNow = useCallback(
    (silent = true) => {
      if (!canUseDraft) return false;
      const nowTs = Date.now();
      const res = writeDraft<RollingProgramCreateDraft>(
        ROLLING_PROGRAM_DRAFT_SCOPE,
        {
          name,
          description,
          organizationId,
          venuePlaceName,
          venueType,
          targetScope,
          selectedClassIds,
          selectedGenerationIds,
          teacherSourceMode,
          teacherTemplateId,
          teacherRollingType,
          teachersPerSession,
          teacherQueues: serializeTeacherQueues(teacherQueues),
          materialSourceMode,
          materialTemplateId,
          materialRollingType,
          itemsPerSession,
          materialQueues: serializeMaterialQueues(materialQueues),
          savedAt: nowTs,
        },
        storageUserId
      );
      if (res.ok) {
        setLastDraftSavedAt(nowTs);
        if (!silent) {
          toast.success('Draft program rolling disimpan sementara (berlaku 7 hari).');
        }
      }
      return res.ok;
    },
    [
      canUseDraft,
      name,
      description,
      organizationId,
      venuePlaceName,
      venueType,
      targetScope,
      selectedClassIds,
      selectedGenerationIds,
      teacherSourceMode,
      teacherTemplateId,
      teacherRollingType,
      teachersPerSession,
      teacherQueues,
      materialSourceMode,
      materialTemplateId,
      materialRollingType,
      itemsPerSession,
      materialQueues,
      serializeTeacherQueues,
      serializeMaterialQueues,
      storageUserId,
      toast,
    ]
  );

  const exitGuard = useUnsavedNavigationGuard({
    when: isOpen && canUseDraft && isFormDirty && !isPending,
    onSaveDraft: () => {
      persistDraftNow(false);
    },
    onDiscard: () => {
      removeDraft(ROLLING_PROGRAM_DRAFT_SCOPE, storageUserId);
      setRestoredDraftAt(null);
      setLastDraftSavedAt(null);
      toast.info('Draft program rolling baru dihapus.');
    },
  });

  const handleAttemptClose = useCallback(() => {
    if (isPending) return;
    exitGuard.requestExit(() => {
      onClose();
    });
  }, [isPending, exitGuard, onClose]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const hasSubPickerOpen = Boolean(teacherPickerTarget || materialPickerTarget);

  useBodyModalLock(isOpen && mounted);
  useFocusTrap(
    isOpen && mounted && !hasSubPickerOpen && !exitGuard.isExitModalOpen,
    modalRef,
    isPending ? undefined : handleAttemptClose
  );

  const classes = useMemo(() => referenceData?.classes || [], [referenceData]);
  const generations = useMemo(() => referenceData?.generations || [], [referenceData]);
  const teacherRollings = useMemo(
    () => referenceData?.teacherRollings || [],
    [referenceData]
  );
  const materialRollings = useMemo(
    () => referenceData?.materialRollings || [],
    [referenceData]
  );
  const allTeachers = useMemo(
    () => referenceData?.teachers || [],
    [referenceData]
  );
  const allMaterials = useMemo(
    () => referenceData?.materials || [],
    [referenceData]
  );

  // Init form values saat modal dibuka
  useEffect(() => {
    if (!isOpen) return;

    if (programToEdit) {
      setName(programToEdit.name || '');
      setDescription(programToEdit.description || '');
      setOrganizationId(
        programToEdit.organizationId ||
          programToEdit.organization?.id ||
          userOrganizationId ||
          scopedOrganizations[0]?.id ||
          ''
      );
      setVenuePlaceName(programToEdit.venuePlaceName || '');
      setVenueType(programToEdit.venueType || 'MASJID');
      setTargetScope(programToEdit.targetScope || 'WILAYAH_UMUM');

      setSelectedClassIds(
        programToEdit.targetClasses?.map((tc: any) => tc.classId || tc.class?.id).filter(Boolean) ||
          []
      );
      setSelectedGenerationIds(
        programToEdit.targetGenerations
          ?.map((tg: any) => tg.generationId || tg.generation?.id)
          .filter(Boolean) || []
      );

      // Pengajar
      const tr = programToEdit.teacherRolling;
      setTeacherSourceMode('INLINE');
      setTeacherTemplateId(programToEdit.teacherRollingId || '');
      if (tr) {
        const count = tr.teachersPerSession || 1;
        setTeacherRollingType(tr.rollingType || 'PER_PENGAJIAN');
        setTeachersPerSession(count);
        const mappedQ: InlineTeacherQueueState[] =
          tr.queues?.length >= 2
            ? tr.queues.map((q: any, idx: number) => {
                const slots = Array.from({ length: count }, () => ({
                  teacher: null as TeacherOption | null,
                  substitute: null as TeacherOption | null,
                }));
                q.items?.forEach((it: any) => {
                  if (it.slotIndex < count && it.teacher) {
                    slots[it.slotIndex] = {
                      teacher: {
                        id: it.teacher.id,
                        fullName: it.teacher.fullName,
                        nickname: it.teacher.nickname,
                        avatarUrl: it.teacher.avatarUrl,
                        organizationId: it.teacher.organizationId,
                        organization: it.teacher.organization,
                      },
                      substitute: it.substituteTeacher
                        ? {
                            id: it.substituteTeacher.id,
                            fullName: it.substituteTeacher.fullName,
                            nickname: it.substituteTeacher.nickname,
                            avatarUrl: it.substituteTeacher.avatarUrl,
                            organizationId: it.substituteTeacher.organizationId,
                            organization: it.substituteTeacher.organization,
                          }
                        : null,
                    };
                  }
                });
                return {
                  title: q.title || `Antrean #${idx + 1}`,
                  slots,
                };
              })
            : [
                { title: 'Antrean #1', slots: [{ teacher: null, substitute: null }] },
                { title: 'Antrean #2', slots: [{ teacher: null, substitute: null }] },
              ];
        setTeacherQueues(mappedQ);
      }

      // Materi (null = Kurikulum Bulanan Otomatis)
      const mr = programToEdit.materialRolling;
      if (!mr) {
        setMaterialSourceMode('MONTHLY_CURRICULUM');
        setMaterialTemplateId('');
        setMaterialRollingType('PER_PENGAJIAN');
        setItemsPerSession(1);
        setMaterialQueues([
          { title: 'Antrean #1', slots: [null] },
          { title: 'Antrean #2', slots: [null] },
        ]);
      } else {
        setMaterialSourceMode('INLINE');
        setMaterialTemplateId(mr.id);
        const mCount = mr.itemsPerSession || 1;
        setMaterialRollingType(mr.rollingType || 'PER_PENGAJIAN');
        setItemsPerSession(mCount);
        setMaterialQueues(
          mr.queues?.length >= 2
            ? mr.queues.map((q: any, idx: number) => {
                const slots: (MaterialOption | null)[] = Array(mCount).fill(null);
                q.items?.forEach((it: any) => {
                  if (it.slotIndex < mCount && it.material) {
                    slots[it.slotIndex] = {
                      id: it.material.id,
                      title: it.material.title,
                      creatorTierLevel: it.material.creatorTierLevel,
                      targetGeneration: it.material.targetGeneration,
                    };
                  }
                });
                return { title: q.title || `Antrean #${idx + 1}`, slots };
              })
            : [
                { title: 'Antrean #1', slots: Array(mCount).fill(null) },
                { title: 'Antrean #2', slots: Array(mCount).fill(null) },
              ]
        );
      }
    } else {
      const defaultOrgId =
        (userOrganizationId &&
          scopedOrganizations.some((o) => o.id === userOrganizationId) &&
          userOrganizationId) ||
        scopedOrganizations[0]?.id ||
        userOrganizationId ||
        '';
      const defaultTeacherTplId = teacherRollings[0]?.id || '';
      const defaultMatTplId = materialRollings[0]?.id || '';
      const defaultTeacherQueues: InlineTeacherQueueState[] = [
        { title: 'Antrean #1', slots: [{ teacher: null, substitute: null }] },
        { title: 'Antrean #2', slots: [{ teacher: null, substitute: null }] },
      ];
      const defaultMaterialQueues: InlineMaterialQueueState[] = [
        { title: 'Antrean #1', slots: [null] },
        { title: 'Antrean #2', slots: [null] },
      ];

      freshBaselineRef.current = buildProgramSnapshot({
        name: '',
        description: '',
        organizationId: defaultOrgId,
        venuePlaceName: '',
        venueType: 'MASJID',
        targetScope: 'WILAYAH_UMUM',
        selectedClassIds: [],
        selectedGenerationIds: [],
        teacherSourceMode: 'INLINE',
        teacherTemplateId: defaultTeacherTplId,
        teacherRollingType: 'PER_PENGAJIAN',
        teachersPerSession: 1,
        teacherQueues: serializeTeacherQueues(defaultTeacherQueues),
        materialSourceMode: 'MONTHLY_CURRICULUM',
        materialTemplateId: defaultMatTplId,
        materialRollingType: 'PER_PENGAJIAN',
        itemsPerSession: 1,
        materialQueues: serializeMaterialQueues(defaultMaterialQueues),
      });

      const savedDraft = readDraft<RollingProgramCreateDraft>(
        ROLLING_PROGRAM_DRAFT_SCOPE,
        storageUserId,
        undefined,
        DRAFT_TTL_MS.ROLLING_PROGRAM_CREATE
      );

      if (savedDraft) {
        const allowedOrgIds = scopedOrganizations.map((o) => o.id);
        const allowedClassIds = classes.map((c: any) => c.id);
        const allowedGenIds = generations.map((g: any) => g.id);
        const allowedTeacherTplIds = teacherRollings.map((t: any) => t.id);
        const allowedMatTplIds = materialRollings.map((m: any) => m.id);

        setName(typeof savedDraft.name === 'string' ? savedDraft.name : '');
        setDescription(typeof savedDraft.description === 'string' ? savedDraft.description : '');
        setOrganizationId(
          isValidIdInList(savedDraft.organizationId, allowedOrgIds)
            ? savedDraft.organizationId
            : defaultOrgId
        );
        setVenuePlaceName(
          typeof savedDraft.venuePlaceName === 'string' ? savedDraft.venuePlaceName : ''
        );
        setVenueType(typeof savedDraft.venueType === 'string' ? savedDraft.venueType : 'MASJID');
        setTargetScope(
          isOneOf(savedDraft.targetScope, VALID_PROGRAM_SCOPES)
            ? savedDraft.targetScope
            : 'WILAYAH_UMUM'
        );
        setSelectedClassIds(filterValidIds(savedDraft.selectedClassIds, allowedClassIds));
        setSelectedGenerationIds(filterValidIds(savedDraft.selectedGenerationIds, allowedGenIds));

        setTeacherSourceMode(
          isOneOf(savedDraft.teacherSourceMode, VALID_TEACHER_MODES)
            ? savedDraft.teacherSourceMode
            : 'INLINE'
        );
        setTeacherTemplateId(
          isValidIdInList(savedDraft.teacherTemplateId, allowedTeacherTplIds)
            ? savedDraft.teacherTemplateId
            : defaultTeacherTplId
        );
        setTeacherRollingType(
          isOneOf(savedDraft.teacherRollingType, VALID_INTERVAL_TYPES)
            ? savedDraft.teacherRollingType
            : 'PER_PENGAJIAN'
        );
        const nextTeachersPerSession =
          typeof savedDraft.teachersPerSession === 'number' &&
          savedDraft.teachersPerSession >= 1 &&
          savedDraft.teachersPerSession <= 4
            ? savedDraft.teachersPerSession
            : 1;
        setTeachersPerSession(nextTeachersPerSession);

        if (Array.isArray(savedDraft.teacherQueues) && savedDraft.teacherQueues.length >= 2) {
          setTeacherQueues(
            savedDraft.teacherQueues.map((q, idx) => ({
              title: typeof q.title === 'string' && q.title.trim() ? q.title : `Antrean #${idx + 1}`,
              slots: Array.from({ length: nextTeachersPerSession }, (_, sIdx) => {
                const rawSlot = q.slots?.[sIdx];
                return {
                  teacher: rawSlot?.teacherId
                    ? allTeachers.find((t) => t.id === rawSlot.teacherId) || null
                    : null,
                  substitute: rawSlot?.substituteId
                    ? allTeachers.find((t) => t.id === rawSlot.substituteId) || null
                    : null,
                };
              }),
            }))
          );
        } else {
          setTeacherQueues(defaultTeacherQueues);
        }

        setMaterialSourceMode(
          isOneOf(savedDraft.materialSourceMode, VALID_MATERIAL_MODES)
            ? savedDraft.materialSourceMode
            : 'MONTHLY_CURRICULUM'
        );
        setMaterialTemplateId(
          isValidIdInList(savedDraft.materialTemplateId, allowedMatTplIds)
            ? savedDraft.materialTemplateId
            : defaultMatTplId
        );
        setMaterialRollingType(
          isOneOf(savedDraft.materialRollingType, VALID_INTERVAL_TYPES)
            ? savedDraft.materialRollingType
            : 'PER_PENGAJIAN'
        );
        const nextItemsPerSession =
          typeof savedDraft.itemsPerSession === 'number' &&
          savedDraft.itemsPerSession >= 1 &&
          savedDraft.itemsPerSession <= 3
            ? savedDraft.itemsPerSession
            : 1;
        setItemsPerSession(nextItemsPerSession);

        if (Array.isArray(savedDraft.materialQueues) && savedDraft.materialQueues.length >= 2) {
          setMaterialQueues(
            savedDraft.materialQueues.map((q, idx) => ({
              title: typeof q.title === 'string' && q.title.trim() ? q.title : `Antrean #${idx + 1}`,
              slots: Array.from({ length: nextItemsPerSession }, (_, sIdx) => {
                const matId = q.slotIds?.[sIdx];
                return matId ? allMaterials.find((m) => m.id === matId) || null : null;
              }),
            }))
          );
        } else {
          setMaterialQueues(defaultMaterialQueues);
        }

        const ts = typeof savedDraft.savedAt === 'number' ? savedDraft.savedAt : Date.now();
        setRestoredDraftAt(ts);
        setLastDraftSavedAt(ts);
      } else {
        setName('');
        setDescription('');
        setOrganizationId(defaultOrgId);
        setVenuePlaceName('');
        setVenueType('MASJID');
        setTargetScope('WILAYAH_UMUM');
        setSelectedClassIds([]);
        setSelectedGenerationIds([]);
        setTeacherSourceMode('INLINE');
        setTeacherTemplateId(defaultTeacherTplId);
        setTeacherRollingType('PER_PENGAJIAN');
        setTeachersPerSession(1);
        setTeacherQueues(defaultTeacherQueues);
        setMaterialSourceMode('MONTHLY_CURRICULUM');
        setMaterialTemplateId(defaultMatTplId);
        setMaterialRollingType('PER_PENGAJIAN');
        setItemsPerSession(1);
        setMaterialQueues(defaultMaterialQueues);
        setRestoredDraftAt(null);
        setLastDraftSavedAt(null);
      }
      setHasHydratedDraft(true);
    }

    if (programToEdit) {
      freshBaselineRef.current = '';
      setHasHydratedDraft(false);
      setRestoredDraftAt(null);
      setLastDraftSavedAt(null);
    }

    setClassSearch('');
    setTeacherPickerTarget(null);
    setMaterialPickerTarget(null);
    setErrorMessage(null);
  }, [
    isOpen,
    programToEdit,
    userOrganizationId,
    scopedOrganizations,
    teacherRollings,
    materialRollings,
    classes,
    generations,
    allTeachers,
    allMaterials,
    storageUserId,
    buildProgramSnapshot,
    serializeTeacherQueues,
    serializeMaterialQueues,
  ]);

  // Auto-save debounced (~300ms) untuk form Buat Program Rolling Baru
  useEffect(() => {
    if (!isOpen || !canUseDraft || !hasHydratedDraft || isPending) return;
    if (!isFormDirty) {
      removeDraft(ROLLING_PROGRAM_DRAFT_SCOPE, storageUserId);
      setLastDraftSavedAt(null);
      return;
    }

    const timer = setTimeout(() => {
      persistDraftNow(true);
    }, 300);

    return () => clearTimeout(timer);
  }, [
    isOpen,
    canUseDraft,
    hasHydratedDraft,
    isPending,
    isFormDirty,
    storageUserId,
    persistDraftNow,
  ]);

  const allowedOrgIds = useMemo(
    () => computeAllowedOrgSet(organizationId, scopedOrganizations),
    [organizationId, scopedOrganizations]
  );

  const selectedOrgObj = useMemo(
    () => scopedOrganizations.find((o) => o.id === organizationId) || null,
    [scopedOrganizations, organizationId]
  );

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    return classes.filter((c) => {
      if (allowedOrgIds && !allowedOrgIds.has(c.organizationId)) {
        return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.generation?.name || '').toLowerCase().includes(q) ||
        (c.organization?.name || '').toLowerCase().includes(q)
      );
    });
  }, [classes, allowedOrgIds, classSearch]);

  const scopedTeachers = useMemo(() => {
    if (!allowedOrgIds) return allTeachers;
    return allTeachers.filter(
      (t) => t.organizationId && allowedOrgIds.has(t.organizationId)
    );
  }, [allTeachers, allowedOrgIds]);

  const pickerCandidateTeachers = useMemo(() => {
    const pool =
      includeAllUnitTeachers || scopedTeachers.length === 0
        ? allTeachers
        : scopedTeachers;
    const q = teacherSearchQuery.trim().toLowerCase();
    return pool.filter((t) => !q || matchesNameQuery(t, q));
  }, [
    includeAllUnitTeachers,
    scopedTeachers,
    allTeachers,
    teacherSearchQuery,
  ]);

  const pickerCandidateMaterials = useMemo(() => {
    const q = materialSearchQuery.trim().toLowerCase();
    return allMaterials.filter(
      (m) =>
        !q ||
        m.title.toLowerCase().includes(q) ||
        (m.targetGeneration?.name || '').toLowerCase().includes(q)
    );
  }, [allMaterials, materialSearchQuery]);

  const handleOrgChange = (nextOrgId: string) => {
    setOrganizationId(nextOrgId);
    const nextAllowed = computeAllowedOrgSet(nextOrgId, scopedOrganizations);
    if (nextAllowed) {
      setSelectedClassIds((prev) =>
        prev.filter((id) => {
          const cls = classes.find((c) => c.id === id);
          return Boolean(cls && nextAllowed.has(cls.organizationId));
        })
      );
    }
  };

  // Teacher Queue helpers
  const handleTeachersPerSessionChange = (newCount: number) => {
    setTeachersPerSession(newCount);
    setTeacherQueues((prev) =>
      prev.map((q) => {
        const nextSlots = [...q.slots];
        while (nextSlots.length < newCount) {
          nextSlots.push({ teacher: null, substitute: null });
        }
        if (nextSlots.length > newCount) {
          nextSlots.length = newCount;
        }
        return { ...q, slots: nextSlots };
      })
    );
  };

  const handleMoveTeacherQueue = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= teacherQueues.length) return;
    setTeacherQueues((prev) => {
      const next = [...prev];
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      return next.map((q, i) => ({
        ...q,
        title: q.title.startsWith('Antrean #') ? `Antrean #${i + 1}` : q.title,
      }));
    });
  };

  const handleShuffleTeacherQueues = () => {
    setTeacherQueues((prev) =>
      shuffleFisherYates(prev).map((q, i) => ({
        ...q,
        title: q.title.startsWith('Antrean #') ? `Antrean #${i + 1}` : q.title,
      }))
    );
  };

  const handleMoveMaterialQueue = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= materialQueues.length) return;
    setMaterialQueues((prev) => {
      const next = [...prev];
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      return next.map((q, i) => ({
        ...q,
        title: q.title.startsWith('Antrean #') ? `Antrean #${i + 1}` : q.title,
      }));
    });
  };

  const handleSubmit = (openGeneratorAfter: boolean) => {
    setErrorMessage(null);

    if (!name.trim()) {
      setErrorMessage('Nama program pengajian wajib diisi.');
      return;
    }
    if (!venuePlaceName.trim()) {
      setErrorMessage('Nama tempat / masjid pelaksanaan wajib diisi.');
      return;
    }
    if (targetScope === 'KELAS' && selectedClassIds.length === 0) {
      setErrorMessage('Pilih minimal satu kelas sasaran.');
      return;
    }
    if (targetScope === 'GENERASI' && selectedGenerationIds.length === 0) {
      setErrorMessage('Pilih minimal satu jenjang usia santri.');
      return;
    }

    if (teacherSourceMode === 'TEMPLATE' && !teacherTemplateId) {
      setErrorMessage('Pilih salah satu template Ustadz dari Pustaka.');
      return;
    }

    if (teacherSourceMode === 'INLINE') {
      if (teacherQueues.length < 2) {
        setErrorMessage('Rotasi Ustadz minimal harus memiliki 2 antrean giliran.');
        return;
      }
      for (let i = 0; i < teacherQueues.length; i++) {
        for (let s = 0; s < teachersPerSession; s++) {
          if (!teacherQueues[i].slots[s]?.teacher) {
            setErrorMessage(
              `Antrean Ustadz #${i + 1} (Slot ${s + 1}) belum dipilih.`
            );
            return;
          }
        }
      }
    }

    if (materialSourceMode === 'TEMPLATE' && !materialTemplateId) {
      setErrorMessage('Pilih salah satu template Materi dari Pustaka.');
      return;
    }

    if (materialSourceMode === 'INLINE') {
      for (let i = 0; i < materialQueues.length; i++) {
        if (!materialQueues[i].slots.some(Boolean)) {
          setErrorMessage(`Antrean materi #${i + 1} belum memilih materi.`);
          return;
        }
      }
    }

    const payload: UnifiedProgramInput = {
      programId: programToEdit?.id || null,
      name: name.trim(),
      description: description.trim() || null,
      organizationId: organizationId || null,
      targetScope,
      classIds: targetScope === 'KELAS' ? selectedClassIds : [],
      generationIds: targetScope === 'GENERASI' ? selectedGenerationIds : [],
      venuePlaceName: venuePlaceName.trim(),
      venueType,
      teacherSourceMode,
      teacherRollingId: teacherSourceMode === 'TEMPLATE' ? teacherTemplateId : null,
      inlineTeacherConfig:
        teacherSourceMode === 'INLINE'
          ? {
              rollingType: teacherRollingType,
              teachersPerSession,
              queues: teacherQueues.map((q) => ({
                title: q.title,
                items: q.slots
                  .slice(0, teachersPerSession)
                  .map((s, sIdx) => ({
                    slotIndex: sIdx,
                    teacherId: s.teacher!.id,
                    substituteTeacherId: s.substitute?.id || null,
                  })),
              })),
            }
          : undefined,
      materialSourceMode,
      materialRollingId:
        materialSourceMode === 'TEMPLATE' ? materialTemplateId : null,
      inlineMaterialConfig:
        materialSourceMode === 'INLINE'
          ? {
              rollingType: materialRollingType,
              itemsPerSession,
              queues: materialQueues.map((q) => ({
                title: q.title,
                items: q.slots
                  .map((m, sIdx) =>
                    m ? { slotIndex: sIdx, materialId: m.id } : null
                  )
                  .filter(Boolean) as { slotIndex: number; materialId: string }[],
              })),
            }
          : undefined,
    };

    startTransition(async () => {
      const res = await saveUnifiedRollingProgram(payload);
      if (res.error) {
        setErrorMessage(res.error);
      } else if (res.data) {
        if (canUseDraft) {
          removeDraft(ROLLING_PROGRAM_DRAFT_SCOPE, storageUserId);
          exitGuard.allowImmediateNavigation();
        }
        onSaved(res.data.id, openGeneratorAfter);
      }
    });
  };

  if (!isOpen || !mounted) return null;

  const showOrgSelector = scopedOrganizations.length > 1;

  return createPortal(
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="unified-program-title"
        className="!mt-0 fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150"
        onClick={(e) => {
          if (e.target === e.currentTarget && !isPending && !hasSubPickerOpen) {
            handleAttemptClose();
          }
        }}
      >
        <div
          ref={modalRef}
          tabIndex={-1}
          className="w-full max-w-3xl bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200/90 flex flex-col max-h-[93dvh] sm:max-h-[89dvh] overflow-hidden outline-none animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        >
          {/* Header */}
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="unified-program-title"
                  className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight"
                >
                  {isEditMode ? 'Edit Program Rolling' : 'Buat Program Rolling'}
                </h2>
                {!showOrgSelector && selectedOrgObj && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-slate-500" />
                    {getTierLabelId(selectedOrgObj.type)} · {selectedOrgObj.name}
                  </span>
                )}
                {canUseDraft && isFormDirty && lastDraftSavedAt && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                    <BookmarkCheck className="w-3 h-3 text-teal-600" />
                    Draft • {formatDraftSavedTime(lastDraftSavedAt)}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Atur kegiatan, rotasi ustadz, serta materi dalam 1 formulir terpadu.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAttemptClose}
              disabled={isPending}
              aria-label="Tutup form program"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {canUseDraft && restoredDraftAt && (
            <div className="px-4 sm:px-6 py-2.5 bg-amber-50/90 border-b border-amber-200/80 flex items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <RotateCcw className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="font-medium truncate">
                  Draft program rolling sebelumnya dipulihkan
                  {formatDraftSavedTime(restoredDraftAt)
                    ? ` (pukul ${formatDraftSavedTime(restoredDraftAt)})`
                    : ''}
                  .
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  removeDraft(ROLLING_PROGRAM_DRAFT_SCOPE, storageUserId);
                  setRestoredDraftAt(null);
                  setLastDraftSavedAt(null);
                  const parsedFresh = JSON.parse(freshBaselineRef.current || '{}');
                  setName(parsedFresh.name ?? '');
                  setDescription(parsedFresh.description ?? '');
                  setOrganizationId(parsedFresh.organizationId ?? '');
                  setVenuePlaceName('');
                  setVenueType('MASJID');
                  setTargetScope('WILAYAH_UMUM');
                  setSelectedClassIds([]);
                  setSelectedGenerationIds([]);
                  setTeacherSourceMode('INLINE');
                  setTeacherTemplateId(parsedFresh.teacherTemplateId ?? '');
                  setTeacherRollingType('PER_PENGAJIAN');
                  setTeachersPerSession(1);
                  setTeacherQueues([
                    { title: 'Antrean #1', slots: [{ teacher: null, substitute: null }] },
                    { title: 'Antrean #2', slots: [{ teacher: null, substitute: null }] },
                  ]);
                  setMaterialSourceMode('MONTHLY_CURRICULUM');
                  setMaterialTemplateId(parsedFresh.materialTemplateId ?? '');
                  setMaterialRollingType('PER_PENGAJIAN');
                  setItemsPerSession(1);
                  setMaterialQueues([
                    { title: 'Antrean #1', slots: [null] },
                    { title: 'Antrean #2', slots: [null] },
                  ]);
                  toast.info('Draft program rolling dihapus, form dikembalikan ke awal.');
                }}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs cursor-pointer shrink-0"
              >
                Hapus Draft
              </button>
            </div>
          )}

          {/* Form Scrollable Body */}
          <div className="flex-1 overflow-y-auto bg-white divide-y divide-slate-100">
            {/* Section 1: Kegiatan & Sasaran */}
            <div className="px-4 sm:px-6 py-4 space-y-3.5">
              <span className="block text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                1. Kegiatan &amp; Sasaran Peserta
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className={ROLLING_FIELD_LABEL_CLASS}>
                    Nama Program Pengajian <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Mis. Pengajian Rutin Remaja Malam Senin"
                    className={`${ROLLING_FIELD_INPUT_CLASS} font-semibold ${accent.inputFocus}`}
                  />
                </div>

                {showOrgSelector && (
                  <div className="sm:col-span-2">
                    <label className={ROLLING_FIELD_LABEL_CLASS}>
                      Unit Wilayah Pelaksana
                    </label>
                    <select
                      value={organizationId}
                      onChange={(e) => handleOrgChange(e.target.value)}
                      className={`${ROLLING_FIELD_SELECT_CLASS} ${accent.inputFocus}`}
                    >
                      {scopedOrganizations.map((org) => (
                        <option key={org.id} value={org.id}>
                          {getTierLabelId(org.type)} — {org.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className={ROLLING_FIELD_LABEL_CLASS}>
                    Tempat Bawaan <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={venuePlaceName}
                    onChange={(e) => setVenuePlaceName(e.target.value)}
                    placeholder="Mis. Masjid Baitul Makmur"
                    className={`${ROLLING_FIELD_INPUT_CLASS} ${accent.inputFocus}`}
                  />
                </div>

                <div>
                  <label className={ROLLING_FIELD_LABEL_CLASS}>Tipe Lokasi</label>
                  <select
                    value={venueType}
                    onChange={(e) => setVenueType(e.target.value)}
                    className={`${ROLLING_FIELD_SELECT_CLASS} ${accent.inputFocus}`}
                  >
                    <option value="MASJID">Masjid / Musholla</option>
                    <option value="AULA">Aula</option>
                    <option value="RUMAH">Rumah Binaan</option>
                    <option value="LAINNYA">Lainnya</option>
                  </select>
                </div>
              </div>

              {/* Target Scope */}
              <div className="space-y-2 pt-1">
                <span className={ROLLING_FIELD_LABEL_CLASS}>Sasaran Peserta</span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/60">
                  {SCOPE_OPTIONS.map((opt) => {
                    const active = targetScope === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setTargetScope(opt.value)}
                        className={`min-h-[38px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          active
                            ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {targetScope === 'WILAYAH_UMUM' && (
                  <p className="text-xs text-slate-500 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/70">
                    Terbuka untuk seluruh santri &amp; jamaah di{' '}
                    <span className="font-semibold text-slate-700">
                      {selectedOrgObj?.name || 'unit pelaksana'}
                    </span>
                    .
                  </p>
                )}

                {targetScope === 'KELAS' && (
                  <div className="space-y-2">
                    {classes.length > 4 && (
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={classSearch}
                          onChange={(e) => setClassSearch(e.target.value)}
                          placeholder="Cari nama kelas atau jenjang..."
                          className={`${ROLLING_FIELD_INPUT_CLASS} pl-9 ${accent.inputFocus}`}
                        />
                      </div>
                    )}

                    <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/40 divide-y divide-slate-100">
                      {filteredClasses.length === 0 ? (
                        <div className="p-3 text-center text-xs text-slate-500">
                          Belum ada kelas di unit wilayah ini.
                        </div>
                      ) : (
                        filteredClasses.map((cls) => {
                          const checked = selectedClassIds.includes(cls.id);
                          const count = cls.studentCount ?? 0;
                          return (
                            <button
                              key={cls.id}
                              type="button"
                              onClick={() =>
                                setSelectedClassIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== cls.id)
                                    : [...prev, cls.id]
                                )
                              }
                              className={`w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer ${
                                checked ? 'bg-white' : 'hover:bg-white/70'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                                    checked
                                      ? accent.activePill
                                      : 'bg-white border-slate-300'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" />}
                                </span>
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                                    {cls.name}
                                  </div>
                                  <div className="text-xs text-slate-500 truncate">
                                    {[cls.generation?.name, cls.organization?.name]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                </div>
                              </div>
                              <span
                                className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-semibold ${
                                  count > 0
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-500 border border-slate-200'
                                }`}
                              >
                                {count} Santri
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {targetScope === 'GENERASI' && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {generations.map((gen) => {
                      const active = selectedGenerationIds.includes(gen.id);
                      return (
                        <button
                          key={gen.id}
                          type="button"
                          onClick={() =>
                            setSelectedGenerationIds((prev) =>
                              active
                                ? prev.filter((id) => id !== gen.id)
                                : [...prev, gen.id]
                            )
                          }
                          className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer ${
                            active
                              ? accent.softBadge
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                          }`}
                        >
                          <span className="truncate">{gen.name}</span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Section 2: Rotasi Ustadz Inline (+ Acak Urutan & Opsional Muat Template) */}
            <div className="px-4 sm:px-6 py-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Users className={`w-4 h-4 ${accent.iconColor}`} />
                    2. Urutan Rotasi Ustadz
                  </span>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tambahkan minimal 2 antrean giliran ustadz (atau muat dari pustaka template).
                  </p>
                </div>

                {teacherRollings.length > 0 && (
                  <div className="inline-flex p-0.5 rounded-xl bg-slate-100 border border-slate-200/70">
                    <button
                      type="button"
                      onClick={() => setTeacherSourceMode('INLINE')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        teacherSourceMode === 'INLINE'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Susun Langsung
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeacherSourceMode('TEMPLATE')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        teacherSourceMode === 'TEMPLATE'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Pakai Template
                    </button>
                  </div>
                )}
              </div>

              {teacherSourceMode === 'TEMPLATE' ? (
                <select
                  value={teacherTemplateId}
                  onChange={(e) => setTeacherTemplateId(e.target.value)}
                  className={`${ROLLING_FIELD_SELECT_CLASS} font-semibold ${accent.inputFocus}`}
                >
                  <option value="">-- Pilih Template Ustadz --</option>
                  {teacherRollings.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.queues?.length || 0} Antrean · {t.rollingType})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className={ROLLING_FIELD_LABEL_CLASS}>Pola Pergantian</label>
                      <select
                        value={teacherRollingType}
                        onChange={(e) =>
                          setTeacherRollingType(e.target.value as RollingIntervalType)
                        }
                        className={`${ROLLING_FIELD_SELECT_CLASS} font-semibold ${accent.inputFocus}`}
                      >
                        <option value="PER_PENGAJIAN">Per Pengajian (Tiap Sesi)</option>
                        <option value="MINGGUAN">Mingguan (Tiap Pekan)</option>
                        <option value="BULANAN">Bulanan (Tiap Bulan)</option>
                      </select>
                    </div>

                    <div>
                      <label className={ROLLING_FIELD_LABEL_CLASS}>
                        Jumlah Ustadz / Sesi
                      </label>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/70">
                        {[1, 2, 3].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => handleTeachersPerSessionChange(cnt)}
                            className={`min-h-[34px] rounded-lg text-xs font-bold cursor-pointer ${
                              teachersPerSession === cnt
                                ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                                : 'text-slate-600'
                            }`}
                          >
                            {cnt} Ustadz
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Toolbar Susunan + Acak Urutan */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">
                      {teacherQueues.length} Antrean Giliran
                    </span>
                    <button
                      type="button"
                      onClick={handleShuffleTeacherQueues}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-800 text-xs font-bold cursor-pointer active:scale-95 transition-all"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      <span>Acak Urutan</span>
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                    {teacherQueues.map((q, qIdx) => (
                      <div key={qIdx} className="p-3 bg-white space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-lg border text-xs font-bold ${accent.softBadge}`}
                          >
                            Antrean #{qIdx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleMoveTeacherQueue(qIdx, -1)}
                              disabled={qIdx === 0}
                              aria-label="Naikkan urutan"
                              className="min-w-[34px] min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-white text-slate-700 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveTeacherQueue(qIdx, 1)}
                              disabled={qIdx === teacherQueues.length - 1}
                              aria-label="Turunkan urutan"
                              className="min-w-[34px] min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-white text-slate-700 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            {teacherQueues.length > 2 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setTeacherQueues((prev) =>
                                    prev.filter((_, i) => i !== qIdx)
                                  )
                                }
                                aria-label="Hapus antrean"
                                className="min-w-[34px] min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:text-rose-600 text-slate-500 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {Array.from({ length: teachersPerSession }).map(
                            (_, sIdx) => {
                              const slot = q.slots[sIdx] || {
                                teacher: null,
                                substitute: null,
                              };
                              return (
                                <div
                                  key={sIdx}
                                  className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTeacherSearchQuery('');
                                        setTeacherPickerTarget({
                                          queueIdx: qIdx,
                                          slotIdx: sIdx,
                                          isSubstitute: false,
                                        });
                                      }}
                                      className="flex-1 text-left min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-xs font-semibold text-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                                    >
                                      <span className="truncate">
                                        {slot.teacher
                                          ? getBaseDisplayName(slot.teacher)
                                          : `Pilih Ustadz ${
                                              teachersPerSession > 1
                                                ? `#${sIdx + 1}`
                                                : ''
                                            }...`}
                                      </span>
                                      <UserPlus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    </button>
                                  </div>

                                  {slot.teacher && (
                                    <div className="flex items-center justify-between text-xs px-1">
                                      {slot.substitute ? (
                                        <>
                                          <span className="text-amber-700 font-medium flex items-center gap-1 truncate">
                                            <UserCheck className="w-3 h-3 shrink-0" />
                                            Badal: {getBaseDisplayName(slot.substitute)}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setTeacherQueues((prev) =>
                                                prev.map((row, rI) =>
                                                  rI === qIdx
                                                    ? {
                                                        ...row,
                                                        slots: row.slots.map(
                                                          (sl, slI) =>
                                                            slI === sIdx
                                                              ? {
                                                                  ...sl,
                                                                  substitute: null,
                                                                }
                                                              : sl
                                                        ),
                                                      }
                                                    : row
                                                )
                                              )
                                            }
                                            className="text-slate-500 hover:text-rose-600 font-semibold shrink-0 ml-2 cursor-pointer"
                                          >
                                            Hapus
                                          </button>
                                        </>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setTeacherSearchQuery('');
                                            setTeacherPickerTarget({
                                              queueIdx: qIdx,
                                              slotIdx: sIdx,
                                              isSubstitute: true,
                                            });
                                          }}
                                          className="text-slate-500 hover:text-amber-700 font-medium cursor-pointer"
                                        >
                                          + Badal cadangan (opsional)
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            }
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setTeacherQueues((prev) => [
                        ...prev,
                        {
                          title: `Antrean #${prev.length + 1}`,
                          slots: Array.from(
                            { length: teachersPerSession },
                            () => ({ teacher: null, substitute: null })
                          ),
                        },
                      ])
                    }
                    className="w-full min-h-[42px] rounded-xl border border-dashed border-slate-300 hover:border-slate-400 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah Antrean Ustadz (#{teacherQueues.length + 1})</span>
                  </button>
                </div>
              )}
            </div>

            {/* Section 3: Materi Kajian (Opsional — Default Kurikulum Bulanan) */}
            <div className="px-4 sm:px-6 py-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <BookOpen className={`w-4 h-4 ${accent.iconColor}`} />
                  3. Materi Kajian
                </span>
                <span className="text-xs text-slate-500">Opsional jika pakai target bulanan</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMaterialSourceMode('MONTHLY_CURRICULUM')}
                  className={`p-3 rounded-xl border text-left space-y-1 cursor-pointer transition-all ${
                    materialSourceMode === 'MONTHLY_CURRICULUM'
                      ? accent.softBadge
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs sm:text-sm font-bold text-slate-900">
                      Kurikulum Bulanan Otomatis
                    </span>
                    {materialSourceMode === 'MONTHLY_CURRICULUM' && (
                      <Check className="w-4 h-4 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    Materi tiap sesi otomatis mengikuti target kurikulum bulanan berjalan.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setMaterialSourceMode('INLINE')}
                  className={`p-3 rounded-xl border text-left space-y-1 cursor-pointer transition-all ${
                    materialSourceMode !== 'MONTHLY_CURRICULUM'
                      ? accent.softBadge
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs sm:text-sm font-bold text-slate-900">
                      Putar Silabus / Kitab Khusus
                    </span>
                    {materialSourceMode !== 'MONTHLY_CURRICULUM' && (
                      <Check className="w-4 h-4 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    Susun daftar kitab bergilir langsung atau pakai template dari Pustaka.
                  </p>
                </button>
              </div>

              {materialSourceMode !== 'MONTHLY_CURRICULUM' && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex p-0.5 rounded-lg bg-white border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setMaterialSourceMode('INLINE')}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                          materialSourceMode === 'INLINE'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600'
                        }`}
                      >
                        Susun Silabus Langsung
                      </button>
                      {materialRollings.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setMaterialSourceMode('TEMPLATE')}
                          className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                            materialSourceMode === 'TEMPLATE'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600'
                          }`}
                        >
                          Pakai Template Materi
                        </button>
                      )}
                    </div>

                    {materialSourceMode === 'INLINE' && (
                      <select
                        value={materialRollingType}
                        onChange={(e) =>
                          setMaterialRollingType(
                            e.target.value as RollingIntervalType
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                      >
                        <option value="PER_PENGAJIAN">Ganti Tiap Sesi</option>
                        <option value="MINGGUAN">Ganti Mingguan</option>
                        <option value="BULANAN">Ganti Bulanan</option>
                      </select>
                    )}
                  </div>

                  {materialSourceMode === 'TEMPLATE' ? (
                    <select
                      value={materialTemplateId}
                      onChange={(e) => setMaterialTemplateId(e.target.value)}
                      className={`${ROLLING_FIELD_SELECT_CLASS} bg-white font-semibold`}
                    >
                      <option value="">-- Pilih Template Materi --</option>
                      {materialRollings.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.queues?.length || 0} Antrean · {m.rollingType})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="space-y-2">
                      {materialQueues.map((q, qIdx) => (
                        <div
                          key={qIdx}
                          className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMaterialSearchQuery('');
                              setMaterialPickerTarget({ queueIdx: qIdx, slotIdx: 0 });
                            }}
                            className="flex-1 text-left text-xs font-semibold text-slate-800 truncate cursor-pointer"
                          >
                            <span className="text-slate-400 mr-1.5">
                              #{qIdx + 1}
                            </span>
                            {q.slots[0] ? (
                              <span>{q.slots[0].title}</span>
                            ) : (
                              <span className="text-slate-400">
                                Klik untuk pilih materi...
                              </span>
                            )}
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveMaterialQueue(qIdx, -1)}
                              disabled={qIdx === 0}
                              className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveMaterialQueue(qIdx, 1)}
                              disabled={qIdx === materialQueues.length - 1}
                              className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            {materialQueues.length > 2 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setMaterialQueues((prev) =>
                                    prev.filter((_, i) => i !== qIdx)
                                  )
                                }
                                className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() =>
                          setMaterialQueues((prev) => [
                            ...prev,
                            {
                              title: `Antrean #${prev.length + 1}`,
                              slots: Array(itemsPerSession).fill(null),
                            },
                          ])
                        }
                        className="w-full min-h-[38px] rounded-xl border border-dashed border-slate-300 bg-white text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        + Tambah Materi (#{materialQueues.length + 1})
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {errorMessage && (
            <div className="px-4 sm:px-6 py-2.5 border-t border-slate-100 bg-white">
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            </div>
          )}

          {/* Sticky Footer */}
          <div className="border-t border-slate-200/80 bg-white px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shrink-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <span className="text-xs text-slate-500">
                {teacherSourceMode === 'INLINE'
                  ? `${teacherQueues.length} Giliran Ustadz`
                  : 'Template Ustadz'}{' '}
                ·{' '}
                {materialSourceMode === 'MONTHLY_CURRICULUM'
                  ? 'Kurikulum Bulanan'
                  : 'Silabus Khusus'}
              </span>

              <div className="flex items-center justify-end gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleAttemptClose}
                  disabled={isPending}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                {canUseDraft && isFormDirty && (
                  <button
                    type="button"
                    onClick={() => {
                      persistDraftNow(false);
                      exitGuard.allowImmediateNavigation();
                      onClose();
                    }}
                    disabled={isPending}
                    className="hidden sm:inline-flex min-h-[44px] px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs sm:text-sm font-bold items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <BookmarkCheck className="w-4 h-4" />
                    <span>Simpan Draft</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSubmit(false)}
                  disabled={isPending}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isPending ? 'Menyimpan...' : 'Simpan Program'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSubmit(true)}
                  disabled={isPending}
                  className={`min-h-[44px] px-5 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1.5 ${accent.primaryButton}`}
                >
                  {isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>Simpan &amp; Generate →</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-Modal: Pilih Ustadz Cepat */}
      {teacherPickerTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="!mt-0 fixed inset-0 z-[85] bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTeacherPickerTarget(null);
          }}
        >
          <div className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[82dvh]">
            <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                {teacherPickerTarget.isSubstitute
                  ? 'Pilih Ustadz Badal Cadangan'
                  : `Pilih Ustadz — Antrean #${teacherPickerTarget.queueIdx + 1}`}
              </h3>
              <button
                type="button"
                onClick={() => setTeacherPickerTarget(null)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-100 space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={teacherSearchQuery}
                  onChange={(e) => setTeacherSearchQuery(e.target.value)}
                  placeholder="Cari nama Ustadz..."
                  className={`${ROLLING_FIELD_INPUT_CLASS} pl-9 ${accent.inputFocus}`}
                />
              </div>
              {allTeachers.length > scopedTeachers.length && (
                <button
                  type="button"
                  onClick={() => setIncludeAllUnitTeachers((p) => !p)}
                  className={`text-xs font-semibold cursor-pointer ${accent.iconColor}`}
                >
                  {includeAllUnitTeachers
                    ? `Tampilkan pengajar unit ini saja (${scopedTeachers.length})`
                    : `Tampilkan lintas unit & wilayah induk (${allTeachers.length})`}
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {pickerCandidateTeachers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Tidak ada Ustadz yang cocok.
                </div>
              ) : (
                pickerCandidateTeachers.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      const { queueIdx, slotIdx, isSubstitute } =
                        teacherPickerTarget;
                      setTeacherQueues((prev) =>
                        prev.map((q, qI) =>
                          qI === queueIdx
                            ? {
                                ...q,
                                slots: q.slots.map((sl, slI) =>
                                  slI === slotIdx
                                    ? isSubstitute
                                      ? { ...sl, substitute: t }
                                      : { ...sl, teacher: t }
                                    : sl
                                ),
                              }
                            : q
                        )
                      );
                      setTeacherPickerTarget(null);
                    }}
                    className="w-full min-h-[46px] px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {getBaseDisplayName(t)}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {t.organization?.name || 'Pusat'}
                      </p>
                    </div>
                    <Plus className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Modal: Pilih Materi Cepat */}
      {materialPickerTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="!mt-0 fixed inset-0 z-[85] bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMaterialPickerTarget(null);
          }}
        >
          <div className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[82dvh]">
            <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                Pilih Materi — Antrean #{materialPickerTarget.queueIdx + 1}
              </h3>
              <button
                type="button"
                onClick={() => setMaterialPickerTarget(null)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-100">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={materialSearchQuery}
                  onChange={(e) => setMaterialSearchQuery(e.target.value)}
                  placeholder="Cari judul materi atau jenjang..."
                  className={`${ROLLING_FIELD_INPUT_CLASS} pl-9 ${accent.inputFocus}`}
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {pickerCandidateMaterials.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Tidak ada materi yang cocok.
                </div>
              ) : (
                pickerCandidateMaterials.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      const { queueIdx, slotIdx } = materialPickerTarget;
                      setMaterialQueues((prev) =>
                        prev.map((q, qI) =>
                          qI === queueIdx
                            ? {
                                ...q,
                                slots: q.slots.map((sl, slI) =>
                                  slI === slotIdx ? m : sl
                                ),
                              }
                            : q
                        )
                      );
                      setMaterialPickerTarget(null);
                    }}
                    className="w-full min-h-[46px] px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {m.title}
                      </p>
                      {m.targetGeneration && (
                        <p className="text-xs text-slate-500 truncate">
                          Jenjang: {m.targetGeneration.name}
                        </p>
                      )}
                    </div>
                    <Plus className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <DraftExitConfirmModal
        isOpen={exitGuard.isExitModalOpen}
        title="Simpan program rolling sebagai draft?"
        description="Rancangan program pengajian rolling belum disimpan. Pilih simpan sementara hingga 7 hari ke depan atau hapus perubahan sebelum keluar."
        saveDraftHint="Simpan sementara antrean & konfigurasi program (maks. 7 hari)"
        discardHint="Hapus isian & draft program rolling yang belum disimpan"
        continueLabel="Teruskan Mengedit"
        onSaveDraft={exitGuard.confirmSaveDraft}
        onDiscard={exitGuard.confirmDiscard}
        onContinueEditing={exitGuard.cancelExit}
      />
    </>,
    document.body
  );
}
