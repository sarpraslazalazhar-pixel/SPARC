import React from 'react';
import { cn } from '@/lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
    variant?: 'default' | 'neutral' | 'primary' | 'info' | 'success' | 'warning' | 'danger' | 'purple' | 'slate';
}

export const Badge: React.FC<BadgeProps> = ({
    className,
    variant = 'default',
    children,
    ...props
}) => {
    const variantStyles: Record<NonNullable<BadgeProps['variant']>, string> = {
        default:
            'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)]',
        neutral:
            'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)]',
        primary:
            'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/25 font-semibold',
        info:
            'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/25 font-semibold',
        success:
            'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] border-[var(--md-sys-color-secondary)]/25 font-semibold',
        warning:
            'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] border-[var(--md-sys-color-tertiary)]/25 font-semibold',
        danger:
            'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] border-[var(--md-sys-color-error)]/25 font-semibold',
        purple:
            'bg-[var(--sparc-brand-magenta-soft)] text-[var(--sparc-brand-magenta-ink)] border-[var(--sparc-brand-magenta)]/25 font-semibold',
        slate:
            'bg-[var(--md-sys-color-inverse-surface)] text-[var(--md-sys-color-inverse-on-surface)] border-[var(--md-sys-color-outline)]/40',
    };

    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors select-none',
                variantStyles[variant],
                className
            )}
            {...props}
        >
            {children}
        </span>
    );
};
