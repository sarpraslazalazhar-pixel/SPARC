import React from 'react';
import { Link } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import { Calendar, CheckCircle2, Layers, Send } from 'lucide-react';
import { CountUpNumber } from '@/Components/Dashboard/CountUpNumber';
import { DASHBOARD_FOCUS_RING } from '@/Components/Dashboard/dashboardHelpers';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';

export interface KpiCounts {
    planned: number;
    inProduction: number;
    readyToPublish: number;
    published: number;
    reviewCount: number;
    monthlyPublishedCount: number | null;
}

interface KpiSummaryGridProps {
    counts: KpiCounts;
    isMonthPeriod: boolean;
}

interface KpiCardSpec {
    key: string;
    label: string;
    value: number;
    href: string;
    bgToken: string;
    inkToken: string;
    accentToken: string;
    contextChip?: string;
    icon: React.ComponentType<{ className?: string }>;
}

export const KpiSummaryGrid: React.FC<KpiSummaryGridProps> = ({ counts, isMonthPeriod }) => {
    const shouldReduceMotion = Boolean(useReducedMotion());

    const cards: KpiCardSpec[] = [
        {
            key: 'planned',
            label: 'Rencana konten',
            value: counts.planned,
            href: '/content?status=briefing',
            bgToken: 'var(--sparc-brand-blue-soft)',
            inkToken: 'var(--sparc-brand-blue-ink)',
            accentToken: 'var(--sparc-brand-blue)',
            icon: Calendar,
        },
        {
            key: 'in_production',
            label: 'Dalam produksi',
            value: counts.inProduction,
            href: '/content?status=production',
            bgToken: 'var(--sparc-brand-amber-soft)',
            inkToken: 'var(--sparc-brand-amber-ink)',
            accentToken: 'var(--sparc-brand-amber)',
            contextChip:
                counts.reviewCount > 0 ? `${counts.reviewCount.toLocaleString('id-ID')} perlu review` : undefined,
            icon: Layers,
        },
        {
            key: 'ready',
            label: 'Siap tayang',
            value: counts.readyToPublish,
            href: '/publishing',
            bgToken: 'var(--sparc-brand-magenta-soft)',
            inkToken: 'var(--sparc-brand-magenta-ink)',
            accentToken: 'var(--sparc-brand-magenta)',
            icon: Send,
        },
        {
            key: 'published',
            label: 'Sudah tayang',
            value: counts.published,
            href: '/content?status=published',
            bgToken: 'var(--sparc-brand-green-soft)',
            inkToken: 'var(--sparc-brand-green-ink)',
            accentToken: 'var(--sparc-brand-green)',
            contextChip:
                isMonthPeriod &&
                counts.monthlyPublishedCount !== null &&
                counts.monthlyPublishedCount > 0
                    ? `${counts.monthlyPublishedCount.toLocaleString('id-ID')} bulan ini`
                    : undefined,
            icon: CheckCircle2,
        },
    ];

    return (
        <section
            aria-label="Ringkasan status konten"
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5"
        >
            {cards.map((card, index) => {
                const Icon = card.icon;
                return (
                    <motion.div
                        key={card.key}
                        initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        whileHover={shouldReduceMotion ? undefined : { y: -1 }}
                        transition={
                            shouldReduceMotion
                                ? { duration: 0 }
                                : {
                                      duration: 0.22,
                                      delay: 0.04 * (index + 1),
                                      ease: MD3_EASING.decelerate,
                                  }
                        }
                    >
                        <Link
                            href={card.href}
                            style={{
                                backgroundColor: card.bgToken,
                                color: card.inkToken,
                            }}
                            className={cn(
                                'block rounded-2xl p-5 sm:p-6 shadow-[var(--sparc-bento-shadow)] hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 active:scale-[0.99] min-w-0',
                                DASHBOARD_FOCUS_RING
                            )}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <span
                                    aria-hidden="true"
                                    style={{ color: card.accentToken }}
                                    className="w-10 h-10 rounded-full bg-[var(--md-sys-color-surface)] shadow-[var(--md-elevation-1)] flex items-center justify-center shrink-0"
                                >
                                    <Icon className="w-[18px] h-[18px]" />
                                </span>

                                {card.contextChip && (
                                    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--md-sys-color-surface)] text-xs font-semibold tabular-nums shrink-0 shadow-[var(--md-elevation-1)]">
                                        {card.contextChip}
                                    </span>
                                )}
                            </div>

                            <div className="mt-5 min-w-0">
                                <p className="text-[1.875rem] leading-none font-bold tabular-nums tracking-[-0.02em]">
                                    <CountUpNumber value={card.value} />
                                </p>
                                <p className="mt-2 text-sm font-medium leading-snug [overflow-wrap:anywhere]">
                                    {card.label}
                                </p>
                            </div>
                        </Link>
                    </motion.div>
                );
            })}
        </section>
    );
};
