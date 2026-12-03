import React, { useMemo, useState } from 'react';
import { Link } from '@inertiajs/react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, Check, SlidersHorizontal, TrendingUp } from 'lucide-react';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
    PLATFORM_LABELS,
    type DashboardPeriod,
} from '@/Components/Dashboard/dashboardHelpers';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { DashboardTrendPoint } from '@/types/sparc';

interface ReachTrendCardProps {
    performanceTrend: DashboardTrendPoint[];
    period: DashboardPeriod;
}

function buildSmoothSvgPath(points: Array<{ x: number; y: number }>): string {
    if (points.length === 0) {
        return '';
    }
    if (points.length === 1) {
        return `M ${points[0].x} ${points[0].y}`;
    }

    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i += 1) {
        const p0 = points[i === 0 ? i : i - 1];
        const p1 = points[i];
        const p2 = points[i + 1];
        const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;

        d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
}

export const ReachTrendCard: React.FC<ReachTrendCardProps> = ({
    performanceTrend,
    period,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());
    const [trendPlatform, setTrendPlatform] = useState<string>('all');
    const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

    const chartSeries = useMemo(() => {
        const factor = period === 'today' ? 0.14 : period === 'week' ? 0.42 : 1;

        return performanceTrend.map((pt) => {
            if (trendPlatform !== 'all' && pt.byPlatform?.[trendPlatform]) {
                return {
                    label: pt.label,
                    fullLabel: pt.fullLabel,
                    reach: Math.round(pt.byPlatform[trendPlatform].reach * factor),
                    interactions: Math.round(pt.byPlatform[trendPlatform].interactions * factor),
                };
            }
            return {
                label: pt.label,
                fullLabel: pt.fullLabel,
                reach: Math.round(pt.reach * factor),
                interactions: Math.round(pt.interactions * factor),
            };
        });
    }, [performanceTrend, trendPlatform, period]);

    const svgW = 320;
    const svgH = 172;
    const padLeft = 10;
    const padRight = 10;
    const padTop = 26;
    const padBottom = 26;
    const plotW = svgW - padLeft - padRight;
    const plotH = svgH - padTop - padBottom;

    const maxReachVal = Math.max(1, ...chartSeries.map((c) => c.reach));
    const maxInterVal = Math.max(1, ...chartSeries.map((c) => c.interactions));

    const reachCoords = chartSeries.map((pt, i) => {
        const x = padLeft + (i / Math.max(1, chartSeries.length - 1)) * plotW;
        const norm = maxReachVal > 0 ? pt.reach / (maxReachVal * 1.15) : 0;
        const y = padTop + plotH * (0.62 - norm * 0.54);
        return { x, y };
    });

    const interCoords = chartSeries.map((pt, i) => {
        const x = padLeft + (i / Math.max(1, chartSeries.length - 1)) * plotW;
        const norm = maxInterVal > 0 ? pt.interactions / (maxInterVal * 1.15) : 0;
        const y = padTop + plotH * (0.96 - norm * 0.32);
        return { x, y };
    });

    const reachLinePath = buildSmoothSvgPath(reachCoords);
    const interLinePath = buildSmoothSvgPath(interCoords);
    const baselineY = padTop + plotH;

    const reachAreaPath =
        reachCoords.length > 1
            ? `${reachLinePath} L ${reachCoords[reachCoords.length - 1].x.toFixed(1)} ${baselineY} L ${reachCoords[0].x.toFixed(1)} ${baselineY} Z`
            : '';
    const interAreaPath =
        interCoords.length > 1
            ? `${interLinePath} L ${interCoords[interCoords.length - 1].x.toFixed(1)} ${baselineY} L ${interCoords[0].x.toFixed(1)} ${baselineY} Z`
            : '';

    const activeTrendIndex =
        hoveredTrendIdx !== null
            ? hoveredTrendIdx
            : Math.max(0, chartSeries.length - 1);
    const activePoint = chartSeries[activeTrendIndex] ?? chartSeries[0];
    const activeReachXY = reachCoords[activeTrendIndex] ?? { x: 160, y: 60 };
    const activeInterXY = interCoords[activeTrendIndex] ?? { x: 160, y: 120 };

    const hasAnyValues = chartSeries.some((pt) => pt.reach > 0 || pt.interactions > 0);
    const totalSeriesReach = useMemo(
        () => chartSeries.reduce((sum, pt) => sum + pt.reach, 0),
        [chartSeries]
    );
    const totalSeriesInteractions = useMemo(
        () => chartSeries.reduce((sum, pt) => sum + pt.interactions, 0),
        [chartSeries]
    );

    return (
        <motion.section
            aria-labelledby="reach-trend-heading"
            whileHover={shouldReduceMotion ? undefined : { y: -1 }}
            transition={{ duration: 0.16, ease: MD3_EASING.standard }}
            className={cn(
                DASHBOARD_CARD_CLASS,
                'flex flex-col justify-between hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 min-w-0'
            )}
        >
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                    <h2
                        id="reach-trend-heading"
                        className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] leading-snug truncate"
                    >
                        Reach vs Interaksi
                    </h2>
                    <p className="mt-0.5 text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)] truncate">
                        {PLATFORM_LABELS[trendPlatform] ?? 'Semua Kanal'}
                    </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                    <DropdownMenu.Root>
                        <DropdownMenu.Trigger asChild>
                            <button
                                type="button"
                                aria-label="Filter kanal grafik performa"
                                title="Filter Kanal Sosial"
                                className={cn(
                                    'w-9 h-9 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] flex items-center justify-center transition-colors cursor-pointer active:scale-95 disabled:opacity-50',
                                    DASHBOARD_FOCUS_RING
                                )}
                            >
                                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                            <DropdownMenu.Content
                                align="end"
                                sideOffset={6}
                                className="z-50 w-44 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] p-1.5 shadow-[var(--md-elevation-3)]"
                            >
                                {(['all', 'instagram', 'youtube', 'tiktok', 'website'] as const).map(
                                    (pf) => (
                                        <DropdownMenu.Item
                                            key={pf}
                                            onSelect={() => setTrendPlatform(pf)}
                                            className={cn(
                                                'flex items-center justify-between px-3 py-1.5 rounded-xl text-xs cursor-pointer outline-none',
                                                trendPlatform === pf
                                                    ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold'
                                                    : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)]'
                                            )}
                                        >
                                            <span>{PLATFORM_LABELS[pf]}</span>
                                            {trendPlatform === pf && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                                        </DropdownMenu.Item>
                                    )
                                )}
                            </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                    </DropdownMenu.Root>

                    <Link
                        href="/report"
                        aria-label="Buka laporan performa"
                        title="Buka Laporan Performa"
                        className={cn(
                            'w-9 h-9 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] flex items-center justify-center transition-colors active:scale-95',
                            DASHBOARD_FOCUS_RING
                        )}
                    >
                        <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    </Link>
                </div>
            </div>

            {chartSeries.length === 0 ? (
                <div className="mt-5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] px-4 py-10 text-center flex flex-col items-center gap-2">
                    <TrendingUp
                        className="w-6 h-6 text-[var(--md-sys-color-on-surface-muted)]"
                        aria-hidden="true"
                    />
                    <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                        Belum ada data tren performa
                    </p>
                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                        Sinkronkan metrik publikasi untuk menampilkan grafik bulanan.
                    </p>
                </div>
            ) : (
                <div className="relative mt-4 select-none">
                    {/* Solid surface readout tooltip */}
                    {activePoint && (
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                {activePoint.fullLabel ?? activePoint.label}
                            </span>
                            <div className="flex items-center gap-3 tabular-nums">
                                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                    <span
                                        aria-hidden="true"
                                        style={{ backgroundColor: 'var(--sparc-brand-blue)' }}
                                        className="w-2 h-2 rounded-full shrink-0"
                                    />
                                    <span>Reach:</span>
                                    <strong className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                        {activePoint.reach.toLocaleString('id-ID')}
                                    </strong>
                                </span>
                                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                    <span
                                        aria-hidden="true"
                                        style={{ backgroundColor: 'var(--sparc-brand-amber)' }}
                                        className="w-2 h-2 rounded-full shrink-0"
                                    />
                                    <span>Interaksi:</span>
                                    <strong className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                        {activePoint.interactions.toLocaleString('id-ID')}
                                    </strong>
                                </span>
                            </div>
                        </div>
                    )}

                    <svg
                        viewBox={`0 0 ${svgW} ${svgH}`}
                        className="w-full h-[182px] overflow-visible"
                        role="img"
                        aria-label="Grafik tren Reach dan Interaksi konten HUMAS"
                    >
                        <defs>
                            <linearGradient id="sparcReachGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="var(--sparc-brand-blue)" stopOpacity="0.2" />
                                <stop offset="100%" stopColor="var(--sparc-brand-blue)" stopOpacity="0.01" />
                            </linearGradient>
                            <linearGradient id="sparcInterGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="var(--sparc-brand-amber)" stopOpacity="0.22" />
                                <stop offset="100%" stopColor="var(--sparc-brand-amber)" stopOpacity="0.01" />
                            </linearGradient>
                        </defs>

                        {[0.25, 0.55, 0.85].map((ratio) => (
                            <line
                                key={ratio}
                                x1={padLeft}
                                x2={svgW - padRight}
                                y1={padTop + plotH * ratio}
                                y2={padTop + plotH * ratio}
                                stroke="var(--md-sys-color-outline-variant)"
                                strokeDasharray="3 3"
                                strokeWidth="0.9"
                                opacity="0.7"
                            />
                        ))}

                        {reachAreaPath && (
                            <path d={reachAreaPath} fill="url(#sparcReachGrad)" />
                        )}
                        {interAreaPath && (
                            <path d={interAreaPath} fill="url(#sparcInterGrad)" />
                        )}

                        <path
                            d={reachLinePath}
                            fill="none"
                            stroke="var(--sparc-brand-blue)"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                        />
                        <path
                            d={interLinePath}
                            fill="none"
                            stroke="var(--sparc-brand-amber)"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                        />

                        {hasAnyValues && (
                            <>
                                <line
                                    x1={activeReachXY.x}
                                    x2={activeReachXY.x}
                                    y1={activeReachXY.y}
                                    y2={baselineY}
                                    stroke="var(--md-sys-color-outline)"
                                    strokeDasharray="3 3"
                                    strokeWidth="1.1"
                                />
                                <circle
                                    cx={activeReachXY.x}
                                    cy={activeReachXY.y}
                                    r="4.5"
                                    fill="var(--md-sys-color-surface)"
                                    stroke="var(--sparc-brand-blue)"
                                    strokeWidth="2.4"
                                />
                                <circle
                                    cx={activeInterXY.x}
                                    cy={activeInterXY.y}
                                    r="4.5"
                                    fill="var(--md-sys-color-surface)"
                                    stroke="var(--sparc-brand-amber)"
                                    strokeWidth="2.4"
                                />
                            </>
                        )}

                        {chartSeries.map((pt, idx) => {
                            const x = reachCoords[idx]?.x ?? 0;
                            const isCurrent = idx === activeTrendIndex;
                            const hitW = plotW / Math.max(1, chartSeries.length);
                            return (
                                <g key={pt.label}>
                                    <text
                                        x={x}
                                        y={svgH - 6}
                                        textAnchor="middle"
                                        className={cn(
                                            'text-[11px] transition-colors',
                                            isCurrent
                                                ? 'fill-[var(--md-sys-color-on-surface)] font-semibold'
                                                : 'fill-[var(--md-sys-color-on-surface-muted)] font-medium'
                                        )}
                                    >
                                        {pt.label}
                                    </text>
                                    <rect
                                        x={x - hitW / 2}
                                        y={0}
                                        width={hitW}
                                        height={svgH}
                                        fill="transparent"
                                        className="cursor-pointer"
                                        onMouseEnter={() => setHoveredTrendIdx(idx)}
                                        onClick={() => setHoveredTrendIdx(idx)}
                                    />
                                </g>
                            );
                        })}
                    </svg>

                    <div className="mt-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/55 flex items-center justify-between gap-3 text-xs tabular-nums">
                        <span className="text-[var(--md-sys-color-on-surface-muted)]">
                            Akumulasi {chartSeries.length} bulan
                        </span>
                        <div className="flex items-center gap-3">
                            <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                Reach:{' '}
                                <strong className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                    {totalSeriesReach.toLocaleString('id-ID')}
                                </strong>
                            </span>
                            <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                Interaksi:{' '}
                                <strong className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                    {totalSeriesInteractions.toLocaleString('id-ID')}
                                </strong>
                            </span>
                        </div>
                    </div>
                </div>
            )}
        </motion.section>
    );
};
