import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { backdropVariants, modalSurfaceVariants } from '@/lib/motion';

export interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    eyebrow?: React.ReactNode;
    title?: React.ReactNode;
    description?: React.ReactNode;
    headerExtra?: React.ReactNode;
    children: React.ReactNode;
    maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl';
    bodyClassName?: string;
}

export const Modal: React.FC<ModalProps> = ({
    isOpen,
    onClose,
    eyebrow,
    title,
    description,
    headerExtra,
    children,
    maxWidth = 'md',
    bodyClassName,
}) => {
    const shouldReduceMotion = useReducedMotion();
    const maxWidthMap = {
        sm: 'max-w-sm',
        md: 'max-w-md',
        lg: 'max-w-lg',
        xl: 'max-w-xl',
        '2xl': 'max-w-2xl',
        '3xl': 'max-w-3xl',
        '4xl': 'max-w-4xl',
    };

    return (
        <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <AnimatePresence>
                {isOpen && (
                    <Dialog.Portal forceMount>
                        <Dialog.Overlay asChild forceMount>
                            <motion.div
                                variants={shouldReduceMotion ? undefined : backdropVariants}
                                initial={shouldReduceMotion ? { opacity: 0 } : 'initial'}
                                animate={shouldReduceMotion ? { opacity: 1 } : 'animate'}
                                exit={shouldReduceMotion ? { opacity: 0 } : 'exit'}
                                transition={shouldReduceMotion ? { duration: 0 } : undefined}
                                className="fixed inset-0 z-50 bg-[var(--md-sys-color-scrim)] backdrop-blur-[2px]"
                            />
                        </Dialog.Overlay>

                        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 pointer-events-none">
                            <Dialog.Content asChild forceMount>
                                <motion.div
                                    variants={shouldReduceMotion ? undefined : modalSurfaceVariants}
                                    initial={shouldReduceMotion ? { opacity: 0 } : 'initial'}
                                    animate={shouldReduceMotion ? { opacity: 1 } : 'animate'}
                                    exit={shouldReduceMotion ? { opacity: 0 } : 'exit'}
                                    transition={shouldReduceMotion ? { duration: 0 } : undefined}
                                    className={cn(
                                        'pointer-events-auto relative w-full max-h-[calc(100dvh-2rem)] sm:max-h-[90dvh] flex flex-col rounded-3xl overflow-hidden outline-none',
                                        'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)]',
                                        'border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-4)]',
                                        maxWidthMap[maxWidth]
                                    )}
                                >
                                    {(eyebrow || title || description || headerExtra) ? (
                                        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[var(--md-sys-color-outline-variant)] flex items-start justify-between gap-4 bg-[var(--md-sys-color-surface-container-low)]/40 dark:bg-[var(--md-sys-color-surface-container)]/40 shrink-0">
                                            <div className="min-w-0 flex-1">
                                                {eyebrow && (
                                                    <div className="flex items-center gap-2 mb-1">
                                                        {eyebrow}
                                                    </div>
                                                )}
                                                {title ? (
                                                    <Dialog.Title className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] tracking-tight leading-snug">
                                                        {title}
                                                    </Dialog.Title>
                                                ) : (
                                                    <Dialog.Title className="sr-only">Dialog</Dialog.Title>
                                                )}
                                                {description ? (
                                                    <Dialog.Description className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                                        {description}
                                                    </Dialog.Description>
                                                ) : (
                                                    <Dialog.Description className="sr-only">
                                                        Jendela dialog aplikasi
                                                    </Dialog.Description>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                {headerExtra}
                                                <Dialog.Close asChild>
                                                    <button
                                                        type="button"
                                                        aria-label="Tutup dialog"
                                                        className="md-btn-tactile relative w-9 h-9 inline-flex items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors cursor-pointer outline-none focus-visible:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] before:content-[''] before:absolute before:-inset-1 shrink-0"
                                                    >
                                                        <X className="w-4 h-4" aria-hidden="true" />
                                                    </button>
                                                </Dialog.Close>
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <Dialog.Title className="sr-only">Dialog</Dialog.Title>
                                            <Dialog.Description className="sr-only">
                                                Jendela dialog aplikasi
                                            </Dialog.Description>
                                        </>
                                    )}
                                    <div
                                        className={cn(
                                            'min-h-0 overflow-y-auto p-5 sm:p-6 text-[var(--md-sys-color-on-surface)]',
                                            bodyClassName
                                        )}
                                    >
                                        {children}
                                    </div>
                                </motion.div>
                            </Dialog.Content>
                        </div>
                    </Dialog.Portal>
                )}
            </AnimatePresence>
        </Dialog.Root>
    );
};
