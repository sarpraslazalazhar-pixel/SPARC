import React, { useState } from 'react';
import { Link } from '@inertiajs/react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { motion, useReducedMotion } from 'framer-motion';
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    ChevronRight,
    Inbox,
    SlidersHorizontal,
} from 'lucide-react';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
    getInitials,
} from '@/Components/Dashboard/dashboardHelpers';
import { Button } from '@/Components/UI/Button';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { DashboardIncomingTicket, SparcContentItem } from '@/types/sparc';

export type RightQueueMode = 'tickets' | 'approvals';

export const PersonAvatar: React.FC<{
    name: string;
    src?: string | null;
    sizeClass?: string;
}> = ({ name, src, sizeClass = 'w-9 h-9 text-xs' }) => {
    const [imgFailed, setImgFailed] = useState(false);

    if (src && !imgFailed) {
        return (
            <img
                src={src}
                alt={name}
                onError={() => setImgFailed(true)}
                className={cn(
                    sizeClass,
                    'rounded-full object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0'
                )}
            />
        );
    }

    return (
        <span
            aria-hidden="true"
            className={cn(
                sizeClass,
                'rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-outline-variant)] font-semibold flex items-center justify-center shrink-0 select-none'
            )}
        >
            {getInitials(name)}
        </span>
    );
};

interface HaloApuQueueCardProps {
    mode: RightQueueMode;
    openHaloTickets: DashboardIncomingTicket[];
    pendingApprovals: SparcContentItem[];
    approvingId: string | null;
    canApprove: boolean;
    onChangeMode: (mode: RightQueueMode) => void;
    onSelectTicket: (ticket: DashboardIncomingTicket) => void;
    onSelectItem: (item: SparcContentItem) => void;
    onQuickApprove: (item: SparcContentItem) => void;
}

export const HaloApuQueueCard: React.FC<HaloApuQueueCardProps> = ({
    mode,
    openHaloTickets,
    pendingApprovals,
    approvingId,
    canApprove,
    onChangeMode,
    onSelectTicket,
    onSelectItem,
    onQuickApprove,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());

    return (
        <motion.section
            aria-labelledby="haloapu-queue-heading"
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
                            id="haloapu-queue-heading"
                            className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] leading-snug"
                        >
                            {mode === 'tickets' ? 'Tiket HALO APU' : 'Menunggu approval'}
                        </h2>
                        <p className="mt-0.5 text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                            {mode === 'tickets'
                                ? `${openHaloTickets.length.toLocaleString('id-ID')} permintaan belum dikonversi`
                                : `${pendingApprovals.length.toLocaleString('id-ID')} konten siap ditinjau pimpinan`}
                        </p>
                    </div>

                    <DropdownMenu.Root>
                        <DropdownMenu.Trigger asChild>
                            <button
                                type="button"
                                aria-label="Pilih antrean tiket atau approval"
                                title="Pilih Antrean Tiket atau Approval"
                                className={cn(
                                    'w-9 h-9 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] flex items-center justify-center transition-colors shrink-0 cursor-pointer active:scale-95 disabled:opacity-50',
                                    DASHBOARD_FOCUS_RING
                                )}
                            >
                                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                            <DropdownMenu.Content
                                align="end"
                                sideOffset={6}
                                className="z-50 w-56 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] p-1.5 shadow-[var(--md-elevation-3)]"
                            >
                                <DropdownMenu.Item
                                    onSelect={() => onChangeMode('tickets')}
                                    className={cn(
                                        'flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer outline-none',
                                        mode === 'tickets'
                                            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold'
                                            : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)]'
                                    )}
                                >
                                    <span>Tiket Masuk HALO APU ({openHaloTickets.length})</span>
                                    {mode === 'tickets' && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                                </DropdownMenu.Item>
                                <DropdownMenu.Item
                                    onSelect={() => onChangeMode('approvals')}
                                    className={cn(
                                        'flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer outline-none',
                                        mode === 'approvals'
                                            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold'
                                            : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)]'
                                    )}
                                >
                                    <span>Antrean Approval ({pendingApprovals.length})</span>
                                    {mode === 'approvals' && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                                </DropdownMenu.Item>
                            </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                </div>

                <div className="mt-4 divide-y divide-[var(--md-sys-color-outline-variant)]/55">
                    {mode === 'tickets' ? (
                        openHaloTickets.length === 0 ? (
                            <div className="p-6 rounded-xl bg-[var(--md-sys-color-surface-container-low)] text-center space-y-1.5">
                                <Inbox
                                    className="w-5 h-5 text-[var(--sparc-brand-green)] mx-auto"
                                    aria-hidden="true"
                                />
                                <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Semua tiket HALO APU tertangani
                                </p>
                                <Link
                                    href="/incoming"
                                    className={cn(
                                        'inline-block text-xs font-semibold text-[var(--sparc-brand-blue)] hover:underline rounded px-1.5 py-0.5 active:opacity-85',
                                        DASHBOARD_FOCUS_RING
                                    )}
                                >
                                    Lihat riwayat incoming
                                </Link>
                            </div>
                        ) : (
                            openHaloTickets.slice(0, 3).map((ticket) => (
                                <div
                                    key={ticket.id}
                                    className="py-3 px-2 -mx-2 rounded-xl hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors flex items-start gap-3 min-w-0"
                                >
                                    <PersonAvatar
                                        name={ticket.requesterName || 'HaloAPU'}
                                        src={ticket.requesterAvatar}
                                        sizeClass="w-8 h-8 text-xs mt-0.5"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                {ticket.requesterName}
                                            </p>
                                            <span className="tabular-nums text-xs font-medium text-[var(--md-sys-color-on-surface-muted)] shrink-0">
                                                #{ticket.haloapuTicketId}
                                            </span>
                                        </div>
                                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] line-clamp-2 mt-0.5 leading-relaxed [overflow-wrap:anywhere]">
                                            {ticket.brief || ticket.title}
                                        </p>
                                        <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                                            <button
                                                type="button"
                                                onClick={() => onSelectTicket(ticket)}
                                                className={cn(
                                                    'inline-flex h-8 items-center gap-1 px-2.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] text-xs font-semibold text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50',
                                                    DASHBOARD_FOCUS_RING
                                                )}
                                            >
                                                <span>Tinjau</span>
                                                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                                            </button>
                                            {ticket.isSlaBreached && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] text-xs font-semibold">
                                                    <AlertTriangle className="w-3 h-3" aria-hidden="true" /> SLA
                                                </span>
                                            )}
                                            {Boolean(ticket.revisionCount && ticket.revisionCount > 0) && (
                                                <span className="tabular-nums inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--sparc-brand-amber-soft)] text-[var(--sparc-brand-amber-ink)] text-xs font-semibold">
                                                    Rev {ticket.revisionCount}
                                                </span>
                                            )}
                                            {ticket.isResultAccepted && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--sparc-brand-green-soft)] text-[var(--sparc-brand-green-ink)] text-xs font-semibold">
                                                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> OK
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ))
                        )
                    ) : pendingApprovals.length === 0 ? (
                        <div className="p-6 rounded-xl bg-[var(--md-sys-color-surface-container-low)] text-center space-y-1.5">
                            <CheckCircle2
                                className="w-5 h-5 text-[var(--sparc-brand-green)] mx-auto"
                                aria-hidden="true"
                            />
                            <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                Tidak ada antrean review pimpinan
                            </p>
                        </div>
                    ) : (
                        pendingApprovals.slice(0, 3).map((item) => (
                            <div
                                key={item.id}
                                className="py-3 px-2 -mx-2 rounded-xl hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors flex items-start gap-3 min-w-0"
                            >
                                <PersonAvatar
                                    name={item.picName || 'PIC'}
                                    src={item.picAvatar}
                                    sizeClass="w-8 h-8 text-xs mt-0.5"
                                />
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                        {item.picName}
                                    </p>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] line-clamp-2 mt-0.5 leading-relaxed [overflow-wrap:anywhere]">
                                        {item.title}
                                    </p>
                                    <div className="mt-2 flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => onSelectItem(item)}
                                            className={cn(
                                                'inline-flex h-8 items-center gap-1 px-2.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] text-xs font-semibold text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50',
                                                DASHBOARD_FOCUS_RING
                                            )}
                                        >
                                            <span>Tinjau</span>
                                            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                                        </button>
                                        {canApprove && (
                                            <Button
                                                type="button"
                                                variant="success"
                                                size="sm"
                                                disabled={approvingId === item.id}
                                                isLoading={approvingId === item.id}
                                                onClick={() => onQuickApprove(item)}
                                            >
                                                Setujui
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            <div className="mt-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/55">
                <Link
                    href={mode === 'tickets' ? '/incoming' : '/content?view=kanban'}
                    className={cn(
                        'inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-on-surface)] hover:text-[var(--sparc-brand-blue)] transition-colors rounded-md px-1.5 py-1 active:opacity-85',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    <span>
                        {mode === 'tickets'
                            ? 'Buka semua tiket HALO APU'
                            : 'Buka papan kanban'}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
            </div>
        </motion.section>
    );
};
