import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, router, useForm, usePage } from '@inertiajs/react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'framer-motion';
import {
    AlertTriangle,
    ArrowUpRight,
    Calendar as CalendarIcon,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    Clock,
    FileText,
    Search,
    X,
} from 'lucide-react';
import { ContentDetailSheet } from '@/Components/ContentDetailSheet';
import { DashboardAiDigestWidget } from '@/Components/DashboardAiDigestWidget';
import { ContentStatusDonutCard } from '@/Components/Dashboard/ContentStatusDonutCard';
import {
    addDaysIso,
    DASHBOARD_FOCUS_RING,
    formatShortIndoDate,
    getWeekBoundsIso,
    type DashboardPeriod,
} from '@/Components/Dashboard/dashboardHelpers';
import {
    HaloApuQueueCard,
    PersonAvatar,
    type RightQueueMode,
} from '@/Components/Dashboard/HaloApuQueueCard';
import { InstagramStatusStrip } from '@/Components/Dashboard/InstagramStatusStrip';
import { YouTubeStatusStrip } from '@/Components/Dashboard/YouTubeStatusStrip';
import { KpiSummaryGrid, type KpiCounts } from '@/Components/Dashboard/KpiSummaryGrid';
import { PillarMixCard } from '@/Components/Dashboard/PillarMixCard';
import {
    PipelineProgressCard,
    type OverviewBarMode,
} from '@/Components/Dashboard/PipelineProgressCard';
import { PlatformBreakdownCard } from '@/Components/Dashboard/PlatformBreakdownCard';
import { ReachTrendCard } from '@/Components/Dashboard/ReachTrendCard';
import {
    TeamTodoCard,
    type FlattenedDashboardTask,
    type TaskScopeFilter,
    type TaskTimeFilter,
} from '@/Components/Dashboard/TeamTodoCard';
import { WeeklyScheduleCard } from '@/Components/Dashboard/WeeklyScheduleCard';
import { Badge } from '@/Components/UI/Badge';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { Select } from '@/Components/UI/Select';
import { ContentIdBadge, StatusChip } from '@/Components/UI/Semantics';
import { Sheet } from '@/Components/UI/Sheet';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { runChunkedInstagramSync, runQuickNewPostCheck } from '@/lib/instagramSync';
import { runChunkedYouTubeSync } from '@/lib/youtubeSync';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type {
    DashboardIncomingTicket,
    DashboardTrendPoint,
    InstitutionalActivity,
    ProductionTaskItem,
    SparcContentItem,
    SparcPublication,
    SparcSystemSettings,
    SparcTeamMember,
} from '@/types/sparc';

interface DashboardStatsPayload {
    statusCounts: Record<string, number>;
    channels: Record<string, { posts: number; reach: number }>;
    overdueCount: number;
    monthlyPublishedCount: number;
    totalItems: number;
}

interface DashboardPageProps {
    today?: string;
    contentItems?: SparcContentItem[];
    activities?: InstitutionalActivity[];
    publications?: SparcPublication[];
    team?: SparcTeamMember[];
    settings?: SparcSystemSettings;
    incomingTickets?: DashboardIncomingTicket[];
    performanceTrend?: DashboardTrendPoint[];
    dashboardStats?: DashboardStatsPayload;
}

const PERIOD_OPTIONS: Array<{ id: DashboardPeriod; label: string }> = [
    { id: 'today', label: 'Hari Ini' },
    { id: 'week', label: 'Minggu Ini' },
    { id: 'month', label: 'Bulan Ini' },
];

const dashboardContainerVariants: Variants = {
    hidden: {},
    show: {
        transition: {
            staggerChildren: 0.04,
        },
    },
};

const dashboardItemVariants: Variants = {
    hidden: { opacity: 0, y: 8 },
    show: {
        opacity: 1,
        y: 0,
        transition: {
            duration: 0.22,
            ease: MD3_EASING.decelerate,
        },
    },
};

export default function DashboardIndex({
    today = '2026-10-27',
    contentItems = [],
    activities = [],
    publications = [],
    team = [],
    settings,
    incomingTickets = [],
    performanceTrend = [],
    dashboardStats,
}: DashboardPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const currentUser = props.auth?.user;
    const can = props.auth?.can;
    const { success: toastSuccess, error: toastError } = useToast();
    const shouldReduceMotion = Boolean(useReducedMotion());

    const firstName = useMemo(() => {
        const raw = (currentUser?.name ?? '').trim();
        if (!raw) {
            return 'Tim HUMAS';
        }
        return raw.split(/\s+/)[0] || 'Tim HUMAS';
    }, [currentUser?.name]);

    const [period, setPeriod] = useState<DashboardPeriod>('month');

    // Cross-Module Search State
    const [searchQuery, setSearchQuery] = useState('');
    const [searchFocused, setSearchFocused] = useState(false);
    const searchContainerRef = useRef<HTMLDivElement | null>(null);

    // To-Do Tim States
    const [taskTimeFilter, setTaskTimeFilter] = useState<TaskTimeFilter>('all');
    const [taskScope, setTaskScope] = useState<TaskScopeFilter>('team_ongoing');
    const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
    const [quickAddOpen, setQuickAddOpen] = useState(false);
    const [quickAddMode, setQuickAddMode] = useState<'task' | 'content'>('task');

    // Pipeline & Queue States
    const [overviewMode, setOverviewMode] = useState<OverviewBarMode>('pipeline');
    const [rightQueueMode, setRightQueueMode] = useState<RightQueueMode>('tickets');

    // Drawers & Actions
    const [selectedItem, setSelectedItem] = useState<SparcContentItem | null>(null);
    const activeSelectedItem = useMemo(
        () => (selectedItem ? contentItems.find((i) => i.id === selectedItem.id) ?? selectedItem : null),
        [selectedItem, contentItems]
    );
    const [approvingId, setApprovingId] = useState<string | null>(null);
    const [selectedTicket, setSelectedTicket] = useState<DashboardIncomingTicket | null>(null);
    const [isSyncingIgDash, setIsSyncingIgDash] = useState(false);
    const [igSyncProgress, setIgSyncProgress] = useState(0);
    const [isSyncingYtDash, setIsSyncingYtDash] = useState(false);
    const [ytSyncProgress, setYtSyncProgress] = useState(0);

    const igDash = settings?.instagram ?? props.instagramStatus;
    const ytDash = (settings as { youtube?: typeof props.youtubeStatus } | undefined)?.youtube ?? props.youtubeStatus;
    const unrepliedIgCount = props.workspaceBadges?.unrepliedComments ?? 0;

    useEffect(() => {
        if (!(can?.editContent || can?.managePublishing)) {
            return;
        }
        let cancelled = false;
        void runQuickNewPostCheck().then((res) => {
            if (!cancelled && res.importedCount > 0) {
                toastSuccess(
                    'Konten Instagram Baru Disinkronkan',
                    `${res.importedCount.toLocaleString('id-ID')} postingan baru otomatis ditambahkan ke Dashboard.`
                );
                router.reload({
                    only: ['contentItems', 'publications', 'performanceTrend', 'dashboardStats'],
                });
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleSyncIgFromDashboard = async () => {
        setIsSyncingIgDash(true);
        setIgSyncProgress(0);
        const res = await runChunkedInstagramSync({
            mode: 'smart',
            includeProfile: true,
            onProgress: (p) => setIgSyncProgress(p.fetchedCount),
        });
        setIsSyncingIgDash(false);
        if (!res.success) {
            toastError('Sinkronisasi IG Gagal', res.error || 'Gagal menyinkronkan data Instagram.');
            return;
        }
        toastSuccess(
            'Instagram Disinkronkan',
            `${res.syncedCount.toLocaleString('id-ID')} postingan diperbarui (${res.importedCount.toLocaleString('id-ID')} postingan baru diimpor).`
        );
        router.reload();
    };

    const handleSyncYtFromDashboard = async () => {
        setIsSyncingYtDash(true);
        setYtSyncProgress(0);
        const res = await runChunkedYouTubeSync({
            mode: 'smart',
            includeProfile: true,
            onProgress: (p) => setYtSyncProgress(p.fetchedCount),
        });
        setIsSyncingYtDash(false);
        if (!res.success) {
            toastError('Sinkronisasi YouTube Gagal', res.error || 'Gagal menyinkronkan data YouTube.');
            return;
        }
        toastSuccess(
            'YouTube Disinkronkan',
            `${res.syncedCount.toLocaleString('id-ID')} video diperbarui (${res.importedCount.toLocaleString('id-ID')} video baru diimpor).`
        );
        router.reload();
    };

    useEffect(() => {
        const handleOutside = (e: MouseEvent) => {
            if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
                setSearchFocused(false);
            }
        };
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setSearchFocused(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('keydown', handleKey);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('keydown', handleKey);
        };
    }, []);

    // Quick-Add Subtask Form (`POST /tasks`)
    const taskForm = useForm({
        content_item_id: contentItems[0]?.id ?? 'ci-1',
        title: '',
        task_type: 'design' as ProductionTaskItem['taskType'],
        assigned_to: currentUser?.name ?? 'Tim HUMAS',
        due_date: today,
    });

    // Quick-Add Content Item Form (`POST /planner/items`)
    const contentForm = useForm({
        title: '',
        platform: 'instagram' as 'instagram' | 'youtube' | 'tiktok' | 'facebook' | 'x',
        format: 'reels_shorts',
        pillar: 'edukasi',
        publish_date: addDaysIso(today, 3),
        caption: '',
        status: 'todo',
        redirect_to: 'stay',
    });

    const weekBounds = useMemo(() => getWeekBoundsIso(today), [today]);

    const scopedContentItems = useMemo(() => {
        if (period === 'month') {
            return contentItems;
        }
        if (period === 'today') {
            return contentItems.filter(
                (item) =>
                    item.productionDeadline <= addDaysIso(today, 1) ||
                    item.publishDate === today ||
                    item.status === 'review_approval' ||
                    item.status === 'in_progress'
            );
        }
        return contentItems.filter(
            (item) =>
                (item.productionDeadline >= weekBounds.start &&
                    item.productionDeadline <= weekBounds.end) ||
                (item.publishDate >= weekBounds.start && item.publishDate <= weekBounds.end) ||
                item.status !== 'published'
        );
    }, [contentItems, period, today, weekBounds]);

    // Flatten all production subtasks
    const allTasks = useMemo<FlattenedDashboardTask[]>(() => {
        const list: FlattenedDashboardTask[] = [];
        for (const item of contentItems) {
            for (const t of item.tasks || []) {
                list.push({
                    id: t.id,
                    title: t.title,
                    taskType: t.taskType,
                    status: t.status,
                    assignedTo: t.assignedTo,
                    dueDate: t.dueDate,
                    parentItem: item,
                });
            }
        }
        return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    }, [contentItems]);

    const ongoingTeamTaskCount = useMemo(
        () => allTasks.filter((t) => t.status !== 'done').length,
        [allTasks]
    );

    // Unified KPI & Donut Counts
    const kpiCounts = useMemo<KpiCounts>(() => {
        if (period === 'month' && dashboardStats) {
            const sc = dashboardStats.statusCounts;
            const planned = (sc.inbox ?? 0) + (sc.briefing ?? 0);
            const reviewCount = sc.review_approval ?? 0;
            const inProduction = (sc.in_progress ?? 0) + reviewCount;
            const readyToPublish = sc.ready_to_publish ?? 0;
            const published = sc.published ?? 0;
            return {
                planned,
                inProduction,
                readyToPublish,
                published,
                reviewCount,
                monthlyPublishedCount: dashboardStats.monthlyPublishedCount ?? null,
            };
        }

        let planned = 0;
        let inProduction = 0;
        let reviewCount = 0;
        let readyToPublish = 0;
        let published = 0;

        for (const item of scopedContentItems) {
            if (item.status === 'published') {
                published += 1;
            } else if (item.status === 'ready_to_publish') {
                readyToPublish += 1;
            } else if (item.status === 'review_approval') {
                inProduction += 1;
                reviewCount += 1;
            } else if (item.status === 'in_progress') {
                inProduction += 1;
            } else {
                planned += 1;
            }
        }

        return {
            planned,
            inProduction,
            readyToPublish,
            published,
            reviewCount,
            monthlyPublishedCount: null,
        };
    }, [period, dashboardStats, scopedContentItems]);

    const overdueItems = useMemo(
        () =>
            scopedContentItems.filter(
                (item) =>
                    item.status !== 'published' &&
                    Boolean(item.productionDeadline) &&
                    item.productionDeadline < today
            ),
        [scopedContentItems, today]
    );

    const pendingApprovals = useMemo(
        () => contentItems.filter((item) => item.status === 'review_approval'),
        [contentItems]
    );

    const monthlyTarget = settings?.monthlyContentTarget ?? 24;

    const pipelineMetrics = useMemo(() => {
        if (period === 'month' && dashboardStats) {
            const sc = dashboardStats.statusCounts;
            return {
                review: sc.review_approval ?? 0,
                inProd: sc.in_progress ?? 0,
                ready: sc.ready_to_publish ?? 0,
                pub: dashboardStats.monthlyPublishedCount ?? (sc.published ?? 0),
                draft: (sc.inbox ?? 0) + (sc.briefing ?? 0),
                overdueCount: dashboardStats.overdueCount ?? overdueItems.length,
                totalCount: dashboardStats.totalItems ?? scopedContentItems.length,
            };
        }
        return {
            review: scopedContentItems.filter((i) => i.status === 'review_approval').length,
            inProd: scopedContentItems.filter((i) => i.status === 'in_progress').length,
            ready: scopedContentItems.filter((i) => i.status === 'ready_to_publish').length,
            pub: scopedContentItems.filter((i) => i.status === 'published').length,
            draft: scopedContentItems.filter(
                (i) => i.status === 'inbox' || i.status === 'briefing'
            ).length,
            overdueCount: overdueItems.length,
            totalCount: scopedContentItems.length,
        };
    }, [period, dashboardStats, scopedContentItems, overdueItems.length]);

    const channelMap = useMemo(() => {
        const source =
            period === 'month' && dashboardStats?.channels ? dashboardStats.channels : null;
        const map: Record<string, { posts: number; reach: number }> = {
            instagram: source?.instagram ? { ...source.instagram } : { posts: 0, reach: 0 },
            youtube: source?.youtube ? { ...source.youtube } : { posts: 0, reach: 0 },
            tiktok: source?.tiktok ? { ...source.tiktok } : { posts: 0, reach: 0 },
            website: source?.website ? { ...source.website } : { posts: 0, reach: 0 },
            whatsapp: source?.whatsapp ? { ...source.whatsapp } : { posts: 0, reach: 0 },
        };

        if (source) {
            for (const [k, v] of Object.entries(source)) {
                map[k] = { ...v };
            }
        } else {
            for (const item of scopedContentItems) {
                if (!map[item.platform]) {
                    map[item.platform] = { posts: 0, reach: 0 };
                }
                map[item.platform].posts += 1;
            }
            for (const pub of publications) {
                if (!map[pub.platform]) {
                    map[pub.platform] = { posts: 0, reach: 0 };
                }
                map[pub.platform].reach += pub.metrics?.reach ?? 0;
            }
        }

        return map;
    }, [period, dashboardStats, scopedContentItems, publications]);

    const openHaloTickets = useMemo(
        () => incomingTickets.filter((t) => t.syncStatus === 'pending'),
        [incomingTickets]
    );

    const hasPillarData = useMemo(
        () => contentItems.some((item) => Boolean(item.pillar && item.pillar.trim())),
        [contentItems]
    );

    // Cross-Module Search Results
    const searchResults = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) {
            return null;
        }

        const matchedContent = contentItems
            .filter(
                (c) =>
                    c.title.toLowerCase().includes(q) ||
                    c.contentId.toLowerCase().includes(q) ||
                    c.picName.toLowerCase().includes(q) ||
                    c.platform.toLowerCase().includes(q)
            )
            .slice(0, 4);

        const matchedTasks = allTasks
            .filter(
                (t) =>
                    t.title.toLowerCase().includes(q) ||
                    t.assignedTo.toLowerCase().includes(q)
            )
            .slice(0, 3);

        const matchedActivities = activities
            .filter(
                (a) =>
                    a.title.toLowerCase().includes(q) ||
                    (a.description || '').toLowerCase().includes(q)
            )
            .slice(0, 2);

        const matchedTickets = incomingTickets
            .filter(
                (t) =>
                    t.title.toLowerCase().includes(q) ||
                    t.haloapuTicketId.toLowerCase().includes(q) ||
                    t.requesterName.toLowerCase().includes(q)
            )
            .slice(0, 3);

        const total =
            matchedContent.length +
            matchedTasks.length +
            matchedActivities.length +
            matchedTickets.length;

        return {
            total,
            matchedContent,
            matchedTasks,
            matchedActivities,
            matchedTickets,
        };
    }, [searchQuery, contentItems, allTasks, activities, incomingTickets]);

    // Handlers
    const handleToggleTaskStatus = (e: React.MouseEvent, task: FlattenedDashboardTask) => {
        e.stopPropagation();
        if (!can?.updateTasks) {
            toastError(
                'Akses Dibatasi',
                'Peran Anda tidak memiliki izin memperbarui sub-tugas produksi.'
            );
            return;
        }
        const nextStatus = task.status === 'done' ? 'in_progress' : 'done';
        setTogglingTaskId(task.id);
        router.patch(
            `/tasks/${task.id}/status`,
            {
                content_item_id: task.parentItem.id,
                status: nextStatus,
            },
            {
                preserveScroll: true,
                onFinish: () => setTogglingTaskId(null),
            }
        );
    };

    const handleQuickApprove = (item: SparcContentItem) => {
        setApprovingId(item.id);
        router.patch(
            `/content/${item.id}/status`,
            { status: 'ready_to_publish' },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setSelectedItem((prev) =>
                        prev && prev.id === item.id ? { ...prev, status: 'ready_to_publish' } : prev
                    );
                },
                onFinish: () => setApprovingId(null),
                onError: (errors) => {
                    toastError(
                        'Persetujuan Ditolak',
                        errors.status || 'Anda tidak memiliki wewenang menyetujui konten ini.'
                    );
                },
            }
        );
    };

    const handleSubmitTask = (e: React.FormEvent) => {
        e.preventDefault();
        taskForm.post('/tasks', {
            preserveScroll: true,
            onSuccess: () => {
                setQuickAddOpen(false);
                taskForm.reset('title');
            },
        });
    };

    const handleSubmitContent = (e: React.FormEvent) => {
        e.preventDefault();
        contentForm.post('/planner/items', {
            preserveScroll: true,
            onSuccess: () => {
                setQuickAddOpen(false);
                contentForm.reset('title', 'caption');
            },
        });
    };

    const openQuickAdd = (mode: 'task' | 'content') => {
        setQuickAddMode(mode);
        setQuickAddOpen(true);
    };

    const activePeriodLabel =
        PERIOD_OPTIONS.find((p) => p.id === period)?.label ?? 'Bulan Ini';

    return (
        <AppLayout title="Dashboard">
            <motion.div
                variants={dashboardContainerVariants}
                initial={shouldReduceMotion ? false : 'hidden'}
                animate="show"
                className="space-y-6 min-w-0"
            >
                {/* 1. Greeting Header + Cross-Module Search + Period Pill */}
                <motion.header
                    variants={shouldReduceMotion ? undefined : dashboardItemVariants}
                    className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0"
                >
                    <div className="min-w-0 flex-1">
                        <h1 className="text-2xl sm:text-[1.65rem] font-bold tracking-[-0.02em] text-[var(--md-sys-color-on-surface)] leading-tight [overflow-wrap:anywhere] min-w-0">
                            Selamat datang, {firstName}
                        </h1>
                        <p className="mt-1 text-sm sm:text-base text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                            Kelola rencana, produksi, dan publikasi konten dalam satu tempat.
                        </p>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
                        {/* Cross-Module Search */}
                        <div ref={searchContainerRef} className="relative w-full sm:w-72 md:w-80">
                            <div className="relative flex items-center">
                                <Search
                                    className="w-4 h-4 text-[var(--md-sys-color-on-surface-muted)] absolute left-3.5 pointer-events-none"
                                    aria-hidden="true"
                                />
                                <input
                                    type="search"
                                    value={searchQuery}
                                    onFocus={() => setSearchFocused(true)}
                                    onChange={(e) => {
                                        setSearchQuery(e.target.value);
                                        setSearchFocused(true);
                                    }}
                                    placeholder="Cari konten, tugas, atau tiket..."
                                    aria-label="Cari lintas modul di Dashboard"
                                    className={cn(
                                        'w-full h-10 pl-10 pr-9 rounded-xl bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] text-sm text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] hover:border-[var(--md-sys-color-outline)] focus:border-[var(--sparc-brand-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sparc-brand-blue)] focus-visible:transition-none transition-colors disabled:opacity-50',
                                        DASHBOARD_FOCUS_RING
                                    )}
                                />
                                {searchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => setSearchQuery('')}
                                        aria-label="Bersihkan kata kunci"
                                        className={cn(
                                            'absolute right-2 p-1 rounded-lg text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer transition-colors active:opacity-80 disabled:opacity-50',
                                            DASHBOARD_FOCUS_RING
                                        )}
                                    >
                                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                )}
                            </div>

                            <AnimatePresence>
                                {searchFocused && searchResults && (
                                    <motion.div
                                        initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={shouldReduceMotion ? undefined : { opacity: 0, y: 4 }}
                                        transition={{ duration: 0.14 }}
                                        className="absolute right-0 left-0 mt-2 z-40 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-3)] p-3 max-h-[420px] overflow-y-auto space-y-3"
                                    >
                                        {searchResults.total === 0 ? (
                                            <div className="py-6 text-center text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                                Tidak ditemukan konten, tugas, agenda, atau tiket untuk "{searchQuery}".
                                            </div>
                                        ) : (
                                            <>
                                                {searchResults.matchedContent.length > 0 && (
                                                    <div className="space-y-1">
                                                        <div className="px-2.5 text-xs font-semibold text-[var(--md-sys-color-on-surface-muted)]">
                                                            Item Konten (<span className="tabular-nums">{searchResults.matchedContent.length}</span>)
                                                        </div>
                                                        {searchResults.matchedContent.map((item) => (
                                                            <button
                                                                key={item.id}
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedItem(item);
                                                                    setSearchFocused(false);
                                                                }}
                                                                className={cn(
                                                                    'w-full text-left px-2.5 py-2 rounded-xl hover:bg-[var(--md-sys-color-surface-container)] flex items-center justify-between gap-2 cursor-pointer transition-colors active:opacity-90 disabled:opacity-50',
                                                                    DASHBOARD_FOCUS_RING
                                                                )}
                                                            >
                                                                <div className="min-w-0">
                                                                    <div className="flex items-center gap-1.5">
                                                                        <ContentIdBadge contentId={item.contentId} />
                                                                        <StatusChip status={item.status} compact />
                                                                    </div>
                                                                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] truncate mt-1 [overflow-wrap:anywhere]">
                                                                        {item.title}
                                                                    </p>
                                                                </div>
                                                                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)] shrink-0" aria-hidden="true" />
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}

                                                {searchResults.matchedTasks.length > 0 && (
                                                    <div className="space-y-1">
                                                        <div className="px-2.5 text-xs font-semibold text-[var(--md-sys-color-on-surface-muted)]">
                                                            Sub-Tugas Produksi (<span className="tabular-nums">{searchResults.matchedTasks.length}</span>)
                                                        </div>
                                                        {searchResults.matchedTasks.map((t) => (
                                                            <button
                                                                key={t.id}
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedItem(t.parentItem);
                                                                    setSearchFocused(false);
                                                                }}
                                                                className={cn(
                                                                    'w-full text-left px-2.5 py-2 rounded-xl hover:bg-[var(--md-sys-color-surface-container)] flex items-center justify-between gap-2 cursor-pointer transition-colors active:opacity-90 disabled:opacity-50',
                                                                    DASHBOARD_FOCUS_RING
                                                                )}
                                                            >
                                                                <div className="min-w-0">
                                                                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                                        {t.title}
                                                                    </p>
                                                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] truncate">
                                                                        PIC: {t.assignedTo} ({t.parentItem.contentId})
                                                                    </p>
                                                                </div>
                                                                <ChevronRight className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)] shrink-0" aria-hidden="true" />
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}

                                                {searchResults.matchedTickets.length > 0 && (
                                                    <div className="space-y-1">
                                                        <div className="px-2.5 text-xs font-semibold text-[var(--md-sys-color-on-surface-muted)]">
                                                            Tiket HALO APU (<span className="tabular-nums">{searchResults.matchedTickets.length}</span>)
                                                        </div>
                                                        {searchResults.matchedTickets.map((t) => (
                                                            <button
                                                                key={t.id}
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedTicket(t);
                                                                    setSearchFocused(false);
                                                                }}
                                                                className={cn(
                                                                    'w-full text-left px-2.5 py-2 rounded-xl hover:bg-[var(--md-sys-color-surface-container)] flex items-center justify-between gap-2 cursor-pointer transition-colors active:opacity-90 disabled:opacity-50',
                                                                    DASHBOARD_FOCUS_RING
                                                                )}
                                                            >
                                                                <div className="min-w-0">
                                                                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                                        #{t.haloapuTicketId}: {t.title}
                                                                    </p>
                                                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] truncate">
                                                                        {t.requesterName}
                                                                    </p>
                                                                </div>
                                                                <ChevronRight className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)] shrink-0" aria-hidden="true" />
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}

                                                {searchResults.matchedActivities.length > 0 && (
                                                    <div className="space-y-1">
                                                        <div className="px-2.5 text-xs font-semibold text-[var(--md-sys-color-on-surface-muted)]">
                                                            Agenda Lembaga (<span className="tabular-nums">{searchResults.matchedActivities.length}</span>)
                                                        </div>
                                                        {searchResults.matchedActivities.map((act) => (
                                                            <Link
                                                                key={act.id}
                                                                href="/calendar"
                                                                onClick={() => setSearchFocused(false)}
                                                                className={cn(
                                                                    'px-2.5 py-2 rounded-xl hover:bg-[var(--md-sys-color-surface-container)] flex items-center justify-between gap-2 transition-colors active:opacity-90',
                                                                    DASHBOARD_FOCUS_RING
                                                                )}
                                                            >
                                                                <div className="min-w-0">
                                                                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                                        {act.title}
                                                                    </p>
                                                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                                                        {formatShortIndoDate(act.activityDate)}
                                                                    </p>
                                                                </div>
                                                                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)] shrink-0" aria-hidden="true" />
                                                            </Link>
                                                        ))}
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>

                        {/* Calm Period Pill Dropdown */}
                        <DropdownMenu.Root>
                            <DropdownMenu.Trigger asChild>
                                <button
                                    type="button"
                                    aria-label={`Periode ringkasan: ${activePeriodLabel}`}
                                    className={cn(
                                        'inline-flex h-10 items-center justify-between sm:justify-center gap-2 px-4 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] shadow-[var(--md-elevation-1)] text-sm font-semibold text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer whitespace-nowrap active:scale-[0.98] disabled:opacity-50 shrink-0',
                                        DASHBOARD_FOCUS_RING
                                    )}
                                >
                                    <span className="inline-flex items-center gap-2">
                                        <CalendarIcon
                                            className="w-4 h-4 text-[var(--sparc-brand-navy)] dark:text-[var(--sparc-brand-blue)] shrink-0"
                                            aria-hidden="true"
                                        />
                                        <span>{activePeriodLabel}</span>
                                    </span>
                                    <ChevronDown
                                        className="w-4 h-4 text-[var(--md-sys-color-on-surface-muted)] shrink-0"
                                        aria-hidden="true"
                                    />
                                </button>
                            </DropdownMenu.Trigger>
                            <DropdownMenu.Portal>
                                <DropdownMenu.Content
                                    align="end"
                                    sideOffset={6}
                                    className="z-50 w-44 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] p-1.5 shadow-[var(--md-elevation-3)]"
                                >
                                    {PERIOD_OPTIONS.map((opt) => (
                                        <DropdownMenu.Item
                                            key={opt.id}
                                            onSelect={() => setPeriod(opt.id)}
                                            className={cn(
                                                'flex items-center justify-between px-3 py-2 rounded-xl text-xs sm:text-sm cursor-pointer outline-none',
                                                period === opt.id
                                                    ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold'
                                                    : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)]'
                                            )}
                                        >
                                            <span>{opt.label}</span>
                                            {period === opt.id && (
                                                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                            )}
                                        </DropdownMenu.Item>
                                    ))}
                                </DropdownMenu.Content>
                            </DropdownMenu.Portal>
                        </DropdownMenu.Root>
                    </div>
                </motion.header>

                {/* 2. Four Pastel KPI Cards */}
                <KpiSummaryGrid counts={kpiCounts} isMonthPeriod={period === 'month'} />

                {/* 3. Main Row (7/5 Split): Jadwal Konten Minggu Ini + Status Konten Donut & To-Do Tim */}
                <motion.div
                    variants={shouldReduceMotion ? undefined : dashboardItemVariants}
                    className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch min-w-0"
                >
                    <div className="lg:col-span-7 flex flex-col min-w-0">
                        <WeeklyScheduleCard
                            today={today}
                            contentItems={contentItems}
                            publications={publications}
                            activities={activities}
                            canCreateContent={Boolean(can?.editContent)}
                            onSelectItem={(item) => setSelectedItem(item)}
                            onCreateContent={() => openQuickAdd('content')}
                        />
                    </div>

                    <div className="lg:col-span-5 flex flex-col gap-5 sm:gap-6 min-w-0">
                        <ContentStatusDonutCard counts={kpiCounts} period={period} />

                        <TeamTodoCard
                            today={today}
                            allTasks={allTasks}
                            ongoingTeamTaskCount={ongoingTeamTaskCount}
                            currentUserName={currentUser?.name}
                            taskTimeFilter={taskTimeFilter}
                            taskScope={taskScope}
                            togglingTaskId={togglingTaskId}
                            canUpdateTasks={Boolean(can?.updateTasks)}
                            canQuickAdd={Boolean(can?.updateTasks || can?.editContent)}
                            onChangeTimeFilter={setTaskTimeFilter}
                            onChangeScope={setTaskScope}
                            onToggleTaskStatus={handleToggleTaskStatus}
                            onSelectItem={(item) => setSelectedItem(item)}
                            onOpenQuickAdd={() => openQuickAdd(can?.updateTasks ? 'task' : 'content')}
                        />
                    </div>
                </motion.div>

                {/* 4. Second Grid: Distribusi Platform | Komposisi Pilar | Tiket HALO APU */}
                <motion.div
                    variants={shouldReduceMotion ? undefined : dashboardItemVariants}
                    className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch min-w-0"
                >
                    <div className={cn(hasPillarData ? 'lg:col-span-4' : 'lg:col-span-6', 'flex flex-col min-w-0')}>
                        <PlatformBreakdownCard
                            channelMap={channelMap}
                            period={period}
                            monthlyTarget={monthlyTarget}
                        />
                    </div>

                    {hasPillarData && (
                        <div className="lg:col-span-4 flex flex-col min-w-0">
                            <PillarMixCard contentItems={scopedContentItems} period={period} />
                        </div>
                    )}

                    <div className={cn(hasPillarData ? 'lg:col-span-4' : 'lg:col-span-6', 'flex flex-col min-w-0')}>
                        <HaloApuQueueCard
                            mode={rightQueueMode}
                            openHaloTickets={openHaloTickets}
                            pendingApprovals={pendingApprovals}
                            approvingId={approvingId}
                            canApprove={Boolean(can?.approveContent)}
                            onChangeMode={setRightQueueMode}
                            onSelectTicket={(ticket) => setSelectedTicket(ticket)}
                            onSelectItem={(item) => setSelectedItem(item)}
                            onQuickApprove={handleQuickApprove}
                        />
                    </div>
                </motion.div>

                {/* 5. Remaining Existing Capabilities: Instagram Strip, AI Strategy Digest, Reach vs Interaksi & Pipeline */}
                <motion.div
                    variants={shouldReduceMotion ? undefined : dashboardItemVariants}
                    className="space-y-5 sm:space-y-6 min-w-0"
                >
                    <InstagramStatusStrip
                        igDash={igDash}
                        unrepliedIgCount={unrepliedIgCount}
                        canManageSettings={Boolean(can?.manageSettings)}
                        canSync={Boolean(can?.managePublishing || can?.editContent || can?.manageSettings)}
                        isSyncing={isSyncingIgDash}
                        syncProgress={igSyncProgress}
                        onSync={() => void handleSyncIgFromDashboard()}
                    />

                    <YouTubeStatusStrip
                        ytDash={ytDash}
                        canManageSettings={Boolean(can?.manageSettings)}
                        canSync={Boolean(can?.managePublishing || can?.editContent || can?.manageSettings)}
                        isSyncing={isSyncingYtDash}
                        syncProgress={ytSyncProgress}
                        onSync={() => void handleSyncYtFromDashboard()}
                    />

                    <DashboardAiDigestWidget aiConfigured={settings?.ai?.has_api_key ?? true} />

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch min-w-0">
                        <div className="lg:col-span-5 flex flex-col min-w-0">
                            <ReachTrendCard
                                performanceTrend={performanceTrend}
                                period={period}
                            />
                        </div>

                        <div className="lg:col-span-7 flex flex-col min-w-0">
                            <PipelineProgressCard
                                overviewMode={overviewMode}
                                onChangeMode={setOverviewMode}
                                pipelineMetrics={pipelineMetrics}
                                channelMap={channelMap}
                                team={team}
                                ongoingTeamTaskCount={ongoingTeamTaskCount}
                                monthlyTarget={monthlyTarget}
                                canViewWorkload={Boolean(can?.viewTeamWorkload)}
                                igConnected={igDash?.connected}
                                igUsername={igDash?.username}
                            />
                        </div>
                    </div>
                </motion.div>
            </motion.div>

            {/* Quick-Add Modal */}
            <Modal
                isOpen={quickAddOpen}
                onClose={() => setQuickAddOpen(false)}
                title={quickAddMode === 'task' ? 'Tambah Sub-Tugas Produksi' : 'Buat Rencana Konten Baru'}
                description="Tambahkan pekerjaan langsung dari Dashboard HUMAS tanpa berpindah modul"
                maxWidth="md"
            >
                <div className="space-y-4">
                    {can?.updateTasks && can?.editContent && (
                        <div className="inline-flex h-9 items-center gap-1 p-1 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]">
                            <button
                                type="button"
                                onClick={() => setQuickAddMode('task')}
                                className={cn(
                                    'h-7 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer active:opacity-90 disabled:opacity-50',
                                    DASHBOARD_FOCUS_RING,
                                    quickAddMode === 'task'
                                        ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                        : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                )}
                            >
                                Sub-Tugas Produksi
                            </button>
                            <button
                                type="button"
                                onClick={() => setQuickAddMode('content')}
                                className={cn(
                                    'h-7 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer active:opacity-90 disabled:opacity-50',
                                    DASHBOARD_FOCUS_RING,
                                    quickAddMode === 'content'
                                        ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                        : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                )}
                            >
                                Konten Baru
                            </button>
                        </div>
                    )}

                    {quickAddMode === 'task' ? (
                        <form onSubmit={handleSubmitTask} noValidate className="space-y-3.5">
                            <Select
                                label="Item Konten Induk"
                                value={taskForm.data.content_item_id}
                                onChange={(e) => taskForm.setData('content_item_id', e.target.value)}
                                error={taskForm.errors.content_item_id}
                            >
                                {contentItems.map((ci) => (
                                    <option key={ci.id} value={ci.id}>
                                        {ci.contentId}: {ci.title}
                                    </option>
                                ))}
                            </Select>

                            <Input
                                label="Nama Sub-Tugas Produksi"
                                placeholder="Contoh: Revisi transisi bumper akhir Reels"
                                value={taskForm.data.title}
                                onChange={(e) => taskForm.setData('title', e.target.value)}
                                error={taskForm.errors.title}
                                required
                            />

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <Select
                                    label="Jenis Tugas"
                                    value={taskForm.data.task_type}
                                    onChange={(e) =>
                                        taskForm.setData(
                                            'task_type',
                                            e.target.value as ProductionTaskItem['taskType']
                                        )
                                    }
                                >
                                    <option value="scripting">Penulisan Naskah</option>
                                    <option value="design">Desain Visual</option>
                                    <option value="video">Penyuntingan Video</option>
                                    <option value="review">Review Redaksi</option>
                                    <option value="approval">Persetujuan Pimpinan</option>
                                    <option value="distribution">Distribusi Kanal</option>
                                </Select>

                                <Select
                                    label="Ditugaskan Kepada (PIC)"
                                    value={taskForm.data.assigned_to}
                                    onChange={(e) => taskForm.setData('assigned_to', e.target.value)}
                                >
                                    {team
                                        .filter((m) => m.primaryRole !== 'viewer')
                                        .map((m) => (
                                            <option key={m.id} value={m.name}>
                                                {m.name}
                                            </option>
                                        ))}
                                </Select>
                            </div>

                            <Input
                                label="Tenggat Sub-Tugas"
                                type="date"
                                value={taskForm.data.due_date}
                                onChange={(e) => taskForm.setData('due_date', e.target.value)}
                                error={taskForm.errors.due_date}
                                required
                            />

                            <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    type="button"
                                    onClick={() => setQuickAddOpen(false)}
                                >
                                    Batal
                                </Button>
                                <Button
                                    variant="primary"
                                    size="sm"
                                    type="submit"
                                    isLoading={taskForm.processing}
                                >
                                    Simpan Tugas
                                </Button>
                            </div>
                        </form>
                    ) : (
                        <form onSubmit={handleSubmitContent} noValidate className="space-y-3.5">
                            <Input
                                label="Judul Rencana Konten"
                                placeholder="Contoh: Infografis Layanan Pengaduan Terpadu"
                                value={contentForm.data.title}
                                onChange={(e) => contentForm.setData('title', e.target.value)}
                                error={contentForm.errors.title}
                                required
                            />

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <Select
                                    label="Kanal Utama"
                                    value={contentForm.data.platform}
                                    onChange={(e) =>
                                        contentForm.setData(
                                            'platform',
                                            e.target.value as typeof contentForm.data.platform
                                        )
                                    }
                                >
                                    <option value="instagram">Instagram</option>
                                    <option value="youtube">YouTube</option>
                                    <option value="tiktok">TikTok</option>
                                    <option value="facebook">Facebook</option>
                                    <option value="x">X (Twitter)</option>
                                </Select>

                                <Input
                                    label="Target Tanggal Tayang"
                                    type="date"
                                    value={contentForm.data.publish_date}
                                    onChange={(e) => contentForm.setData('publish_date', e.target.value)}
                                />
                            </div>

                            <Textarea
                                label="Ringkasan Brief Awal"
                                rows={3}
                                placeholder="Objektif komunikasi atau poin utama konten..."
                                value={contentForm.data.caption}
                                onChange={(e) => contentForm.setData('caption', e.target.value)}
                            />

                            <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    type="button"
                                    onClick={() => setQuickAddOpen(false)}
                                >
                                    Batal
                                </Button>
                                <Button
                                    variant="primary"
                                    size="sm"
                                    type="submit"
                                    isLoading={contentForm.processing}
                                >
                                    Buat Konten
                                </Button>
                            </div>
                        </form>
                    )}
                </div>
            </Modal>

            {/* Shared Content Detail Slide-Over */}
            <ContentDetailSheet
                item={activeSelectedItem}
                today={today}
                team={team}
                onClose={() => setSelectedItem(null)}
            />

            {/* HALO APU Ticket Slide-Over */}
            <Sheet
                isOpen={Boolean(selectedTicket)}
                onClose={() => setSelectedTicket(null)}
                title={
                    selectedTicket
                        ? `Tiket HALO APU #${selectedTicket.haloapuTicketId}`
                        : 'Rincian Tiket HALO APU'
                }
                description={selectedTicket?.title}
                width="md"
            >
                {selectedTicket && (
                    <div className="space-y-4">
                        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)]">
                            <PersonAvatar
                                name={selectedTicket.requesterName || 'HaloAPU'}
                                src={selectedTicket.requesterAvatar}
                                sizeClass="w-10 h-10 text-xs"
                            />
                            <div className="min-w-0">
                                <p className="text-xs font-bold text-[var(--md-sys-color-on-surface)]">
                                    {selectedTicket.requesterName}
                                </p>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] flex items-center gap-1.5 mt-0.5 tabular-nums">
                                    <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>
                                        {selectedTicket.createdAt}, Target {formatShortIndoDate(selectedTicket.targetDate)}
                                    </span>
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                            {selectedTicket.haloapuStatus && (
                                <Badge
                                    variant={
                                        selectedTicket.haloapuStatus === 'solve'
                                            ? 'success'
                                            : selectedTicket.haloapuStatus === 'need_revision'
                                              ? 'danger'
                                              : selectedTicket.haloapuStatus === 'reject' || selectedTicket.haloapuStatus === 'dibatalkan'
                                                ? 'default'
                                                : selectedTicket.haloapuStatus === 'on_proses'
                                                  ? 'primary'
                                                  : 'warning'
                                    }
                                >
                                    {selectedTicket.haloapuStatus}
                                </Badge>
                            )}
                            {selectedTicket.isSlaBreached && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] text-xs font-semibold">
                                    <AlertTriangle className="w-3 h-3" aria-hidden="true" /> SLA Lewat
                                </span>
                            )}
                            {Boolean(selectedTicket.revisionCount && selectedTicket.revisionCount > 0) && (
                                <span className="tabular-nums inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--sparc-brand-amber-soft)] text-[var(--sparc-brand-amber-ink)] text-xs font-semibold">
                                    Revisi ke-{selectedTicket.revisionCount}
                                </span>
                            )}
                            {selectedTicket.isResultAccepted && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--sparc-brand-green-soft)] text-[var(--sparc-brand-green-ink)] text-xs font-semibold">
                                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Disetujui Pemohon
                                </span>
                            )}
                        </div>

                        <div className="space-y-1.5">
                            <h4 className="text-xs font-bold text-[var(--md-sys-color-on-surface)]">
                                Brief Permohonan Konten
                            </h4>
                            <p className="text-xs sm:text-sm text-[var(--md-sys-color-on-surface-variant)] leading-relaxed p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] [overflow-wrap:anywhere]">
                                {selectedTicket.brief}
                            </p>
                        </div>

                        {Object.keys(selectedTicket.formSnapshot || {}).length > 0 && (
                            <div className="space-y-2">
                                <h4 className="text-xs font-bold text-[var(--md-sys-color-on-surface)]">
                                    Data Formulir HALO APU
                                </h4>
                                <div className="rounded-xl border border-[var(--md-sys-color-outline-variant)] divide-y divide-[var(--md-sys-color-outline-variant)]">
                                    {Object.entries(selectedTicket.formSnapshot).map(([k, v]) => (
                                        <div key={k} className="px-3.5 py-2.5 text-xs">
                                            <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-muted)] block">
                                                {k}
                                            </span>
                                            <span className="text-[var(--md-sys-color-on-surface)] font-medium mt-0.5 block [overflow-wrap:anywhere]">
                                                {v}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <Link
                                    href="/content"
                                    className={cn(
                                        'inline-flex h-8 items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] hover:bg-[var(--md-sys-color-primary-hover)] transition-colors active:scale-[0.98]',
                                        DASHBOARD_FOCUS_RING
                                    )}
                                >
                                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Buka di Planner</span>
                                </Link>
                                <Link
                                    href="/incoming"
                                    className={cn(
                                        'inline-flex h-8 items-center px-3 rounded-lg text-xs font-semibold bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors active:scale-[0.98]',
                                        DASHBOARD_FOCUS_RING
                                    )}
                                >
                                    Modul Incoming
                                </Link>
                            </div>
                            <Button variant="ghost" size="sm" onClick={() => setSelectedTicket(null)}>
                                Tutup
                            </Button>
                        </div>
                    </div>
                )}
            </Sheet>
        </AppLayout>
    );
}
