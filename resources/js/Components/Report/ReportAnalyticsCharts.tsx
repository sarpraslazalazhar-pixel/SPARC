import React, { useId, useMemo, useState } from 'react';
import {
    Activity,
    BarChart3,
    Clock,
    Layers,
    RefreshCw,
    TrendingUp,
    Users,
} from 'lucide-react';
import { Button } from '@/Components/UI/Button';
import { FORMAT_GROUPS, PlatformChip } from '@/Components/UI/Semantics';
import { cn } from '@/lib/utils';
import type { SparcPublication, SparcSystemSettings } from '@/types/sparc';

export interface ReportChannelSummary {
    platform: string;
    posts: number;
    reach: number;
    views?: number;
    interactions?: number;
    measuredPosts?: number;
}

export interface ReportInteractionsBreakdown {
    likes: number;
    comments: number;
    shares: number;
    saves: number;
}

export interface ReportFormatSummary {
    format: string;
    label: string;
    posts: number;
    measuredPosts: number;
    reach: number;
    views: number;
    interactions: number;
}

export interface ReportTimelinePoint {
    date: string;
    posts: number;
    measuredPosts: number;
    reach: number;
    views: number;
    interactions: number;
    er: number | null;
}

export interface ReportSummaryPayload {
    kpi: {
        totalSlots: number;
        measuredCount: number;
        unmeasuredCount: number;
        totalReach: number | null;
        totalViews: number | null;
        totalInteractions: number | null;
        avgEr: number | null;
    };
    channels: ReportChannelSummary[];
    interactionsBreakdown?: ReportInteractionsBreakdown;
    formats?: ReportFormatSummary[];
    timeline?: ReportTimelinePoint[];
    operational: {
        byStage: Record<string, number>;
        pillars: Record<string, number>;
        overdueCount: number;
        totalItems: number;
        onTimeRate: number;
    };
}

export interface ResolvedReportAnalytics {
    channels: Array<{
        platform: string;
        posts: number;
        reach: number;
        views: number;
        interactions: number;
        measuredPosts: number;
    }>;
    interactionsBreakdown: ReportInteractionsBreakdown;
    formats: ReportFormatSummary[];
    timeline: ReportTimelinePoint[];
}

const FORMAT_LABELS: Record<string, string> = {
    reels: 'Reels / Video',
    carousel: 'Carousel',
    feed: 'Feed / Poster',
    other: 'Lainnya',
};

function resolveCanonicalFormat(rawFormat?: string | null): 'reels' | 'carousel' | 'feed' | 'other' {
    const clean = (rawFormat ?? '').trim().toLowerCase();
    if (FORMAT_GROUPS.reels.includes(clean)) {
        return 'reels';
    }
    if (FORMAT_GROUPS.carousel.includes(clean)) {
        return 'carousel';
    }
    if (FORMAT_GROUPS.feed.includes(clean)) {
        return 'feed';
    }
    return 'other';
}

function getPublicationDateKey(pub: SparcPublication): string {
    const raw = pub.publishedActualAt || pub.scheduledAt || '';
    return raw.length >= 10 ? raw.slice(0, 10) : '';
}

function getPubInteractions(pub: SparcPublication): number {
    const m = pub.metrics;
    if (!m) {
        return 0;
    }
    return (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0);
}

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

export function buildReportAnalyticsData({
    reportSummary,
    hasExtraSessionMetrics,
    filteredPubs,
    useClientFallback,
}: {
    reportSummary?: ReportSummaryPayload;
    hasExtraSessionMetrics: boolean;
    filteredPubs: SparcPublication[];
    useClientFallback: boolean;
}): ResolvedReportAnalytics {
    const canUseServerSummary =
        Boolean(reportSummary) &&
        !hasExtraSessionMetrics &&
        !useClientFallback &&
        Array.isArray(reportSummary?.timeline) &&
        Array.isArray(reportSummary?.formats) &&
        Boolean(reportSummary?.interactionsBreakdown);

    if (canUseServerSummary && reportSummary) {
        return {
            channels: reportSummary.channels.map((ch) => ({
                platform: ch.platform,
                posts: ch.posts,
                reach: ch.reach ?? 0,
                views: ch.views ?? 0,
                interactions: ch.interactions ?? 0,
                measuredPosts: ch.measuredPosts ?? 0,
            })),
            interactionsBreakdown: reportSummary.interactionsBreakdown ?? {
                likes: 0,
                comments: 0,
                shares: 0,
                saves: 0,
            },
            formats: reportSummary.formats ?? [],
            timeline: [...(reportSummary.timeline ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
        };
    }

    const channelMap: Record<
        string,
        {
            platform: string;
            posts: number;
            reach: number;
            views: number;
            interactions: number;
            measuredPosts: number;
        }
    > = {};
    const formatMap: Record<string, ReportFormatSummary> = {};
    const timelineMap: Record<
        string,
        {
            date: string;
            posts: number;
            measuredPosts: number;
            reach: number;
            views: number;
            interactions: number;
            erDenom: number;
        }
    > = {};
    const breakdown: ReportInteractionsBreakdown = {
        likes: 0,
        comments: 0,
        shares: 0,
        saves: 0,
    };

    for (const pub of filteredPubs) {
        const reach = pub.metrics?.reach ?? null;
        const views = pub.metrics?.views ?? 0;
        const isMeasured =
            pub.metrics !== null &&
            (reach !== null || (pub.platform === 'youtube' && views > 0));
        const interactions = getPubInteractions(pub);

        if (!channelMap[pub.platform]) {
            channelMap[pub.platform] = {
                platform: pub.platform,
                posts: 0,
                reach: 0,
                views: 0,
                interactions: 0,
                measuredPosts: 0,
            };
        }
        channelMap[pub.platform].posts += 1;
        if (isMeasured) {
            channelMap[pub.platform].measuredPosts += 1;
            channelMap[pub.platform].reach += reach ?? 0;
            channelMap[pub.platform].views += views;
            channelMap[pub.platform].interactions += interactions;
        }

        const fmtKey = resolveCanonicalFormat(pub.format);
        if (!formatMap[fmtKey]) {
            formatMap[fmtKey] = {
                format: fmtKey,
                label: FORMAT_LABELS[fmtKey] ?? fmtKey,
                posts: 0,
                measuredPosts: 0,
                reach: 0,
                views: 0,
                interactions: 0,
            };
        }
        formatMap[fmtKey].posts += 1;
        if (isMeasured) {
            formatMap[fmtKey].measuredPosts += 1;
            formatMap[fmtKey].reach += reach ?? 0;
            formatMap[fmtKey].views += views;
            formatMap[fmtKey].interactions += interactions;
        }

        if (isMeasured) {
            breakdown.likes += pub.metrics?.likes ?? 0;
            breakdown.comments += pub.metrics?.comments ?? 0;
            breakdown.shares += pub.metrics?.shares ?? 0;
            breakdown.saves += pub.metrics?.saves ?? 0;
        }

        const dateKey = getPublicationDateKey(pub);
        if (dateKey) {
            if (!timelineMap[dateKey]) {
                timelineMap[dateKey] = {
                    date: dateKey,
                    posts: 0,
                    measuredPosts: 0,
                    reach: 0,
                    views: 0,
                    interactions: 0,
                    erDenom: 0,
                };
            }
            timelineMap[dateKey].posts += 1;
            if (isMeasured) {
                timelineMap[dateKey].measuredPosts += 1;
                timelineMap[dateKey].reach += reach ?? 0;
                timelineMap[dateKey].views += views;
                timelineMap[dateKey].interactions += interactions;
                timelineMap[dateKey].erDenom +=
                    reach !== null && reach > 0 ? reach : pub.platform === 'youtube' ? views : 0;
            }
        }
    }

    const timeline: ReportTimelinePoint[] = Object.values(timelineMap)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map(({ erDenom, ...row }) => ({
            ...row,
            er: erDenom > 0 ? Number(((row.interactions / erDenom) * 100).toFixed(2)) : null,
        }));

    return {
        channels: Object.values(channelMap).sort((a, b) => b.reach - a.reach),
        interactionsBreakdown: breakdown,
        formats: Object.values(formatMap).sort((a, b) => b.reach - a.reach),
        timeline,
    };
}

function parseRecommendedHourSet(hours?: string[]): Set<number> {
    const set = new Set<number>();
    if (!hours) {
        return set;
    }
    for (const raw of hours) {
        const match = raw.match(/(\d{1,2})/);
        if (match) {
            const h = Number(match[1]);
            if (h >= 0 && h <= 23) {
                set.add(h);
            }
        }
    }
    return set;
}

/* ==========================================================================
   1. Instagram Account Analytics Panel
   ========================================================================== */
export interface InstagramAccountAnalyticsPanelProps {
    igAccount?: SparcSystemSettings['instagram'];
    canSyncInsights: boolean;
    isSyncing: boolean;
    onSyncInsights: () => void;
}

export const InstagramAccountAnalyticsPanel: React.FC<InstagramAccountAnalyticsPanelProps> = ({
    igAccount,
    canSyncInsights,
    isSyncing,
    onSyncInsights,
}) => {
    const insights = igAccount?.accountInsights;
    const [hoveredHour, setHoveredHour] = useState<number | null>(null);

    const reach28d = insights?.reach_28d ?? null;
    const views28d = insights?.views_28d ?? null;
    const engaged28d = insights?.accounts_engaged_28d ?? null;
    const profileViews28d = insights?.profile_views_28d ?? null;
    const reachNonFollowers = insights?.reach_non_followers ?? null;
    const viewsNonFollowers = insights?.views_non_followers ?? null;

    const reachFollowers =
        insights?.reach_followers ??
        (reach28d !== null && reachNonFollowers !== null
            ? Math.max(0, reach28d - reachNonFollowers)
            : null);

    const viewsFollowers =
        insights?.views_followers ??
        (views28d !== null && viewsNonFollowers !== null
            ? Math.max(0, views28d - viewsNonFollowers)
            : null);

    const funnelRows = useMemo(
        () => [
            {
                key: 'views',
                label: 'Views Akun',
                value: views28d,
                color: 'var(--md-sys-color-primary)',
            },
            {
                key: 'reach',
                label: 'Reach Akun',
                value: reach28d,
                color: 'var(--md-sys-color-secondary)',
            },
            {
                key: 'engaged',
                label: 'Berinteraksi',
                value: engaged28d,
                color: 'var(--md-sys-color-tertiary)',
            },
            {
                key: 'profile',
                label: 'Kunjungan Profil',
                value: profileViews28d,
                color: 'var(--sparc-brand-blue-ink)',
            },
        ],
        [views28d, reach28d, engaged28d, profileViews28d]
    );

    const maxFunnel = Math.max(
        1,
        ...funnelRows.map((row) => (row.value !== null && row.value > 0 ? row.value : 0))
    );
    const hasAnyFunnelMetric = funnelRows.some((row) => row.value !== null);

    const recommendedHourSet = useMemo(
        () => parseRecommendedHourSet(igAccount?.bestPostingHours),
        [igAccount?.bestPostingHours]
    );

    const hourlySeries = useMemo(() => {
        const raw = insights?.hourly_active_wib;
        if (!raw || Object.keys(raw).length === 0) {
            return null;
        }
        const entries = Array.from({ length: 24 }, (_, h) => {
            const kPad = String(h).padStart(2, '0');
            const kPlain = String(h);
            const val = Number(raw[kPad] ?? raw[`${kPad}:00`] ?? raw[kPlain] ?? 0);
            return {
                hour: h,
                label: `${kPad}:00`,
                count: Number.isFinite(val) && val >= 0 ? val : 0,
                isBest: recommendedHourSet.has(h),
            };
        });
        const maxVal = Math.max(0, ...entries.map((e) => e.count));
        return maxVal > 0 ? { entries, maxVal } : null;
    }, [insights?.hourly_active_wib, recommendedHourSet]);

    const reachAudienceSplit =
        reachFollowers !== null &&
        reachNonFollowers !== null &&
        reachFollowers + reachNonFollowers > 0
            ? {
                  label: 'Reach Akun',
                  followers: reachFollowers,
                  nonFollowers: reachNonFollowers,
                  total: reachFollowers + reachNonFollowers,
              }
            : null;

    const viewsAudienceSplit =
        viewsFollowers !== null &&
        viewsNonFollowers !== null &&
        viewsFollowers + viewsNonFollowers > 0
            ? {
                  label: 'Views Akun',
                  followers: viewsFollowers,
                  nonFollowers: viewsNonFollowers,
                  total: viewsFollowers + viewsNonFollowers,
              }
            : null;

    const activeHourInfo = useMemo(() => {
        if (!hourlySeries) {
            return null;
        }
        if (hoveredHour !== null) {
            return hourlySeries.entries[hoveredHour] ?? null;
        }
        const peak = [...hourlySeries.entries].sort((a, b) => b.count - a.count)[0];
        return peak ?? null;
    }, [hourlySeries, hoveredHour]);

    const readoutStats = [
        { label: 'Reach Akun', value: reach28d },
        { label: 'Views Akun', value: views28d },
        { label: 'Akun Berinteraksi', value: engaged28d },
        { label: 'Penonton Baru', value: reachNonFollowers },
        { label: 'Kunjungan Profil', value: profileViews28d },
    ];

    return (
        <section
            aria-label="Wawasan analitik akun Instagram 28 hari terakhir"
            className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-5"
        >
            {/* Header row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <Users className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                        Wawasan Akun Instagram @{igAccount?.username || 'instansi'} (28 Hari Terakhir)
                    </h3>
                    {igAccount?.followersCount !== null && igAccount?.followersCount !== undefined && (
                        <span className="sparc-code-id tabular-nums px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)]">
                            {igAccount.followersCount.toLocaleString('id-ID')} Pengikut
                        </span>
                    )}
                </div>

                {canSyncInsights && (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={isSyncing}
                        icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                        onClick={onSyncInsights}
                        className="shrink-0 self-start sm:self-center whitespace-nowrap"
                    >
                        Sync Profil &amp; Insights
                    </Button>
                )}
            </div>

            {/* 5 Tabular Readout Cells on one flat surface */}
            <div className="rounded-xl bg-[var(--md-sys-color-surface-container-low)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--md-sys-color-outline-variant)]/55 overflow-hidden">
                {readoutStats.map((cell) => (
                    <div key={cell.label} className="p-3 space-y-0.5 min-w-0">
                        <p className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)] truncate">
                            {cell.label}
                        </p>
                        <p className="sparc-code-id text-base sm:text-lg font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums">
                            {cell.value !== null && cell.value !== undefined
                                ? cell.value.toLocaleString('id-ID')
                                : '-'}
                        </p>
                    </div>
                ))}
            </div>

            {/* 2-Column Analytical SVG Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-[var(--md-sys-color-outline-variant)]/60">
                {/* Left SVG: Account Funnel + Followers vs Non-Followers Split */}
                <div className="space-y-4 min-w-0">
                    <div className="space-y-0.5">
                        <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                            Corong Jangkauan &amp; Komposisi Audiens
                        </h4>
                        <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                            Perbandingan skala tayangan hingga kunjungan profil serta proporsi penonton baru
                        </p>
                    </div>

                    {hasAnyFunnelMetric ? (
                        <svg
                            role="img"
                            aria-label="Grafik batang horizontal corong metrik akun Instagram"
                            viewBox="0 0 440 128"
                            className="w-full h-auto overflow-visible"
                        >
                            <title>Corong Metrik Akun Instagram 28 Hari</title>
                            {funnelRows.map((row, idx) => {
                                const y = idx * 32;
                                const barAreaStart = 112;
                                const barAreaWidth = 236;
                                const val = row.value ?? 0;
                                const width =
                                    row.value !== null && row.value > 0
                                        ? Math.max(4, (val / maxFunnel) * barAreaWidth)
                                        : 0;

                                return (
                                    <g key={row.key} transform={`translate(0, ${y})`}>
                                        <text
                                            x={0}
                                            y={15}
                                            fontSize="11"
                                            fill="var(--md-sys-color-on-surface-variant)"
                                        >
                                            {row.label}
                                        </text>
                                        <rect
                                            x={barAreaStart}
                                            y={4}
                                            width={barAreaWidth}
                                            height={16}
                                            rx={2}
                                            fill="var(--md-sys-color-surface-container-high)"
                                        />
                                        {width > 0 && (
                                            <rect
                                                x={barAreaStart}
                                                y={4}
                                                width={width}
                                                height={16}
                                                rx={2}
                                                fill={row.color}
                                            />
                                        )}
                                        <text
                                            x={440}
                                            y={15}
                                            textAnchor="end"
                                            fontSize="11"
                                            fontWeight={600}
                                            className="tabular-nums"
                                            fill="var(--md-sys-color-on-surface)"
                                        >
                                            {row.value !== null ? row.value.toLocaleString('id-ID') : '-'}
                                        </text>
                                    </g>
                                );
                            })}
                        </svg>
                    ) : (
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] py-3">
                            Belum ada data insights akun 28 hari. Klik Sync Profil &amp; Insights untuk memuat.
                        </p>
                    )}

                    {/* Stacked Horizontal Bar: Followers vs Non-Followers */}
                    {(reachAudienceSplit || viewsAudienceSplit) && (
                        <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/45 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Pengikut vs Penonton Baru
                                </span>
                                <div className="flex items-center gap-3 text-[var(--md-sys-color-on-surface-muted)]">
                                    <span className="inline-flex items-center gap-1.5">
                                        <span
                                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                                            style={{ backgroundColor: 'var(--md-sys-color-primary)' }}
                                        />
                                        <span>Pengikut</span>
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span
                                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                                            style={{ backgroundColor: 'var(--md-sys-color-secondary)' }}
                                        />
                                        <span>Penonton Baru</span>
                                    </span>
                                </div>
                            </div>

                            {[reachAudienceSplit, viewsAudienceSplit]
                                .filter((item): item is NonNullable<typeof item> => item !== null)
                                .map((split) => {
                                    const followersPct = Math.round((split.followers / split.total) * 100);
                                    const nonFollowersPct = Math.max(0, 100 - followersPct);
                                    const followersWidth = (split.followers / split.total) * 440;
                                    const nonFollowersWidth = Math.max(0, 440 - followersWidth);

                                    return (
                                        <div key={split.label} className="space-y-1">
                                            <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                                                <span className="font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                                    {split.label}
                                                </span>
                                                <span className="text-[var(--md-sys-color-on-surface)] font-semibold">
                                                    {split.followers.toLocaleString('id-ID')} ({followersPct}%) /{' '}
                                                    {split.nonFollowers.toLocaleString('id-ID')} ({nonFollowersPct}%)
                                                </span>
                                            </div>
                                            <svg
                                                role="img"
                                                aria-label={`Proporsi pengikut vs penonton baru pada ${split.label}`}
                                                viewBox="0 0 440 14"
                                                className="w-full h-3.5 overflow-hidden"
                                            >
                                                <rect
                                                    x={0}
                                                    y={0}
                                                    width={followersWidth}
                                                    height={14}
                                                    rx={2}
                                                    fill="var(--md-sys-color-primary)"
                                                />
                                                {nonFollowersWidth > 2 && (
                                                    <rect
                                                        x={Math.min(438, followersWidth + 2)}
                                                        y={0}
                                                        width={Math.max(0, nonFollowersWidth - 2)}
                                                        height={14}
                                                        rx={2}
                                                        fill="var(--md-sys-color-secondary)"
                                                    />
                                                )}
                                            </svg>
                                        </div>
                                    );
                                })}
                        </div>
                    )}
                </div>

                {/* Right SVG: 24-Hour Audience Activity OR Honest Recommended Hours Timeline */}
                <div className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5">
                            <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                <span>
                                    {hourlySeries
                                        ? 'Aktivitas Audiens 24 Jam (WIB)'
                                        : 'Linimasa Rekomendasi Jam Tayang (WIB)'}
                                </span>
                            </h4>
                            <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                {hourlySeries
                                    ? 'Jam aktif pengikut Instagram; kolom biru menandai jam tayang terbaik.'
                                    : insights?.best_hours_source === 'instagram_audience'
                                      ? 'Penanda jam paling aktif dari audiens Instagram (data hitungan per jam mentah belum tersedia).'
                                      : 'Penanda jam rekomendasi HUMAS (data aktivitas per jam mentah belum tersedia).'}
                            </p>
                        </div>

                        {activeHourInfo && (
                            <div className="text-right text-[11px] tabular-nums shrink-0">
                                <span className="font-semibold text-[var(--md-sys-color-on-surface)] block">
                                    Pukul {activeHourInfo.label} WIB
                                </span>
                                <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                    {activeHourInfo.count.toLocaleString('id-ID')} pengikut aktif
                                </span>
                            </div>
                        )}
                    </div>

                    {hourlySeries ? (
                        <svg
                            role="img"
                            aria-label="Grafik kolom aktivitas audiens Instagram 24 jam WIB"
                            viewBox="0 0 460 156"
                            className="w-full h-auto overflow-visible"
                            onMouseLeave={() => setHoveredHour(null)}
                        >
                            <title>Aktivitas Audiens Instagram Per Jam WIB</title>
                            {/* 4 hairline gridlines from 0 baseline */}
                            {[0, 0.33, 0.66, 1].map((ratio) => {
                                const y = 126 - ratio * 108;
                                const tickVal = Math.round(hourlySeries.maxVal * ratio);
                                return (
                                    <g key={ratio}>
                                        <line
                                            x1={38}
                                            x2={454}
                                            y1={y}
                                            y2={y}
                                            stroke="var(--md-sys-color-outline-variant)"
                                            strokeOpacity={ratio === 0 ? 0.9 : 0.45}
                                            strokeWidth={1}
                                        />
                                        <text
                                            x={32}
                                            y={y + 3}
                                            textAnchor="end"
                                            fontSize="9"
                                            className="tabular-nums"
                                            fill="var(--md-sys-color-on-surface-muted)"
                                        >
                                            {formatCompactAxis(tickVal)}
                                        </text>
                                    </g>
                                );
                            })}

                            {hourlySeries.entries.map((entry) => {
                                const slotWidth = 414 / 24;
                                const barWidth = 12;
                                const x = 40 + entry.hour * slotWidth + (slotWidth - barWidth) / 2;
                                const h = Math.max(entry.count > 0 ? 2 : 0, (entry.count / hourlySeries.maxVal) * 108);
                                const y = 126 - h;
                                const isFocused = hoveredHour === entry.hour;

                                return (
                                    <g
                                        key={entry.hour}
                                        tabIndex={0}
                                        role="button"
                                        aria-label={`${entry.label} WIB: ${entry.count.toLocaleString('id-ID')} pengikut aktif`}
                                        onMouseEnter={() => setHoveredHour(entry.hour)}
                                        onFocus={() => setHoveredHour(entry.hour)}
                                        onBlur={() => setHoveredHour(null)}
                                        className="cursor-pointer outline-none"
                                    >
                                        <rect
                                            x={40 + entry.hour * slotWidth}
                                            y={12}
                                            width={slotWidth}
                                            height={120}
                                            fill="transparent"
                                        />
                                        <rect
                                            x={x}
                                            y={y}
                                            width={barWidth}
                                            height={h}
                                            rx={2}
                                            fill={
                                                entry.isBest || isFocused
                                                    ? 'var(--md-sys-color-primary)'
                                                    : 'var(--md-sys-color-outline)'
                                            }
                                            fillOpacity={entry.isBest || isFocused ? 1 : 0.45}
                                        />
                                        {entry.hour % 3 === 0 && (
                                            <text
                                                x={x + barWidth / 2}
                                                y={144}
                                                textAnchor="middle"
                                                fontSize="9"
                                                className="tabular-nums"
                                                fill="var(--md-sys-color-on-surface-muted)"
                                            >
                                                {String(entry.hour).padStart(2, '0')}
                                            </text>
                                        )}
                                    </g>
                                );
                            })}
                        </svg>
                    ) : (
                        <div className="space-y-3">
                            <svg
                                role="img"
                                aria-label="Linimasa 24 jam rekomendasi jam tayang WIB"
                                viewBox="0 0 460 112"
                                className="w-full h-auto overflow-visible"
                            >
                                <title>Linimasa 24 Jam Rekomendasi Tayang WIB</title>
                                <line
                                    x1={18}
                                    x2={442}
                                    y1={70}
                                    y2={70}
                                    stroke="var(--md-sys-color-outline-variant)"
                                    strokeWidth={1}
                                />
                                {Array.from({ length: 24 }, (_, hour) => {
                                    const x = 18 + (hour / 23) * 424;
                                    const isBest = recommendedHourSet.has(hour);
                                    const showLabel = hour % 3 === 0 || hour === 23 || isBest;
                                    return (
                                        <g key={hour}>
                                            <line
                                                x1={x}
                                                x2={x}
                                                y1={isBest ? 28 : 66}
                                                y2={74}
                                                stroke={
                                                    isBest
                                                        ? 'var(--md-sys-color-primary)'
                                                        : 'var(--md-sys-color-outline-variant)'
                                                }
                                                strokeWidth={isBest ? 2 : 1}
                                            />
                                            {isBest && (
                                                <circle
                                                    cx={x}
                                                    cy={26}
                                                    r={4.5}
                                                    fill="var(--md-sys-color-primary)"
                                                />
                                            )}
                                            {showLabel && (
                                                <text
                                                    x={x}
                                                    y={isBest ? 14 : 92}
                                                    textAnchor="middle"
                                                    fontSize="10"
                                                    fontWeight={isBest ? 600 : 400}
                                                    className="tabular-nums"
                                                    fill={
                                                        isBest
                                                            ? 'var(--md-sys-color-on-surface)'
                                                            : 'var(--md-sys-color-on-surface-muted)'
                                                    }
                                                >
                                                    {String(hour).padStart(2, '0')}
                                                </text>
                                            )}
                                        </g>
                                    );
                                })}
                            </svg>

                            {(igAccount?.bestPostingHours?.length ?? 0) > 0 ? (
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                        Jam rekomendasi aktif:
                                    </span>
                                    {igAccount?.bestPostingHours?.map((bh) => (
                                        <span
                                            key={bh}
                                            className="px-2 py-0.5 rounded-md bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold tabular-nums text-[11px]"
                                        >
                                            {bh}
                                        </span>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                    Belum ada penanda jam tayang terbaik yang tersimpan.
                                </p>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
};

/* ==========================================================================
   2. KPI Analytics Row with Single-Accent Sparklines
   ========================================================================== */
interface SparklineProps {
    values: number[];
    color: string;
    label: string;
}

const MiniSparkline: React.FC<SparklineProps> = ({ values, color, label }) => {
    const gradId = useId();
    if (values.length < 2) {
        return null;
    }
    const width = 120;
    const height = 30;
    const padY = 4;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;

    const coords = values.map((v, idx) => {
        const x = (idx / (values.length - 1)) * width;
        const y = height - padY - ((v - min) / span) * (height - padY * 2);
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
            className="w-full h-7 mt-2 overflow-visible"
            preserveAspectRatio="none"
        >
            <defs>
                <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity={0.22} />
                    <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
            </defs>
            <path d={areaPath} fill={`url(#${gradId})`} />
            <path
                d={linePath}
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
};

export interface KpiAnalyticsRowProps {
    kpiSummary: {
        measuredCount: number;
        unmeasuredCount: number;
        totalReach: string;
        totalViews: string;
        avgEr: string;
        totalInteractions: string;
    };
    timeline: ReportTimelinePoint[];
}

export const KpiAnalyticsRow: React.FC<KpiAnalyticsRowProps> = ({ kpiSummary, timeline }) => {
    const measuredSeries = useMemo(
        () => timeline.filter((t) => t.measuredPosts > 0),
        [timeline]
    );
    const erSeries = useMemo(
        () => measuredSeries.filter((t) => t.er !== null).map((t) => t.er ?? 0),
        [measuredSeries]
    );

    const cards = [
        {
            key: 'reach',
            label: 'Total jangkauan (Reach)',
            value: kpiSummary.totalReach,
            note: `Dari ${kpiSummary.measuredCount} slot terukur (${kpiSummary.unmeasuredCount} belum diukur)`,
            color: 'var(--md-sys-color-primary)',
            values: measuredSeries.map((t) => t.reach),
        },
        {
            key: 'views',
            label: 'Total tayangan (Views)',
            value: kpiSummary.totalViews,
            note: 'Akumulasi video dan halaman rilis',
            color: 'var(--md-sys-color-secondary)',
            values: measuredSeries.map((t) => t.views),
        },
        {
            key: 'er',
            label: 'Rata-rata engagement',
            value: kpiSummary.avgEr,
            note: '(Likes + Komentar + Share + Save) / Reach',
            color: 'var(--md-sys-color-tertiary)',
            values: erSeries,
        },
        {
            key: 'interactions',
            label: 'Total interaksi publik',
            value: kpiSummary.totalInteractions,
            note: 'Akumulasi Likes, Komentar, Share & Save',
            color: 'var(--md-sys-color-primary)',
            values: measuredSeries.map((t) => t.interactions),
        },
    ];

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {cards.map((card) => (
                <div
                    key={card.key}
                    className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex flex-col justify-between"
                >
                    <div>
                        <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                            {card.label}
                        </p>
                        <p className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1.5">
                            {card.value}
                        </p>
                    </div>
                    <MiniSparkline values={card.values} color={card.color} label={card.label} />
                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] mt-2 tabular-nums">
                        {card.note}
                    </p>
                </div>
            ))}
        </div>
    );
};

/* ==========================================================================
   3. Publication Performance Timeline Chart (Single Y-Axis, Interactive SVG)
   ========================================================================== */
export interface PublicationTrendChartProps {
    timeline: ReportTimelinePoint[];
}

export const PublicationTrendChart: React.FC<PublicationTrendChartProps> = ({ timeline }) => {
    const areaGradId = useId();
    const [metricMode, setMetricMode] = useState<'reach_views' | 'interactions' | 'er'>('reach_views');
    const [chartType, setChartType] = useState<'line' | 'bar'>('line');
    const [activeIdx, setActiveIdx] = useState<number | null>(null);

    const points = useMemo(
        () => timeline.filter((pt) => pt.measuredPosts > 0),
        [timeline]
    );

    const selectedIdx =
        activeIdx !== null && activeIdx < points.length
            ? activeIdx
            : points.length > 0
              ? points.length - 1
              : null;

    const maxVal = useMemo(() => {
        if (points.length === 0) {
            return 1;
        }
        if (metricMode === 'reach_views') {
            return Math.max(1, ...points.flatMap((p) => [p.reach, p.views]));
        }
        if (metricMode === 'interactions') {
            return Math.max(1, ...points.map((p) => p.interactions));
        }
        return Math.max(1, ...points.map((p) => p.er ?? 0));
    }, [points, metricMode]);

    const chartW = 760;
    const chartH = 220;
    const padL = 54;
    const padR = 36;
    const padT = 16;
    const padB = 30;
    const innerW = chartW - padL - padR;
    const innerH = chartH - padT - padB;

    const xAt = (idx: number) => {
        if (points.length <= 1) {
            return padL + innerW / 2;
        }
        return padL + (idx / (points.length - 1)) * innerW;
    };

    const yAt = (val: number) => padT + innerH - Math.min(1, Math.max(0, val / maxVal)) * innerH;

    const activePoint = selectedIdx !== null ? points[selectedIdx] ?? null : null;
    const xLabelStep = points.length <= 7 ? 1 : Math.ceil(points.length / 7);

    return (
        <section
            aria-label="Grafik tren performa publikasi dari waktu ke waktu"
            className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4"
        >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                        <span>Tren Performa Publikasi Terukur</span>
                    </h3>
                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                        Pergerakan metrik kronologis berdasarkan tanggal rilis slot yang sudah terukur
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div
                        role="group"
                        aria-label="Pilih metrik grafik tren"
                        className="inline-flex items-center p-0.5 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                    >
                        {[
                            { id: 'reach_views', label: 'Reach & Views' },
                            { id: 'interactions', label: 'Interaksi' },
                            { id: 'er', label: 'ER (%)' },
                        ].map((tab) => {
                            const active = metricMode === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setMetricMode(tab.id as typeof metricMode)}
                                    className={cn(
                                        'px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors focus-visible:transition-none active:opacity-85 disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]',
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
                        aria-label="Pilih jenis visualisasi"
                        className="inline-flex items-center p-0.5 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                    >
                        {[
                            { id: 'line', label: 'Garis / Area' },
                            { id: 'bar', label: 'Batang' },
                        ].map((mode) => {
                            const active = chartType === mode.id;
                            return (
                                <button
                                    key={mode.id}
                                    type="button"
                                    onClick={() => setChartType(mode.id as typeof chartType)}
                                    className={cn(
                                        'px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors focus-visible:transition-none active:opacity-85 disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]',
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

            {points.length === 0 ? (
                <div className="py-10 px-4 text-center rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-1.5">
                    <Activity className="w-6 h-6 mx-auto text-[var(--md-sys-color-on-surface-muted)]" aria-hidden="true" />
                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                        Belum ada tanggal publikasi dengan metrik terukur
                    </p>
                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                        Sinkronkan postingan Instagram atau lengkapi metrik manual untuk memunculkan grafik tren waktu.
                    </p>
                </div>
            ) : (
                <>
                    {/* Legend + Interactive Readout Strip */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--md-sys-color-surface-container-low)] text-xs">
                        <div className="flex flex-wrap items-center gap-4">
                            {metricMode === 'reach_views' && (
                                <>
                                    <span className="inline-flex items-center gap-1.5 text-[var(--md-sys-color-on-surface)] font-medium">
                                        <span
                                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                                            style={{ backgroundColor: 'var(--md-sys-color-primary)' }}
                                        />
                                        <span>Reach</span>
                                    </span>
                                    <span className="inline-flex items-center gap-1.5 text-[var(--md-sys-color-on-surface)] font-medium">
                                        <span
                                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                                            style={{ backgroundColor: 'var(--md-sys-color-secondary)' }}
                                        />
                                        <span>Views</span>
                                    </span>
                                </>
                            )}
                            {metricMode === 'interactions' && (
                                <span className="inline-flex items-center gap-1.5 text-[var(--md-sys-color-on-surface)] font-medium">
                                    <span
                                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                                        style={{ backgroundColor: 'var(--md-sys-color-primary)' }}
                                    />
                                    <span>Interaksi (Likes, Komentar, Share, Save)</span>
                                </span>
                            )}
                            {metricMode === 'er' && (
                                <span className="inline-flex items-center gap-1.5 text-[var(--md-sys-color-on-surface)] font-medium">
                                    <span
                                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                                        style={{ backgroundColor: 'var(--md-sys-color-tertiary)' }}
                                    />
                                    <span>Engagement Rate (%)</span>
                                </span>
                            )}
                        </div>

                        {activePoint && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                    {formatShortDate(activePoint.date)} ({activePoint.measuredPosts} slot)
                                </span>
                                <span>Reach {activePoint.reach.toLocaleString('id-ID')}</span>
                                <span>Views {activePoint.views.toLocaleString('id-ID')}</span>
                                <span>Interaksi {activePoint.interactions.toLocaleString('id-ID')}</span>
                                <span>
                                    ER {activePoint.er !== null ? `${activePoint.er.toFixed(1)}%` : '-'}
                                </span>
                            </div>
                        )}
                    </div>

                    <div className="w-full overflow-x-auto px-1">
                        <svg
                            role="img"
                            aria-label="Grafik performa publikasi per tanggal rilis"
                            viewBox={`0 0 ${chartW} ${chartH}`}
                            className="w-full min-w-[560px] h-auto overflow-visible"
                            onMouseLeave={() => setActiveIdx(null)}
                        >
                            <title>Tren Performa Publikasi Terukur</title>
                            <defs>
                                <linearGradient id={areaGradId} x1="0" x2="0" y1="0" y2="1">
                                    <stop
                                        offset="0%"
                                        stopColor={
                                            metricMode === 'er'
                                                ? 'var(--md-sys-color-tertiary)'
                                                : 'var(--md-sys-color-primary)'
                                        }
                                        stopOpacity={0.18}
                                    />
                                    <stop
                                        offset="100%"
                                        stopColor={
                                            metricMode === 'er'
                                                ? 'var(--md-sys-color-tertiary)'
                                                : 'var(--md-sys-color-primary)'
                                        }
                                        stopOpacity={0}
                                    />
                                </linearGradient>
                            </defs>

                            {/* 4 hairline horizontal gridlines starting at 0 */}
                            {[0, 0.33, 0.66, 1].map((ratio) => {
                                const y = padT + innerH - ratio * innerH;
                                const rawTick = maxVal * ratio;
                                const label =
                                    metricMode === 'er'
                                        ? `${rawTick.toFixed(1)}%`
                                        : formatCompactAxis(rawTick);

                                return (
                                    <g key={ratio}>
                                        <line
                                            x1={padL}
                                            x2={chartW - padR}
                                            y1={y}
                                            y2={y}
                                            stroke="var(--md-sys-color-outline-variant)"
                                            strokeOpacity={ratio === 0 ? 0.95 : 0.45}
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
                                            {label}
                                        </text>
                                    </g>
                                );
                            })}

                            {/* Line / Area mode */}
                            {chartType === 'line' && points.length >= 2 && (
                                <>
                                    {metricMode === 'reach_views' ? (
                                        <>
                                            <path
                                                d={`${points
                                                    .map(
                                                        (p, i) =>
                                                            `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.reach).toFixed(1)}`
                                                    )
                                                    .join(' ')} L ${xAt(points.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`}
                                                fill={`url(#${areaGradId})`}
                                            />
                                            <path
                                                d={points
                                                    .map(
                                                        (p, i) =>
                                                            `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.views).toFixed(1)}`
                                                    )
                                                    .join(' ')}
                                                fill="none"
                                                stroke="var(--md-sys-color-secondary)"
                                                strokeWidth={2}
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            />
                                            <path
                                                d={points
                                                    .map(
                                                        (p, i) =>
                                                            `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.reach).toFixed(1)}`
                                                    )
                                                    .join(' ')}
                                                fill="none"
                                                stroke="var(--md-sys-color-primary)"
                                                strokeWidth={2}
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            />
                                        </>
                                    ) : (
                                        <>
                                            <path
                                                d={`${points
                                                    .map((p, i) => {
                                                        const v =
                                                            metricMode === 'interactions'
                                                                ? p.interactions
                                                                : p.er ?? 0;
                                                        return `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`;
                                                    })
                                                    .join(' ')} L ${xAt(points.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`}
                                                fill={`url(#${areaGradId})`}
                                            />
                                            <path
                                                d={points
                                                    .map((p, i) => {
                                                        const v =
                                                            metricMode === 'interactions'
                                                                ? p.interactions
                                                                : p.er ?? 0;
                                                        return `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`;
                                                    })
                                                    .join(' ')}
                                                fill="none"
                                                stroke={
                                                    metricMode === 'er'
                                                        ? 'var(--md-sys-color-tertiary)'
                                                        : 'var(--md-sys-color-primary)'
                                                }
                                                strokeWidth={2}
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            />
                                        </>
                                    )}
                                </>
                            )}

                            {/* Single-point line dot fallback OR Bar mode */}
                            {(chartType === 'bar' || points.length === 1) &&
                                points.map((p, i) => {
                                    const slotW = innerW / Math.max(1, points.length);
                                    const cx = points.length === 1 ? padL + innerW / 2 : padL + i * slotW + slotW / 2;
                                    const baseLineY = padT + innerH;

                                    if (metricMode === 'reach_views') {
                                        const bw = Math.min(12, Math.max(4, slotW * 0.34));
                                        const hReach = Math.max(p.reach > 0 ? 2 : 0, baseLineY - yAt(p.reach));
                                        const hViews = Math.max(p.views > 0 ? 2 : 0, baseLineY - yAt(p.views));
                                        return (
                                            <g key={p.date}>
                                                <rect
                                                    x={cx - bw - 1.5}
                                                    y={baseLineY - hReach}
                                                    width={bw}
                                                    height={hReach}
                                                    rx={2}
                                                    fill="var(--md-sys-color-primary)"
                                                />
                                                <rect
                                                    x={cx + 1.5}
                                                    y={baseLineY - hViews}
                                                    width={bw}
                                                    height={hViews}
                                                    rx={2}
                                                    fill="var(--md-sys-color-secondary)"
                                                />
                                            </g>
                                        );
                                    }

                                    const val = metricMode === 'interactions' ? p.interactions : p.er ?? 0;
                                    const bw = Math.min(20, Math.max(6, slotW * 0.52));
                                    const bh = Math.max(val > 0 ? 2 : 0, baseLineY - yAt(val));
                                    return (
                                        <rect
                                            key={p.date}
                                            x={cx - bw / 2}
                                            y={baseLineY - bh}
                                            width={bw}
                                            height={bh}
                                            rx={2}
                                            fill={
                                                metricMode === 'er'
                                                    ? 'var(--md-sys-color-tertiary)'
                                                    : 'var(--md-sys-color-primary)'
                                            }
                                        />
                                    );
                                })}

                            {/* Crosshair + Annotated Hover Points + Hit Targets */}
                            {points.map((p, i) => {
                                const slotW = innerW / Math.max(1, points.length);
                                const cx =
                                    chartType === 'bar'
                                        ? padL + i * slotW + slotW / 2
                                        : xAt(i);
                                const hitX =
                                    chartType === 'bar'
                                        ? padL + i * slotW
                                        : Math.max(padL, cx - Math.max(12, innerW / Math.max(2, points.length * 2)));
                                const hitW =
                                    chartType === 'bar'
                                        ? slotW
                                        : Math.max(24, innerW / Math.max(1, points.length - 1));
                                const isSel = selectedIdx === i;
                                const showTick = i % xLabelStep === 0 || i === points.length - 1;

                                return (
                                    <g
                                        key={p.date}
                                        tabIndex={0}
                                        role="button"
                                        aria-label={`${formatShortDate(p.date)}: Reach ${p.reach.toLocaleString('id-ID')}, Views ${p.views.toLocaleString('id-ID')}`}
                                        onMouseEnter={() => setActiveIdx(i)}
                                        onFocus={() => setActiveIdx(i)}
                                        className="cursor-pointer outline-none"
                                    >
                                        {isSel && (
                                            <line
                                                x1={cx}
                                                x2={cx}
                                                y1={padT}
                                                y2={padT + innerH}
                                                stroke="var(--md-sys-color-outline)"
                                                strokeOpacity={0.55}
                                                strokeWidth={1}
                                            />
                                        )}
                                        {chartType === 'line' && isSel && metricMode === 'reach_views' && (
                                            <>
                                                <circle
                                                    cx={cx}
                                                    cy={yAt(p.views)}
                                                    r={4}
                                                    fill="var(--md-sys-color-secondary)"
                                                    stroke="var(--md-sys-color-surface)"
                                                    strokeWidth={1.5}
                                                />
                                                <circle
                                                    cx={cx}
                                                    cy={yAt(p.reach)}
                                                    r={4}
                                                    fill="var(--md-sys-color-primary)"
                                                    stroke="var(--md-sys-color-surface)"
                                                    strokeWidth={1.5}
                                                />
                                            </>
                                        )}
                                        {chartType === 'line' && isSel && metricMode !== 'reach_views' && (
                                            <circle
                                                cx={cx}
                                                cy={yAt(metricMode === 'interactions' ? p.interactions : p.er ?? 0)}
                                                r={4}
                                                fill={
                                                    metricMode === 'er'
                                                        ? 'var(--md-sys-color-tertiary)'
                                                        : 'var(--md-sys-color-primary)'
                                                }
                                                stroke="var(--md-sys-color-surface)"
                                                strokeWidth={1.5}
                                            />
                                        )}
                                        {showTick && (
                                            <text
                                                x={cx}
                                                y={chartH - 8}
                                                textAnchor="middle"
                                                fontSize="10"
                                                className="tabular-nums"
                                                fill={
                                                    isSel
                                                        ? 'var(--md-sys-color-on-surface)'
                                                        : 'var(--md-sys-color-on-surface-muted)'
                                                }
                                                fontWeight={isSel ? 600 : 400}
                                            >
                                                {formatShortDate(p.date)}
                                            </text>
                                        )}
                                        <rect
                                            x={hitX}
                                            y={padT}
                                            width={hitW}
                                            height={innerH + 20}
                                            fill="transparent"
                                        />
                                    </g>
                                );
                            })}
                        </svg>
                    </div>
                </>
            )}
        </section>
    );
};

/* ==========================================================================
   4. Channel Performance + Interactions & Format Breakdown (2-Column SVG Grid)
   ========================================================================== */
export interface ChannelAndBreakdownChartsProps {
    channels: ResolvedReportAnalytics['channels'];
    interactionsBreakdown: ReportInteractionsBreakdown;
    formats: ReportFormatSummary[];
}

export const ChannelAndBreakdownCharts: React.FC<ChannelAndBreakdownChartsProps> = ({
    channels,
    interactionsBreakdown,
    formats,
}) => {
    const [channelMetric, setChannelMetric] = useState<'reach' | 'views' | 'interactions'>('reach');

    const sortedChannels = useMemo(
        () => [...channels].sort((a, b) => b[channelMetric] - a[channelMetric]),
        [channels, channelMetric]
    );

    const channelTotal = useMemo(
        () => sortedChannels.reduce((acc, ch) => acc + ch[channelMetric], 0),
        [sortedChannels, channelMetric]
    );

    const maxChannelVal = Math.max(1, ...sortedChannels.map((ch) => ch[channelMetric]));

    const interactionSegments = useMemo(() => {
        const items = [
            { key: 'likes', label: 'Likes', value: interactionsBreakdown.likes, color: 'var(--md-sys-color-primary)' },
            { key: 'comments', label: 'Komentar', value: interactionsBreakdown.comments, color: 'var(--md-sys-color-secondary)' },
            { key: 'shares', label: 'Shares', value: interactionsBreakdown.shares, color: 'var(--md-sys-color-tertiary)' },
            { key: 'saves', label: 'Saves', value: interactionsBreakdown.saves, color: 'var(--sparc-brand-magenta-ink)' },
        ];
        const total = items.reduce((acc, item) => acc + item.value, 0);
        return { items, total };
    }, [interactionsBreakdown]);

    const sortedFormats = useMemo(
        () => [...formats].sort((a, b) => b.reach - a.reach),
        [formats]
    );
    const maxFormatReach = Math.max(1, ...sortedFormats.map((f) => f.reach));

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Left: Channel Performance Horizontal Bar Chart */}
            <section
                aria-label="Distribusi performa per kanal"
                className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4"
            >
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                        <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-2">
                            <BarChart3 className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                            <span>Distribusi Performa per Kanal</span>
                        </h3>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                            Kontribusi kanal distribusi berdasarkan slot terukur
                        </p>
                    </div>

                    <div
                        role="group"
                        aria-label="Metrik kanal"
                        className="inline-flex items-center p-0.5 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                    >
                        {[
                            { id: 'reach', label: 'Reach' },
                            { id: 'views', label: 'Views' },
                            { id: 'interactions', label: 'Interaksi' },
                        ].map((opt) => {
                            const active = channelMetric === opt.id;
                            return (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setChannelMetric(opt.id as typeof channelMetric)}
                                    className={cn(
                                        'px-2 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors focus-visible:transition-none active:opacity-85 disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]',
                                        active
                                            ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                            : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                    )}
                                >
                                    {opt.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {sortedChannels.length === 0 ? (
                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] py-6 text-center">
                        Belum ada data publikasi kanal pada rentang filter aktif.
                    </p>
                ) : (
                    <div className="space-y-3">
                        {sortedChannels.map((ch) => {
                            const val = ch[channelMetric];
                            const barPct = val > 0 ? Math.max(3, (val / maxChannelVal) * 100) : 0;
                            const sharePct = channelTotal > 0 ? Math.round((val / channelTotal) * 100) : 0;
                            const barWidth = (barPct / 100) * 400;

                            return (
                                <div key={ch.platform} className="space-y-1">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <PlatformChip platform={ch.platform} compact />
                                            <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                                {ch.posts} slot
                                            </span>
                                        </div>
                                        <span className="sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                            {val > 0
                                                ? `${val.toLocaleString('id-ID')} (${sharePct}%)`
                                                : 'Belum diukur'}
                                        </span>
                                    </div>
                                    <svg
                                        role="img"
                                        aria-label={`${ch.platform}: ${val.toLocaleString('id-ID')}`}
                                        viewBox="0 0 400 10"
                                        className="w-full h-2.5 overflow-hidden"
                                        preserveAspectRatio="none"
                                    >
                                        <rect
                                            x={0}
                                            y={0}
                                            width={400}
                                            height={10}
                                            rx={2}
                                            fill="var(--md-sys-color-surface-container-high)"
                                        />
                                        {barWidth > 0 && (
                                            <rect
                                                x={0}
                                                y={0}
                                                width={barWidth}
                                                height={10}
                                                rx={2}
                                                fill="var(--md-sys-color-primary)"
                                            />
                                        )}
                                    </svg>
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>

            {/* Right: Interactions Composition + Format Performance */}
            <section
                aria-label="Komposisi interaksi dan performa format konten"
                className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4"
            >
                {/* Part A: Interactions Composition */}
                <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                        <div className="space-y-0.5">
                            <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-2">
                                <Layers className="w-4 h-4 text-[var(--md-sys-color-secondary)]" aria-hidden="true" />
                                <span>Komposisi Interaksi</span>
                            </h3>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                Sebaran Likes, Komentar, Shares, dan Saves pada slot terukur
                            </p>
                        </div>
                        <span className="sparc-code-id text-xs font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums">
                            {interactionSegments.total.toLocaleString('id-ID')} total
                        </span>
                    </div>

                    {interactionSegments.total === 0 ? (
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] py-2">
                            Belum ada interaksi terukur pada filter saat ini.
                        </p>
                    ) : (
                        <>
                            <svg
                                role="img"
                                aria-label="Grafik batang bertumpuk komposisi interaksi publik"
                                viewBox="0 0 420 16"
                                className="w-full h-4 overflow-hidden"
                            >
                                <title>Komposisi Interaksi Publik</title>
                                {(() => {
                                    let cursor = 0;
                                    const activeSegs = interactionSegments.items.filter((i) => i.value > 0);
                                    const gap = 2;
                                    const usableW = Math.max(10, 420 - Math.max(0, activeSegs.length - 1) * gap);
                                    return activeSegs.map((seg, idx) => {
                                        const w = Math.max(3, (seg.value / interactionSegments.total) * usableW);
                                        const x = cursor;
                                        cursor += w + (idx < activeSegs.length - 1 ? gap : 0);
                                        return (
                                            <rect
                                                key={seg.key}
                                                x={x}
                                                y={0}
                                                width={w}
                                                height={16}
                                                rx={2}
                                                fill={seg.color}
                                            />
                                        );
                                    });
                                })()}
                            </svg>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                                {interactionSegments.items.map((seg) => {
                                    const pct =
                                        interactionSegments.total > 0
                                            ? Math.round((seg.value / interactionSegments.total) * 100)
                                            : 0;
                                    return (
                                        <div key={seg.key} className="space-y-0.5">
                                            <span className="inline-flex items-center gap-1.5 text-[var(--md-sys-color-on-surface-muted)]">
                                                <span
                                                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                                                    style={{ backgroundColor: seg.color }}
                                                />
                                                <span>{seg.label}</span>
                                            </span>
                                            <p className="sparc-code-id font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums">
                                                {seg.value.toLocaleString('id-ID')} ({pct}%)
                                            </p>
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    )}
                </div>

                {/* Part B: Format Performance Comparison */}
                <div className="pt-4 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-3">
                    <div className="space-y-0.5">
                        <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                            Performa per Format Konten
                        </h4>
                        <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                            Jangkauan kumulatif menurut kategori format produksi
                        </p>
                    </div>

                    {sortedFormats.length === 0 ? (
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] py-2">
                            Belum ada data format konten pada filter saat ini.
                        </p>
                    ) : (
                        <div className="space-y-2.5">
                            {sortedFormats.map((fmt) => {
                                const w =
                                    fmt.reach > 0
                                        ? Math.max(8, (fmt.reach / maxFormatReach) * 400)
                                        : 0;
                                return (
                                    <div key={fmt.format} className="space-y-1">
                                        <div className="flex items-center justify-between gap-2 text-xs">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                    {fmt.label}
                                                </span>
                                                <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                                    {fmt.posts} slot
                                                </span>
                                            </div>
                                            <span className="sparc-code-id tabular-nums text-[11px] font-semibold text-[var(--md-sys-color-on-surface)]">
                                                Reach {fmt.reach.toLocaleString('id-ID')} | Views{' '}
                                                {fmt.views.toLocaleString('id-ID')}
                                            </span>
                                        </div>
                                        <svg
                                            role="img"
                                            aria-label={`${fmt.label}: Reach ${fmt.reach.toLocaleString('id-ID')}`}
                                            viewBox="0 0 400 10"
                                            className="w-full h-2.5 overflow-hidden"
                                            preserveAspectRatio="none"
                                        >
                                            <rect
                                                x={0}
                                                y={0}
                                                width={400}
                                                height={10}
                                                rx={2}
                                                fill="var(--md-sys-color-surface-container-high)"
                                            />
                                            {w > 0 && (
                                                <rect
                                                    x={0}
                                                    y={0}
                                                    width={w}
                                                    height={10}
                                                    rx={2}
                                                    fill="var(--md-sys-color-secondary)"
                                                />
                                            )}
                                        </svg>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </section>
        </div>
    );
};
