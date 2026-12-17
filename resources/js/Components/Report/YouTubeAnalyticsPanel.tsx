import React, { useEffect, useId, useMemo, useState } from 'react';
import { Link } from '@inertiajs/react';
import {
    Activity,
    BarChart3,
    Calendar,
    Clock,
    ExternalLink,
    Eye,
    Film,
    Globe,
    MonitorSmartphone,
    RefreshCw,
    Search,
    Sparkles,
    ThumbsUp,
    TrendingUp,
    Users,
} from 'lucide-react';
import { YoutubeIcon } from '@/Components/Icons';
import { Button } from '@/Components/UI/Button';
import { ContentIdBadge } from '@/Components/UI/Semantics';
import { safeExternalHref } from '@/lib/urlSafety';
import { cn } from '@/lib/utils';
import type { SparcContentItem, YouTubeConnectionSettings } from '@/types/sparc';

export interface YouTubeArchiveSyncState {
    savedCursor: string | null;
    dbYtCount: number;
    ytVideoCount: number | null;
    missingAnalyticsCount: number;
}

export type YouTubeDatePreset =
    | 'last_7d'
    | 'last_28d'
    | 'last_90d'
    | 'last_365d'
    | 'lifetime'
    | 'custom';

export interface YouTubeDateFilterPayload {
    date_preset: YouTubeDatePreset;
    date_from?: string;
    date_to?: string;
}

export interface YouTubeAnalyticsPanelProps {
    ytAccount: YouTubeConnectionSettings;
    ytVideos?: SparcContentItem[];
    archiveSyncState?: YouTubeArchiveSyncState;
    canSync: boolean;
    isSyncing: boolean;
    isSyncingDemographics?: boolean;
    isSyncingVideos?: boolean;
    videoSyncProgress?: number;
    isBackfillingAnalytics?: boolean;
    analyticsProgress?: { updated: number; remaining: number } | null;
    isRunningFullSync?: boolean;
    fullSyncStageLabel?: string | null;
    onSyncProfile: () => void;
    onApplyDateFilter?: (filter: YouTubeDateFilterPayload) => void;
    onSyncDemographics?: () => void;
    onSyncVideos?: (mode: 'smart' | 'archive') => void;
    onBackfillAnalytics?: () => void;
    onRunFullSync?: () => void;
    onOpenVideoDetail?: (contentItemId: string) => void;
    onOpenFullTab?: () => void;
    variant?: 'compact' | 'full';
}

const YOUTUBE_DATE_PRESETS: Array<{ id: YouTubeDatePreset; label: string }> = [
    { id: 'last_7d', label: '7 Hari' },
    { id: 'last_28d', label: '28 Hari' },
    { id: 'last_90d', label: '90 Hari' },
    { id: 'last_365d', label: '1 Tahun' },
    { id: 'lifetime', label: 'Semua Waktu' },
    { id: 'custom', label: 'Pilih Tanggal' },
];

type DailyMetricMode = 'views' | 'watch_minutes' | 'interactions' | 'subscribers';

function formatCompactAxis(value: number): string {
    if (value >= 1_000_000) {
        return `${(value / 1_000_000).toFixed(1).replace('.', ',')} jt`;
    }
    if (value >= 1_000) {
        return `${(value / 1_000).toFixed(1).replace('.', ',')} rb`;
    }
    return Math.round(value).toLocaleString('id-ID');
}

function formatShortDate(isoDate: string): string {
    if (!isoDate || isoDate.length < 10) {
        return isoDate;
    }
    const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
    if (!y || !m || !d) {
        return isoDate;
    }
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return `${String(d).padStart(2, '0')} ${months[m - 1] ?? ''}`;
}

function formatMonthPointLabel(isoDate: string): string {
    if (!isoDate || isoDate.length < 7) {
        return isoDate;
    }
    const [y, m] = isoDate.slice(0, 7).split('-').map(Number);
    if (!y || !m) {
        return isoDate;
    }
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return `${months[m - 1] ?? ''} ${y}`;
}

function formatDurationLabel(seconds?: number | null): string {
    if (seconds === null || seconds === undefined || seconds <= 0) {
        return '—';
    }
    const rounded = Math.round(seconds);
    if (rounded < 60) {
        return `${rounded} dtk`;
    }
    const mins = Math.floor(rounded / 60);
    const secs = rounded % 60;
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function isShortVideoFormat(format?: string | null): boolean {
    return (format || '').toLowerCase().includes('short');
}

function computeVideoEr(item: SparcContentItem): number | null {
    const views = item.views ?? 0;
    if (views <= 0) {
        return null;
    }
    const interactions = (item.likes ?? 0) + (item.commentsCount ?? 0) + (item.shares ?? 0);
    return Number(((interactions / views) * 100).toFixed(1));
}

const MiniSparkline: React.FC<{ values: number[]; color: string; label: string }> = ({
    values,
    color,
    label,
}) => {
    const gradId = useId();
    if (values.length < 2) {
        return null;
    }
    const width = 120;
    const height = 28;
    const padY = 4;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const allFlatZero = max === 0 && min === 0;
    const span = max - min || 1;

    const coords = values.map((v, idx) => {
        const x = (idx / (values.length - 1)) * width;
        const y = allFlatZero
            ? height - padY
            : height - padY - ((v - min) / span) * (height - padY * 2);
        return { x, y };
    });

    const linePath = coords
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
        .join(' ');
    const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

    return (
        <svg
            role="img"
            aria-label={`Tren ${label}`}
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-6 mt-1.5 overflow-visible"
            preserveAspectRatio="none"
        >
            <defs>
                <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity={allFlatZero ? 0.06 : 0.22} />
                    <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
            </defs>
            <path d={areaPath} fill={`url(#${gradId})`} />
            <path
                d={linePath}
                fill="none"
                stroke={color}
                strokeWidth={allFlatZero ? 1.25 : 2}
                strokeOpacity={allFlatZero ? 0.4 : 1}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
};

export const YouTubeAnalyticsPanel: React.FC<YouTubeAnalyticsPanelProps> = ({
    ytAccount,
    ytVideos = [],
    archiveSyncState,
    canSync,
    isSyncing,
    isSyncingDemographics = false,
    isSyncingVideos = false,
    videoSyncProgress = 0,
    isBackfillingAnalytics = false,
    analyticsProgress = null,
    isRunningFullSync = false,
    fullSyncStageLabel = null,
    onSyncProfile,
    onApplyDateFilter,
    onSyncDemographics,
    onSyncVideos,
    onBackfillAnalytics,
    onRunFullSync,
    onOpenVideoDetail,
    onOpenFullTab,
    variant = 'compact',
}) => {
    const areaGradId = useId();
    const isFull = variant === 'full';
    const [metricMode, setMetricMode] = useState<DailyMetricMode>('views');
    const [chartType, setChartType] = useState<'line' | 'bar'>('line');
    const [activeDayIdx, setActiveDayIdx] = useState<number | null>(null);
    const [avatarFailedUrl, setAvatarFailedUrl] = useState<string | null>(null);
    const [videoSearch, setVideoSearch] = useState<string>('');
    const [videoSort, setVideoSort] = useState<'views' | 'watch_time' | 'newest' | 'er'>('views');

    const insights = ytAccount.channelInsights;
    const serverPreset = (insights?.date_preset as YouTubeDatePreset | undefined) || 'last_28d';
    const serverDateFrom = insights?.date_from ?? '';
    const serverDateTo = insights?.date_to ?? '';

    const [datePreset, setDatePreset] = useState<YouTubeDatePreset>(serverPreset);
    const [customDateFrom, setCustomDateFrom] = useState<string>(serverDateFrom);
    const [customDateTo, setCustomDateTo] = useState<string>(serverDateTo);
    const [videoScope, setVideoScope] = useState<'period' | 'all'>(() =>
        serverPreset === 'custom' ? 'period' : 'all'
    );

    useEffect(() => {
        setDatePreset(serverPreset);
        if (serverDateFrom) {
            setCustomDateFrom(serverDateFrom);
        }
        if (serverDateTo) {
            setCustomDateTo(serverDateTo);
        }
        if (serverPreset === 'custom') {
            setVideoScope('period');
        }
    }, [serverPreset, serverDateFrom, serverDateTo]);

    const activePeriodLabel = insights?.period_label || '28 Hari Terakhir';
    const activeShortLabel = insights?.short_label || '28 Hari';
    const isMonthlyGranularity = insights?.granularity === 'month';
    const formatPointDate = (rawDate: string) =>
        isMonthlyGranularity ? formatMonthPointLabel(rawDate) : formatShortDate(rawDate);
    const activeTrafficShortLabel =
        ytAccount.trafficSourcesData?.short_label ||
        ytAccount.demographicsData?.short_label ||
        '90 Hari';

    const effectiveDateFrom = datePreset === 'custom' ? customDateFrom || serverDateFrom : serverDateFrom;
    const effectiveDateTo = datePreset === 'custom' ? customDateTo || serverDateTo : serverDateTo;

    const handleSelectPreset = (nextPreset: YouTubeDatePreset) => {
        setDatePreset(nextPreset);
        setActiveDayIdx(null);
        if (nextPreset === 'custom') {
            if (!customDateFrom && serverDateFrom) {
                setCustomDateFrom(serverDateFrom);
            }
            if (!customDateTo && serverDateTo) {
                setCustomDateTo(serverDateTo);
            }
            return;
        }
        if (nextPreset === 'lifetime') {
            setVideoScope('all');
        } else {
            setVideoScope('period');
        }
        if (canSync && onApplyDateFilter) {
            onApplyDateFilter({ date_preset: nextPreset });
        }
    };

    const handleSubmitCustomDates = () => {
        if (!customDateFrom || !customDateTo) {
            return;
        }
        const [normalizedFrom, normalizedTo] =
            customDateFrom > customDateTo
                ? [customDateTo, customDateFrom]
                : [customDateFrom, customDateTo];
        setCustomDateFrom(normalizedFrom);
        setCustomDateTo(normalizedTo);
        setVideoScope('period');
        setActiveDayIdx(null);
        if (canSync && onApplyDateFilter) {
            onApplyDateFilter({
                date_preset: 'custom',
                date_from: normalizedFrom,
                date_to: normalizedTo,
            });
        }
    };

    const rawDaily = useMemo(() => insights?.daily ?? [], [insights?.daily]);
    const daily = useMemo(() => {
        if (
            datePreset === 'custom' &&
            customDateFrom &&
            customDateTo &&
            (!canSync || !onApplyDateFilter || customDateFrom !== serverDateFrom || customDateTo !== serverDateTo)
        ) {
            const [from, to] =
                customDateFrom > customDateTo
                    ? [customDateTo, customDateFrom]
                    : [customDateFrom, customDateTo];
            return rawDaily.filter((d) => d.date >= from && d.date <= to);
        }
        return rawDaily;
    }, [rawDaily, datePreset, customDateFrom, customDateTo, canSync, onApplyDateFilter, serverDateFrom, serverDateTo]);
    const trafficSources = ytAccount.trafficSourcesData?.sources ?? [];
    const demographics = ytAccount.demographicsData;
    const topCountries = useMemo(
        () => (demographics?.top_countries ? Object.entries(demographics.top_countries).slice(0, 6) : []),
        [demographics?.top_countries]
    );

    const totalInteractions28d =
        (insights?.likes_28d ?? 0) + (insights?.comments_28d ?? 0) + (insights?.shares_28d ?? 0);

    const dailyPoints = useMemo(
        () =>
            daily.map((d) => ({
                date: d.date,
                views: d.views ?? 0,
                watch_minutes: d.estimated_minutes_watched ?? 0,
                interactions: (d.likes ?? 0) + (d.comments ?? 0) + (d.shares ?? 0),
                subscribers: d.subscribers_gained ?? 0,
            })),
        [daily]
    );

    const selectedDayIdx =
        activeDayIdx !== null && activeDayIdx < dailyPoints.length
            ? activeDayIdx
            : dailyPoints.length > 0
              ? dailyPoints.length - 1
              : null;

    const activeDay = selectedDayIdx !== null ? dailyPoints[selectedDayIdx] ?? null : null;

    const { maxDailyVal, hasAnyNonZeroDaily } = useMemo(() => {
        if (dailyPoints.length === 0) {
            return { maxDailyVal: 1, hasAnyNonZeroDaily: false };
        }
        const rawVals = dailyPoints.map((pt) => pt[metricMode]);
        const peak = Math.max(0, ...rawVals);
        const totalAny = dailyPoints.reduce(
            (acc, pt) => acc + pt.views + pt.watch_minutes + pt.interactions + pt.subscribers,
            0
        );
        return {
            maxDailyVal: peak > 0 ? peak : 1,
            hasAnyNonZeroDaily: totalAny > 0,
        };
    }, [dailyPoints, metricMode]);

    // Aggregate age-gender percentages into clean age brackets (`13-17`, `18-24`, ...)
    const ageBrackets = useMemo(() => {
        const raw = demographics?.age_gender ?? {};
        const order = ['13-17', '18-24', '25-34', '35-44', '45-54', '55-64', '65-'];
        const buckets: Record<string, { label: string; male: number; female: number; other: number; total: number }> = {};
        for (const [k, pct] of Object.entries(raw)) {
            const dotIdx = k.indexOf('.');
            const genderPrefix = dotIdx > 0 ? k.slice(0, dotIdx).toUpperCase() : 'U';
            const rawAge = dotIdx > 0 ? k.slice(dotIdx + 1) : k;
            if (!buckets[rawAge]) {
                buckets[rawAge] = {
                    label: rawAge === '65-' ? '65+' : rawAge,
                    male: 0,
                    female: 0,
                    other: 0,
                    total: 0,
                };
            }
            const val = Number(pct) || 0;
            if (genderPrefix === 'M') {
                buckets[rawAge].male = Number((buckets[rawAge].male + val).toFixed(1));
            } else if (genderPrefix === 'F') {
                buckets[rawAge].female = Number((buckets[rawAge].female + val).toFixed(1));
            } else {
                buckets[rawAge].other = Number((buckets[rawAge].other + val).toFixed(1));
            }
            buckets[rawAge].total = Number((buckets[rawAge].total + val).toFixed(1));
        }

        return Object.entries(buckets)
            .sort(([a], [b]) => {
                const ia = order.indexOf(a);
                const ib = order.indexOf(b);
                if (ia !== -1 && ib !== -1) {
                    return ia - ib;
                }
                if (ia !== -1) return -1;
                if (ib !== -1) return 1;
                return a.localeCompare(b);
            })
            .map(([, row]) => row);
    }, [demographics?.age_gender]);

    const periodFilteredVideos = useMemo(() => {
        if (!effectiveDateFrom && !effectiveDateTo) {
            return ytVideos;
        }
        return ytVideos.filter((v) => {
            const pub = (v.publishDate || '').slice(0, 10);
            if (!pub) {
                return false;
            }
            if (effectiveDateFrom && pub < effectiveDateFrom) {
                return false;
            }
            if (effectiveDateTo && pub > effectiveDateTo) {
                return false;
            }
            return true;
        });
    }, [ytVideos, effectiveDateFrom, effectiveDateTo]);

    const scopedVideos = videoScope === 'period' && (effectiveDateFrom || effectiveDateTo)
        ? periodFilteredVideos
        : ytVideos;

    const formatBreakdown = useMemo(() => {
        const init = () => ({ count: 0, views: 0, watchSeconds: 0, interactions: 0 });
        const shorts = init();
        const longForm = init();

        for (const v of scopedVideos) {
            const bucket = isShortVideoFormat(v.format) ? shorts : longForm;
            bucket.count += 1;
            bucket.views += v.views ?? 0;
            bucket.watchSeconds += v.watchTimeSeconds ?? 0;
            bucket.interactions += (v.likes ?? 0) + (v.commentsCount ?? 0) + (v.shares ?? 0);
        }

        const toSummary = (key: 'shorts' | 'long', label: string, b: typeof shorts) => ({
            key,
            label,
            count: b.count,
            views: b.views,
            watchHours: Number((b.watchSeconds / 3600).toFixed(1)),
            avgEr: b.views > 0 ? Number(((b.interactions / b.views) * 100).toFixed(1)) : null,
        });

        return [
            toSummary('shorts', 'YouTube Shorts (≤ 60 dtk)', shorts),
            toSummary('long', 'Video Panjang (Reguler)', longForm),
        ];
    }, [scopedVideos]);

    const searchedAndSortedVideos = useMemo(() => {
        const q = videoSearch.trim().toLowerCase();
        const base = q
            ? scopedVideos.filter(
                  (v) =>
                      (v.title || '').toLowerCase().includes(q) ||
                      (v.contentId || '').toLowerCase().includes(q)
              )
            : [...scopedVideos];

        base.sort((a, b) => {
            if (videoSort === 'watch_time') {
                return (b.watchTimeSeconds ?? 0) - (a.watchTimeSeconds ?? 0);
            }
            if (videoSort === 'newest') {
                return (b.publishDate || '').localeCompare(a.publishDate || '');
            }
            if (videoSort === 'er') {
                return (computeVideoEr(b) ?? -1) - (computeVideoEr(a) ?? -1);
            }

            return (b.views ?? 0) - (a.views ?? 0);
        });

        return base;
    }, [scopedVideos, videoSearch, videoSort]);

    const topVideos = useMemo(
        () => searchedAndSortedVideos.slice(0, isFull ? 25 : 10),
        [searchedAndSortedVideos, isFull]
    );

    const chartW = 760;
    const chartH = isFull ? 220 : 185;
    const padL = 48;
    const padR = 24;
    const padT = 16;
    const padB = 28;
    const innerW = chartW - padL - padR;
    const innerH = chartH - padT - padB;

    const xAt = (idx: number) => {
        if (dailyPoints.length <= 1) {
            return padL + innerW / 2;
        }
        return padL + (idx / (dailyPoints.length - 1)) * innerW;
    };

    const yAt = (val: number) =>
        padT + innerH - Math.min(1, Math.max(0, val / maxDailyVal)) * innerH;

    const xLabelStep = dailyPoints.length <= 7 ? 1 : Math.ceil(dailyPoints.length / 7);

    const kpiCards = [
        {
            key: 'views',
            label: `Views (${activeShortLabel})`,
            icon: Eye,
            color: 'var(--md-sys-color-primary)',
            value:
                insights?.views_28d !== null && insights?.views_28d !== undefined
                    ? insights.views_28d.toLocaleString('id-ID')
                    : '—',
            note: `Total channel ${(ytAccount.viewCount ?? 0).toLocaleString('id-ID')} views`,
            series: dailyPoints.map((d) => d.views),
        },
        {
            key: 'watch_time',
            label: `Watch Time (${activeShortLabel})`,
            icon: Clock,
            color: 'var(--md-sys-color-secondary)',
            value:
                insights?.watch_time_hours_28d !== null && insights?.watch_time_hours_28d !== undefined
                    ? `${insights.watch_time_hours_28d.toLocaleString('id-ID')} jam`
                    : '—',
            note:
                insights?.estimated_minutes_watched_28d !== null &&
                insights?.estimated_minutes_watched_28d !== undefined
                    ? `${insights.estimated_minutes_watched_28d.toLocaleString('id-ID')} menit ditonton`
                    : `Durasi akumulatif (${activeShortLabel})`,
            series: dailyPoints.map((d) => d.watch_minutes),
        },
        {
            key: 'avg_duration',
            label: 'Rata-rata Durasi Tonton',
            icon: TrendingUp,
            color: 'var(--md-sys-color-tertiary)',
            value: formatDurationLabel(insights?.avg_view_duration_seconds),
            note:
                insights?.avg_view_percentage !== null && insights?.avg_view_percentage !== undefined
                    ? `Retensi rata-rata ${insights.avg_view_percentage}%`
                    : 'Rata-rata per tayangan',
            series: [],
        },
        {
            key: 'net_subs',
            label: `Net Subscriber (${activeShortLabel})`,
            icon: Users,
            color: 'var(--md-sys-color-primary)',
            value:
                insights?.net_subscribers_28d !== null && insights?.net_subscribers_28d !== undefined
                    ? `${insights.net_subscribers_28d >= 0 ? '+' : ''}${insights.net_subscribers_28d.toLocaleString('id-ID')}`
                    : '—',
            note: `+${(insights?.subscribers_gained_28d ?? 0).toLocaleString('id-ID')} baru / -${(insights?.subscribers_lost_28d ?? 0).toLocaleString('id-ID')} keluar`,
            series: dailyPoints.map((d) => d.subscribers),
        },
        ...(isFull
            ? [
                  {
                      key: 'interactions',
                      label: `Interaksi (${activeShortLabel})`,
                      icon: ThumbsUp,
                      color: 'var(--md-sys-color-secondary)',
                      value:
                          insights !== undefined
                              ? totalInteractions28d.toLocaleString('id-ID')
                              : '—',
                      note: `${(insights?.likes_28d ?? 0).toLocaleString('id-ID')} like • ${(insights?.comments_28d ?? 0).toLocaleString('id-ID')} kom • ${(insights?.shares_28d ?? 0).toLocaleString('id-ID')} share`,
                      series: dailyPoints.map((d) => d.interactions),
                  },
              ]
            : []),
    ];

    const metricColor =
        metricMode === 'watch_minutes' || metricMode === 'interactions'
            ? 'var(--md-sys-color-secondary)'
            : metricMode === 'subscribers'
              ? 'var(--md-sys-color-tertiary)'
              : 'var(--md-sys-color-primary)';

    const metricLabel =
        metricMode === 'watch_minutes'
            ? 'Watch Time (Menit)'
            : metricMode === 'interactions'
              ? 'Interaksi Harian'
              : metricMode === 'subscribers'
                ? 'Subscriber Baru'
                : 'Views Harian';

    return (
        <div className="space-y-5">
            {/* MAIN CHANNEL ANALYTICS & DAILY TREND CARD */}
            <section
                aria-label={`Analitik Kanal YouTube ${activePeriodLabel}`}
                className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-5"
            >
                {/* Header */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-[var(--md-sys-color-outline-variant)]/70">
                    <div className="flex items-center gap-3 min-w-0">
                        {ytAccount.thumbnailUrl && avatarFailedUrl !== ytAccount.thumbnailUrl ? (
                            <img
                                src={ytAccount.thumbnailUrl}
                                alt={ytAccount.channelTitle || 'Channel YouTube'}
                                referrerPolicy="no-referrer"
                                onError={() => setAvatarFailedUrl(ytAccount.thumbnailUrl ?? null)}
                                className="w-10 h-10 rounded-full object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0"
                            />
                        ) : (
                            <div
                                aria-hidden="true"
                                className="w-10 h-10 rounded-full bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] flex items-center justify-center shrink-0"
                            >
                                <YoutubeIcon className="w-5 h-5" />
                            </div>
                        )}
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)] truncate">
                                    Analitik Kanal YouTube ({activeShortLabel})
                                </h3>
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                    {ytAccount.channelTitle || ytAccount.customUrl || 'Channel YouTube'}
                                </span>
                                {ytAccount.customUrl && (
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                        {ytAccount.customUrl}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-0.5 tabular-nums">
                                Subscriber: {(ytAccount.subscriberCount ?? 0).toLocaleString('id-ID')} • Total Video:{' '}
                                {(ytAccount.videoCount ?? 0).toLocaleString('id-ID')}
                                {ytAccount.channelPublishedAt ? ` • Sejak: ${ytAccount.channelPublishedAt}` : ''}
                                {ytAccount.lastSyncedAt ? ` • Sync: ${ytAccount.lastSyncedAt}` : ''}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!isFull && onOpenFullTab && (
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                icon={<BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={onOpenFullTab}
                            >
                                Grafik Lengkap YT
                            </Button>
                        )}
                        {canSync && onRunFullSync && (
                            <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                disabled={isSyncing || isSyncingVideos || isBackfillingAnalytics || isRunningFullSync}
                                isLoading={isRunningFullSync}
                                icon={<Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={onRunFullSync}
                            >
                                {isRunningFullSync ? 'Menyinkronkan Penuh...' : 'Sinkronisasi Penuh'}
                            </Button>
                        )}
                        {canSync && isFull && onSyncVideos && (
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={isRunningFullSync || isBackfillingAnalytics}
                                isLoading={isSyncingVideos}
                                icon={<Film className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={() => onSyncVideos('smart')}
                            >
                                {isSyncingVideos && videoSyncProgress > 0
                                    ? `Tarik Video (${videoSyncProgress})...`
                                    : 'Tarik Video YT'}
                            </Button>
                        )}
                        {canSync && onSyncDemographics && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isRunningFullSync}
                                isLoading={isSyncingDemographics}
                                onClick={onSyncDemographics}
                            >
                                Sync Demografi &amp; Trafik
                            </Button>
                        )}
                        {canSync && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isRunningFullSync}
                                isLoading={isSyncing}
                                icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={onSyncProfile}
                            >
                                Sync Analytics YT
                            </Button>
                        )}
                    </div>
                </div>

                {isRunningFullSync && fullSyncStageLabel && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-[var(--md-sys-color-primary-container)]/50 border border-[var(--md-sys-color-primary)]/30 flex items-center gap-2.5 text-xs font-medium text-[var(--md-sys-color-on-primary-container)]">
                        <RefreshCw className="w-3.5 h-3.5 motion-safe:animate-spin shrink-0" aria-hidden="true" />
                        <span>{fullSyncStageLabel}</span>
                    </div>
                )}

                {/* Date Range Filter Bar */}
                <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/60 flex flex-col gap-2.5">
                    <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--md-sys-color-on-surface)] mr-1">
                                <Calendar className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                <span>Filter Tanggal:</span>
                            </span>
                            <div
                                role="group"
                                aria-label="Preset rentang tanggal analitik YouTube"
                                className="inline-flex flex-wrap items-center gap-1"
                            >
                                {YOUTUBE_DATE_PRESETS.map((preset) => {
                                    const active = datePreset === preset.id;
                                    return (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            disabled={isSyncing}
                                            onClick={() => handleSelectPreset(preset.id)}
                                            className={cn(
                                                'px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] disabled:opacity-55',
                                                active
                                                    ? 'bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] shadow-[var(--md-elevation-1)]'
                                                    : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                            )}
                                        >
                                            {preset.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {serverDateFrom && serverDateTo && (
                            <div className="flex flex-wrap items-center gap-2 sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                <span>
                                    Rentang aktif: <strong className="text-[var(--md-sys-color-on-surface)]">{serverDateFrom}</strong> s/d{' '}
                                    <strong className="text-[var(--md-sys-color-on-surface)]">{serverDateTo}</strong>
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                    {isMonthlyGranularity ? 'Resolusi Bulanan' : 'Resolusi Harian'}
                                </span>
                                {insights?.last_final_date && (
                                    <span>• Data Google final s/d {insights.last_final_date}</span>
                                )}
                                {insights?.synced_at && !insights?.last_final_date && (
                                    <span>• Diperbarui {insights.synced_at}</span>
                                )}
                            </div>
                        )}
                    </div>

                    {datePreset === 'custom' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--md-sys-color-outline-variant)]/50">
                            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                <span className="font-medium">Dari:</span>
                                <input
                                    type="date"
                                    aria-label="Tanggal mulai analitik YouTube"
                                    value={customDateFrom}
                                    onChange={(e) => setCustomDateFrom(e.target.value)}
                                    className="h-8 px-2.5 text-xs rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                />
                            </label>
                            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                <span className="font-medium">Sampai:</span>
                                <input
                                    type="date"
                                    aria-label="Tanggal akhir analitik YouTube"
                                    value={customDateTo}
                                    onChange={(e) => setCustomDateTo(e.target.value)}
                                    className="h-8 px-2.5 text-xs rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                />
                            </label>
                            <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                isLoading={isSyncing}
                                disabled={!customDateFrom || !customDateTo || isSyncing}
                                onClick={handleSubmitCustomDates}
                            >
                                Terapkan Tanggal
                            </Button>
                        </div>
                    )}
                </div>

                {/* KPI Readout Cards + Mini Sparklines */}
                <div
                    className={cn(
                        'grid grid-cols-2 gap-3',
                        isFull ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
                    )}
                >
                    {kpiCards.map((card) => {
                        const Icon = card.icon;
                        return (
                            <div
                                key={card.key}
                                className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/50 flex flex-col justify-between min-w-0"
                            >
                                <div className="space-y-1">
                                    <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
                                        <Icon
                                            className="w-3.5 h-3.5 shrink-0"
                                            style={{ color: card.color }}
                                            aria-hidden="true"
                                        />
                                        <span className="truncate">{card.label}</span>
                                    </span>
                                    <p className="sparc-code-id tabular-nums text-lg font-bold text-[var(--md-sys-color-on-surface)]">
                                        {card.value}
                                    </p>
                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] truncate tabular-nums">
                                        {card.note}
                                    </p>
                                </div>
                                <MiniSparkline
                                    values={card.series}
                                    color={card.color}
                                    label={card.label}
                                />
                            </div>
                        );
                    })}
                </div>

                {/* Interactive 28-Day Daily Trend SVG Chart */}
                <div className="pt-4 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                        <div className="space-y-0.5">
                            <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                                <Activity className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                <span>Tren {isMonthlyGranularity ? 'Bulanan' : 'Harian'} Channel YouTube ({activePeriodLabel})</span>
                            </h4>
                            <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                Pergerakan {isMonthlyGranularity ? 'bulanan' : 'harian'} views, durasi tonton, interaksi, dan subscriber (data Watch Time Google difinalisasi H-1 s/d H-2)
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <div
                                role="group"
                                aria-label="Metrik grafik harian YouTube"
                                className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                            >
                                {(
                                    [
                                        { id: 'views', label: 'Views' },
                                        { id: 'watch_minutes', label: 'Watch Time' },
                                        { id: 'interactions', label: 'Interaksi' },
                                        { id: 'subscribers', label: 'Subscriber' },
                                    ] as const
                                ).map((tab) => {
                                    const active = metricMode === tab.id;
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            onClick={() => setMetricMode(tab.id)}
                                            className={cn(
                                                'px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]',
                                                active
                                                    ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                            )}
                                        >
                                            {tab.label}
                                        </button>
                                    );
                                })}
                            </div>

                            <div
                                role="group"
                                aria-label="Jenis grafik harian YouTube"
                                className="inline-flex items-center p-0.5 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                            >
                                {(
                                    [
                                        { id: 'line', label: 'Garis' },
                                        { id: 'bar', label: 'Batang' },
                                    ] as const
                                ).map((mode) => {
                                    const active = chartType === mode.id;
                                    return (
                                        <button
                                            key={mode.id}
                                            type="button"
                                            onClick={() => setChartType(mode.id)}
                                            className={cn(
                                                'px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]',
                                                active
                                                    ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                            )}
                                        >
                                            {mode.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {dailyPoints.length === 0 ? (
                        <div className="py-8 px-4 text-center rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-1">
                            <Activity className="w-6 h-6 mx-auto text-[var(--md-sys-color-on-surface-muted)]" aria-hidden="true" />
                            <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                Data tren periode {activeShortLabel} belum ditarik
                            </p>
                            <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                Klik <strong>Sync Analytics YT</strong> atau <strong>Sinkronisasi Penuh</strong> di atas untuk memuat grafik dari YouTube Analytics API v2.
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Interactive Day Readout */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--md-sys-color-surface-container-low)] text-xs">
                                <div className="flex flex-wrap items-center gap-3">
                                    <span className="inline-flex items-center gap-1.5 text-[var(--md-sys-color-on-surface)] font-medium">
                                        <span
                                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                                            style={{ backgroundColor: metricColor }}
                                        />
                                        <span>{metricLabel}</span>
                                    </span>
                                    {!hasAnyNonZeroDaily && (
                                        <span className="px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                            Belum ada aktivitas penayangan pada periode {activeShortLabel}
                                        </span>
                                    )}
                                </div>
                                {activeDay && (
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                        <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                            {formatPointDate(activeDay.date)}
                                        </span>
                                        <span>Views {activeDay.views.toLocaleString('id-ID')}</span>
                                        <span>Watch {activeDay.watch_minutes.toLocaleString('id-ID')} mnt</span>
                                        <span>Interaksi {activeDay.interactions.toLocaleString('id-ID')}</span>
                                        <span>+{activeDay.subscribers.toLocaleString('id-ID')} sub</span>
                                    </div>
                                )}
                            </div>

                            <div className="w-full overflow-x-auto px-1">
                                <svg
                                    role="img"
                                    aria-label="Grafik tren harian analitik YouTube 28 hari"
                                    viewBox={`0 0 ${chartW} ${chartH}`}
                                    className="w-full min-w-[540px] h-auto overflow-visible select-none"
                                >
                                    <title>Tren Harian YouTube 28 Hari</title>
                                    <defs>
                                        <linearGradient id={areaGradId} x1="0" x2="0" y1="0" y2="1">
                                            <stop offset="0%" stopColor={metricColor} stopOpacity={0.26} />
                                            <stop offset="100%" stopColor={metricColor} stopOpacity={0.02} />
                                        </linearGradient>
                                    </defs>

                                    {/* Y Grid Lines */}
                                    {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                                        const y = padT + innerH * (1 - ratio);
                                        const val = maxDailyVal * ratio;
                                        return (
                                            <g key={ratio}>
                                                <line
                                                    x1={padL}
                                                    x2={chartW - padR}
                                                    y1={y}
                                                    y2={y}
                                                    stroke="var(--md-sys-color-outline-variant)"
                                                    strokeOpacity={ratio === 0 ? 0.9 : 0.4}
                                                    strokeDasharray={ratio === 0 ? undefined : '3 3'}
                                                    strokeWidth={1}
                                                />
                                                <text
                                                    x={padL - 8}
                                                    y={y + 3}
                                                    textAnchor="end"
                                                    fontSize="10"
                                                    className="tabular-nums"
                                                    fill="var(--md-sys-color-on-surface-muted)"
                                                >
                                                    {formatCompactAxis(val)}
                                                </text>
                                            </g>
                                        );
                                    })}

                                    {/* Line + Area Mode */}
                                    {chartType === 'line' &&
                                        dailyPoints.length > 0 &&
                                        (() => {
                                            const path = dailyPoints
                                                .map((pt, idx) => {
                                                    const x = xAt(idx);
                                                    const y = yAt(pt[metricMode]);
                                                    return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                                                })
                                                .join(' ');
                                            const area =
                                                dailyPoints.length > 1
                                                    ? `${path} L ${xAt(dailyPoints.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
                                                    : '';
                                            return (
                                                <g>
                                                    {area && <path d={area} fill={`url(#${areaGradId})`} />}
                                                    <path
                                                        d={path}
                                                        fill="none"
                                                        stroke={metricColor}
                                                        strokeWidth={2.25}
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                    />
                                                </g>
                                            );
                                        })()}

                                    {/* Vertical Bar Mode */}
                                    {chartType === 'bar' &&
                                        dailyPoints.map((pt, idx) => {
                                            const slotW = innerW / Math.max(1, dailyPoints.length);
                                            const barW = Math.min(20, Math.max(4, slotW * 0.62));
                                            const cx = xAt(idx);
                                            const val = pt[metricMode];
                                            const y = yAt(val);
                                            const barH = Math.max(val > 0 ? 3 : 1, padT + innerH - y);
                                            const isSelected = selectedDayIdx === idx;
                                            return (
                                                <rect
                                                    key={pt.date}
                                                    x={cx - barW / 2}
                                                    y={y}
                                                    width={barW}
                                                    height={barH}
                                                    rx={3}
                                                    fill={metricColor}
                                                    fillOpacity={isSelected ? 1 : 0.72}
                                                />
                                            );
                                        })}

                                    {/* Selected Indicator Guide */}
                                    {selectedDayIdx !== null && dailyPoints[selectedDayIdx] && (
                                        <line
                                            x1={xAt(selectedDayIdx)}
                                            x2={xAt(selectedDayIdx)}
                                            y1={padT}
                                            y2={padT + innerH}
                                            stroke="var(--md-sys-color-outline)"
                                            strokeDasharray="2 2"
                                            strokeOpacity={0.55}
                                        />
                                    )}

                                    {/* Interactive Points & X Labels */}
                                    {dailyPoints.map((pt, idx) => {
                                        const cx = xAt(idx);
                                        const cy = yAt(pt[metricMode]);
                                        const isSelected = selectedDayIdx === idx;
                                        const showX =
                                            idx % xLabelStep === 0 || idx === dailyPoints.length - 1;
                                        return (
                                                <g
                                                    key={pt.date}
                                                    tabIndex={0}
                                                    role="button"
                                                    aria-label={`${formatPointDate(pt.date)}: ${pt.views} views, ${pt.watch_minutes} menit watch time`}
                                                onMouseEnter={() => setActiveDayIdx(idx)}
                                                onFocus={() => setActiveDayIdx(idx)}
                                                className="cursor-pointer outline-none"
                                            >
                                                <rect
                                                    x={cx - Math.max(10, innerW / (dailyPoints.length * 2))}
                                                    y={padT}
                                                    width={Math.max(20, innerW / Math.max(1, dailyPoints.length))}
                                                    height={innerH}
                                                    fill="transparent"
                                                />
                                                {(chartType === 'line' || isSelected) && (
                                                    <circle
                                                        cx={cx}
                                                        cy={cy}
                                                        r={isSelected ? 4.5 : 2.5}
                                                        fill="var(--md-sys-color-surface)"
                                                        stroke={metricColor}
                                                        strokeWidth={isSelected ? 2.5 : 1.5}
                                                    />
                                                )}
                                                {showX && (
                                                    <text
                                                        x={cx}
                                                        y={chartH - 6}
                                                        textAnchor="middle"
                                                        fontSize="10"
                                                        fontWeight={isSelected ? 600 : 400}
                                                        className="tabular-nums"
                                                        fill={
                                                            isSelected
                                                                ? 'var(--md-sys-color-on-surface)'
                                                                : 'var(--md-sys-color-on-surface-muted)'
                                                        }
                                                    >
                                                        {formatPointDate(pt.date)}
                                                    </text>
                                                )}
                                            </g>
                                        );
                                    })}
                                </svg>
                            </div>
                        </>
                    )}
                </div>

                {/* Compact preview of Traffic + Demographics in Layer 1 */}
                {!isFull && (trafficSources.length > 0 || topCountries.length > 0) && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60">
                        {trafficSources.length > 0 && (
                            <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2">
                                <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Sumber Trafik Utama ({activeTrafficShortLabel})
                                </h4>
                                <div className="space-y-2">
                                    {trafficSources.slice(0, 5).map((src) => {
                                        const total = ytAccount.trafficSourcesData?.total_views || 1;
                                        const pct = Math.round((src.views / total) * 100);
                                        return (
                                            <div key={src.source} className="space-y-1 text-xs">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[var(--md-sys-color-on-surface)] truncate">
                                                        {src.label}
                                                    </span>
                                                    <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                                                        {src.views.toLocaleString('id-ID')} ({pct}%)
                                                    </span>
                                                </div>
                                                <div className="h-1.5 rounded-full bg-[var(--md-sys-color-surface-container)] overflow-hidden">
                                                    <div
                                                        className="h-full rounded-full bg-[var(--md-sys-color-primary)]"
                                                        style={{ width: `${Math.max(4, pct)}%` }}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {topCountries.length > 0 && (
                            <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2">
                                <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Sebaran Negara &amp; Gender Penonton ({activeTrafficShortLabel})
                                </h4>
                                {demographics?.gender_distribution && (
                                    <div className="flex flex-wrap items-center gap-3 text-[11px] pb-1">
                                        <span className="px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] font-semibold tabular-nums">
                                            Laki-laki: {demographics.gender_distribution.male}%
                                        </span>
                                        <span className="px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] font-semibold tabular-nums">
                                            Perempuan: {demographics.gender_distribution.female}%
                                        </span>
                                    </div>
                                )}
                                <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/50 text-xs">
                                    {topCountries.slice(0, 5).map(([country, views]) => (
                                        <div key={country} className="py-1.5 flex items-center justify-between">
                                            <span className="font-medium text-[var(--md-sys-color-on-surface)]">
                                                {country}
                                            </span>
                                            <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                {views.toLocaleString('id-ID')} views
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* FULL ANALYTICS SECTIONS FOR TAB `Analitik YouTube` */}
            {isFull && (
                <>
                    {/* Archive & Watch Time Backfill Banner */}
                    {archiveSyncState &&
                        (archiveSyncState.savedCursor ||
                            (archiveSyncState.ytVideoCount !== null &&
                                archiveSyncState.dbYtCount < archiveSyncState.ytVideoCount) ||
                            archiveSyncState.missingAnalyticsCount > 0) && (
                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-3 text-xs">
                                <div className="space-y-0.5">
                                    <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Arsip &amp; Watch Time Video YouTube:{' '}
                                        <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-primary)]">
                                            {archiveSyncState.dbYtCount.toLocaleString('id-ID')}
                                            {archiveSyncState.ytVideoCount
                                                ? ` / ${archiveSyncState.ytVideoCount.toLocaleString('id-ID')}`
                                                : ''}
                                        </span>{' '}
                                        video tersimpan di SPARC
                                    </div>
                                    <div className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        {archiveSyncState.missingAnalyticsCount > 0
                                            ? `${archiveSyncState.missingAnalyticsCount.toLocaleString('id-ID')} video belum dilengkapi data Watch Time & Subscriber.`
                                            : 'Tarik arsip video lama dari channel agar muncul di grafik & leaderboard video.'}
                                    </div>
                                </div>
                                {canSync && (
                                    <div className="flex flex-wrap items-center gap-2">
                                        {onSyncVideos &&
                                            (archiveSyncState.savedCursor ||
                                                (archiveSyncState.ytVideoCount !== null &&
                                                    archiveSyncState.dbYtCount <
                                                        archiveSyncState.ytVideoCount)) && (
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={isSyncingVideos || isBackfillingAnalytics}
                                                    isLoading={isSyncingVideos}
                                                    onClick={() => onSyncVideos('archive')}
                                                >
                                                    {isSyncingVideos
                                                        ? `Menarik Arsip (${videoSyncProgress})...`
                                                        : archiveSyncState.savedCursor
                                                          ? 'Lanjutkan Arsip YT'
                                                          : 'Tarik Arsip YouTube'}
                                                </Button>
                                            )}
                                        {onBackfillAnalytics && archiveSyncState.missingAnalyticsCount > 0 && (
                                            <Button
                                                type="button"
                                                variant="secondary"
                                                size="sm"
                                                disabled={isSyncingVideos || isBackfillingAnalytics}
                                                isLoading={isBackfillingAnalytics}
                                                onClick={onBackfillAnalytics}
                                            >
                                                {isBackfillingAnalytics && analyticsProgress
                                                    ? `Watch Time +${analyticsProgress.updated} (sisa ${analyticsProgress.remaining})...`
                                                    : `Lengkapi Watch Time (${archiveSyncState.missingAnalyticsCount.toLocaleString('id-ID')})`}
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                    {/* 2-Column Traffic Sources SVG + Audience Demographics SVG */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        {/* Traffic Sources Horizontal SVG Chart */}
                        <section
                            aria-label={`Sumber Trafik YouTube ${activeTrafficShortLabel}`}
                            className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="space-y-0.5">
                                    <h4 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-2">
                                        <Globe className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                        <span>Sumber Trafik Penonton ({activeTrafficShortLabel})</span>
                                    </h4>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        Dari mana penonton menemukan video &amp; Shorts channel Anda
                                    </p>
                                </div>
                                {ytAccount.trafficSourcesData?.total_views !== undefined && (
                                    <span className="sparc-code-id tabular-nums px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface-container-low)] text-[11px] font-semibold text-[var(--md-sys-color-on-surface)] shrink-0">
                                        {ytAccount.trafficSourcesData.total_views.toLocaleString('id-ID')} views
                                    </span>
                                )}
                            </div>

                            {trafficSources.length === 0 ? (
                                <div className="py-8 px-4 text-center rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-1">
                                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Belum ada data sumber trafik pada 90 hari terakhir
                                    </p>
                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                        Klik <strong>Sync Demografi &amp; Trafik</strong> untuk memperbarui, atau unggah video agar data sumber trafik mulai tercatat.
                                    </p>
                                </div>
                            ) : (
                                (() => {
                                    const visibleSources = trafficSources.slice(0, 7);
                                    const maxSrcViews = Math.max(1, ...visibleSources.map((s) => s.views));
                                    const totalSrcViews = ytAccount.trafficSourcesData?.total_views || 1;
                                    const rowH = 34;
                                    const svgH = visibleSources.length * rowH;
                                    return (
                                        <svg
                                            role="img"
                                            aria-label="Grafik batang sumber trafik YouTube"
                                            viewBox={`0 0 460 ${svgH}`}
                                            className="w-full h-auto overflow-visible"
                                        >
                                            <title>Sumber Trafik YouTube 90 Hari</title>
                                            {visibleSources.map((src, idx) => {
                                                const y = idx * rowH;
                                                const pct = Math.round((src.views / totalSrcViews) * 100);
                                                const barStart = 148;
                                                const barMaxW = 190;
                                                const w =
                                                    src.views > 0
                                                        ? Math.max(4, (src.views / maxSrcViews) * barMaxW)
                                                        : 0;
                                                return (
                                                    <g key={src.source} transform={`translate(0, ${y})`}>
                                                        <text
                                                            x={0}
                                                            y={17}
                                                            fontSize="11"
                                                            fill="var(--md-sys-color-on-surface)"
                                                        >
                                                            {src.label.length > 22
                                                                ? `${src.label.slice(0, 21)}…`
                                                                : src.label}
                                                        </text>
                                                        <rect
                                                            x={barStart}
                                                            y={6}
                                                            width={barMaxW}
                                                            height={14}
                                                            rx={3}
                                                            fill="var(--md-sys-color-surface-container-high)"
                                                        />
                                                        {w > 0 && (
                                                            <rect
                                                                x={barStart}
                                                                y={6}
                                                                width={w}
                                                                height={14}
                                                                rx={3}
                                                                fill="var(--md-sys-color-primary)"
                                                            />
                                                        )}
                                                        <text
                                                            x={460}
                                                            y={17}
                                                            textAnchor="end"
                                                            fontSize="11"
                                                            fontWeight={600}
                                                            className="tabular-nums"
                                                            fill="var(--md-sys-color-on-surface)"
                                                        >
                                                            {src.views.toLocaleString('id-ID')} ({pct}%)
                                                        </text>
                                                    </g>
                                                );
                                            })}
                                        </svg>
                                    );
                                })()
                            )}
                        </section>

                        {/* Audience Demographics SVG (Gender + Age + Top Countries) */}
                        <section
                            aria-label="Demografi Usia, Gender, dan Negara Penonton YouTube"
                            className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4"
                        >
                            <div className="space-y-0.5">
                                <h4 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-2">
                                    <Users className="w-4 h-4 text-[var(--md-sys-color-secondary)]" aria-hidden="true" />
                                    <span>Demografi &amp; Geografi Penonton ({activeTrafficShortLabel})</span>
                                </h4>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Proporsi gender, rentang usia penonton, dan negara teratas
                                </p>
                            </div>

                            {!demographics || (!demographics.has_data && ageBrackets.length === 0 && topCountries.length === 0) ? (
                                <div className="py-8 px-4 text-center rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-1">
                                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Belum ada data demografi &amp; negara pada periode ini
                                    </p>
                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                        YouTube menampilkan profil gender &amp; usia setelah channel memiliki cukup volume penonton.
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {/* Gender Split Stacked Bar */}
                                    {demographics.gender_distribution &&
                                        demographics.gender_distribution.male +
                                            demographics.gender_distribution.female >
                                            0 && (
                                            <div className="space-y-1.5">
                                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                    <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                        Komposisi Gender
                                                    </span>
                                                    <div className="flex items-center gap-3 text-[11px] tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                        <span className="inline-flex items-center gap-1.5">
                                                            <span
                                                                className="w-2.5 h-2.5 rounded-sm shrink-0"
                                                                style={{ backgroundColor: 'var(--md-sys-color-primary)' }}
                                                            />
                                                            Laki-laki {demographics.gender_distribution.male}%
                                                        </span>
                                                        <span className="inline-flex items-center gap-1.5">
                                                            <span
                                                                className="w-2.5 h-2.5 rounded-sm shrink-0"
                                                                style={{ backgroundColor: 'var(--md-sys-color-secondary)' }}
                                                            />
                                                            Perempuan {demographics.gender_distribution.female}%
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="h-3 rounded-full overflow-hidden bg-[var(--md-sys-color-surface-container-high)] flex">
                                                    <div
                                                        className="h-full"
                                                        style={{
                                                            width: `${demographics.gender_distribution.male}%`,
                                                            backgroundColor: 'var(--md-sys-color-primary)',
                                                        }}
                                                    />
                                                    <div
                                                        className="h-full"
                                                        style={{
                                                            width: `${demographics.gender_distribution.female}%`,
                                                            backgroundColor: 'var(--md-sys-color-secondary)',
                                                        }}
                                                    />
                                                </div>
                                            </div>
                                        )}

                                    {/* Age Distribution SVG */}
                                    {ageBrackets.length > 0 && (
                                        <div className="space-y-1.5">
                                            <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] block">
                                                Rentang Usia Penonton (%)
                                            </span>
                                            {(() => {
                                                const maxAgeTotal = Math.max(1, ...ageBrackets.map((b) => b.total));
                                                const rowH = 24;
                                                return (
                                                    <svg
                                                        role="img"
                                                        aria-label="Distribusi usia penonton YouTube"
                                                        viewBox={`0 0 420 ${ageBrackets.length * rowH}`}
                                                        className="w-full h-auto overflow-visible"
                                                    >
                                                        {ageBrackets.map((b, idx) => {
                                                            const y = idx * rowH;
                                                            const barStart = 58;
                                                            const barMaxW = 285;
                                                            const mW = (b.male / maxAgeTotal) * barMaxW;
                                                            const fW = (b.female / maxAgeTotal) * barMaxW;
                                                            const oW = (b.other / maxAgeTotal) * barMaxW;
                                                            return (
                                                                <g key={b.label} transform={`translate(0, ${y})`}>
                                                                    <text
                                                                        x={0}
                                                                        y={15}
                                                                        fontSize="11"
                                                                        className="tabular-nums"
                                                                        fill="var(--md-sys-color-on-surface-variant)"
                                                                    >
                                                                        {b.label} th
                                                                    </text>
                                                                    <rect
                                                                        x={barStart}
                                                                        y={5}
                                                                        width={barMaxW}
                                                                        height={12}
                                                                        rx={3}
                                                                        fill="var(--md-sys-color-surface-container-high)"
                                                                    />
                                                                    {mW > 0 && (
                                                                        <rect
                                                                            x={barStart}
                                                                            y={5}
                                                                            width={mW}
                                                                            height={12}
                                                                            rx={2}
                                                                            fill="var(--md-sys-color-primary)"
                                                                        />
                                                                    )}
                                                                    {fW > 0 && (
                                                                        <rect
                                                                            x={barStart + mW}
                                                                            y={5}
                                                                            width={fW}
                                                                            height={12}
                                                                            rx={2}
                                                                            fill="var(--md-sys-color-secondary)"
                                                                        />
                                                                    )}
                                                                    {oW > 0 && (
                                                                        <rect
                                                                            x={barStart + mW + fW}
                                                                            y={5}
                                                                            width={oW}
                                                                            height={12}
                                                                            rx={2}
                                                                            fill="var(--md-sys-color-tertiary)"
                                                                        />
                                                                    )}
                                                                    <text
                                                                        x={420}
                                                                        y={15}
                                                                        textAnchor="end"
                                                                        fontSize="11"
                                                                        fontWeight={600}
                                                                        className="tabular-nums"
                                                                        fill="var(--md-sys-color-on-surface)"
                                                                    >
                                                                        {b.total.toFixed(1)}%
                                                                    </text>
                                                                </g>
                                                            );
                                                        })}
                                                    </svg>
                                                );
                                            })()}
                                        </div>
                                    )}

                                    {/* Top Countries */}
                                    {topCountries.length > 0 && (
                                        <div className="space-y-1.5 pt-2 border-t border-[var(--md-sys-color-outline-variant)]/50">
                                            <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] block">
                                                Negara Penonton Teratas
                                            </span>
                                            {(() => {
                                                const maxCountryViews = Math.max(1, ...topCountries.map(([, v]) => v));
                                                return (
                                                    <div className="space-y-1.5">
                                                        {topCountries.map(([country, views]) => {
                                                            const pct = Math.max(4, Math.round((views / maxCountryViews) * 100));
                                                            return (
                                                                <div key={country} className="space-y-0.5 text-xs">
                                                                    <div className="flex items-center justify-between">
                                                                        <span className="font-medium text-[var(--md-sys-color-on-surface)]">
                                                                            {country}
                                                                        </span>
                                                                        <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                                            {views.toLocaleString('id-ID')} views
                                                                        </span>
                                                                    </div>
                                                                    <div className="h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] overflow-hidden">
                                                                        <div
                                                                            className="h-full rounded-full bg-[var(--md-sys-color-secondary)]"
                                                                            style={{ width: `${pct}%` }}
                                                                        />
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                );
                                            })()}
                                        </div>
                                    )}
                                </div>
                            )}
                        </section>
                    </div>

                    {/* Extended Studio Breakdowns: Subscriber Status, Device Types & Playback Locations */}
                    {ytAccount.extendedAnalyticsData?.has_data ? (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                            {/* Subscriber vs Non-Subscriber */}
                            <section
                                aria-label="Status Langganan Penonton YouTube"
                                className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-3"
                            >
                                <div className="space-y-0.5">
                                    <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                                        <Users className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                        <span>Status Langganan ({ytAccount.extendedAnalyticsData.short_label || activeShortLabel})</span>
                                    </h4>
                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                        Proporsi views &amp; watch time Subscriber vs Non-Subscriber
                                    </p>
                                </div>
                                {(() => {
                                    const items = ytAccount.extendedAnalyticsData?.subscribed_status ?? [];
                                    const totalViews = Math.max(1, items.reduce((sum, i) => sum + (i.views || 0), 0));
                                    return items.length === 0 ? (
                                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">Belum ada data status langganan.</p>
                                    ) : (
                                        <div className="space-y-2.5">
                                            {items.map((item) => {
                                                const pct = Math.round(((item.views || 0) / totalViews) * 100);
                                                return (
                                                    <div key={item.status || item.label} className="space-y-1 text-xs">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="font-medium text-[var(--md-sys-color-on-surface)] truncate">
                                                                {item.label}
                                                            </span>
                                                            <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                                                                {pct}% • {item.views.toLocaleString('id-ID')} views
                                                            </span>
                                                        </div>
                                                        <div className="h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] overflow-hidden">
                                                            <div
                                                                className="h-full rounded-full bg-[var(--md-sys-color-primary)]"
                                                                style={{ width: `${Math.max(4, pct)}%` }}
                                                            />
                                                        </div>
                                                        <div className="text-[10px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                                            Watch time: {item.watch_time_hours.toLocaleString('id-ID')} jam
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    );
                                })()}
                            </section>

                            {/* Device Types */}
                            <section
                                aria-label="Distribusi Perangkat Penonton YouTube"
                                className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-3"
                            >
                                <div className="space-y-0.5">
                                    <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                                        <MonitorSmartphone className="w-3.5 h-3.5 text-[var(--md-sys-color-secondary)]" aria-hidden="true" />
                                        <span>Distribusi Perangkat ({ytAccount.extendedAnalyticsData.short_label || activeShortLabel})</span>
                                    </h4>
                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                        Ponsel, komputer, Smart TV &amp; tablet penonton
                                    </p>
                                </div>
                                {(() => {
                                    const items = (ytAccount.extendedAnalyticsData?.device_types ?? []).slice(0, 6);
                                    const totalViews = Math.max(1, items.reduce((sum, i) => sum + (i.views || 0), 0));
                                    return items.length === 0 ? (
                                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">Belum ada data perangkat.</p>
                                    ) : (
                                        <div className="space-y-2">
                                            {items.map((item) => {
                                                const pct = Math.round(((item.views || 0) / totalViews) * 100);
                                                return (
                                                    <div key={item.device || item.label} className="space-y-1 text-xs">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="font-medium text-[var(--md-sys-color-on-surface)] truncate">
                                                                {item.label}
                                                            </span>
                                                            <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                                                                {pct}% ({item.watch_time_hours.toLocaleString('id-ID')} j)
                                                            </span>
                                                        </div>
                                                        <div className="h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] overflow-hidden">
                                                            <div
                                                                className="h-full rounded-full bg-[var(--md-sys-color-secondary)]"
                                                                style={{ width: `${Math.max(4, pct)}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    );
                                })()}
                            </section>

                            {/* Playback Locations */}
                            <section
                                aria-label="Lokasi Pemutaran Video YouTube"
                                className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-3"
                            >
                                <div className="space-y-0.5">
                                    <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                                        <Film className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" aria-hidden="true" />
                                        <span>Lokasi Pemutaran ({ytAccount.extendedAnalyticsData.short_label || activeShortLabel})</span>
                                    </h4>
                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                        Halaman Watch YouTube, Shorts feed &amp; situs sematan
                                    </p>
                                </div>
                                {(() => {
                                    const items = (ytAccount.extendedAnalyticsData?.playback_locations ?? []).slice(0, 6);
                                    const totalViews = Math.max(1, items.reduce((sum, i) => sum + (i.views || 0), 0));
                                    return items.length === 0 ? (
                                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">Belum ada data lokasi pemutaran.</p>
                                    ) : (
                                        <div className="space-y-2">
                                            {items.map((item) => {
                                                const pct = Math.round(((item.views || 0) / totalViews) * 100);
                                                return (
                                                    <div key={item.location || item.label} className="space-y-1 text-xs">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="font-medium text-[var(--md-sys-color-on-surface)] truncate">
                                                                {item.label}
                                                            </span>
                                                            <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                                                                {item.views.toLocaleString('id-ID')} ({pct}%)
                                                            </span>
                                                        </div>
                                                        <div className="h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] overflow-hidden">
                                                            <div
                                                                className="h-full rounded-full bg-[var(--md-sys-color-tertiary)]"
                                                                style={{ width: `${Math.max(4, pct)}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    );
                                })()}
                            </section>
                        </div>
                    ) : (
                        canSync &&
                        onSyncDemographics && (
                            <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                    Distribusi perangkat, lokasi pemutaran &amp; status langganan YouTube Studio belum ditarik.
                                </span>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    isLoading={isSyncingDemographics}
                                    onClick={onSyncDemographics}
                                >
                                    Tarik Breakdown Studio
                                </Button>
                            </div>
                        )
                    )}

                    {/* Format Comparison (Shorts vs Video Panjang) + Top Videos */}
                    <section
                        aria-label="Performa Format dan Leaderboard Video YouTube"
                        className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4"
                    >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="space-y-0.5">
                                <h4 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-2">
                                    <Film className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                    <span>Perbandingan Format (Shorts vs Video Panjang) &amp; Video Teratas</span>
                                </h4>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Menampilkan {scopedVideos.length.toLocaleString('id-ID')} dari{' '}
                                    {ytVideos.length.toLocaleString('id-ID')} konten YouTube yang tersimpan di SPARC
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {ytVideos.length > 0 && (effectiveDateFrom || effectiveDateTo) && (
                                    <div
                                        role="group"
                                        aria-label="Cakupan tanggal daftar video YouTube"
                                        className="inline-flex items-center p-0.5 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => setVideoScope('period')}
                                            className={cn(
                                                'px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors',
                                                videoScope === 'period'
                                                    ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                            )}
                                        >
                                            Sesuai Tanggal ({periodFilteredVideos.length})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setVideoScope('all')}
                                            className={cn(
                                                'px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors',
                                                videoScope === 'all'
                                                    ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                            )}
                                        >
                                            Semua Video ({ytVideos.length})
                                        </button>
                                    </div>
                                )}
                                <Link
                                    href={
                                        effectiveDateFrom || effectiveDateTo
                                            ? `/youtube/library?date_from=${encodeURIComponent(effectiveDateFrom)}&date_to=${encodeURIComponent(effectiveDateTo)}`
                                            : '/youtube/library'
                                    }
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline"
                                >
                                    Buka Library Konten YouTube <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                </Link>
                            </div>
                        </div>

                        {ytVideos.length === 0 ? (
                            <div className="py-8 px-4 text-center rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2.5">
                                <YoutubeIcon className="w-8 h-8 text-[var(--md-sys-color-error)] mx-auto" aria-hidden="true" />
                                <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Belum ada video atau Shorts YouTube yang disinkronkan ke SPARC
                                </p>
                                <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                    Tarik riwayat video dari channel Anda untuk membandingkan performa Shorts vs Video Panjang secara otomatis.
                                </p>
                                {canSync && onSyncVideos && (
                                    <div className="pt-1">
                                        <Button
                                            type="button"
                                            variant="primary"
                                            size="sm"
                                            isLoading={isSyncingVideos}
                                            icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                                            onClick={() => onSyncVideos('smart')}
                                        >
                                            Tarik Video dari YouTube
                                        </Button>
                                    </div>
                                )}
                            </div>
                        ) : scopedVideos.length === 0 ? (
                            <div className="py-8 px-4 text-center rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2.5">
                                <Calendar className="w-7 h-7 text-[var(--md-sys-color-on-surface-muted)] mx-auto" aria-hidden="true" />
                                <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Tidak ada video YouTube yang dipublikasikan pada rentang {effectiveDateFrom} s/d {effectiveDateTo}
                                </p>
                                <div>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setVideoScope('all')}
                                    >
                                        Tampilkan Semua Video ({ytVideos.length.toLocaleString('id-ID')})
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-5">
                                {/* Shorts vs Video Panjang Side-by-Side Comparison */}
                                {(() => {
                                    const maxFmtViews = Math.max(1, ...formatBreakdown.map((f) => f.views));
                                    return (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            {formatBreakdown.map((fmt) => {
                                                const widthPct = fmt.views > 0 ? Math.max(4, Math.round((fmt.views / maxFmtViews) * 100)) : 0;
                                                const barColor =
                                                    fmt.key === 'shorts'
                                                        ? 'var(--md-sys-color-tertiary)'
                                                        : 'var(--md-sys-color-primary)';
                                                return (
                                                    <div
                                                        key={fmt.key}
                                                        className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/50 space-y-2"
                                                    >
                                                        <div className="flex items-center justify-between gap-2 text-xs">
                                                            <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                                {fmt.label}
                                                            </span>
                                                            <span className="sparc-code-id tabular-nums text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)]">
                                                                {fmt.count} video
                                                            </span>
                                                        </div>
                                                        <div className="h-2 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden">
                                                            <div
                                                                className="h-full rounded-full"
                                                                style={{ width: `${widthPct}%`, backgroundColor: barColor }}
                                                            />
                                                        </div>
                                                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            <span>
                                                                Views: <strong className="text-[var(--md-sys-color-on-surface)]">{fmt.views.toLocaleString('id-ID')}</strong>
                                                            </span>
                                                            <span>
                                                                Watch: <strong className="text-[var(--md-sys-color-on-surface)]">{fmt.watchHours.toLocaleString('id-ID')} jam</strong>
                                                            </span>
                                                            <span>
                                                                ER: <strong className="text-[var(--md-sys-color-secondary)]">{fmt.avgEr !== null ? `${fmt.avgEr}%` : '—'}</strong>
                                                            </span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    );
                                })()}

                                {/* Search & Sort Controls for Leaderboard */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div className="relative flex-1 max-w-sm">
                                        <Search
                                            className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none"
                                            aria-hidden="true"
                                        />
                                        <input
                                            type="search"
                                            value={videoSearch}
                                            onChange={(e) => setVideoSearch(e.target.value)}
                                            placeholder="Cari judul atau kode video (SPARC-...)…"
                                            aria-label="Cari video di leaderboard YouTube"
                                            className="w-full h-8 pl-8 pr-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-xs text-[var(--md-sys-color-on-surface)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                        />
                                    </div>
                                    <div className="flex items-center gap-2 text-xs">
                                        <span className="text-[var(--md-sys-color-on-surface-muted)]">Urutkan:</span>
                                        <select
                                            aria-label="Urutkan leaderboard video YouTube"
                                            value={videoSort}
                                            onChange={(e) =>
                                                setVideoSort(e.target.value as 'views' | 'watch_time' | 'newest' | 'er')
                                            }
                                            className="h-8 px-2.5 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-xs font-medium text-[var(--md-sys-color-on-surface)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                        >
                                            <option value="views">Views Terbanyak</option>
                                            <option value="watch_time">Watch Time Tertinggi</option>
                                            <option value="newest">Terbaru Dipublikasikan</option>
                                            <option value="er">Engagement Rate Tertinggi</option>
                                        </select>
                                        <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                            {topVideos.length} / {searchedAndSortedVideos.length}
                                        </span>
                                    </div>
                                </div>

                                {/* Top Video Leaderboard */}
                                <div className="overflow-x-auto border border-[var(--md-sys-color-outline-variant)]/60 rounded-xl">
                                    <table className="w-full text-left text-xs border-collapse">
                                        <thead>
                                            <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)] font-semibold">
                                                <th className="py-2.5 px-3">Video / Shorts</th>
                                                <th className="py-2.5 px-3">Format</th>
                                                <th className="py-2.5 px-3 text-right">Views</th>
                                                <th className="py-2.5 px-3 text-right">Watch Time</th>
                                                <th className="py-2.5 px-3 text-right">Avg Durasi</th>
                                                <th className="py-2.5 px-3 text-right">Sub</th>
                                                <th className="py-2.5 px-3 text-right">ER (%)</th>
                                                <th className="py-2.5 px-3 text-right">Tautan</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                            {topVideos.map((v, idx) => {
                                                const thumb = v.externalThumbnailUrl || v.igThumbnailUrl;
                                                const er = computeVideoEr(v);
                                                const href = safeExternalHref(v.publishedUrl);
                                                const isShort = isShortVideoFormat(v.format);
                                                return (
                                                    <tr
                                                        key={v.id}
                                                        onClick={() => onOpenVideoDetail?.(v.id)}
                                                        className={cn('notion-row', onOpenVideoDetail && 'cursor-pointer')}
                                                    >
                                                        <td className="py-2.5 px-3 min-w-[240px] max-w-sm">
                                                            <div className="flex items-center gap-2.5">
                                                                <div className="relative w-16 h-10 rounded-md overflow-hidden border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] flex items-center justify-center shrink-0">
                                                                    {thumb ? (
                                                                        <img
                                                                            src={thumb}
                                                                            alt={v.title}
                                                                            loading={idx < 3 ? 'eager' : 'lazy'}
                                                                            referrerPolicy="no-referrer"
                                                                            className="w-full h-full object-cover"
                                                                        />
                                                                    ) : (
                                                                        <YoutubeIcon className="w-4 h-4 text-[var(--md-sys-color-error)]" />
                                                                    )}
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <div className="flex items-center gap-1.5 mb-0.5">
                                                                        <ContentIdBadge contentId={v.contentId} />
                                                                        <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                            {v.publishDate || '—'}
                                                                        </span>
                                                                    </div>
                                                                    <p className="font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-1">
                                                                        {v.title}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className="py-2.5 px-3 whitespace-nowrap">
                                                            <span
                                                                className={cn(
                                                                    'px-2 py-0.5 rounded-full text-[11px] font-semibold',
                                                                    isShort
                                                                        ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]'
                                                                        : 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                                                                )}
                                                            >
                                                                {isShort ? 'Shorts' : 'Video Panjang'}
                                                            </span>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                                            {(v.views ?? 0).toLocaleString('id-ID')}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {v.watchTimeSeconds !== null && v.watchTimeSeconds !== undefined
                                                                ? `${(v.watchTimeSeconds / 3600).toFixed(1)} jam`
                                                                : '—'}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {formatDurationLabel(v.avgViewDurationSeconds)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {v.subscribersGained !== null && v.subscribersGained !== undefined
                                                                ? `+${v.subscribersGained.toLocaleString('id-ID')}`
                                                                : '—'}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-secondary)]">
                                                            {er !== null ? `${er}%` : '—'}
                                                        </td>
                                                        <td
                                                            className="py-2.5 px-3 text-right whitespace-nowrap"
                                                            onClick={(e) => e.stopPropagation()}
                                                        >
                                                            {href ? (
                                                                <a
                                                                    href={href}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    aria-label={`Buka video ${v.title} di YouTube`}
                                                                    className="inline-flex items-center gap-1 text-[var(--md-sys-color-primary)] font-semibold hover:underline"
                                                                >
                                                                    Buka <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                                                </a>
                                                            ) : (
                                                                <span className="text-[var(--md-sys-color-on-surface-muted)]">—</span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </section>
                </>
            )}
        </div>
    );
};
