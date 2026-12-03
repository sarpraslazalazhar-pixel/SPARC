import React from 'react';
import { Link } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import { MessageCircle, RefreshCw } from 'lucide-react';
import { InstagramIcon } from '@/Components/Icons';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
} from '@/Components/Dashboard/dashboardHelpers';
import { Button } from '@/Components/UI/Button';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';

interface InstagramDashStatus {
    connected?: boolean;
    username?: string;
    followersCount?: number | null;
    accountInsights?: {
        reach_28d?: number | null;
        reach_non_followers?: number | null;
        profile_views_28d?: number | null;
    };
    bestPostingHours?: string[];
}

interface InstagramStatusStripProps {
    igDash?: InstagramDashStatus;
    unrepliedIgCount: number;
    canManageSettings: boolean;
    canSync: boolean;
    isSyncing: boolean;
    syncProgress: number;
    onSync: () => void;
}

export const InstagramStatusStrip: React.FC<InstagramStatusStripProps> = ({
    igDash,
    unrepliedIgCount,
    canManageSettings,
    canSync,
    isSyncing,
    syncProgress,
    onSync,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());

    if (!igDash?.connected) {
        return (
            <motion.section
                aria-label="Status koneksi Instagram"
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
                        style={{
                            backgroundColor: 'var(--sparc-brand-amber-soft)',
                            color: 'var(--sparc-brand-amber-ink)',
                        }}
                        className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                    >
                        <InstagramIcon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                        <h2 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                            Instagram Graph API belum terhubung
                        </h2>
                        <p className="text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)] mt-0.5 [overflow-wrap:anywhere]">
                            Hubungkan akun Instagram Bisnis agar postingan, analitik, komentar, dan visual grid tersinkron otomatis ke Dashboard &amp; Laporan.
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
                        Hubungkan Instagram
                    </Link>
                )}
            </motion.section>
        );
    }

    return (
        <motion.section
            aria-label="Status Instagram Bisnis"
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
                    style={{
                        backgroundColor: 'var(--sparc-brand-magenta-soft)',
                        color: 'var(--sparc-brand-magenta-ink)',
                    }}
                    className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                >
                    <InstagramIcon className="w-5 h-5" />
                </span>
                <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm">
                        <strong className="font-bold text-[var(--md-sys-color-on-surface)]">
                            @{igDash.username || 'instansi'}
                        </strong>
                        {igDash.followersCount !== null && igDash.followersCount !== undefined && (
                            <span className="inline-flex items-baseline gap-1.5 border-l border-[var(--md-sys-color-outline-variant)]/70 pl-3 text-xs">
                                <span className="text-[var(--md-sys-color-on-surface-muted)]">Pengikut</span>
                                <strong className="tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                    {igDash.followersCount.toLocaleString('id-ID')}
                                </strong>
                            </span>
                        )}
                        {igDash.accountInsights?.reach_28d !== undefined &&
                            igDash.accountInsights.reach_28d !== null && (
                                <span className="inline-flex items-baseline gap-1.5 border-l border-[var(--md-sys-color-outline-variant)]/70 pl-3 text-xs">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)]">Reach 28h</span>
                                    <strong className="tabular-nums font-semibold text-[var(--sparc-brand-green-ink)]">
                                        {igDash.accountInsights.reach_28d.toLocaleString('id-ID')}
                                    </strong>
                                </span>
                            )}
                        {igDash.accountInsights?.reach_non_followers !== undefined &&
                            igDash.accountInsights.reach_non_followers !== null && (
                                <span className="inline-flex items-baseline gap-1.5 border-l border-[var(--md-sys-color-outline-variant)]/70 pl-3 text-xs">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)]">Penonton baru</span>
                                    <strong className="tabular-nums font-semibold text-[var(--sparc-brand-blue-ink)]">
                                        {igDash.accountInsights.reach_non_followers.toLocaleString('id-ID')} akun
                                    </strong>
                                </span>
                            )}
                        {igDash.accountInsights?.profile_views_28d !== undefined &&
                            igDash.accountInsights.profile_views_28d !== null && (
                                <span className="inline-flex items-baseline gap-1.5 border-l border-[var(--md-sys-color-outline-variant)]/70 pl-3 text-xs">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)]">Kunjungan profil</span>
                                    <strong className="tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                        {igDash.accountInsights.profile_views_28d.toLocaleString('id-ID')}
                                    </strong>
                                </span>
                            )}
                    </div>

                    {(igDash.bestPostingHours?.length ?? 0) > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                Jam tayang terbaik:
                            </span>
                            {igDash.bestPostingHours?.map((bh) => (
                                <span
                                    key={bh}
                                    className="tabular-nums px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] font-medium"
                                >
                                    {bh}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                    href="/instagram/library"
                    className={cn(
                        'inline-flex items-center h-9 px-3 rounded-xl text-xs font-semibold border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sparc-brand-blue)] focus-visible:transition-none',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    Konten IG
                </Link>
                <Link
                    href="/report"
                    className={cn(
                        'inline-flex items-center h-9 px-3 rounded-xl text-xs font-semibold border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] transition-colors active:scale-[0.98]',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    Report
                </Link>
                <Link
                    href="/instagram/comments"
                    className={cn(
                        'inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-semibold border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] transition-colors active:scale-[0.98]',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    <MessageCircle className="w-3.5 h-3.5 text-[var(--sparc-brand-blue)]" aria-hidden="true" />
                    <span>Komentar IG</span>
                    {unrepliedIgCount > 0 && (
                        <span
                            style={{
                                backgroundColor: 'var(--sparc-brand-amber-soft)',
                                color: 'var(--sparc-brand-amber-ink)',
                            }}
                            className="tabular-nums px-1.5 py-0.5 rounded-md text-[11px] font-semibold leading-none"
                        >
                            {unrepliedIgCount}
                        </span>
                    )}
                </Link>
                <Link
                    href="/grid"
                    className={cn(
                        'inline-flex items-center h-9 px-3 rounded-xl text-xs font-semibold border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] transition-colors active:scale-[0.98]',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    Visual Grid 3x3
                </Link>
                {canSync && (
                    <Button
                        type="button"
                        variant="outline"
                        size="md"
                        isLoading={isSyncing}
                        icon={
                            <RefreshCw
                                className={cn('w-3.5 h-3.5', isSyncing && 'motion-safe:animate-spin')}
                                aria-hidden="true"
                            />
                        }
                        onClick={onSync}
                    >
                        {isSyncing && syncProgress > 0 ? `Sync (${syncProgress})...` : 'Sync IG'}
                    </Button>
                )}
            </div>
        </motion.section>
    );
};
