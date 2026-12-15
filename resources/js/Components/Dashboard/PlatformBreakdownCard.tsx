import React, { useMemo } from 'react';
import { Link } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, ChevronRight, Share2 } from 'lucide-react';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
    getPlatformTint,
    PLATFORM_LABELS,
    type DashboardPeriod,
} from '@/Components/Dashboard/dashboardHelpers';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';

interface PlatformBreakdownCardProps {
    channelMap: Record<string, { posts: number; reach: number }>;
    period: DashboardPeriod;
    monthlyTarget: number;
}

export const PlatformBreakdownCard: React.FC<PlatformBreakdownCardProps> = ({
    channelMap,
    period,
    monthlyTarget,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());

    const rows = useMemo(() => {
        const entries = Object.entries(channelMap)
            .filter(([, val]) => val.posts > 0)
            .sort((a, b) => b[1].posts - a[1].posts);

        const totalPosts = entries.reduce((sum, [, val]) => sum + val.posts, 0);

        return entries.map(([key, val]) => {
            const tint = getPlatformTint(key);
            const sharePct = totalPosts > 0 ? Math.round((val.posts / totalPosts) * 100) : 0;
            return {
                key,
                label: PLATFORM_LABELS[key] ?? key,
                posts: val.posts,
                sharePct,
                barColor: tint.accentVar,
                href:
                    key === 'instagram'
                        ? '/instagram/library'
                        : key === 'youtube'
                          ? '/youtube/library'
                          : '/report',
            };
        });
    }, [channelMap]);

    const totalPosts = useMemo(() => rows.reduce((s, r) => s + r.posts, 0), [rows]);
    const periodLabel =
        period === 'today' ? 'hari ini' : period === 'week' ? 'minggu ini' : 'bulan ini';

    return (
        <motion.section
            aria-labelledby="platform-breakdown-heading"
            whileHover={shouldReduceMotion ? undefined : { y: -1 }}
            transition={{ duration: 0.16, ease: MD3_EASING.standard }}
            className={cn(
                DASHBOARD_CARD_CLASS,
                'flex flex-col justify-between hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 min-w-0'
            )}
        >
            <div>
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <h2
                            id="platform-breakdown-heading"
                            className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] leading-snug"
                        >
                            Distribusi platform
                        </h2>
                        <p className="mt-0.5 text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                            {totalPosts > 0
                                ? `Porsi dari ${totalPosts.toLocaleString('id-ID')} konten ${periodLabel}`
                                : `Target keseluruhan ${monthlyTarget.toLocaleString('id-ID')} konten/bulan`}
                        </p>
                    </div>

                    <Link
                        href="/report"
                        aria-label="Buka laporan performa platform"
                        title="Buka Laporan Performa"
                        className={cn(
                            'w-9 h-9 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] flex items-center justify-center transition-colors shrink-0 active:scale-95',
                            DASHBOARD_FOCUS_RING
                        )}
                    >
                        <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    </Link>
                </div>

                {rows.length === 0 ? (
                    <div className="mt-5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] px-4 py-8 text-center flex flex-col items-center gap-2">
                        <Share2
                            className="w-6 h-6 text-[var(--md-sys-color-on-surface-muted)]"
                            aria-hidden="true"
                        />
                        <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                            Belum ada konten per platform
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                            Buat atau sinkronkan konten untuk melihat porsi kanal.
                        </p>
                    </div>
                ) : (
                    <div className="mt-5 space-y-3.5">
                        {rows.map((row, idx) => (
                            <Link
                                key={row.key}
                                href={row.href}
                                className={cn(
                                    'flex items-center gap-3 py-1 px-1.5 -mx-1.5 rounded-lg hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors active:opacity-90 min-w-0',
                                    DASHBOARD_FOCUS_RING
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    style={{ backgroundColor: row.barColor }}
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                />
                                <span className="text-sm font-medium text-[var(--md-sys-color-on-surface)] w-24 shrink-0 truncate">
                                    {row.label}
                                </span>
                                <div className="flex-1 min-w-0 h-2 rounded-full bg-[var(--md-sys-color-surface-container)] overflow-hidden">
                                    <motion.div
                                        initial={shouldReduceMotion ? false : { scaleX: 0 }}
                                        animate={{ scaleX: 1 }}
                                        transition={
                                            shouldReduceMotion
                                                ? { duration: 0 }
                                                : {
                                                      duration: 0.45,
                                                      delay: idx * 0.04,
                                                      ease: MD3_EASING.decelerate,
                                                  }
                                        }
                                        style={{
                                            width: `${Math.max(6, row.sharePct)}%`,
                                            transformOrigin: 'left',
                                            backgroundColor: row.barColor,
                                        }}
                                        className="h-full rounded-full"
                                    />
                                </div>
                                <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums shrink-0 text-right min-w-[3.5rem]">
                                    {row.posts.toLocaleString('id-ID')} ({row.sharePct}%)
                                </span>
                            </Link>
                        ))}
                    </div>
                )}
            </div>

            <div className="mt-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/55">
                <Link
                    href="/report"
                    className={cn(
                        'inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-on-surface)] hover:text-[var(--sparc-brand-blue)] transition-colors rounded-md px-1.5 py-1 active:opacity-85',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    <span>Buka laporan performa</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
            </div>
        </motion.section>
    );
};
