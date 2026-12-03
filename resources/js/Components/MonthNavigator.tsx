import React from 'react';
import { Link, router } from '@inertiajs/react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Images } from 'lucide-react';

interface MonthNavigatorProps {
    month: string;
    currentMonth: string;
    basePath: '/content' | '/planner';
    extraQuery?: Record<string, string>;
    carryOverCount: number;
}

export function shiftMonth(month: string, delta: number): string {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));

    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(month: string): string {
    const [y, m] = month.split('-').map(Number);
    if (!y || !m) {
        return month;
    }

    return new Intl.DateTimeFormat('id-ID', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function MonthNavigator({
    month,
    currentMonth,
    basePath,
    extraQuery,
    carryOverCount,
}: MonthNavigatorProps): React.JSX.Element {
    const goToMonth = (target: string) => {
        router.get(
            basePath,
            { ...(extraQuery ?? {}), month: target },
            { preserveState: true, preserveScroll: true }
        );
    };

    const isCurrentMonth = month === currentMonth;

    return (
        <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-[var(--md-elevation-1)]">
            <div className="flex flex-wrap items-center gap-2.5">
                <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-0.5">
                    <button
                        type="button"
                        aria-label="Bulan sebelumnya"
                        onClick={() => goToMonth(shiftMonth(month, -1))}
                        className="p-1.5 rounded-md text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface)] hover:text-[var(--md-sys-color-on-surface)] transition-colors focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                    >
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-2.5 text-xs font-semibold text-[var(--md-sys-color-on-surface)] min-w-[130px] text-center capitalize">
                        {formatMonthLabel(month)}
                    </span>
                    <button
                        type="button"
                        aria-label="Bulan berikutnya"
                        onClick={() => goToMonth(shiftMonth(month, 1))}
                        className="p-1.5 rounded-md text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface)] hover:text-[var(--md-sys-color-on-surface)] transition-colors focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                    >
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>

                {!isCurrentMonth && (
                    <button
                        type="button"
                        onClick={() => goToMonth(currentMonth)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 transition-opacity focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                    >
                        Bulan Ini
                    </button>
                )}

                {carryOverCount > 0 && (
                    <span className="sparc-code-id tabular-nums text-xs font-medium text-[var(--md-sys-color-on-tertiary-container)] bg-[var(--md-sys-color-tertiary-container)] px-2.5 py-1 rounded-lg">
                        {carryOverCount} konten belum terbit dari bulan lalu
                    </span>
                )}
            </div>

            <Link
                href="/instagram/library"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded-md px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
            >
                <Images className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Semua Konten Instagram &amp; Statistik</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </Link>
        </div>
    );
}
