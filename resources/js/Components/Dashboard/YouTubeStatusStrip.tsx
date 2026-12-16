import React from 'react';
import { Link } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { YoutubeIcon } from '@/Components/Icons';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
} from '@/Components/Dashboard/dashboardHelpers';
import { Button } from '@/Components/UI/Button';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';

interface YouTubeDashStatus {
    connected?: boolean;
    channelId?: string;
    channelTitle?: string;
    customUrl?: string;
    subscriberCount?: number | null;
    videoCount?: number | null;
    channelInsights?: {
        views_28d?: number | null;
        watch_time_hours_28d?: number | null;
        net_subscribers_28d?: number | null;
        short_label?: string;
    };
}

interface YouTubeStatusStripProps {
    ytDash?: YouTubeDashStatus;
    canManageSettings: boolean;
    canSync: boolean;
    isSyncing: boolean;
    syncProgress: number;
    onSync: () => void;
}

export const YouTubeStatusStrip: React.FC<YouTubeStatusStripProps> = ({
    ytDash,
    canManageSettings,
    canSync,
    isSyncing,
    syncProgress,
    onSync,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());

    if (!ytDash?.connected) {
        return (
            <motion.section
                aria-label="Status koneksi YouTube"
                whileHover={shouldReduceMotion ? undefined : { y: -1 }}
                transition={{ duration: 0.16, ease: MD3_EASING.standard }}
                className={cn(
                    DASHBOARD_CARD_CLASS,
                    'flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 min-w-0'
                )}
            >
                <div className="flex items-center gap-3.5 min-w-0">
                    <span
                        aria-hidden="true"
                        className="w-10 h-10 rounded-full bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] flex items-center justify-center shrink-0"
                    >
                        <YoutubeIcon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                        <h2 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                            YouTube Data &amp; Analytics API belum terhubung
                        </h2>
                        <p className="text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)] mt-0.5 [overflow-wrap:anywhere]">
                            Hubungkan channel YouTube melalui Google OAuth agar video, Shorts, watch time, dan upload otomatis terintegrasi ke SPARC.
                        </p>
                    </div>
                </div>
                {canManageSettings && (
                    <Link
                        href="/settings"
                        className={cn(
                            'inline-flex items-center justify-center h-9 px-4 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] hover:bg-[var(--md-sys-color-primary-hover)] transition-colors whitespace-nowrap self-start sm:self-center active:scale-[0.98] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sparc-brand-blue)] focus-visible:transition-none',
                            DASHBOARD_FOCUS_RING
                        )}
                    >
                        Hubungkan YouTube
                    </Link>
                )}
            </motion.section>
        );
    }

    return (
        <motion.section
            aria-label="Status Channel YouTube"
            whileHover={shouldReduceMotion ? undefined : { y: -1 }}
            transition={{ duration: 0.16, ease: MD3_EASING.standard }}
            className={cn(
                DASHBOARD_CARD_CLASS,
                'flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 min-w-0'
            )}
        >
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <span
                    aria-hidden="true"
                    className="w-10 h-10 rounded-full bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] flex items-center justify-center shrink-0"
                >
                    <YoutubeIcon className="w-5 h-5" />
                </span>
                <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm">
                        <strong className="font-bold text-[var(--md-sys-color-on-surface)]">
                            {ytDash.channelTitle || ytDash.customUrl || 'Channel YouTube'}
                        </strong>
                        {ytDash.subscriberCount !== null && ytDash.subscriberCount !== undefined && (
                            <span className="inline-flex items-baseline gap-1.5 border-l border-[var(--md-sys-color-outline-variant)]/70 pl-3 text-xs">
                                <span className="text-[var(--md-sys-color-on-surface-muted)]">Subscriber</span>
                                <strong className="tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                    {ytDash.subscriberCount.toLocaleString('id-ID')}
                                </strong>
                            </span>
                        )}
                        {ytDash.channelInsights?.views_28d !== undefined &&
                            ytDash.channelInsights.views_28d !== null && (
                                <span className="inline-flex items-baseline gap-1.5 border-l border-[var(--md-sys-color-outline-variant)]/70 pl-3 text-xs">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                        Views ({ytDash.channelInsights.short_label || '28h'})
                                    </span>
                                    <strong className="tabular-nums font-semibold text-[var(--sparc-brand-blue-ink)]">
                                        {ytDash.channelInsights.views_28d.toLocaleString('id-ID')}
                                    </strong>
                                </span>
                            )}
                        {ytDash.channelInsights?.watch_time_hours_28d !== undefined &&
                            ytDash.channelInsights.watch_time_hours_28d !== null && (
                                <span className="inline-flex items-baseline gap-1.5 border-l border-[var(--md-sys-color-outline-variant)]/70 pl-3 text-xs">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                        Watch Time ({ytDash.channelInsights.short_label || '28h'})
                                    </span>
                                    <strong className="tabular-nums font-semibold text-[var(--sparc-brand-green-ink)]">
                                        {ytDash.channelInsights.watch_time_hours_28d.toLocaleString('id-ID')} jam
                                    </strong>
                                </span>
                            )}
                        {ytDash.channelInsights?.net_subscribers_28d !== undefined &&
                            ytDash.channelInsights.net_subscribers_28d !== null && (
                                <span className="inline-flex items-baseline gap-1.5 border-l border-[var(--md-sys-color-outline-variant)]/70 pl-3 text-xs">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                        Net Sub ({ytDash.channelInsights.short_label || '28h'})
                                    </span>
                                    <strong className="tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                        {ytDash.channelInsights.net_subscribers_28d >= 0 ? '+' : ''}
                                        {ytDash.channelInsights.net_subscribers_28d.toLocaleString('id-ID')}
                                    </strong>
                                </span>
                            )}
                    </div>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                    href="/youtube/library"
                    className={cn(
                        'inline-flex items-center h-9 px-3 rounded-xl text-xs font-semibold border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] transition-colors active:scale-[0.98]',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    Konten YT
                </Link>
                <Link
                    href="/report?platform=youtube"
                    className={cn(
                        'inline-flex items-center h-9 px-3 rounded-xl text-xs font-semibold border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] transition-colors active:scale-[0.98]',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    Report YT
                </Link>
                {canSync && (
                    <Button
                        type="button"
                        variant="outline"
                        size="md"
                        isLoading={isSyncing}
                        className="disabled:opacity-55"
                        icon={
                            <RefreshCw
                                className={cn('w-3.5 h-3.5', isSyncing && 'motion-safe:animate-spin')}
                                aria-hidden="true"
                            />
                        }
                        onClick={onSync}
                    >
                        {isSyncing && syncProgress > 0 ? `Sync (${syncProgress})...` : 'Sync YT'}
                    </Button>
                )}
            </div>
        </motion.section>
    );
};
