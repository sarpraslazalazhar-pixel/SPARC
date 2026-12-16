import React, { useMemo, useState } from 'react';
import { Link } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import {
    Calendar as CalendarIcon,
    CheckCircle2,
    ChevronRight,
    Clock,
    Plus,
} from 'lucide-react';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
    formatPlatformFormatLabel,
    formatWeekRangeLabel,
    getDayChipParts,
    getPlatformTint,
    getWeekBoundsIso,
    PlatformGlyph,
} from '@/Components/Dashboard/dashboardHelpers';
import { normalizeWorkflowStatus } from '@/Components/UI/Semantics';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { InstitutionalActivity, SparcContentItem, SparcPublication } from '@/types/sparc';

export interface WeeklyScheduleRow {
    id: string;
    dateIso: string;
    title: string;
    platform: string;
    formatLabel: string;
    thumbnailUrl: string | null;
    statusKind: 'published' | 'in_production' | 'ready' | 'planned';
    statusLabel: string;
    contentItem?: SparcContentItem;
    href?: string;
}

interface WeeklyScheduleCardProps {
    today: string;
    contentItems: SparcContentItem[];
    publications: SparcPublication[];
    activities: InstitutionalActivity[];
    canCreateContent?: boolean;
    onSelectItem: (item: SparcContentItem) => void;
    onCreateContent: () => void;
}

function mapStatusToBadge(rawStatus: string): {
    kind: WeeklyScheduleRow['statusKind'];
    label: string;
} {
    const canonical = normalizeWorkflowStatus(rawStatus);
    if (canonical === 'published') {
        return { kind: 'published', label: 'Tayang' };
    }
    if (canonical === 'in_progress' || canonical === 'review_approval') {
        return {
            kind: 'in_production',
            label: canonical === 'review_approval' ? 'Review' : 'Dalam produksi',
        };
    }
    if (canonical === 'ready_to_publish') {
        return { kind: 'ready', label: 'Siap tayang' };
    }
    return { kind: 'planned', label: 'Rencana' };
}

function getStatusPillStyle(kind: WeeklyScheduleRow['statusKind']): React.CSSProperties {
    switch (kind) {
        case 'published':
            return {
                backgroundColor: 'var(--sparc-brand-green-soft)',
                color: 'var(--sparc-brand-green-ink)',
            };
        case 'in_production':
            return {
                backgroundColor: 'var(--sparc-brand-blue-soft)',
                color: 'var(--sparc-brand-blue-ink)',
            };
        case 'ready':
            return {
                backgroundColor: 'var(--sparc-brand-amber-soft)',
                color: 'var(--sparc-brand-amber-ink)',
            };
        default:
            return {
                backgroundColor: 'var(--md-sys-color-surface-container)',
                color: 'var(--md-sys-color-on-surface-variant)',
            };
    }
}

export const WeeklyScheduleCard: React.FC<WeeklyScheduleCardProps> = ({
    today,
    contentItems,
    publications,
    activities,
    canCreateContent = false,
    onSelectItem,
    onCreateContent,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());
    const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
    const weekBounds = useMemo(() => getWeekBoundsIso(today), [today]);

    const rows = useMemo<WeeklyScheduleRow[]>(() => {
        const list: WeeklyScheduleRow[] = [];
        const seenContentIds = new Set<string>();

        for (const item of contentItems) {
            const rawDate = (item.publishDate || item.productionDeadline || '').slice(0, 10);
            if (!rawDate || rawDate < weekBounds.start || rawDate > weekBounds.end) {
                continue;
            }
            seenContentIds.add(item.id);
            const st = mapStatusToBadge(item.status);
            list.push({
                id: `ci-${item.id}`,
                dateIso: rawDate,
                title: item.title,
                platform: item.platform,
                formatLabel: formatPlatformFormatLabel(item.platform, item.format),
                thumbnailUrl:
                    item.igThumbnailUrl ||
                    item.externalThumbnailUrl ||
                    item.resultDesignUrl ||
                    item.igMediaUrl ||
                    null,
                statusKind: st.kind,
                statusLabel: st.label,
                contentItem: item,
            });
        }

        for (const pub of publications) {
            if (pub.contentItemId && seenContentIds.has(pub.contentItemId)) {
                continue;
            }
            const rawDate = (pub.scheduledAt || pub.publishedActualAt || '').slice(0, 10);
            if (!rawDate || rawDate < weekBounds.start || rawDate > weekBounds.end) {
                continue;
            }
            const isPub = Boolean(pub.publishedActualAt);
            list.push({
                id: `pub-${pub.id}`,
                dateIso: rawDate,
                title: pub.title,
                platform: pub.platform,
                formatLabel: formatPlatformFormatLabel(pub.platform, pub.format),
                thumbnailUrl: pub.mediaPreviewUrl || null,
                statusKind: isPub ? 'published' : 'ready',
                statusLabel: isPub ? 'Tayang' : 'Siap tayang',
                href: '/publishing',
            });
        }

        for (const act of activities) {
            const rawDate = (act.activityDate || '').slice(0, 10);
            if (!rawDate || rawDate < weekBounds.start || rawDate > weekBounds.end) {
                continue;
            }
            list.push({
                id: `act-${act.id}`,
                dateIso: rawDate,
                title: act.title,
                platform: 'website',
                formatLabel: act.type === 'hari_besar' ? 'Momentum Nasional' : 'Agenda Lembaga',
                thumbnailUrl: null,
                statusKind: 'planned',
                statusLabel: 'Agenda',
                href: '/calendar',
            });
        }

        return list.sort((a, b) => a.dateIso.localeCompare(b.dateIso)).slice(0, 6);
    }, [contentItems, publications, activities, weekBounds]);

    const weekSubtitle = useMemo(
        () => `Rencana publikasi ${formatWeekRangeLabel(weekBounds.start, weekBounds.end)}`,
        [weekBounds]
    );

    const renderRowInner = (row: WeeklyScheduleRow) => {
        const isToday = row.dateIso === today;
        const { dayLabel, dayNumber } = getDayChipParts(row.dateIso);
        const tint = getPlatformTint(row.platform);
        const showThumb = Boolean(row.thumbnailUrl) && !failedThumbs[row.id];

        return (
            <div className="flex items-center justify-between gap-3 sm:gap-4 w-full min-w-0">
                <div className="flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                    {/* Day chip */}
                    <div
                        className={cn(
                            'w-11 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 tabular-nums select-none',
                            isToday
                                ? 'bg-[var(--sparc-brand-navy)] text-[var(--md-sys-color-on-primary)]'
                                : 'bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)]'
                        )}
                    >
                        <span
                            className={cn(
                                'text-[11px] font-medium leading-none',
                                isToday ? 'opacity-85' : 'text-[var(--md-sys-color-on-surface-muted)]'
                            )}
                        >
                            {dayLabel}
                        </span>
                        <span className="text-sm font-bold leading-tight mt-0.5">{dayNumber}</span>
                    </div>

                    {/* Thumbnail or platform placeholder */}
                    {showThumb ? (
                        <div className="w-16 h-11 rounded-lg overflow-hidden bg-[var(--md-sys-color-surface-container)] shrink-0">
                            <img
                                src={row.thumbnailUrl ?? ''}
                                alt={row.title}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                    setFailedThumbs((prev) => ({
                                        ...prev,
                                        [row.id]: true,
                                    }))
                                }
                                className="w-full h-full object-cover"
                            />
                        </div>
                    ) : (
                        <div
                            aria-hidden="true"
                            style={{ backgroundColor: tint.bgVar, color: tint.inkVar }}
                            className="w-16 h-11 rounded-lg flex items-center justify-center shrink-0"
                        >
                            <PlatformGlyph platform={row.platform} className="w-4 h-4" />
                        </div>
                    )}

                    {/* Title + platform/format chip */}
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] leading-snug line-clamp-1 [overflow-wrap:anywhere] min-w-0">
                            {row.title}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5 min-w-0">
                            <span
                                style={{ color: tint.accentVar }}
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface-container-low)] text-xs font-medium shrink-0"
                            >
                                <PlatformGlyph platform={row.platform} className="w-3 h-3" />
                                <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                    {row.formatLabel}
                                </span>
                            </span>
                        </div>
                    </div>
                </div>

                {/* Status pill */}
                <span
                    style={getStatusPillStyle(row.statusKind)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0"
                >
                    {row.statusKind === 'published' && (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {row.statusKind === 'in_production' && (
                        <motion.span
                            aria-hidden="true"
                            animate={shouldReduceMotion ? undefined : { rotate: 360 }}
                            transition={
                                shouldReduceMotion
                                    ? undefined
                                    : { duration: 2.6, repeat: Infinity, ease: 'linear' }
                            }
                            className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent shrink-0 inline-block"
                        />
                    )}
                    {row.statusKind === 'ready' && (
                        <CalendarIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {row.statusKind === 'planned' && (
                        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{row.statusLabel}</span>
                </span>
            </div>
        );
    };

    return (
        <motion.section
            aria-labelledby="weekly-schedule-heading"
            whileHover={shouldReduceMotion ? undefined : { y: -1 }}
            transition={{ duration: 0.16, ease: MD3_EASING.standard }}
            className={cn(
                DASHBOARD_CARD_CLASS,
                'flex flex-col justify-between hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 min-w-0'
            )}
        >
            <div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                        <h2
                            id="weekly-schedule-heading"
                            className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] leading-snug"
                        >
                            Jadwal konten minggu ini
                        </h2>
                        <p className="mt-0.5 text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)]">
                            {weekSubtitle}
                        </p>
                    </div>

                    <Link
                        href="/calendar"
                        className={cn(
                            'inline-flex h-9 items-center gap-1.5 px-3.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-xs sm:text-sm font-semibold text-[var(--md-sys-color-on-surface)] transition-colors active:scale-[0.98] shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sparc-brand-blue)] focus-visible:transition-none',
                            DASHBOARD_FOCUS_RING
                        )}
                    >
                        <CalendarIcon className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)]" aria-hidden="true" />
                        <span>Lihat kalender</span>
                        <ChevronRight className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)]" aria-hidden="true" />
                    </Link>
                </div>

                {rows.length === 0 ? (
                    <div className="mt-6 rounded-xl bg-[var(--md-sys-color-surface-container-low)] px-5 py-10 text-center flex flex-col items-center justify-center gap-3">
                        <span
                            aria-hidden="true"
                            style={{
                                backgroundColor: 'var(--sparc-brand-blue-soft)',
                                color: 'var(--sparc-brand-blue-ink)',
                            }}
                            className="w-11 h-11 rounded-full flex items-center justify-center"
                        >
                            <CalendarIcon className="w-5 h-5" />
                        </span>
                        <div className="space-y-1 max-w-sm">
                            <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                Belum ada jadwal konten minggu ini
                            </p>
                            <p className="text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)] leading-relaxed">
                                Rencana publikasi dan agenda lembaga yang jatuh pada minggu ini akan tampil di sini.
                            </p>
                        </div>
                        {canCreateContent ? (
                            <button
                                type="button"
                                onClick={onCreateContent}
                                className={cn(
                                    'mt-1 inline-flex h-9 items-center gap-1.5 px-4 rounded-xl bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] hover:bg-[var(--md-sys-color-primary-hover)] text-xs sm:text-sm font-semibold transition-colors active:scale-[0.98] cursor-pointer disabled:opacity-50',
                                    DASHBOARD_FOCUS_RING
                                )}
                            >
                                <Plus className="w-4 h-4" aria-hidden="true" />
                                <span>Buat rencana konten</span>
                            </button>
                        ) : (
                            <Link
                                href="/calendar"
                                className={cn(
                                    'mt-1 inline-flex h-9 items-center gap-1.5 px-4 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container)] text-xs sm:text-sm font-semibold text-[var(--md-sys-color-on-surface)] transition-colors active:scale-[0.98]',
                                    DASHBOARD_FOCUS_RING
                                )}
                            >
                                <span>Buka kalender konten</span>
                                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </Link>
                        )}
                    </div>
                ) : (
                    <div className="mt-5 divide-y divide-[var(--md-sys-color-outline-variant)]/55">
                        {rows.map((row) => {
                            if (row.contentItem) {
                                const targetItem = row.contentItem;
                                return (
                                    <button
                                        key={row.id}
                                        type="button"
                                        onClick={() => onSelectItem(targetItem)}
                                        className={cn(
                                            'w-full text-left py-3 px-2.5 -mx-2.5 rounded-xl hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors duration-150 cursor-pointer active:opacity-95',
                                            DASHBOARD_FOCUS_RING
                                        )}
                                    >
                                        {renderRowInner(row)}
                                    </button>
                                );
                            }
                            return (
                                <Link
                                    key={row.id}
                                    href={row.href || '/calendar'}
                                    className={cn(
                                        'block py-3 px-2.5 -mx-2.5 rounded-xl hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors duration-150 active:opacity-95',
                                        DASHBOARD_FOCUS_RING
                                    )}
                                >
                                    {renderRowInner(row)}
                                </Link>
                            );
                        })}
                    </div>
                )}
            </div>
        </motion.section>
    );
};
