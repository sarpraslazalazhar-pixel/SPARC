import React, { useEffect, useMemo, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Search, X } from 'lucide-react';
import { MD3_EASING, MD3_SPRING } from '@/lib/motion';
import { cn } from '@/lib/utils';

export interface CommandPaletteItem {
    href: string;
    label: string;
    groupLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    active?: boolean;
    onSelect?: () => void;
}

interface CommandPaletteProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    items: CommandPaletteItem[];
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
    open,
    onOpenChange,
    items,
}) => {
    const shouldReduceMotion = useReducedMotion();
    const [query, setQuery] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);

    const filteredItems = useMemo(() => {
        const normalized = query.trim().toLowerCase();
        if (!normalized) {
            return items;
        }
        return items.filter(
            (item) =>
                item.label.toLowerCase().includes(normalized) ||
                item.groupLabel.toLowerCase().includes(normalized) ||
                item.href.toLowerCase().includes(normalized)
        );
    }, [items, query]);

    useEffect(() => {
        if (open) {
            setQuery('');
            setSelectedIndex(0);
            const frame = requestAnimationFrame(() => {
                inputRef.current?.focus();
            });
            return () => cancelAnimationFrame(frame);
        }
    }, [open]);

    useEffect(() => {
        setSelectedIndex(0);
    }, [query]);

    useEffect(() => {
        if (!open || !listRef.current) {
            return;
        }
        const activeOption = listRef.current.querySelector<HTMLElement>(
            `[data-palette-index="${selectedIndex}"]`
        );
        activeOption?.scrollIntoView({ block: 'nearest' });
    }, [open, selectedIndex]);

    const handleSelect = (item: CommandPaletteItem) => {
        onOpenChange(false);
        if (item.onSelect) {
            item.onSelect();
            return;
        }
        router.visit(item.href);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (filteredItems.length === 0) {
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex((prev) => (prev + 1) % filteredItems.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const target = filteredItems[selectedIndex];
            if (target) {
                handleSelect(target);
            }
        }
    };

    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <AnimatePresence>
                {open && (
                    <Dialog.Portal forceMount>
                        <Dialog.Overlay asChild forceMount>
                            <motion.div
                                initial={shouldReduceMotion ? false : { opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={shouldReduceMotion ? undefined : { opacity: 0 }}
                                transition={{ duration: 0.16, ease: MD3_EASING.standard }}
                                className="fixed inset-0 z-[95] bg-[var(--md-sys-color-scrim)] backdrop-blur-[2px]"
                            />
                        </Dialog.Overlay>

                        <Dialog.Content
                            asChild
                            forceMount
                            onKeyDown={handleKeyDown}
                            onOpenAutoFocus={(e) => {
                                e.preventDefault();
                                inputRef.current?.focus();
                            }}
                        >
                            <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[12vh] px-4 pointer-events-none">
                                <motion.div
                                    initial={
                                        shouldReduceMotion
                                            ? false
                                            : { opacity: 0, scale: 0.96, y: -8 }
                                    }
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    exit={
                                        shouldReduceMotion
                                            ? undefined
                                            : { opacity: 0, scale: 0.97, y: -4 }
                                    }
                                    transition={
                                        shouldReduceMotion ? { duration: 0 } : MD3_SPRING.snappy
                                    }
                                    className="pointer-events-auto w-full max-w-lg rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-4)] overflow-hidden outline-none"
                                >
                                    <Dialog.Title className="sr-only">
                                        Cari modul atau halaman
                                    </Dialog.Title>
                                    <Dialog.Description className="sr-only">
                                        Ketik nama modul untuk berpindah halaman dengan cepat. Gunakan panah atas dan bawah lalu Enter.
                                    </Dialog.Description>

                                    {/* Search Header */}
                                    <div className="flex items-center gap-3 px-4 h-14 border-b border-[var(--md-sys-color-outline-variant)]/80">
                                        <Search
                                            className="w-[18px] h-[18px] text-[var(--md-sys-color-on-surface-muted)] shrink-0"
                                            aria-hidden="true"
                                        />
                                        <input
                                            ref={inputRef}
                                            type="text"
                                            value={query}
                                            onChange={(e) => setQuery(e.target.value)}
                                            placeholder="Cari modul atau halaman…"
                                            aria-label="Cari modul atau halaman"
                                            className="flex-1 min-w-0 bg-transparent text-sm text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-none"
                                        />
                                        {query && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setQuery('');
                                                    inputRef.current?.focus();
                                                }}
                                                aria-label="Hapus pencarian"
                                                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-colors focus-visible:transition-none"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        )}
                                        <Dialog.Close asChild>
                                            <button
                                                type="button"
                                                aria-label="Tutup pencarian"
                                                className="px-2 py-1 rounded-md text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)] bg-[var(--md-sys-color-surface-container)] hover:text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-colors focus-visible:transition-none"
                                            >
                                                Esc
                                            </button>
                                        </Dialog.Close>
                                    </div>

                                    {/* Results List */}
                                    <div
                                        ref={listRef}
                                        role="listbox"
                                        aria-label="Daftar modul"
                                        className="max-h-[360px] overflow-y-auto p-2 space-y-0.5"
                                    >
                                        {filteredItems.length === 0 ? (
                                            <div className="py-10 px-4 text-center space-y-1">
                                                <p className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                                                    Modul tidak ditemukan
                                                </p>
                                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                                    Coba kata kunci lain seperti Content Planner, Calendar, atau Settings.
                                                </p>
                                            </div>
                                        ) : (
                                            filteredItems.map((item, idx) => {
                                                const Icon = item.icon;
                                                const isSelected = idx === selectedIndex;

                                                return (
                                                    <button
                                                        key={item.href}
                                                        type="button"
                                                        role="option"
                                                        aria-selected={isSelected}
                                                        data-palette-index={idx}
                                                        onMouseEnter={() => setSelectedIndex(idx)}
                                                        onClick={() => handleSelect(item)}
                                                        className={cn(
                                                            'w-full h-10 px-3 rounded-xl flex items-center justify-between gap-3 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-colors focus-visible:transition-none',
                                                            isSelected
                                                                ? 'bg-[var(--sparc-brand-navy)] text-[var(--md-sys-color-on-primary)]'
                                                                : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)]'
                                                        )}
                                                    >
                                                        <div className="flex items-center gap-3 min-w-0">
                                                            <Icon
                                                                className={cn(
                                                                    'w-[18px] h-[18px] shrink-0',
                                                                    isSelected
                                                                        ? 'text-[var(--md-sys-color-on-primary)]'
                                                                        : 'text-[var(--md-sys-color-on-surface-muted)]'
                                                                )}
                                                            />
                                                            <span className="text-sm font-medium truncate">
                                                                {item.label}
                                                            </span>
                                                            {typeof item.badge === 'number' &&
                                                                item.badge > 0 && (
                                                                    <span
                                                                        className={cn(
                                                                            'sparc-code-id px-1.5 py-0.5 rounded-full text-[11px] leading-none font-semibold',
                                                                            isSelected
                                                                                ? 'bg-[var(--md-sys-color-on-primary)]/20 text-[var(--md-sys-color-on-primary)]'
                                                                                : 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                                                                        )}
                                                                    >
                                                                        {item.badge}
                                                                    </span>
                                                                )}
                                                        </div>

                                                        <div className="flex items-center gap-2 shrink-0">
                                                            <span
                                                                className={cn(
                                                                    'text-xs',
                                                                    isSelected
                                                                        ? 'text-[var(--md-sys-color-on-primary)]/80'
                                                                        : 'text-[var(--md-sys-color-on-surface-muted)]'
                                                                )}
                                                            >
                                                                {item.groupLabel}
                                                            </span>
                                                            {isSelected && (
                                                                <ArrowRight
                                                                    className="w-3.5 h-3.5 text-[var(--md-sys-color-on-primary)]"
                                                                    aria-hidden="true"
                                                                />
                                                            )}
                                                        </div>
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>

                                    {/* Footer Keyboard Hints */}
                                    <div className="px-4 py-2.5 border-t border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)]/60 flex items-center justify-between text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                        <span>Navigasi dengan panah atas/bawah</span>
                                        <span>Enter untuk membuka</span>
                                    </div>
                                </motion.div>
                            </div>
                        </Dialog.Content>
                    </Dialog.Portal>
                )}
            </AnimatePresence>
        </Dialog.Root>
    );
};
