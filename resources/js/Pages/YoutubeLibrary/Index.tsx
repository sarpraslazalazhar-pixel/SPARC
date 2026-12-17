import React, { useEffect, useMemo, useState } from 'react';
import { router, usePage } from '@inertiajs/react';
import {
    BarChart3,
    Calendar,
    ChevronLeft,
    ChevronRight,
    Clock,
    ExternalLink,
    Eye,
    RefreshCw,
    Search,
    Sparkles,
    Video,
    X,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { ContentDetailSheet } from '@/Components/ContentDetailSheet';
import { YoutubeIcon } from '@/Components/Icons';
import { formatMonthLabel } from '@/Components/MonthNavigator';
import { Button } from '@/Components/UI/Button';
import { PageHeader } from '@/Components/UI/PageHeader';
import { ContentIdBadge, PlatformChip } from '@/Components/UI/Semantics';
import { useToast } from '@/Components/UI/Toast';
import {
    runChunkedYouTubeSync,
    runFullYouTubeSync,
    runYouTubeAnalyticsBackfill,
    type YouTubeSyncMode,
} from '@/lib/youtubeSync';
import type { SparcContentItem, SparcTeamMember } from '@/types/sparc';

interface YoutubeLibraryPageProps {
    today?: string;
    contentItems?: SparcContentItem[];
    monthOptions?: string[];
    kpi?: {
        totalVideos: number;
        measuredCount: number;
        totalViews: number | null;
        totalWatchTimeHours: number | null;
        avgEr: number | null;
    };
    pagination?: {
        currentPage: number;
        lastPage: number;
        perPage: number;
        total: number;
        from: number;
        to: number;
    };
    filters?: {
        q?: string;
        month?: string;
        format?: string;
        sort?: string;
        date_from?: string;
        date_to?: string;
    };
    archiveSyncState?: {
        savedCursor: string | null;
        dbYtCount: number;
        ytVideoCount: number | null;
        missingAnalyticsCount: number;
    };
    team?: SparcTeamMember[];
}

function formatDuration(seconds?: number | null): string | null {
    if (!seconds || seconds <= 0) {
        return null;
    }
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (hrs > 0) {
        return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatWatchTime(seconds?: number | null): string {
    if (seconds === null || seconds === undefined) {
        return '—';
    }
    if (seconds === 0) {
        return '0 mnt';
    }
    const hours = seconds / 3600;
    if (hours >= 1) {
        return `${hours.toFixed(1)} jam`;
    }

    return `${Math.round(seconds / 60)} mnt`;
}

function erValue(item: SparcContentItem): number | null {
    const views = item.views ?? 0;
    if (views <= 0) {
        return null;
    }
    const interactions = (item.likes ?? 0) + (item.commentsCount ?? 0) + (item.shares ?? 0);

    return (interactions / views) * 100;
}

function formatEr(item: SparcContentItem): string {
    const val = erValue(item);

    return val === null ? '—' : `${val.toFixed(1)}%`;
}

function metric(value: number | null | undefined): string {
    if (value === null || value === undefined) {
        return '—';
    }

    return value.toLocaleString('id-ID');
}

export default function YoutubeLibraryIndex({
    today = '2026-10-27',
    contentItems = [],
    monthOptions = [],
    kpi: serverKpi,
    pagination: serverPagination,
    filters: serverFilters,
    archiveSyncState,
    team = [],
}: YoutubeLibraryPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const { success: toastSuccess, error: toastError } = useToast();
    const isServerPaginated = Boolean(serverPagination && serverKpi);

    const [searchQuery, setSearchQuery] = useState(serverFilters?.q ?? '');
    const [monthFilter, setMonthFilter] = useState(serverFilters?.month ?? 'all');
    const [dateFrom, setDateFrom] = useState(serverFilters?.date_from ?? '');
    const [dateTo, setDateTo] = useState(serverFilters?.date_to ?? '');
    const [formatFilter, setFormatFilter] = useState<'all' | 'video_long' | 'shorts'>(
        (serverFilters?.format as 'all' | 'video_long' | 'shorts') || 'all'
    );
    const [sortBy, setSortBy] = useState<'newest' | 'views' | 'watch_time' | 'er'>(
        (serverFilters?.sort as 'newest' | 'views' | 'watch_time' | 'er') || 'newest'
    );
    const [activeDetailId, setActiveDetailId] = useState<string | null>(null);
    const [isSyncing, setIsSyncing] = useState(false);
    const [isSyncingArchive, setIsSyncingArchive] = useState(false);
    const [isBackfilling, setIsBackfilling] = useState(false);
    const [syncProgressCount, setSyncProgressCount] = useState(0);
    const [analyticsProgress, setAnalyticsProgress] = useState<{ updated: number; remaining: number } | null>(null);
    const [isRunningFullSync, setIsRunningFullSync] = useState(false);
    const [fullSyncStageLabel, setFullSyncStageLabel] = useState<string | null>(null);

    const visitWithQuery = (next: {
        q?: string;
        month?: string;
        format?: string;
        sort?: string;
        dateFrom?: string;
        dateTo?: string;
        page?: number;
    }) => {
        if (!isServerPaginated) {
            return;
        }
        const qVal = (next.q ?? searchQuery).trim();
        const monthVal = next.month ?? monthFilter;
        const formatVal = next.format ?? formatFilter;
        const sortVal = next.sort ?? sortBy;
        const fromVal = next.dateFrom ?? dateFrom;
        const toVal = next.dateTo ?? dateTo;
        const pageVal = next.page ?? 1;

        const params: Record<string, string | number> = {};
        if (qVal !== '') {
            params.q = qVal;
        }
        if (fromVal !== '') {
            params.date_from = fromVal;
        }
        if (toVal !== '') {
            params.date_to = toVal;
        }
        if (fromVal === '' && toVal === '' && monthVal !== 'all') {
            params.month = monthVal;
        }
        if (formatVal !== 'all') {
            params.format = formatVal;
        }
        if (sortVal !== 'newest') {
            params.sort = sortVal;
        }
        if (pageVal > 1) {
            params.page = pageVal;
        }

        router.get('/youtube/library', params, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    const hasActiveFilters =
        searchQuery.trim() !== '' ||
        monthFilter !== 'all' ||
        formatFilter !== 'all' ||
        dateFrom !== '' ||
        dateTo !== '';

    const handleResetFilters = () => {
        setSearchQuery('');
        setMonthFilter('all');
        setFormatFilter('all');
        setSortBy('newest');
        setDateFrom('');
        setDateTo('');
        visitWithQuery({
            q: '',
            month: 'all',
            format: 'all',
            sort: 'newest',
            dateFrom: '',
            dateTo: '',
            page: 1,
        });
    };

    useEffect(() => {
        if (!isServerPaginated || searchQuery === (serverFilters?.q ?? '')) {
            return;
        }
        const timer = window.setTimeout(() => {
            visitWithQuery({ q: searchQuery, page: 1 });
        }, 350);

        return () => window.clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchQuery]);

    const handleSyncYouTube = async (mode: YouTubeSyncMode = 'smart', resetCursor = false) => {
        if (mode === 'archive') {
            setIsSyncingArchive(true);
        } else {
            setIsSyncing(true);
        }
        setSyncProgressCount(0);

        const res = await runChunkedYouTubeSync({
            mode,
            resetCursor,
            onProgress: (p) => setSyncProgressCount(p.fetchedCount),
        });

        setIsSyncing(false);
        setIsSyncingArchive(false);

        if (!res.success) {
            toastError('Sinkronisasi YouTube Gagal', res.error || 'Gagal menarik video dari YouTube Data API.');
            router.reload({ only: ['contentItems', 'kpi', 'pagination', 'monthOptions', 'archiveSyncState'] });

            return;
        }

        toastSuccess(
            mode === 'archive' ? 'Penarikan Arsip YouTube Selesai' : 'Sinkronisasi YouTube Selesai',
            `${res.syncedCount.toLocaleString('id-ID')} video diperbarui (${res.importedCount.toLocaleString('id-ID')} video baru diimpor).`
        );
        router.reload();
    };

    const handleBackfillAnalytics = async () => {
        setIsBackfilling(true);
        setAnalyticsProgress({ updated: 0, remaining: archiveSyncState?.missingAnalyticsCount ?? 0 });

        const res = await runYouTubeAnalyticsBackfill({
            onProgress: (updated, remaining) => setAnalyticsProgress({ updated, remaining }),
        });

        setIsBackfilling(false);
        if (!res.success) {
            toastError('Lengkapi Analitik Terhenti', res.error || 'Gagal menarik watch time dari YouTube Analytics.');
        } else {
            toastSuccess(
                'Analitik YouTube Diperbarui',
                `${res.updatedCount.toLocaleString('id-ID')} video berhasil dilengkapi data Watch Time & Durasi Tonton.`
            );
        }
        router.reload();
    };

    const handleRunFullSync = async () => {
        setIsRunningFullSync(true);
        setFullSyncStageLabel('Memulai sinkronisasi penuh YouTube…');

        const res = await runFullYouTubeSync({
            onProgress: (p) => setFullSyncStageLabel(p.label),
        });

        setIsRunningFullSync(false);
        setFullSyncStageLabel(null);
        if (!res.success) {
            toastError('Sinkronisasi Penuh Terhenti', res.error || 'Terjadi kesalahan saat menarik data penuh YouTube.');
            router.reload({ only: ['contentItems', 'kpi', 'pagination', 'monthOptions', 'archiveSyncState'] });

            return;
        }

        toastSuccess(
            'Sinkronisasi Penuh YouTube Selesai',
            `${res.syncedCount.toLocaleString('id-ID')} video & ${res.analyticsUpdatedCount.toLocaleString('id-ID')} Watch Time video berhasil diperbarui.`
        );
        router.reload();
    };

    const kpi = useMemo(() => {
        return {
            totalVideos: serverKpi?.totalVideos ?? contentItems.length,
            measuredCount: serverKpi?.measuredCount ?? contentItems.length,
            totalViews:
                serverKpi?.totalViews !== null && serverKpi?.totalViews !== undefined
                    ? serverKpi.totalViews.toLocaleString('id-ID')
                    : '—',
            totalWatchTimeHours:
                serverKpi?.totalWatchTimeHours !== null && serverKpi?.totalWatchTimeHours !== undefined
                    ? `${serverKpi.totalWatchTimeHours.toLocaleString('id-ID')} jam`
                    : '—',
            avgEr:
                serverKpi?.avgEr !== null && serverKpi?.avgEr !== undefined
                    ? `${serverKpi.avgEr.toFixed(1)}%`
                    : '—',
        };
    }, [serverKpi, contentItems.length]);

    const activeDetailItem = useMemo(
        () => (activeDetailId ? contentItems.find((i) => i.id === activeDetailId) ?? null : null),
        [activeDetailId, contentItems]
    );

    return (
        <AppLayout title="Konten YouTube">
            <PageHeader
                actions={
                    (can?.editContent || can?.managePublishing) && (
                        <>
                            <Button
                                type="button"
                                variant="secondary"
                                size="md"
                                disabled={isSyncing || isSyncingArchive || isBackfilling || isRunningFullSync}
                                isLoading={isRunningFullSync}
                                icon={<Sparkles className="w-4 h-4" />}
                                onClick={handleRunFullSync}
                            >
                                {isRunningFullSync ? 'Menyinkronkan Penuh...' : 'Sinkronisasi Penuh'}
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="md"
                                disabled={isSyncing || isSyncingArchive || isBackfilling || isRunningFullSync}
                                isLoading={isSyncingArchive}
                                icon={<RefreshCw className="w-4 h-4" />}
                                onClick={() => handleSyncYouTube('archive')}
                            >
                                {isSyncingArchive
                                    ? `Menarik Arsip (${syncProgressCount})...`
                                    : archiveSyncState?.savedCursor
                                      ? 'Lanjutkan Arsip YT'
                                      : 'Tarik Semua Arsip'}
                            </Button>
                            <Button
                                type="button"
                                variant="primary"
                                size="md"
                                disabled={isSyncing || isSyncingArchive || isBackfilling || isRunningFullSync}
                                isLoading={isSyncing}
                                icon={<RefreshCw className="w-4 h-4" />}
                                onClick={() => handleSyncYouTube('smart')}
                            >
                                {isSyncing && syncProgressCount > 0
                                    ? `Cek Terbaru (${syncProgressCount})...`
                                    : 'Sync Video Baru'}
                            </Button>
                        </>
                    )
                }
            />

            <div className="space-y-5 min-w-0">
                {isRunningFullSync && fullSyncStageLabel && (
                    <div className="px-4 py-3 rounded-xl bg-[var(--md-sys-color-primary-container)]/50 border border-[var(--md-sys-color-primary)]/30 flex items-center gap-2.5 text-xs font-medium text-[var(--md-sys-color-on-primary-container)]">
                        <RefreshCw className="w-4 h-4 motion-safe:animate-spin shrink-0" aria-hidden="true" />
                        <span>{fullSyncStageLabel}</span>
                    </div>
                )}

                {archiveSyncState &&
                    (archiveSyncState.savedCursor ||
                        (archiveSyncState.ytVideoCount !== null &&
                            archiveSyncState.dbYtCount < archiveSyncState.ytVideoCount) ||
                        archiveSyncState.missingAnalyticsCount > 0) && (
                        <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div className="space-y-0.5">
                                <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Status Arsip Video YouTube:{' '}
                                    <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-primary)]">
                                        {archiveSyncState.dbYtCount.toLocaleString('id-ID')}
                                        {archiveSyncState.ytVideoCount
                                            ? ` / ${archiveSyncState.ytVideoCount.toLocaleString('id-ID')}`
                                            : ''}
                                    </span>{' '}
                                    video tersimpan di SPARC
                                </div>
                                <div className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    {archiveSyncState.savedCursor
                                        ? 'Ada posisi arsip YouTube tersimpan: klik "Lanjutkan Arsip YT" untuk melanjutkan.'
                                        : archiveSyncState.missingAnalyticsCount > 0
                                          ? `${archiveSyncState.missingAnalyticsCount.toLocaleString('id-ID')} video belum dilengkapi data Watch Time & Durasi Tonton (YouTube Analytics API).`
                                          : 'Klik "Tarik Semua Arsip" untuk mengimpor seluruh riwayat video dari channel.'}
                                </div>
                            </div>
                            {(can?.editContent || can?.managePublishing) && (
                                <div className="flex flex-wrap items-center gap-2">
                                    {archiveSyncState.savedCursor && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={isSyncing || isSyncingArchive}
                                            onClick={() => handleSyncYouTube('archive', true)}
                                        >
                                            Mulai Arsip dari Awal
                                        </Button>
                                    )}
                                    {archiveSyncState.missingAnalyticsCount > 0 && (
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            disabled={isSyncing || isSyncingArchive || isBackfilling}
                                            isLoading={isBackfilling}
                                            onClick={handleBackfillAnalytics}
                                        >
                                            {isBackfilling && analyticsProgress
                                                ? `Analitik +${analyticsProgress.updated} (sisa ${analyticsProgress.remaining})...`
                                                : `Lengkapi Watch Time (${archiveSyncState.missingAnalyticsCount.toLocaleString('id-ID')})`}
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                {/* KPI Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                Total video &amp; Shorts
                            </span>
                            <Video className="w-4 h-4 text-[var(--md-sys-color-error)]" />
                        </div>
                        <p className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1.5">
                            {kpi.totalVideos.toLocaleString('id-ID')}
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-1">
                            Sesuai filter saat ini
                        </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                Total views
                            </span>
                            <Eye className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                        </div>
                        <p className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1.5">
                            {kpi.totalViews}
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-1 tabular-nums">
                            Dari {kpi.measuredCount.toLocaleString('id-ID')} video terukur
                        </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                Total watch time
                            </span>
                            <Clock className="w-4 h-4 text-[var(--md-sys-color-secondary)]" />
                        </div>
                        <p className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1.5">
                            {kpi.totalWatchTimeHours}
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-1">
                            Akumulasi waktu tonton publik
                        </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                Rata-rata ER
                            </span>
                            <BarChart3 className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" />
                        </div>
                        <p className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1.5">
                            {kpi.avgEr}
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-1">
                            (Likes + Komentar + Share) / Views
                        </p>
                    </div>
                </div>

                {/* Filter Toolbar */}
                <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-3.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex flex-wrap items-center gap-2.5">
                    <div className="relative flex-1 min-w-[220px]">
                        <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none" />
                        <input
                            type="search"
                            aria-label="Cari judul video, deskripsi, atau kode SPARC"
                            placeholder="Cari judul video, deskripsi, atau SPARC-2026-XXXX..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full h-9 pl-9 pr-3 text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] rounded-lg text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                        />
                    </div>

                    <select
                        aria-label="Filter bulan tayang YouTube"
                        value={monthFilter}
                        onChange={(e) => {
                            const v = e.target.value;
                            setMonthFilter(v);
                            if (v !== 'all') {
                                setDateFrom('');
                                setDateTo('');
                                visitWithQuery({ month: v, dateFrom: '', dateTo: '', page: 1 });
                            } else {
                                visitWithQuery({ month: v, page: 1 });
                            }
                        }}
                        className="h-9 text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-3 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer capitalize"
                    >
                        <option value="all">Semua Bulan</option>
                        {monthOptions.map((ym) => (
                            <option key={ym} value={ym}>
                                {formatMonthLabel(ym)}
                            </option>
                        ))}
                    </select>

                    <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 h-9 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-xs">
                        <Calendar className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)] shrink-0" aria-hidden="true" />
                        <input
                            type="date"
                            aria-label="Dari tanggal tayang YouTube"
                            value={dateFrom}
                            onChange={(e) => {
                                const v = e.target.value;
                                setDateFrom(v);
                                if (v !== '') {
                                    setMonthFilter('all');
                                }
                                visitWithQuery({ dateFrom: v, month: v !== '' ? 'all' : monthFilter, page: 1 });
                            }}
                            className="bg-transparent text-xs text-[var(--md-sys-color-on-surface)] tabular-nums focus:outline-none cursor-pointer"
                        />
                        <span className="text-[var(--md-sys-color-on-surface-muted)]">–</span>
                        <input
                            type="date"
                            aria-label="Sampai tanggal tayang YouTube"
                            value={dateTo}
                            onChange={(e) => {
                                const v = e.target.value;
                                setDateTo(v);
                                if (v !== '') {
                                    setMonthFilter('all');
                                }
                                visitWithQuery({ dateTo: v, month: v !== '' ? 'all' : monthFilter, page: 1 });
                            }}
                            className="bg-transparent text-xs text-[var(--md-sys-color-on-surface)] tabular-nums focus:outline-none cursor-pointer"
                        />
                    </div>

                    <select
                        aria-label="Filter format video YouTube"
                        value={formatFilter}
                        onChange={(e) => {
                            const v = e.target.value as typeof formatFilter;
                            setFormatFilter(v);
                            visitWithQuery({ format: v, page: 1 });
                        }}
                        className="h-9 text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-3 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer"
                    >
                        <option value="all">Format: Semua</option>
                        <option value="video_long">Video Panjang</option>
                        <option value="shorts">YouTube Shorts</option>
                    </select>

                    <select
                        aria-label="Urutkan video YouTube"
                        value={sortBy}
                        onChange={(e) => {
                            const v = e.target.value as typeof sortBy;
                            setSortBy(v);
                            visitWithQuery({ sort: v, page: 1 });
                        }}
                        className="h-9 text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-3 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer"
                    >
                        <option value="newest">Urutkan: Terbaru</option>
                        <option value="views">Urutkan: Views Tertinggi</option>
                        <option value="watch_time">Urutkan: Watch Time</option>
                        <option value="er">Urutkan: ER Tertinggi</option>
                    </select>

                    {hasActiveFilters && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            icon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
                            onClick={handleResetFilters}
                        >
                            Reset
                        </Button>
                    )}
                </div>

                {/* Video Library Table */}
                {kpi.totalVideos === 0 && !hasActiveFilters ? (
                    <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] p-12 text-center space-y-2 shadow-[var(--md-elevation-1)]">
                        <YoutubeIcon className="w-9 h-9 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                        <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                            Belum ada video YouTube yang ditarik. Klik Sync Video Baru untuk menarik unggahan dari YouTube.
                        </p>
                    </div>
                ) : contentItems.length === 0 ? (
                    <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] p-12 text-center space-y-2 shadow-[var(--md-elevation-1)]">
                        <Search className="w-9 h-9 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                        <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                            Tidak ada video YouTube yang cocok dengan filter.
                        </p>
                    </div>
                ) : (
                    <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                        <th className="py-3 px-4">Thumbnail</th>
                                        <th className="py-3 px-3">Video</th>
                                        <th className="py-3 px-3">Format</th>
                                        <th className="py-3 px-3 text-right">Views</th>
                                        <th className="py-3 px-3 text-right">Watch Time</th>
                                        <th className="py-3 px-3 text-right">Likes</th>
                                        <th className="py-3 px-3 text-right">Komentar</th>
                                        <th className="py-3 px-3 text-right">Share</th>
                                        <th className="py-3 px-3 text-right">ER</th>
                                        <th className="py-3 px-4 text-right">Tautan</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                    {contentItems.map((item, idx) => {
                                        const thumb = item.externalThumbnailUrl || item.igThumbnailUrl;
                                        const dur = formatDuration(item.durationSeconds);
                                        const er = formatEr(item);
                                        return (
                                            <tr
                                                key={item.id}
                                                onClick={() => setActiveDetailId(item.id)}
                                                className="notion-row cursor-pointer"
                                            >
                                                <td className="py-2.5 px-4 w-24">
                                                    <div className="relative w-20 h-12 rounded-lg overflow-hidden border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] flex items-center justify-center">
                                                        {thumb ? (
                                                            <img
                                                                src={thumb}
                                                                alt={item.title}
                                                                loading={idx < 4 ? 'eager' : 'lazy'}
                                                                referrerPolicy="no-referrer"
                                                                className="w-full h-full object-cover"
                                                            />
                                                        ) : (
                                                            <YoutubeIcon className="w-5 h-5 text-[var(--md-sys-color-error)]" />
                                                        )}
                                                        {dur && (
                                                            <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 text-white text-[10px] font-mono tabular-nums leading-none">
                                                                {dur}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3 min-w-[240px] max-w-sm">
                                                    <div className="flex items-center gap-1.5 mb-0.5">
                                                        <ContentIdBadge contentId={item.contentId} />
                                                        <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                            {item.publishDate || '-'}
                                                        </span>
                                                    </div>
                                                    <div className="font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-1">
                                                        {item.title}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <PlatformChip platform={item.platform} format={item.format} />
                                                </td>
                                                <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                                    {metric(item.views)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                    {formatWatchTime(item.watchTimeSeconds)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                    {metric(item.likes)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                    {metric(item.commentsCount)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                    {metric(item.shares)}
                                                </td>
                                                <td
                                                    className={`py-2.5 px-3 text-right sparc-code-id tabular-nums font-semibold ${
                                                        er === '—'
                                                            ? 'text-[var(--md-sys-color-on-surface-muted)]'
                                                            : 'text-[var(--md-sys-color-secondary)]'
                                                    }`}
                                                >
                                                    {er}
                                                </td>
                                                <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                                    {item.publishedUrl && (
                                                        <a
                                                            href={item.publishedUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            aria-label={`Buka video ${item.title} di YouTube`}
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="inline-flex items-center justify-center p-1.5 rounded-lg text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/40 transition-colors active:scale-95"
                                                        >
                                                            <ExternalLink className="w-4 h-4" />
                                                        </a>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {serverPagination && (
                            <div className="px-4 py-3 border-t border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex flex-wrap items-center gap-2 text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                    <span>
                                        Menampilkan{' '}
                                        <strong className="sparc-code-id text-[var(--md-sys-color-on-surface)]">
                                            {serverPagination.from.toLocaleString('id-ID')} -{' '}
                                            {serverPagination.to.toLocaleString('id-ID')}
                                        </strong>{' '}
                                        dari{' '}
                                        <strong className="sparc-code-id text-[var(--md-sys-color-on-surface)]">
                                            {serverPagination.total.toLocaleString('id-ID')}
                                        </strong>{' '}
                                        video
                                    </span>
                                    <span className="text-[var(--md-sys-color-outline)]" aria-hidden="true">
                                        |
                                    </span>
                                    <span>
                                        Halaman {serverPagination.currentPage} dari {serverPagination.lastPage}
                                    </span>
                                </div>
                                {serverPagination.lastPage > 1 && (
                                    <div className="inline-flex items-center gap-1.5">
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            disabled={serverPagination.currentPage <= 1}
                                            icon={<ChevronLeft className="w-3.5 h-3.5" />}
                                            onClick={() => visitWithQuery({ page: serverPagination.currentPage - 1 })}
                                        >
                                            Sebelumnya
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            disabled={serverPagination.currentPage >= serverPagination.lastPage}
                                            onClick={() => visitWithQuery({ page: serverPagination.currentPage + 1 })}
                                        >
                                            Berikutnya
                                            <ChevronRight className="w-3.5 h-3.5" />
                                        </Button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>

            <ContentDetailSheet
                item={activeDetailItem}
                today={today}
                team={team}
                onClose={() => setActiveDetailId(null)}
            />
        </AppLayout>
    );
}
