import React, { useMemo } from 'react';
import { Link } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
    PLATFORM_LABELS,
} from '@/Components/Dashboard/dashboardHelpers';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { SparcTeamMember } from '@/types/sparc';

export type OverviewBarMode = 'pipeline' | 'channels' | 'workload';

interface PipelineMetrics {
    review: number;
    inProd: number;
    ready: number;
    pub: number;
    draft: number;
    overdueCount: number;
    totalCount: number;
}

interface PipelineProgressCardProps {
    overviewMode: OverviewBarMode;
    onChangeMode: (mode: OverviewBarMode) => void;
    pipelineMetrics: PipelineMetrics;
    channelMap: Record<string, { posts: number; reach: number }>;
    team: SparcTeamMember[];
    ongoingTeamTaskCount: number;
    monthlyTarget: number;
    canViewWorkload: boolean;
    igConnected?: boolean;
    igUsername?: string;
}

const PROGRESS_FILL_VARS = [
    'var(--sparc-brand-magenta)',
    'var(--sparc-brand-amber)',
    'var(--sparc-brand-blue)',
    'var(--sparc-brand-green)',
    'var(--sparc-brand-navy)',
] as const;

export const PipelineProgressCard: React.FC<PipelineProgressCardProps> = ({
    overviewMode,
    onChangeMode,
    pipelineMetrics,
    channelMap,
    team,
    ongoingTeamTaskCount,
    monthlyTarget,
    canViewWorkload,
    igConnected,
    igUsername,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());

    const channelSummary = useMemo(() => {
        const activeChannelsCount = Object.values(channelMap).filter((v) => v.posts > 0).length;
        const topEntry = Object.entries(channelMap).sort((a, b) => b[1].posts - a[1].posts)[0];
        return { activeChannelsCount, topEntry };
    }, [channelMap]);

    const overviewBars = useMemo(() => {
        if (overviewMode === 'channels') {
            const entries = Object.entries(channelMap).slice(0, 5);
            const maxPosts = Math.max(1, ...entries.map(([, v]) => v.posts));

            return entries.map(([platformKey, val], idx) => ({
                id: platformKey,
                label: PLATFORM_LABELS[platformKey] ?? platformKey,
                countText: `${val.posts.toLocaleString('id-ID')} konten`,
                metaText:
                    val.reach > 0
                        ? `${val.reach.toLocaleString('id-ID')} reach`
                        : 'Menunggu metrik tayang',
                pct: val.posts > 0 ? Math.max(8, Math.round((val.posts / maxPosts) * 100)) : 0,
                colorVar: PROGRESS_FILL_VARS[idx % PROGRESS_FILL_VARS.length],
                href: platformKey === 'instagram' ? '/instagram/library' : '/report',
            }));
        }

        if (overviewMode === 'workload') {
            const activeMembers = team.filter((m) => m.primaryRole !== 'viewer').slice(0, 5);
            return activeMembers.map((member, idx) => {
                const rawPct = Math.round((member.effortHours / Math.max(1, member.capacityHours)) * 100);
                const pct = member.effortHours > 0 ? Math.min(100, Math.max(6, rawPct)) : 0;
                return {
                    id: member.id,
                    label: member.name,
                    countText: `${member.activeTasks} tugas`,
                    metaText: `${member.effortHours}/${member.capacityHours} jam (${rawPct}%)`,
                    pct,
                    colorVar: PROGRESS_FILL_VARS[idx % PROGRESS_FILL_VARS.length],
                    href: '/team',
                };
            });
        }

        const {
            review: reviewCount,
            inProd: inProdCount,
            ready: readyCount,
            pub: pubCount,
            draft: draftCount,
            overdueCount,
            totalCount,
        } = pipelineMetrics;
        const denom = Math.max(4, totalCount);
        const pubTargetPct = Math.min(100, Math.round((pubCount / Math.max(1, monthlyTarget)) * 100));

        return [
            {
                id: 'overdue',
                label: 'Tenggat terlewat (overdue)',
                countText: `${overdueCount}`,
                metaText: overdueCount > 0 ? 'Perlu percepatan' : 'Tenggat aman',
                pct: overdueCount > 0 ? Math.max(8, Math.round((overdueCount / denom) * 100)) : 0,
                colorVar: PROGRESS_FILL_VARS[0],
                href: '/content?status=all',
            },
            {
                id: 'approval',
                label: 'Menunggu approval pimpinan',
                countText: `${reviewCount}`,
                metaText: `${readyCount} siap tayang`,
                pct: reviewCount > 0 ? Math.max(8, Math.round((reviewCount / denom) * 100)) : 0,
                colorVar: PROGRESS_FILL_VARS[1],
                href: '/content?view=kanban',
            },
            {
                id: 'in_progress',
                label: 'Dalam produksi kreatif',
                countText: `${inProdCount}`,
                metaText: `${ongoingTeamTaskCount} sub-tugas aktif`,
                pct: inProdCount > 0 ? Math.max(8, Math.round((inProdCount / denom) * 100)) : 0,
                colorVar: PROGRESS_FILL_VARS[2],
                href: '/content?view=kanban',
            },
            {
                id: 'published',
                label: 'Sudah tayang (realisasi bulanan)',
                countText: `${pubCount}/${monthlyTarget}`,
                metaText: `${pubTargetPct}% target bulanan`,
                pct: pubCount > 0 ? Math.max(6, pubTargetPct) : 0,
                colorVar: PROGRESS_FILL_VARS[3],
                href: '/publishing',
            },
            {
                id: 'draft',
                label: 'Inbox & penyusunan brief',
                countText: `${draftCount}`,
                metaText: 'Tahap perencanaan',
                pct: draftCount > 0 ? Math.max(8, Math.round((draftCount / denom) * 100)) : 0,
                colorVar: PROGRESS_FILL_VARS[4],
                href: '/content?status=briefing',
            },
        ];
    }, [overviewMode, channelMap, team, pipelineMetrics, ongoingTeamTaskCount, monthlyTarget]);

    const headingTitle =
        overviewMode === 'pipeline'
            ? 'Status alur & tenggat produksi'
            : overviewMode === 'channels'
              ? 'Capaian distribusi per kanal'
              : 'Beban kerja & kapasitas tim';

    const headingSubtitle =
        overviewMode === 'pipeline'
            ? `Realisasi konten terhadap target ${monthlyTarget} publikasi/bulan`
            : overviewMode === 'channels'
              ? 'Perbandingan volume konten dan jangkauan terukur per kanal'
              : 'Distribusi jam kerja aktif dibandingkan kapasitas mingguan personel';

    return (
        <motion.section
            aria-labelledby="pipeline-overview-heading"
            whileHover={shouldReduceMotion ? undefined : { y: -1 }}
            transition={{ duration: 0.16, ease: MD3_EASING.standard }}
            className={cn(
                DASHBOARD_CARD_CLASS,
                'flex flex-col gap-4 hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 min-w-0'
            )}
        >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <h2
                        id="pipeline-overview-heading"
                        className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] leading-snug"
                    >
                        {headingTitle}
                    </h2>
                    <p className="mt-0.5 text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)]">
                        {headingSubtitle}
                    </p>
                </div>

                <div
                    role="tablist"
                    aria-label="Mode ringkasan alur kerja"
                    className="inline-flex h-9 items-center gap-1 p-1 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shrink-0 self-start sm:self-auto"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={overviewMode === 'pipeline'}
                        onClick={() => onChangeMode('pipeline')}
                        className={cn(
                            'h-7 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer active:opacity-90 disabled:opacity-50',
                            DASHBOARD_FOCUS_RING,
                            overviewMode === 'pipeline'
                                ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                        )}
                    >
                        Alur kerja
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={overviewMode === 'channels'}
                        onClick={() => onChangeMode('channels')}
                        className={cn(
                            'h-7 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer active:opacity-90 disabled:opacity-50',
                            DASHBOARD_FOCUS_RING,
                            overviewMode === 'channels'
                                ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                        )}
                    >
                        Kanal
                    </button>
                    {canViewWorkload && (
                        <button
                            type="button"
                            role="tab"
                            aria-selected={overviewMode === 'workload'}
                            onClick={() => onChangeMode('workload')}
                            className={cn(
                                'h-7 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer active:opacity-90 disabled:opacity-50',
                                DASHBOARD_FOCUS_RING,
                                overviewMode === 'workload'
                                    ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-1)]'
                                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                            )}
                        >
                            Beban tim
                        </button>
                    )}
                </div>
            </div>

            {/* Summary badges */}
            <div className="flex items-center flex-wrap gap-2 pt-2 border-t border-[var(--md-sys-color-outline-variant)]/55">
                {overviewMode === 'pipeline' && (
                    <>
                        <span className="tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]">
                            {pipelineMetrics.overdueCount} terlambat
                        </span>
                        <span className="tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--sparc-brand-amber-soft)] text-[var(--sparc-brand-amber-ink)]">
                            {pipelineMetrics.review} siap review
                        </span>
                        <span className="tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--sparc-brand-blue-soft)] text-[var(--sparc-brand-blue-ink)]">
                            {pipelineMetrics.inProd} dalam produksi
                        </span>
                        <span className="tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--sparc-brand-green-soft)] text-[var(--sparc-brand-green-ink)]">
                            {pipelineMetrics.pub} tayang ({monthlyTarget} target)
                        </span>
                    </>
                )}
                {overviewMode === 'channels' && (
                    <>
                        <span className="tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--sparc-brand-blue-soft)] text-[var(--sparc-brand-blue-ink)]">
                            {channelSummary.activeChannelsCount} kanal aktif
                        </span>
                        {channelSummary.topEntry && channelSummary.topEntry[1].posts > 0 && (
                            <span className="tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)]">
                                {PLATFORM_LABELS[channelSummary.topEntry[0]] ?? channelSummary.topEntry[0]} teratas ({channelSummary.topEntry[1].posts.toLocaleString('id-ID')} konten)
                            </span>
                        )}
                        <span className="tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--sparc-brand-green-soft)] text-[var(--sparc-brand-green-ink)]">
                            {igConnected ? `IG @${igUsername} tersambung` : 'Distribusi multi-kanal'}
                        </span>
                    </>
                )}
                {overviewMode === 'workload' && (
                    <>
                        <span className="tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--sparc-brand-blue-soft)] text-[var(--sparc-brand-blue-ink)]">
                            {team.length} personel terdaftar
                        </span>
                        <span className="tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[var(--sparc-brand-green-soft)] text-[var(--sparc-brand-green-ink)]">
                            Kapasitas terukur
                        </span>
                    </>
                )}
            </div>

            {/* Bars */}
            <div className="space-y-3 flex-1 flex flex-col justify-around">
                {overviewBars.map((bar) => (
                    <Link
                        key={bar.id}
                        href={bar.href}
                        className={cn(
                            'block group p-2 -mx-2 rounded-xl hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors active:opacity-90 min-w-0',
                            DASHBOARD_FOCUS_RING
                        )}
                    >
                        <div className="flex items-center justify-between gap-2 text-xs sm:text-sm mb-1.5 min-w-0">
                            <span className="font-semibold text-[var(--md-sys-color-on-surface)] group-hover:text-[var(--sparc-brand-blue)] transition-colors truncate min-w-0">
                                {bar.label}
                            </span>
                            <span className="tabular-nums text-xs text-[var(--md-sys-color-on-surface-muted)] shrink-0 flex items-center gap-2">
                                <strong className="text-[var(--md-sys-color-on-surface)] font-bold">
                                    {bar.countText}
                                </strong>
                                <span className="opacity-40" aria-hidden="true">|</span>
                                <span>{bar.metaText}</span>
                            </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-[var(--md-sys-color-surface-container)] overflow-hidden">
                            <motion.div
                                key={`${overviewMode}-${bar.id}`}
                                initial={shouldReduceMotion ? false : { scaleX: 0 }}
                                animate={{ scaleX: 1 }}
                                transition={
                                    shouldReduceMotion
                                        ? { duration: 0 }
                                        : { duration: 0.48, ease: MD3_EASING.decelerate }
                                }
                                style={{
                                    width: `${bar.pct}%`,
                                    transformOrigin: 'left',
                                    backgroundColor: bar.colorVar,
                                }}
                                className="h-full rounded-full"
                            />
                        </div>
                    </Link>
                ))}
            </div>
        </motion.section>
    );
};
