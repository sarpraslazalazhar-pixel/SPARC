import React, { useMemo } from 'react';
import { Link } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, ChevronRight, Layers } from 'lucide-react';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
    type DashboardPeriod,
} from '@/Components/Dashboard/dashboardHelpers';
import { pillarLabel, usePillars } from '@/Components/UI/Semantics';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { SparcContentItem } from '@/types/sparc';

interface PillarMixCardProps {
    contentItems: SparcContentItem[];
    period: DashboardPeriod;
}

const PILLAR_BAR_COLORS = [
    'var(--sparc-brand-blue)',
    'var(--sparc-brand-amber)',
    'var(--sparc-brand-green)',
    'var(--sparc-brand-magenta)',
    'var(--sparc-brand-navy)',
] as const;

export const PillarMixCard: React.FC<PillarMixCardProps> = ({ contentItems, period }) => {
    const shouldReduceMotion = Boolean(useReducedMotion());
    const pillars = usePillars();

    const rows = useMemo(() => {
        const counts = new Map<string, number>();
        for (const item of contentItems) {
            const key = (item.pillar || '').trim();
            if (!key) {
                continue;
            }
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }

        const total = Array.from(counts.values()).reduce((s, c) => s + c, 0);
        if (total === 0) {
            return [];
        }

        return Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([key, count], idx) => ({
                key,
                label: pillarLabel(key, pillars),
                count,
                percent: Math.round((count / total) * 100),
                color: PILLAR_BAR_COLORS[idx % PILLAR_BAR_COLORS.length],
            }));
    }, [contentItems, pillars]);

    const periodLabel =
        period === 'today' ? 'hari ini' : period === 'week' ? 'minggu ini' : 'bulan ini';

    return (
        <motion.section
            aria-labelledby="pillar-mix-heading"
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
                            id="pillar-mix-heading"
                            className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] leading-snug"
                        >
                            Komposisi pilar konten
                        </h2>
                        <p className="mt-0.5 text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)]">
                            Proporsi topik pada periode {periodLabel}
                        </p>
                    </div>

                    <Link
                        href="/content"
                        aria-label="Lihat semua konten menurut pilar"
                        title="Buka Content Plan"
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
                        <Layers
                            className="w-6 h-6 text-[var(--md-sys-color-on-surface-muted)]"
                            aria-hidden="true"
                        />
                        <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                            Belum ada data pilar pada periode ini
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                            Tambahkan rencana konten agar sebaran pilar terlihat.
                        </p>
                    </div>
                ) : (
                    <div className="mt-5 space-y-3.5">
                        {rows.map((row, idx) => (
                            <Link
                                key={row.key}
                                href={`/content?pillar=${encodeURIComponent(row.key)}`}
                                className={cn(
                                    'flex items-center gap-3 py-1 px-1.5 -mx-1.5 rounded-lg hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors active:opacity-90 min-w-0',
                                    DASHBOARD_FOCUS_RING
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    style={{ backgroundColor: row.color }}
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                />
                                <span className="text-sm font-medium text-[var(--md-sys-color-on-surface)] flex-1 min-w-0 truncate">
                                    {row.label}
                                </span>
                                <div className="w-16 xl:w-24 shrink-0 h-2 rounded-full bg-[var(--md-sys-color-surface-container)] overflow-hidden">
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
                                            width: `${Math.max(8, row.percent)}%`,
                                            transformOrigin: 'left',
                                            backgroundColor: row.color,
                                        }}
                                        className="h-full rounded-full"
                                    />
                                </div>
                                <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums shrink-0 text-right min-w-[3.5rem]">
                                    {row.count.toLocaleString('id-ID')} ({row.percent}%)
                                </span>
                            </Link>
                        ))}
                    </div>
                )}
            </div>

            <div className="mt-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/55">
                <Link
                    href="/content"
                    className={cn(
                        'inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-on-surface)] hover:text-[var(--sparc-brand-blue)] transition-colors rounded-md px-1.5 py-1 active:opacity-85',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    <span>Lihat semua konten</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
            </div>
        </motion.section>
    );
};
