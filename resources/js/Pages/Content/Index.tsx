import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, router, useForm, usePage } from '@inertiajs/react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
    AlertCircle,
    ArrowUpRight,
    Check,
    CheckSquare,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Copy,
    ExternalLink,
    FolderKanban,
    Images,
    Kanban as KanbanIcon,
    Link2,
    ListTodo,
    Plus,
    RefreshCw,
    TableProperties,
    Video,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { BulkPublishModal } from '@/Components/Content/BulkPublishModal';
import { ContentDetailSheet } from '@/Components/ContentDetailSheet';
import { ContentFilterPopover } from '@/Components/ContentFilterPopover';
import {
    ContentKanbanBoard,
    KANBAN_WORKFLOW_ORDER,
    sortColumnItems,
    type KanbanMovePayload,
} from '@/Components/ContentKanbanBoard';
import { formatMonthLabel, shiftMonth } from '@/Components/MonthNavigator';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { PillarSelect } from '@/Components/UI/PillarSelect';
import { Select } from '@/Components/UI/Select';
import {
    ContentIdBadge,
    DeadlineBadge,
    normalizeWorkflowStatus,
    PillarTag,
    PlatformChip,
    PriorityBadge,
    StatusChip,
    WORKFLOW_STATUS_META,
    type CanonicalWorkflowStatus,
    type ContentPillarKey,
    type PriorityLevel,
    type SocialPlatform,
} from '@/Components/UI/Semantics';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import { cn } from '@/lib/utils';
import { safeExternalHref } from '@/lib/urlSafety';
import { runChunkedInstagramSync } from '@/lib/instagramSync';
import {
    applyKanbanPatchToItems,
    applyPendingKanbanPatches,
    enqueueKanbanMutation,
    subscribeKanbanQueue,
} from '@/lib/kanbanMutationQueue';
import type { InstitutionalActivity, SparcContentItem, SparcTeamMember } from '@/types/sparc';

interface ContentPlanPageProps {
    today?: string;
    month?: string;
    currentMonth?: string;
    contentItems?: SparcContentItem[];
    activities?: InstitutionalActivity[];
    team?: SparcTeamMember[];
    filters?: {
        q?: string;
        platform?: string;
        pillar?: string;
        status?: string;
        priority?: string;
        pic?: string;
        view?: string;
    };
}

const WORKFLOW_ORDER = KANBAN_WORKFLOW_ORDER;

function resolvePicAvatar(item: SparcContentItem, team: SparcTeamMember[] = []): string | null {
    if (item.picAvatar) {
        return item.picAvatar;
    }
    const matched = team.find(
        (m) => m.name.toLowerCase() === (item.picName || '').toLowerCase()
    );
    return matched?.avatar ?? null;
}

function getInitials(name?: string | null): string {
    const parts = (name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
        return 'SP';
    }
    if (parts.length === 1) {
        return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

const PersonAvatar: React.FC<{
    name: string;
    src?: string | null;
    sizeClass?: string;
}> = ({ name, src, sizeClass = 'w-5 h-5 text-[9px]' }) => {
    const [imgFailed, setImgFailed] = useState(false);

    if (src && !imgFailed) {
        return (
            <img
                src={src}
                alt={name}
                onError={() => setImgFailed(true)}
                className={cn(
                    sizeClass,
                    'rounded-full object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0'
                )}
            />
        );
    }

    return (
        <span
            aria-hidden="true"
            className={cn(
                sizeClass,
                'rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-outline-variant)] font-semibold flex items-center justify-center shrink-0 select-none'
            )}
        >
            {getInitials(name)}
        </span>
    );
};

export default function ContentPlanIndex({
    today = '2026-10-27',
    month: monthProp,
    currentMonth: currentMonthProp,
    contentItems = [],
    activities = [],
    team = [],
    filters = {},
}: ContentPlanPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const month = monthProp ?? today.slice(0, 7);
    const currentMonth = currentMonthProp ?? today.slice(0, 7);
    const can = props.auth?.can;
    const canTransitionWorkflow = Boolean(
        can?.editContent || can?.approveContent || can?.publishContent || can?.managePublishing
    );
    const canPublishStatus = Boolean(can?.publishContent || can?.managePublishing);
    const { success: toastSuccess, error: toastError } = useToast();

    const [items, setItems] = useState<SparcContentItem[]>(() =>
        applyPendingKanbanPatches(contentItems)
    );
    const itemsRef = useRef<SparcContentItem[]>(items);
    itemsRef.current = items;

    const committedItemsRef = useRef<SparcContentItem[]>(contentItems);

    useEffect(() => {
        committedItemsRef.current = contentItems;
        const patched = applyPendingKanbanPatches(contentItems);
        itemsRef.current = patched;
        setItems(patched);
    }, [contentItems]);

    useEffect(() => {
        return subscribeKanbanQueue((event) => {
            if (event.type === 'success') {
                committedItemsRef.current = applyKanbanPatchToItems(
                    committedItemsRef.current,
                    event.patch
                );
                return;
            }
            if (event.type === 'error') {
                const restored = applyPendingKanbanPatches(committedItemsRef.current);
                itemsRef.current = restored;
                setItems(restored);
            }
        });
    }, []);

    // Filter state initialized from query params
    const [searchQuery, setSearchQuery] = useState(filters.q ?? '');
    const [platformFilter, setPlatformFilter] = useState(filters.platform ?? 'all');
    const [pillarFilter, setPillarFilter] = useState(filters.pillar ?? 'all');
    const [statusFilter, setStatusFilter] = useState(filters.status ?? 'all');
    const [priorityFilter, setPriorityFilter] = useState(filters.priority ?? 'all');
    const [picFilter, setPicFilter] = useState(filters.pic ?? 'all');

    // Selection for Manager/Admin Bulk Actions (reset when navigating to another month)
    const [selectedIds, setSelectedIds] = useState<string[]>([]);

    useEffect(() => {
        setSelectedIds([]);
    }, [month]);
    const [bulkStatus, setBulkStatus] = useState('');
    const [bulkPriority, setBulkPriority] = useState('');
    const [bulkPic, setBulkPic] = useState('');
    const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);

    // Detail Sheet, Create Modal, Bulk Publish Modal, Sync & Month Loading State
    const [activeDetailId, setActiveDetailId] = useState<string | null>(null);
    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [publishModalItems, setPublishModalItems] = useState<SparcContentItem[]>([]);
    const [publishOrderedIds, setPublishOrderedIds] = useState<string[] | undefined>(undefined);
    const [publishExtraBulk, setPublishExtraBulk] = useState<
        { priority?: string | null; pic_name?: string | null } | undefined
    >(undefined);
    const [isBulkPublishFlow, setIsBulkPublishFlow] = useState(false);
    const [isSyncingAll, setIsSyncingAll] = useState(false);

    const openPublishModal = (
        targetItems: SparcContentItem[],
        orderedIds?: string[],
        extraBulk?: { priority?: string | null; pic_name?: string | null },
        fromBulkBar = false
    ) => {
        if (targetItems.length === 0) {
            return;
        }
        setPublishModalItems(targetItems);
        setPublishOrderedIds(orderedIds);
        setPublishExtraBulk(extraBulk);
        setIsBulkPublishFlow(fromBulkBar);
    };

    const closePublishModal = () => {
        setPublishModalItems([]);
        setPublishOrderedIds(undefined);
        setPublishExtraBulk(undefined);
        setIsBulkPublishFlow(false);
    };
    const [syncProgressCount, setSyncProgressCount] = useState(0);
    const [isNavigatingMonth, setIsNavigatingMonth] = useState(false);

    const handleSyncAllInstagram = async () => {
        setIsSyncingAll(true);
        setSyncProgressCount(0);
        const res = await runChunkedInstagramSync({
            onProgress: (p) => setSyncProgressCount(p.fetchedCount),
        });
        setIsSyncingAll(false);
        if (!res.success) {
            toastError('Sinkronisasi Massal Gagal', res.error || 'Terjadi kesalahan saat menyinkronkan Instagram.');

            return;
        }
        toastSuccess(
            'Sinkronisasi Massal Selesai',
            `${res.syncedCount.toLocaleString('id-ID')} konten Instagram diperbarui (${res.importedCount.toLocaleString('id-ID')} postingan baru diimpor).`
        );
        router.reload();
    };

    const [viewMode, setViewMode] = useState<'table' | 'kanban'>(
        filters.view === 'table' ? 'table' : 'kanban'
    );

    useEffect(() => {
        if (filters.view === 'kanban' || filters.view === 'table') {
            setViewMode(filters.view);
        }
    }, [filters.view]);

    const handleSwitchView = (nextView: 'table' | 'kanban') => {
        setViewMode(nextView);
    };

    // Sync active filters and view mode to URL without overwriting `?month=`
    const hasMountedUrlSyncRef = useRef(false);
    useEffect(() => {
        if (typeof window === 'undefined') {
            return;
        }
        if (!hasMountedUrlSyncRef.current) {
            hasMountedUrlSyncRef.current = true;
            return;
        }
        const url = new URL(window.location.href);
        const syncParam = (key: string, val: string, emptyVal = 'all') => {
            if (val && val !== emptyVal) {
                url.searchParams.set(key, val);
            } else {
                url.searchParams.delete(key);
            }
        };

        syncParam('q', searchQuery.trim(), '');
        syncParam('platform', platformFilter);
        syncParam('pillar', pillarFilter);
        syncParam('status', statusFilter);
        syncParam('priority', priorityFilter);
        syncParam('pic', picFilter);
        url.searchParams.set('view', viewMode);

        window.history.replaceState({}, '', url.toString());
    }, [searchQuery, platformFilter, pillarFilter, statusFilter, priorityFilter, picFilter, viewMode]);

    const goToMonth = useCallback(
        (targetMonth: string) => {
            const query: Record<string, string> = {
                month: targetMonth,
                view: viewMode,
            };
            if (searchQuery.trim() !== '') {
                query.q = searchQuery.trim();
            }
            if (platformFilter !== 'all') {
                query.platform = platformFilter;
            }
            if (pillarFilter !== 'all') {
                query.pillar = pillarFilter;
            }
            if (statusFilter !== 'all') {
                query.status = statusFilter;
            }
            if (priorityFilter !== 'all') {
                query.priority = priorityFilter;
            }
            if (picFilter !== 'all') {
                query.pic = picFilter;
            }

            router.get('/content', query, {
                preserveState: true,
                preserveScroll: true,
                onStart: () => setIsNavigatingMonth(true),
                onFinish: () => setIsNavigatingMonth(false),
            });
        },
        [
            viewMode,
            searchQuery,
            platformFilter,
            pillarFilter,
            statusFilter,
            priorityFilter,
            picFilter,
        ]
    );

    const activeDetailItem = useMemo(
        () => (activeDetailId ? items.find((i) => i.id === activeDetailId) ?? null : null),
        [activeDetailId, items]
    );

    const picOptions = useMemo(() => {
        const names = new Set<string>();
        team.forEach((m) => names.add(m.name));
        items.forEach((i) => {
            if (i.picName) {
                names.add(i.picName);
            }
        });
        return Array.from(names);
    }, [team, items]);

    const filteredItems = useMemo(() => {
        return items.filter((item) => {
            const canonicalStatus = normalizeWorkflowStatus(item.status);
            if (platformFilter !== 'all' && item.platform !== platformFilter) {
                return false;
            }
            if (pillarFilter !== 'all' && item.pillar !== pillarFilter) {
                return false;
            }
            if (statusFilter !== 'all' && canonicalStatus !== statusFilter) {
                return false;
            }
            if (priorityFilter !== 'all' && item.priority !== priorityFilter) {
                return false;
            }
            if (picFilter !== 'all' && item.picName !== picFilter) {
                return false;
            }
            if (searchQuery.trim() !== '') {
                const q = searchQuery.toLowerCase();
                const inTitle = item.title.toLowerCase().includes(q);
                const inCode = item.contentId.toLowerCase().includes(q);
                const inPic = item.picName.toLowerCase().includes(q);
                const inRequester = item.requesterName?.toLowerCase().includes(q) ?? false;
                const inRequesterUnit = item.requesterUnit?.toLowerCase().includes(q) ?? false;
                const inTicket = item.ticketId?.toLowerCase().includes(q) ?? false;
                const inActivity = item.activityTitle?.toLowerCase().includes(q) ?? false;
                if (!inTitle && !inCode && !inPic && !inRequester && !inRequesterUnit && !inTicket && !inActivity) {
                    return false;
                }
            }
            return true;
        });
    }, [items, platformFilter, pillarFilter, statusFilter, priorityFilter, picFilter, searchQuery]);

    const hasActiveFilters =
        searchQuery.trim() !== '' ||
        platformFilter !== 'all' ||
        pillarFilter !== 'all' ||
        statusFilter !== 'all' ||
        priorityFilter !== 'all' ||
        picFilter !== 'all';

    const resetFilters = () => {
        setSearchQuery('');
        setPlatformFilter('all');
        setPillarFilter('all');
        setStatusFilter('all');
        setPriorityFilter('all');
        setPicFilter('all');
    };

    const carryOverCount = useMemo(
        () => items.filter((i) => i.isCarryOver).length,
        [items]
    );
    const isCurrentMonth = month === currentMonth;

    // Create Content Form (`POST /content`)
    const createForm = useForm({
        title: '',
        platform: 'instagram' as SocialPlatform,
        format: 'reels_shorts',
        pillar: 'edukasi' as ContentPillarKey,
        priority: 'normal' as PriorityLevel,
        pic_name: team[2]?.name ?? 'Tim HUMAS',
        production_deadline: '2026-10-30',
        publish_date: '2026-11-02',
        publish_time: '10:00',
        activity_title: '',
        brief: '',
        ref_design_url: '',
        caption: '',
        status: 'briefing' as CanonicalWorkflowStatus,
    });

    const openCreateModal = (defaultStatus: CanonicalWorkflowStatus = 'briefing') => {
        createForm.clearErrors();
        createForm.setData('status', defaultStatus);
        setCreateModalOpen(true);
    };

    const handleCreateSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        createForm.post('/content', {
            preserveScroll: true,
            onSuccess: () => {
                setCreateModalOpen(false);
                createForm.reset();
            },
            onError: () => {
                toastError('Validasi Rencana Gagal', 'Periksa kembali judul serta tanggal produksi dan tayang.');
            },
        });
    };

    const applyOptimisticBoardMutation = ({
        cardId,
        toStatus,
        targetColumnFullIds,
        url,
        errorTitle,
        errorFallback,
    }: {
        cardId: string;
        toStatus: CanonicalWorkflowStatus;
        targetColumnFullIds: string[];
        url: string;
        errorTitle: string;
        errorFallback: string;
    }) => {
        const patch = {
            cardId,
            toStatus,
            orderedIds: targetColumnFullIds,
        };
        const nextItems = applyKanbanPatchToItems(itemsRef.current, patch);
        itemsRef.current = nextItems;
        setItems(nextItems);

        enqueueKanbanMutation({
            url,
            method: 'PATCH',
            payload: {
                status: toStatus,
                ordered_ids: targetColumnFullIds,
            },
            patch,
            errorTitle,
            errorFallback,
        });
    };

    // Inline Status Update with Optimistic State, Ordered Tail Placement & Serialized Queue
    const handleInlineStatusChange = (item: SparcContentItem, nextStatus: CanonicalWorkflowStatus) => {
        if (normalizeWorkflowStatus(item.status) === nextStatus) {
            return;
        }
        const targetColItems = sortColumnItems(
            itemsRef.current.filter(
                (row) => row.id !== item.id && normalizeWorkflowStatus(row.status) === nextStatus
            )
        );
        const targetColumnFullIds = [...targetColItems.map((row) => row.id), item.id];

        if (nextStatus === 'published' && !safeExternalHref(item.publishedUrl)) {
            openPublishModal([item], targetColumnFullIds);
            return;
        }

        applyOptimisticBoardMutation({
            cardId: item.id,
            toStatus: nextStatus,
            targetColumnFullIds,
            url: `/content/${item.id}/status`,
            errorTitle: 'Gagal Memperbarui Status',
            errorFallback:
                'Perubahan status tidak dapat disimpan ke server. Periksa koneksi lalu coba lagi.',
        });
    };

    // Cross-column Status + Order OR Intra-column Reorder via Serialized Queue
    const handleKanbanMoveOrReorder = ({
        cardId,
        fromStatus,
        toStatus,
        targetColumnFullIds,
    }: KanbanMovePayload) => {
        const isCrossColumn = fromStatus !== toStatus;
        if (isCrossColumn && toStatus === 'published') {
            const movedItem = itemsRef.current.find((row) => row.id === cardId);
            if (movedItem && !safeExternalHref(movedItem.publishedUrl)) {
                openPublishModal([movedItem], targetColumnFullIds);
                return;
            }
        }
        applyOptimisticBoardMutation({
            cardId,
            toStatus,
            targetColumnFullIds,
            url: isCrossColumn ? `/content/${cardId}/status` : '/content/reorder',
            errorTitle: isCrossColumn ? 'Gagal Memperbarui Status' : 'Gagal Menyimpan Urutan',
            errorFallback:
                'Perubahan papan tidak dapat disimpan ke server. Urutan kartu dikembalikan.',
        });
    };

    const duplicateItemById = (id: string) => {
        router.post(
            `/content/${id}/duplicate`,
            {},
            {
                preserveScroll: true,
                onError: () => toastError('Gagal Menduplikasi', 'Konten tidak dapat diduplikasi saat ini.'),
            }
        );
    };

    const handleQuickDuplicate = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        duplicateItemById(id);
    };

    const allFilteredSelected =
        filteredItems.length > 0 && filteredItems.every((i) => selectedIds.includes(i.id));

    const toggleSelectAll = () => {
        if (allFilteredSelected) {
            setSelectedIds([]);
        } else {
            setSelectedIds(filteredItems.map((i) => i.id));
        }
    };

    const toggleSelectRow = (id: string) => {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
    };

    const handleApplyBulk = () => {
        if (selectedIds.length === 0 || (!bulkStatus && !bulkPriority && !bulkPic)) {
            toastError('Pilih Aksi Massal', 'Tentukan minimal satu perubahan (Status, Prioritas, atau PIC).');
            return;
        }
        if (bulkStatus === 'published') {
            const selectedItems = items.filter((item) => selectedIds.includes(item.id));
            if (selectedItems.length > 0) {
                openPublishModal(
                    selectedItems,
                    undefined,
                    {
                        priority: bulkPriority || null,
                        pic_name: bulkPic || null,
                    },
                    true
                );
                return;
            }
        }
        setIsBulkSubmitting(true);
        router.post(
            '/content/bulk',
            {
                ids: selectedIds,
                status: bulkStatus || null,
                priority: bulkPriority || null,
                pic_name: bulkPic || null,
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setSelectedIds([]);
                    setBulkStatus('');
                    setBulkPriority('');
                    setBulkPic('');
                },
                onError: () => {
                    toastError('Aksi Massal Ditolak', 'Hanya Kepala HUMAS atau Administrator yang diizinkan.');
                },
                onFinish: () => setIsBulkSubmitting(false),
            }
        );
    };

    return (
        <AppLayout title="Content Planner">
            <div className="space-y-3 min-w-0">
                {/* Row 1: Consolidated Command Bar (View Switcher + Month Switcher + Count | IG Link + Actions) */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <div
                            role="navigation"
                            aria-label="Alih tampilan alur konten"
                            className="inline-flex h-9 items-center gap-1 p-1 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shrink-0"
                        >
                            <button
                                type="button"
                                onClick={() => handleSwitchView('kanban')}
                                className={cn(
                                    'h-7 px-3 rounded-md text-xs inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:transition-none cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] active:opacity-90',
                                    viewMode === 'kanban'
                                        ? 'font-semibold bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)] border border-[var(--md-sys-color-outline-variant)]/70'
                                        : 'font-medium text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                )}
                            >
                                <KanbanIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Papan Kanban</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleSwitchView('table')}
                                className={cn(
                                    'h-7 px-3 rounded-md text-xs inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:transition-none cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] active:opacity-90',
                                    viewMode === 'table'
                                        ? 'font-semibold bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)] border border-[var(--md-sys-color-outline-variant)]/70'
                                        : 'font-medium text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                )}
                            >
                                <TableProperties className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" aria-hidden="true" />
                                <span>Tabel Spreadsheet</span>
                            </button>
                        </div>

                        <div className="inline-flex h-9 items-center gap-0.5 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] px-1 shrink-0">
                            <button
                                type="button"
                                aria-label="Bulan sebelumnya"
                                disabled={isNavigatingMonth}
                                onClick={() => goToMonth(shiftMonth(month, -1))}
                                className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] hover:text-[var(--md-sys-color-on-surface)] transition-colors focus-visible:transition-none cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                            >
                                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <span className="px-2 text-xs font-semibold text-[var(--md-sys-color-on-surface)] min-w-[112px] text-center capitalize whitespace-nowrap">
                                {formatMonthLabel(month)}
                            </span>
                            <button
                                type="button"
                                aria-label="Bulan berikutnya"
                                disabled={isNavigatingMonth}
                                onClick={() => goToMonth(shiftMonth(month, 1))}
                                className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] hover:text-[var(--md-sys-color-on-surface)] transition-colors focus-visible:transition-none cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                            >
                                <ChevronRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </div>

                        {!isCurrentMonth && (
                            <button
                                type="button"
                                disabled={isNavigatingMonth}
                                onClick={() => goToMonth(currentMonth)}
                                className="h-9 px-2.5 rounded-lg text-xs font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 transition-opacity focus-visible:transition-none cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] whitespace-nowrap disabled:opacity-55 disabled:cursor-not-allowed"
                            >
                                Bulan Ini
                            </button>
                        )}

                        {carryOverCount > 0 && (
                            <span
                                title={`${carryOverCount} konten belum terbit dari bulan lalu`}
                                className="sparc-code-id tabular-nums h-7 px-2 rounded-md inline-flex items-center text-xs font-medium bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] whitespace-nowrap"
                            >
                                {carryOverCount} bulan lalu
                            </span>
                        )}

                        <span className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums whitespace-nowrap px-1">
                            {hasActiveFilters
                                ? `${filteredItems.length} / ${items.length} rencana`
                                : `${items.length} rencana`}
                        </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Link
                            href="/instagram/library"
                            aria-label="Semua Konten Instagram & Statistik"
                            className="h-9 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container)] transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] whitespace-nowrap"
                        >
                            <Images className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>IG Library</span>
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </Link>

                        {can?.editContent && (
                            <>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="md"
                                    isLoading={isSyncingAll}
                                    icon={
                                        <RefreshCw
                                            aria-hidden="true"
                                            className={`w-3.5 h-3.5 text-[var(--md-sys-color-primary)] ${isSyncingAll ? 'motion-safe:animate-spin motion-reduce:animate-none' : ''}`}
                                        />
                                    }
                                    onClick={handleSyncAllInstagram}
                                    title="Tarik pembaruan metrik dari Instagram untuk semua konten yang sudah tayang"
                                    className="whitespace-nowrap"
                                >
                                    {isSyncingAll && syncProgressCount > 0
                                        ? `Menarik IG (${syncProgressCount})…`
                                        : 'Sync Metrik IG'}
                                </Button>
                                <Button
                                    type="button"
                                    variant="primary"
                                    size="md"
                                    icon={<Plus className="w-4 h-4" aria-hidden="true" />}
                                    onClick={() => openCreateModal('briefing')}
                                    className="whitespace-nowrap"
                                >
                                    Buat Rencana
                                </Button>
                            </>
                        )}
                    </div>
                </div>

                {/* Row 2: Single-Line Search & Filter Strip */}
                <ContentFilterPopover
                    searchQuery={searchQuery}
                    onSearchChange={setSearchQuery}
                    statusFilter={statusFilter}
                    onStatusChange={setStatusFilter}
                    priorityFilter={priorityFilter}
                    onPriorityChange={setPriorityFilter}
                    platformFilter={platformFilter}
                    onPlatformChange={setPlatformFilter}
                    pillarFilter={pillarFilter}
                    onPillarChange={setPillarFilter}
                    picFilter={picFilter}
                    onPicChange={setPicFilter}
                    picOptions={picOptions}
                    statusOrder={KANBAN_WORKFLOW_ORDER}
                    onReset={resetFilters}
                />

                {/* Contextual Bulk Action Bar (Manager & Admin) */}
                {can?.bulkEditContent && selectedIds.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-primary-container)]/55 border border-[var(--md-sys-color-primary)]/40 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-[var(--md-sys-color-on-primary-container)] tabular-nums">
                            <CheckSquare className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                            <span>{selectedIds.length} rencana konten dipilih</span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                aria-label="Ubah status massal"
                                value={bulkStatus}
                                onChange={(e) => setBulkStatus(e.target.value)}
                                className="h-9 text-xs bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-2.5 text-[var(--md-sys-color-on-surface)] focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] cursor-pointer disabled:opacity-50"
                            >
                                <option value="">Ubah Status…</option>
                                <option value="inbox">Inbox Request</option>
                                <option value="briefing">Briefing &amp; Ide</option>
                                <option value="in_progress">Produksi</option>
                                <option value="review_approval">Review</option>
                                <option value="ready_to_publish">Siap Tayang</option>
                                {canPublishStatus && (
                                    <option value="published">Published (Tayang)</option>
                                )}
                            </select>

                            <select
                                aria-label="Ubah prioritas massal"
                                value={bulkPriority}
                                onChange={(e) => setBulkPriority(e.target.value)}
                                className="h-9 text-xs bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-2.5 text-[var(--md-sys-color-on-surface)] focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] cursor-pointer disabled:opacity-50"
                            >
                                <option value="">Ubah Prioritas…</option>
                                <option value="critical">Kritis</option>
                                <option value="tinggi">Tinggi</option>
                                <option value="normal">Normal</option>
                                <option value="rendah">Rendah</option>
                            </select>

                            <select
                                aria-label="Ubah PIC massal"
                                value={bulkPic}
                                onChange={(e) => setBulkPic(e.target.value)}
                                className="h-9 text-xs bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-2.5 text-[var(--md-sys-color-on-surface)] focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] cursor-pointer disabled:opacity-50"
                            >
                                <option value="">Tetapkan PIC…</option>
                                {picOptions.map((pic) => (
                                    <option key={pic} value={pic}>
                                        {pic}
                                    </option>
                                ))}
                            </select>

                            <Button
                                type="button"
                                variant="primary"
                                size="md"
                                isLoading={isBulkSubmitting}
                                onClick={handleApplyBulk}
                            >
                                Terapkan Massal
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="md"
                                onClick={() => setSelectedIds([])}
                            >
                                Batal
                            </Button>
                        </div>
                    </div>
                )}

                {/* Main Operational Table */}
                {viewMode === 'table' ? (
                    filteredItems.length === 0 ? (
                    <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] p-12 text-center space-y-3 shadow-[var(--md-elevation-1)]">
                        <FolderKanban className="w-9 h-9 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                        <p className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                            Tidak ada rencana konten yang sesuai filter
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] max-w-md mx-auto">
                            Sesuaikan kata kunci pencarian atau atur ulang filter status, kanal, dan pilar untuk melihat seluruh daftar rencana publikasi.
                        </p>
                        <div className="pt-1 flex items-center justify-center gap-2">
                            {hasActiveFilters && (
                                <Button type="button" variant="secondary" size="sm" onClick={resetFilters}>
                                    Reset filter
                                </Button>
                            )}
                            {can?.editContent && (
                                <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
                                    onClick={() => openCreateModal('briefing')}
                                >
                                    Buat Rencana Konten
                                </Button>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                    <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                        {can?.bulkEditContent && (
                                            <th className="py-3 pl-4 pr-2 w-9">
                                                <input
                                                    type="checkbox"
                                                    aria-label="Pilih semua konten pada tabel"
                                                    checked={allFilteredSelected}
                                                    onChange={toggleSelectAll}
                                                    className="rounded border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-primary)] cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)]"
                                                />
                                            </th>
                                        )}
                                        <th className="py-3 px-3.5 whitespace-nowrap">Kode &amp; judul konten</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Status alur</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Prioritas</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Kanal &amp; format</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Pilar</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Dipertugaskan / pemohon</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Tenggat produksi</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Jadwal tayang</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Hasil video / review</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Revisi</th>
                                        <th className="py-3 px-3 whitespace-nowrap">Link media sosial</th>
                                        <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                    {filteredItems.map((item) => {
                                        const isDone = normalizeWorkflowStatus(item.status) === 'published';
                                        const doneTasks = item.tasks?.filter((t) => t.status === 'done').length ?? 0;
                                        const totalTasks = item.tasks?.length ?? 0;
                                        const isSelected = selectedIds.includes(item.id);
                                        const safeResultDesignUrl = safeExternalHref(item.resultDesignUrl);
                                        const safePublishedUrl = safeExternalHref(item.publishedUrl);

                                        return (
                                            <tr
                                                key={item.id}
                                                onClick={() => setActiveDetailId(item.id)}
                                                className={`notion-row cursor-pointer group ${
                                                    isSelected
                                                        ? 'bg-[var(--md-sys-color-primary-container)]/20'
                                                        : ''
                                                }`}
                                            >
                                                {can?.bulkEditContent && (
                                                    <td
                                                        className="py-3 pl-4 pr-2"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            aria-label={`Pilih ${item.contentId}`}
                                                            checked={isSelected}
                                                            onChange={() => toggleSelectRow(item.id)}
                                                            className="rounded border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-primary)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1"
                                                        />
                                                    </td>
                                                )}

                                                <td className="py-3 px-3.5 min-w-[260px] max-w-sm">
                                                    <div className="flex items-center gap-1.5 mb-1">
                                                        <ContentIdBadge contentId={item.contentId} />
                                                        {item.isCarryOver && (
                                                            <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] whitespace-nowrap">
                                                                Bulan lalu
                                                            </span>
                                                        )}
                                                        {item.ticketId && (
                                                            <span className="sparc-code-id text-[11px] font-semibold text-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/50 px-1.5 py-0.5 rounded">
                                                                {item.ticketId}
                                                            </span>
                                                        )}
                                                        {totalTasks > 0 && (
                                                            <span className="tabular-nums inline-flex items-center gap-1 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                <ListTodo className="w-3 h-3" aria-hidden="true" />
                                                                {doneTasks}/{totalTasks}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="font-bold text-[var(--md-sys-color-on-surface)] group-hover:text-[var(--md-sys-color-primary)] transition-colors line-clamp-1">
                                                        {item.title}
                                                    </div>
                                                    {(item.activityTitle || item.campaignTitle) && (
                                                        <div className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] truncate mt-0.5">
                                                            {item.activityTitle || item.campaignTitle}
                                                        </div>
                                                    )}
                                                </td>

                                                <td
                                                    className="py-3 px-3 whitespace-nowrap"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    {canTransitionWorkflow ? (
                                                        <DropdownMenu.Root>
                                                            <DropdownMenu.Trigger asChild>
                                                                <button
                                                                    type="button"
                                                                    aria-label={`Ubah status ${item.contentId}`}
                                                                    title="Klik untuk ubah status alur kerja"
                                                                    className="group/status inline-flex items-center gap-1.5 cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] focus-visible:transition-none rounded-full transition-opacity hover:opacity-85 active:opacity-75"
                                                                >
                                                                    <StatusChip status={item.status} compact />
                                                                    <ChevronDown className="w-3 h-3 text-[var(--md-sys-color-on-surface-muted)] opacity-60 group-hover/status:opacity-100 transition-opacity shrink-0" />
                                                                </button>
                                                            </DropdownMenu.Trigger>
                                                            <DropdownMenu.Portal>
                                                                <DropdownMenu.Content
                                                                    align="start"
                                                                    sideOffset={6}
                                                                    className="z-50 min-w-44 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] p-1.5 shadow-[var(--md-elevation-3)]"
                                                                >
                                                                    <div className="px-2.5 py-1 text-xs font-semibold text-[var(--md-sys-color-on-surface-muted)]">
                                                                        Ubah status
                                                                    </div>
                                                                    {WORKFLOW_ORDER.map((st) => {
                                                                        const meta = WORKFLOW_STATUS_META[st];
                                                                        const Icon = meta.icon;
                                                                        const isCurrent = normalizeWorkflowStatus(item.status) === st;
                                                                        return (
                                                                            <DropdownMenu.Item
                                                                                key={st}
                                                                                onSelect={() =>
                                                                                    handleInlineStatusChange(
                                                                                        item,
                                                                                        st
                                                                                    )
                                                                                }
                                                                                className={cn(
                                                                                    'flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-xl text-xs cursor-pointer outline-none transition-colors',
                                                                                    isCurrent
                                                                                        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-bold'
                                                                                        : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)]'
                                                                                )}
                                                                            >
                                                                                <span className="flex items-center gap-2 min-w-0">
                                                                                    <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                                                                                    <span className="truncate">{meta.label}</span>
                                                                                </span>
                                                                                {isCurrent && <Check className="w-3.5 h-3.5 shrink-0" />}
                                                                            </DropdownMenu.Item>
                                                                        );
                                                                    })}
                                                                </DropdownMenu.Content>
                                                            </DropdownMenu.Portal>
                                                        </DropdownMenu.Root>
                                                    ) : (
                                                        <StatusChip status={item.status} compact />
                                                    )}
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <PriorityBadge priority={item.priority} compact />
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <PlatformChip platform={item.platform} format={item.format} />
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <PillarTag pillar={item.pillar} />
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <div className="space-y-1">
                                                        <div className="inline-flex items-center gap-2">
                                                            {item.picName && item.picName !== 'Belum Ditugaskan' ? (
                                                                <>
                                                                    <PersonAvatar
                                                                        name={item.picName}
                                                                        src={resolvePicAvatar(item, team)}
                                                                        sizeClass="w-5 h-5 text-[9px]"
                                                                    />
                                                                    <span className="font-medium text-[var(--md-sys-color-on-surface)]">
                                                                        {item.picName}
                                                                    </span>
                                                                </>
                                                            ) : (
                                                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
                                                                    Belum ditugaskan
                                                                </span>
                                                            )}
                                                        </div>
                                                        {(item.requesterName || item.haloapuTicketId || item.ticketId) && (
                                                            <div className="flex items-center gap-1.5 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                {item.requesterAvatar && (
                                                                    <PersonAvatar
                                                                        name={item.requesterName || 'Pemohon'}
                                                                        src={item.requesterAvatar}
                                                                        sizeClass="w-3.5 h-3.5 text-[7px]"
                                                                    />
                                                                )}
                                                                <span className="truncate max-w-[160px]">
                                                                    Ajukan: {item.requesterName || 'HaloAPU'}
                                                                    {item.requesterUnit ? ` (${item.requesterUnit})` : ''}
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <DeadlineBadge
                                                        date={item.productionDeadline}
                                                        kind="production"
                                                        isDone={isDone}
                                                        todayStr={today}
                                                    />
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <DeadlineBadge
                                                        date={item.publishDate}
                                                        kind="publish"
                                                        isDone={isDone}
                                                        todayStr={today}
                                                    />
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                                    {safeResultDesignUrl ? (
                                                        <a
                                                            href={safeResultDesignUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-primary)]/25 hover:opacity-90 transition-opacity outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                                            title={`Review materi: ${safeResultDesignUrl}`}
                                                        >
                                                            <Video className="w-3 h-3 shrink-0" />
                                                            <span>Lihat Video</span>
                                                            <ExternalLink className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                                        </a>
                                                    ) : (
                                                        <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">-</span>
                                                    )}
                                                </td>

                                                <td className="py-3 px-3 max-w-[160px]">
                                                    {item.revisionNote ? (
                                                        <span
                                                            title={item.revisionNote}
                                                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--md-sys-color-on-tertiary-container)] bg-[var(--md-sys-color-tertiary-container)]/60 px-2 py-0.5 rounded-md border border-[var(--md-sys-color-tertiary)]/30 max-w-full"
                                                        >
                                                            <AlertCircle className="w-3 h-3 text-[var(--md-sys-color-tertiary)] shrink-0" />
                                                            <span className="truncate">{item.revisionNote}</span>
                                                        </span>
                                                    ) : (
                                                        <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">-</span>
                                                    )}
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                                    {safePublishedUrl ? (
                                                        <a
                                                            href={safePublishedUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--md-sys-color-secondary)] hover:underline rounded px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                                            title={safePublishedUrl}
                                                        >
                                                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                                            <span>Postingan</span>
                                                        </a>
                                                    ) : normalizeWorkflowStatus(item.status) === 'ready_to_publish' ||
                                                      normalizeWorkflowStatus(item.status) === 'published' ? (
                                                        canPublishStatus ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => openPublishModal([item])}
                                                                title="Klik untuk melampirkan tautan publikasi"
                                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] hover:opacity-90 active:opacity-80 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                                            >
                                                                <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                                <span>Menunggu Link</span>
                                                            </button>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
                                                                <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                                <span>Menunggu Link</span>
                                                            </span>
                                                        )
                                                    ) : (
                                                        <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">-</span>
                                                    )}
                                                </td>

                                                <td
                                                    className="py-3 pl-3 pr-4 text-right whitespace-nowrap"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <div className="inline-flex items-center gap-1">
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => setActiveDetailId(item.id)}
                                                        >
                                                            Rincian
                                                        </Button>
                                                        {can?.editContent && (
                                                            <button
                                                                type="button"
                                                                title="Duplikasi rencana konten"
                                                                aria-label={`Duplikasi ${item.contentId}`}
                                                                onClick={(e) => handleQuickDuplicate(e, item.id)}
                                                                className="p-1.5 rounded-lg text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] active:opacity-80"
                                                            >
                                                                <Copy className="w-3.5 h-3.5" />
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                    )
                ) : (
                    <ContentKanbanBoard
                        allItems={items}
                        filteredItems={filteredItems}
                        today={today}
                        team={team}
                        canEdit={Boolean(can?.editContent)}
                        canApprove={Boolean(can?.approveContent)}
                        canPublish={canPublishStatus}
                        hasActiveFilters={hasActiveFilters}
                        isLoading={isNavigatingMonth}
                        onOpenDetail={setActiveDetailId}
                        onQuickCreate={(defaultStatus) => openCreateModal(defaultStatus)}
                        onQuickDuplicate={duplicateItemById}
                        onMoveOrReorder={handleKanbanMoveOrReorder}
                        onQuickStatusChange={handleInlineStatusChange}
                        onOpenPublishLink={(targetItem, targetIds) => openPublishModal([targetItem], targetIds)}
                        onResetFilters={resetFilters}
                    />
                )}
            </div>

            {/* Shared Slide-Over Detail Sheet */}
            <ContentDetailSheet
                item={activeDetailItem}
                today={today}
                team={team}
                onClose={() => setActiveDetailId(null)}
            />

            {/* Single or Bulk Publish Link Modal */}
            <BulkPublishModal
                isOpen={publishModalItems.length > 0}
                onClose={closePublishModal}
                items={publishModalItems}
                orderedIds={publishOrderedIds}
                extraBulkPayload={publishExtraBulk}
                onSubmitted={() => {
                    if (isBulkPublishFlow) {
                        setSelectedIds([]);
                        setBulkStatus('');
                        setBulkPriority('');
                        setBulkPic('');
                    }
                }}
            />

            {/* Create New Content Plan Modal */}
            <Modal
                isOpen={createModalOpen}
                onClose={() => setCreateModalOpen(false)}
                title="Buat Rencana Konten Baru"
                description="Kode SPARC-2026-XXXX akan diterbitkan otomatis dan terhubung ke kalender produksi"
                maxWidth="lg"
            >
                <form onSubmit={handleCreateSubmit} className="space-y-4" noValidate>
                    <Input
                        label="Judul Konten"
                        required
                        placeholder="Contoh: Infografis Layanan Informasi Publik Terpadu Q4"
                        value={createForm.data.title}
                        onChange={(e) => createForm.setData('title', e.target.value)}
                        error={createForm.errors.title}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Select
                            label="Kanal Distribusi"
                            value={createForm.data.platform}
                            onChange={(e) =>
                                createForm.setData('platform', e.target.value as SocialPlatform)
                            }
                            error={createForm.errors.platform}
                        >
                            <option value="instagram">Instagram</option>
                            <option value="tiktok">TikTok</option>
                            <option value="youtube">YouTube</option>
                            <option value="website">Website Resmi</option>
                            <option value="whatsapp">WhatsApp Broadcast</option>
                            <option value="facebook">Facebook</option>
                        </Select>

                        <Select
                            label="Format Visual"
                            value={createForm.data.format}
                            onChange={(e) => createForm.setData('format', e.target.value)}
                        >
                            <option value="reels_shorts">Reels / Short Video</option>
                            <option value="carousel">Carousel Multi-Slide</option>
                            <option value="single_image">Single Feed / Poster</option>
                            <option value="video_long">Video Liputan / Dokumenter</option>
                            <option value="artikel">Artikel / Rilis Pers</option>
                        </Select>

                        <PillarSelect
                            label="Pilar Komunikasi"
                            value={createForm.data.pillar}
                            onChange={(e) =>
                                createForm.setData('pillar', e.target.value as ContentPillarKey)
                            }
                        />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Select
                            label="Tingkat Prioritas"
                            value={createForm.data.priority}
                            onChange={(e) =>
                                createForm.setData('priority', e.target.value as PriorityLevel)
                            }
                        >
                            <option value="critical">Kritis</option>
                            <option value="tinggi">Tinggi</option>
                            <option value="normal">Normal</option>
                            <option value="rendah">Rendah</option>
                        </Select>

                        <Select
                            label="Penanggung Jawab (PIC)"
                            value={createForm.data.pic_name}
                            onChange={(e) => createForm.setData('pic_name', e.target.value)}
                        >
                            {picOptions.map((pic) => (
                                <option key={pic} value={pic}>
                                    {pic}
                                </option>
                            ))}
                        </Select>

                        <Select
                            label="Tahap Awal"
                            value={createForm.data.status}
                            onChange={(e) =>
                                createForm.setData('status', e.target.value as CanonicalWorkflowStatus)
                            }
                        >
                            <option value="inbox">Inbox Request</option>
                            <option value="briefing">Briefing &amp; Ide</option>
                            <option value="in_progress">Produksi</option>
                            <option value="review_approval">Review</option>
                            {can?.approveContent && (
                                <option value="ready_to_publish">Siap Tayang</option>
                            )}
                            {canPublishStatus && (
                                <option value="published">Published</option>
                            )}
                        </Select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Input
                            type="date"
                            label="Tenggat Produksi"
                            required
                            value={createForm.data.production_deadline}
                            onChange={(e) => createForm.setData('production_deadline', e.target.value)}
                            error={createForm.errors.production_deadline}
                        />
                        <Input
                            type="date"
                            label="Rencana Tanggal Tayang"
                            required
                            value={createForm.data.publish_date}
                            onChange={(e) => createForm.setData('publish_date', e.target.value)}
                            error={createForm.errors.publish_date}
                        />
                        <Input
                            type="time"
                            label="Jam Tayang (WIB)"
                            value={createForm.data.publish_time}
                            onChange={(e) => createForm.setData('publish_time', e.target.value)}
                        />
                    </div>
                    {createForm.data.platform === 'instagram' && (props.instagramStatus?.bestPostingHours?.length ?? 0) > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-[var(--md-sys-color-on-surface-muted)] font-semibold">
                                Rekomendasi Jam Tayang IG (WIB):
                            </span>
                            {props.instagramStatus?.bestPostingHours?.map((bh) => (
                                <button
                                    key={bh}
                                    type="button"
                                    onClick={() => createForm.setData('publish_time', bh.slice(0, 5))}
                                    className="tabular-nums px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] font-medium hover:bg-[var(--md-sys-color-primary-container)] hover:text-[var(--md-sys-color-on-primary-container)] cursor-pointer transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] focus-visible:transition-none"
                                >
                                    {bh}
                                </button>
                            ))}
                        </div>
                    )}

                    {activities.length > 0 && (
                        <Select
                            label="Tautkan ke Agenda / Momentum Lembaga (Opsional)"
                            value={createForm.data.activity_title}
                            onChange={(e) => createForm.setData('activity_title', e.target.value)}
                        >
                            <option value="">Tidak ditautkan ke agenda spesifik</option>
                            {activities.map((act) => (
                                <option key={act.id} value={act.title}>
                                    {act.activityDate}: {act.title}
                                </option>
                            ))}
                        </Select>
                    )}

                    <Textarea
                        label="Brief Kreatif & Pesan Utama"
                        rows={3}
                        placeholder="Tuliskan pesan kunci, target audiens, atau rujukan data…"
                        value={createForm.data.brief}
                        onChange={(e) => createForm.setData('brief', e.target.value)}
                    />
                    <Input
                        label="Link Referensi Desain (Opsional)"
                        placeholder="Canva, Pinterest, Google Drive…"
                        value={createForm.data.ref_design_url}
                        onChange={(e) => createForm.setData('ref_design_url', e.target.value)}
                    />
                    <Textarea
                        label="Caption / Copywriting"
                        rows={3}
                        placeholder="Draft caption untuk postingan…"
                        value={createForm.data.caption}
                        onChange={(e) => createForm.setData('caption', e.target.value)}
                    />

                    <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            disabled={createForm.processing}
                            onClick={() => setCreateModalOpen(false)}
                        >
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            isLoading={createForm.processing}
                            icon={<Plus className="w-4 h-4" />}
                        >
                            Simpan Rencana Konten
                        </Button>
                    </div>
                </form>
            </Modal>
        </AppLayout>
    );
}
