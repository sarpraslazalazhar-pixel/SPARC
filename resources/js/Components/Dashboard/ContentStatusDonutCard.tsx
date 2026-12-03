import React, { useMemo, useState } from 'react';
import { router } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
    type DashboardPeriod,
} from '@/Components/Dashboard/dashboardHelpers';
import type { KpiCounts } from '@/Components/Dashboard/KpiSummaryGrid';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';

interface ContentStatusDonutCardProps {
    counts: KpiCounts;
    period: DashboardPeriod;
}

interface SegmentSpec {
    key: string;
    label: string;
    count: number;
    percent: number;
    color: string;
    href: string;
    dashArray: string;
    dashOffset: number;
}

export const ContentStatusDonutCard: React.FC<ContentStatusDonutCardProps> = ({
    counts,
    period,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());
    const [hoveredKey, setHoveredKey] = useState<string | null>(null);

    const ringRadius = 56;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const rawTotal = counts.planned + counts.inProduction + counts.readyToPublish + counts.published;
    const safeTotal = Math.max(1, rawTotal);

    const segments = useMemo<SegmentSpec[]>(() => {
        const base = [
            {
                key: 'published',
                label: 'Sudah tayang',
                count: counts.published,
                color: 'var(--sparc-brand-green)',
                href: '/content?status=published',
            },
            {
                key: 'in_production',
                label: 'Dalam produksi',
                count: counts.inProduction,
                color: 'var(--sparc-brand-amber)',
                href: '/content?status=production',
            },
            {
                key: 'ready',
                label: 'Siap tayang',
                count: counts.readyToPublish,
                color: 'var(--sparc-brand-magenta)',
                href: '/publishing',
            },
            {
                key: 'planned',
                label: 'Rencana',
                count: counts.planned,
                color: 'var(--sparc-brand-blue)',
                href: '/content?status=briefing',
            },
        ];

        const nonZeroCount = base.filter((b) => b.count > 0).length;
        const gapPx = nonZeroCount > 1 ? 4 : 0;
        let cumulativeFraction = 0;

        return base.map((item) => {
            const fraction = rawTotal > 0 ? item.count / safeTotal : 0;
            const rawLen = fraction * ringCircumference;
            const dashLen = rawLen > gapPx ? rawLen - gapPx : rawLen;
            const dashOffset = -cumulativeFraction * ringCircumference;
            cumulativeFraction += fraction;

            return {
                ...item,
                percent: rawTotal > 0 ? Math.round((item.count / rawTotal) * 100) : 0,
                dashArray: `${Math.max(0, dashLen).toFixed(2)} ${ringCircumference.toFixed(2)}`,
                dashOffset: Number(dashOffset.toFixed(2)),
            };
        });
    }, [counts, rawTotal, safeTotal, ringCircumference]);

    const activeMeta = segments.find((s) => s.key === hoveredKey) ?? null;
    const periodPhrase =
        period === 'today' ? 'hari ini' : period === 'week' ? 'minggu ini' : 'bulan ini';

    return (
        <motion.section
            aria-labelledby="content-status-donut-heading"
            whileHover={shouldReduceMotion ? undefined : { y: -1 }}
            transition={{ duration: 0.16, ease: MD3_EASING.standard }}
            className={cn(
                DASHBOARD_CARD_CLASS,
                'hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 min-w-0'
            )}
        >
            <div>
                <h2
                    id="content-status-donut-heading"
                    className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] leading-snug"
                >
                    Status konten
                </h2>
                <p className="mt-0.5 text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                    Distribusi {rawTotal.toLocaleString('id-ID')} konten {periodPhrase}
                </p>
            </div>

            <div className="mt-5 flex flex-col sm:flex-row items-center gap-5 sm:gap-6">
                {/* SVG Donut */}
                <div className="relative w-[152px] h-[152px] shrink-0 flex items-center justify-center">
                    <svg
                        viewBox="0 0 152 152"
                        className="w-full h-full -rotate-90 overflow-visible"
                        role="img"
                        aria-label={`Status konten: ${counts.published} sudah tayang, ${counts.inProduction} dalam produksi, ${counts.readyToPublish} siap tayang, ${counts.planned} rencana`}
                    >
                        <circle
                            cx="76"
                            cy="76"
                            r={ringRadius}
                            fill="none"
                            stroke="var(--md-sys-color-surface-container)"
                            strokeWidth="20"
                        />

                        {segments.map((seg, idx) => {
                            if (seg.count <= 0) {
                                return null;
                            }
                            const isHovered = hoveredKey === seg.key;
                            return (
                                <motion.circle
                                    key={`${period}-${seg.key}`}
                                    cx="76"
                                    cy="76"
                                    r={ringRadius}
                                    fill="none"
                                    stroke={seg.color}
                                    strokeDasharray={seg.dashArray}
                                    strokeLinecap="butt"
                                    initial={
                                        shouldReduceMotion
                                            ? false
                                            : { strokeDashoffset: ringCircumference }
                                    }
                                    animate={{
                                        strokeDashoffset: seg.dashOffset,
                                        strokeWidth: isHovered ? 24 : 20,
                                    }}
                                    transition={
                                        shouldReduceMotion
                                            ? { duration: 0 }
                                            : {
                                                  strokeDashoffset: {
                                                      duration: 0.56,
                                                      delay: idx * 0.05,
                                                      ease: MD3_EASING.decelerate,
                                                  },
                                                  strokeWidth: { duration: 0.16 },
                                              }
                                    }
                                    onMouseEnter={() => setHoveredKey(seg.key)}
                                    onMouseLeave={() => setHoveredKey(null)}
                                    className="cursor-pointer"
                                />
                            );
                        })}
                    </svg>

                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                        <span className="text-2xl font-bold text-[var(--md-sys-color-on-surface)] tabular-nums leading-none">
                            {(activeMeta ? activeMeta.count : rawTotal).toLocaleString('id-ID')}
                        </span>
                        <span className="mt-1 text-xs font-medium text-[var(--md-sys-color-on-surface-muted)] leading-tight truncate max-w-full">
                            {activeMeta ? activeMeta.label : 'Total konten'}
                        </span>
                    </div>
                </div>

                {/* Legend */}
                <div className="w-full min-w-0 flex-1 space-y-1">
                    {segments.map((seg) => {
                        const isHovered = hoveredKey === seg.key;
                        return (
                            <button
                                key={seg.key}
                                type="button"
                                onMouseEnter={() => setHoveredKey(seg.key)}
                                onMouseLeave={() => setHoveredKey(null)}
                                onClick={() => router.visit(seg.href)}
                                className={cn(
                                    'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs sm:text-sm transition-colors cursor-pointer active:opacity-90 disabled:opacity-50 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sparc-brand-blue)] focus-visible:transition-none',
                                    DASHBOARD_FOCUS_RING,
                                    isHovered
                                        ? 'bg-[var(--md-sys-color-surface-container-low)]'
                                        : 'hover:bg-[var(--md-sys-color-surface-container-low)]'
                                )}
                            >
                                <span className="flex items-center gap-2.5 min-w-0">
                                    <span
                                        aria-hidden="true"
                                        style={{ backgroundColor: seg.color }}
                                        className="w-2.5 h-2.5 rounded-full shrink-0"
                                    />
                                    <span className="text-[var(--md-sys-color-on-surface-variant)] font-medium truncate">
                                        {seg.label}
                                    </span>
                                </span>
                                <span className="flex items-center gap-2.5 tabular-nums shrink-0">
                                    <strong className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                        {seg.count.toLocaleString('id-ID')}
                                    </strong>
                                    <span className="w-9 text-right text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        {seg.percent}%
                                    </span>
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>
        </motion.section>
    );
};
