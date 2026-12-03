import React from 'react';
import { Link } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface PageHeaderProps {
    title: string;
    subtitle?: string;
    backHref?: string;
    backLabel?: string;
    /** Optional contextual chip such as connected account handle or live item count. */
    meta?: React.ReactNode;
    /** Module command buttons ordered secondary-left to primary-right. */
    actions?: React.ReactNode;
    /** Optional view switcher or period strip attached directly below the header row. */
    toolbar?: React.ReactNode;
    className?: string;
}

/**
 * Unified in-page module header for SPARC app screens.
 * Houses back navigation, full wrapping title/subtitle, module actions, and optional view toolbar.
 */
export const PageHeader: React.FC<PageHeaderProps> = ({
    title,
    subtitle,
    backHref,
    backLabel = 'Kembali',
    meta,
    actions,
    toolbar,
    className,
}) => {
    return (
        <header
            className={cn(
                'pb-4 mb-5 border-b border-[var(--md-sys-color-outline-variant)]/65',
                className
            )}
        >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0 flex-1">
                    {backHref && (
                        <Link
                            href={backHref}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] mb-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-colors focus-visible:transition-none"
                        >
                            <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{backLabel}</span>
                        </Link>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <h1 className="text-xl sm:text-[1.375rem] font-semibold tracking-[-0.02em] text-[var(--md-sys-color-on-surface)] leading-tight [overflow-wrap:break-word] min-w-0">
                            {title}
                        </h1>
                        {meta && <div className="flex items-center gap-2 shrink-0">{meta}</div>}
                    </div>

                    {subtitle && (
                        <p className="mt-1 text-sm text-[var(--md-sys-color-on-surface-variant)] leading-relaxed max-w-3xl">
                            {subtitle}
                        </p>
                    )}
                </div>

                {actions && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {actions}
                    </div>
                )}
            </div>

            {toolbar && (
                <div className="mt-3.5 pt-3.5 border-t border-[var(--md-sys-color-outline-variant)]/45 flex flex-wrap items-center justify-between gap-2.5">
                    {toolbar}
                </div>
            )}
        </header>
    );
};
