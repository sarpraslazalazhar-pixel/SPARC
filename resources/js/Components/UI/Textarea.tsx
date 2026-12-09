import React, { useId } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MD3_EASING } from '@/lib/motion';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
    label?: string;
    error?: string;
    helperText?: string;
    reserveHelperSpace?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
    ({ className, label, error, helperText, reserveHelperSpace, id, rows = 3, required, ...props }, ref) => {
        const generatedId = useId();
        const textareaId =
            id || (label ? `textarea-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${generatedId}` : generatedId);
        const descriptionId = `${textareaId}-desc`;
        const showHelperSlot = Boolean(error || helperText || (reserveHelperSpace ?? Boolean(label)));

        return (
            <div className="w-full space-y-1.5">
                {label && (
                    <label
                        htmlFor={textareaId}
                        className={cn(
                            'block text-xs font-semibold transition-colors',
                            error
                                ? 'text-[var(--md-sys-color-error)]'
                                : 'text-[var(--md-sys-color-on-surface)]'
                        )}
                    >
                        {label}
                        {required && (
                            <span className="text-[var(--md-sys-color-error)] ml-1 font-normal" aria-hidden="true">
                                *
                            </span>
                        )}
                    </label>
                )}
                <textarea
                    id={textareaId}
                    ref={ref}
                    rows={rows}
                    required={required}
                    aria-required={required || undefined}
                    aria-invalid={Boolean(error) || undefined}
                    aria-describedby={error || helperText ? descriptionId : undefined}
                    className={cn(
                        'w-full min-h-[5.5rem] resize-y rounded-lg border px-3 py-2 text-xs transition-[background-color,border-color,color] duration-150 focus-visible:transition-none',
                        'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)]',
                        'text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)]',
                        'outline-2 outline-transparent -outline-offset-2 focus-visible:outline-2 focus-visible:-outline-offset-2',
                        'disabled:opacity-55 disabled:cursor-not-allowed',
                        error
                            ? 'border-[var(--md-sys-color-error)] focus-visible:outline-[var(--md-sys-color-error)]'
                            : 'border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] focus-visible:outline-[var(--md-sys-color-primary)] focus-visible:border-[var(--md-sys-color-primary)]',
                        className
                    )}
                    {...props}
                />

                {showHelperSlot && (
                    <div className="min-h-[1lh] leading-4">
                        <AnimatePresence mode="wait" initial={false}>
                            {error ? (
                                <motion.p
                                    key="error"
                                    id={descriptionId}
                                    role="alert"
                                    initial={{ opacity: 0, y: -3 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -2 }}
                                    transition={{ duration: 0.14, ease: MD3_EASING.decelerate }}
                                    className="flex items-center gap-1 text-[11px] font-medium text-[var(--md-sys-color-error)]"
                                >
                                    <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>{error}</span>
                                </motion.p>
                            ) : helperText ? (
                                <motion.p
                                    key="helper"
                                    id={descriptionId}
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    transition={{ duration: 0.12 }}
                                    className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]"
                                >
                                    {helperText}
                                </motion.p>
                            ) : null}
                        </AnimatePresence>
                    </div>
                )}
            </div>
        );
    }
);

Textarea.displayName = 'Textarea';
