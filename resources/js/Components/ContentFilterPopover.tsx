import React, { useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/Components/UI/Button';
import { PillarSelect } from '@/Components/UI/PillarSelect';
import { Select } from '@/Components/UI/Select';
import {
    pillarLabel,
    usePillars,
    WORKFLOW_STATUS_META,
    type CanonicalWorkflowStatus,
} from '@/Components/UI/Semantics';
import { cn } from '@/lib/utils';

export interface ContentFilterPopoverProps {
    searchQuery: string;
    onSearchChange: (value: string) => void;
    statusFilter: string;
    onStatusChange: (value: string) => void;
    priorityFilter: string;
    onPriorityChange: (value: string) => void;
    platformFilter: string;
    onPlatformChange: (value: string) => void;
    pillarFilter: string;
    onPillarChange: (value: string) => void;
    picFilter: string;
    onPicChange: (value: string) => void;
    picOptions: string[];
    statusOrder: readonly CanonicalWorkflowStatus[];
    onReset: () => void;
}

const PRIORITY_LABELS: Record<string, string> = {
    critical: 'Kritis',
    tinggi: 'Tinggi',
    normal: 'Normal',
    rendah: 'Rendah',
};

const PLATFORM_LABELS: Record<string, string> = {
    instagram: 'Instagram',
    tiktok: 'TikTok',
    youtube: 'YouTube',
    website: 'Website',
    whatsapp: 'WhatsApp',
    facebook: 'Facebook',
};

interface ActiveFilterChip {
    key: string;
    label: string;
    ariaLabel: string;
    onClear: () => void;
}

export const ContentFilterPopover: React.FC<ContentFilterPopoverProps> = ({
    searchQuery,
    onSearchChange,
    statusFilter,
    onStatusChange,
    priorityFilter,
    onPriorityChange,
    platformFilter,
    onPlatformChange,
    pillarFilter,
    onPillarChange,
    picFilter,
    onPicChange,
    picOptions,
    statusOrder,
    onReset,
}) => {
    const [open, setOpen] = useState(false);
    const pillars = usePillars();

    const activeChips = useMemo<ActiveFilterChip[]>(() => {
        const chips: ActiveFilterChip[] = [];
        if (statusFilter !== 'all') {
            const label =
                statusFilter in WORKFLOW_STATUS_META
                    ? WORKFLOW_STATUS_META[statusFilter as CanonicalWorkflowStatus].label
                    : statusFilter;
            chips.push({
                key: 'status',
                label: `Status: ${label}`,
                ariaLabel: `Hapus filter status ${label}`,
                onClear: () => onStatusChange('all'),
            });
        }
        if (priorityFilter !== 'all') {
            const label = PRIORITY_LABELS[priorityFilter] ?? priorityFilter;
            chips.push({
                key: 'priority',
                label: `Prioritas: ${label}`,
                ariaLabel: `Hapus filter prioritas ${label}`,
                onClear: () => onPriorityChange('all'),
            });
        }
        if (platformFilter !== 'all') {
            const label = PLATFORM_LABELS[platformFilter] ?? platformFilter;
            chips.push({
                key: 'platform',
                label: `Kanal: ${label}`,
                ariaLabel: `Hapus filter kanal ${label}`,
                onClear: () => onPlatformChange('all'),
            });
        }
        if (pillarFilter !== 'all') {
            const label = pillarLabel(pillarFilter, pillars);
            chips.push({
                key: 'pillar',
                label: `Pilar: ${label}`,
                ariaLabel: `Hapus filter pilar ${label}`,
                onClear: () => onPillarChange('all'),
            });
        }
        if (picFilter !== 'all') {
            chips.push({
                key: 'pic',
                label: `PIC: ${picFilter}`,
                ariaLabel: `Hapus filter PIC ${picFilter}`,
                onClear: () => onPicChange('all'),
            });
        }
        return chips;
    }, [
        statusFilter,
        priorityFilter,
        platformFilter,
        pillarFilter,
        picFilter,
        pillars,
        onStatusChange,
        onPriorityChange,
        onPlatformChange,
        onPillarChange,
        onPicChange,
    ]);

    const activeDropdownCount = activeChips.length;
    const hasAnyFilter = searchQuery.trim() !== '' || activeDropdownCount > 0;

    return (
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
            {/* Search Input (36px height matched with adjacent Filter button) */}
            <div className="relative flex-1 basis-[180px] sm:basis-auto min-w-[160px] max-w-full sm:max-w-[340px]">
                <Search
                    aria-hidden="true"
                    className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none"
                />
                <input
                    type="search"
                    name="q"
                    aria-label="Cari ID SPARC, judul konten, kampanye, atau PIC"
                    placeholder="Cari SPARC-2026-XXXX, judul, agenda, atau PIC…"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    className="w-full h-9 pl-8 pr-8 text-xs bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] rounded-lg text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                />
                {searchQuery.trim() !== '' && (
                    <button
                        type="button"
                        onClick={() => onSearchChange('')}
                        aria-label="Hapus pencarian"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)]"
                    >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                )}
            </div>

            {/* Filter Popover */}
            <Popover.Root open={open} onOpenChange={setOpen}>
                <Popover.Trigger asChild>
                    <button
                        type="button"
                        aria-label="Filter rencana konten"
                        className={cn(
                            'h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] active:scale-[0.98] disabled:opacity-55 disabled:cursor-not-allowed',
                            activeDropdownCount > 0
                                ? 'bg-[var(--md-sys-color-primary-container)]/55 border-[var(--md-sys-color-primary)]/50 text-[var(--md-sys-color-on-primary-container)]'
                                : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)]'
                        )}
                    >
                        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Filter</span>
                        {activeDropdownCount > 0 && (
                            <span className="tabular-nums px-1.5 py-0.5 leading-none rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)]">
                                {activeDropdownCount}
                            </span>
                        )}
                    </button>
                </Popover.Trigger>

                <Popover.Portal>
                    <Popover.Content
                        align="start"
                        sideOffset={6}
                        className="z-50 w-[320px] sm:w-[400px] max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] p-4 shadow-[var(--md-elevation-3)] outline-none"
                    >
                        <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--md-sys-color-outline-variant)]/70">
                            <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                Filter rencana konten
                            </span>
                            <div className="flex items-center gap-1">
                                {activeDropdownCount > 0 && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                            onStatusChange('all');
                                            onPriorityChange('all');
                                            onPlatformChange('all');
                                            onPillarChange('all');
                                            onPicChange('all');
                                        }}
                                    >
                                        Reset filter
                                    </Button>
                                )}
                                <Popover.Close asChild>
                                    <button
                                        type="button"
                                        aria-label="Tutup panel filter"
                                        className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)]"
                                    >
                                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                </Popover.Close>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Select
                                label="Status"
                                aria-label="Filter status alur kerja"
                                value={statusFilter}
                                onChange={(e) => onStatusChange(e.target.value)}
                            >
                                <option value="all">Status: Semua</option>
                                {statusOrder.map((st) => (
                                    <option key={st} value={st}>
                                        {WORKFLOW_STATUS_META[st].label}
                                    </option>
                                ))}
                            </Select>

                            <Select
                                label="Prioritas"
                                aria-label="Filter tingkat prioritas"
                                value={priorityFilter}
                                onChange={(e) => onPriorityChange(e.target.value)}
                            >
                                <option value="all">Prioritas: Semua</option>
                                <option value="critical">Kritis</option>
                                <option value="tinggi">Tinggi</option>
                                <option value="normal">Normal</option>
                                <option value="rendah">Rendah</option>
                            </Select>

                            <Select
                                label="Kanal"
                                aria-label="Filter kanal distribusi"
                                value={platformFilter}
                                onChange={(e) => onPlatformChange(e.target.value)}
                            >
                                <option value="all">Kanal: Semua</option>
                                <option value="instagram">Instagram</option>
                                <option value="tiktok">TikTok</option>
                                <option value="youtube">YouTube</option>
                                <option value="website">Website</option>
                                <option value="whatsapp">WhatsApp</option>
                                <option value="facebook">Facebook</option>
                            </Select>

                            <PillarSelect
                                label="Pilar"
                                includeAllOption
                                aria-label="Filter pilar komunikasi"
                                value={pillarFilter}
                                onChange={(e) => onPillarChange(e.target.value)}
                            />

                            <div className="sm:col-span-2">
                                <Select
                                    label="Penanggung jawab (PIC)"
                                    aria-label="Filter penanggung jawab"
                                    value={picFilter}
                                    onChange={(e) => onPicChange(e.target.value)}
                                >
                                    <option value="all">PIC: Semua</option>
                                    {picOptions.map((pic) => (
                                        <option key={pic} value={pic}>
                                            {pic}
                                        </option>
                                    ))}
                                </Select>
                            </div>
                        </div>
                    </Popover.Content>
                </Popover.Portal>
            </Popover.Root>

            {/* Inline Removable Active Filter Chips (wraps cleanly on 375px mobile, single-row on desktop) */}
            {activeChips.length > 0 && (
                <div className="flex items-center gap-1.5 min-w-0 max-w-full basis-full sm:basis-auto overflow-x-auto no-scrollbar py-0.5">
                    {activeChips.map((chip) => (
                        <span
                            key={chip.key}
                            className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-lg text-xs font-medium bg-[var(--md-sys-color-primary-container)]/55 text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-primary)]/25 whitespace-nowrap shrink-0"
                        >
                            <span>{chip.label}</span>
                            <button
                                type="button"
                                onClick={chip.onClear}
                                aria-label={chip.ariaLabel}
                                className="w-5 h-5 rounded inline-flex items-center justify-center hover:bg-[var(--md-sys-color-primary)]/15 cursor-pointer transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)]"
                            >
                                <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                        </span>
                    ))}
                </div>
            )}

            {/* Reset Button (only when any search or filter is active) */}
            {hasAnyFilter && (
                <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={onReset}
                    className="shrink-0 whitespace-nowrap"
                >
                    Reset
                </Button>
            )}
        </div>
    );
};
