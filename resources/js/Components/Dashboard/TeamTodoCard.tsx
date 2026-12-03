import React, { useMemo } from 'react';
import { Link } from '@inertiajs/react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { motion, useReducedMotion } from 'framer-motion';
import {
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    Plus,
    SlidersHorizontal,
} from 'lucide-react';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
    formatDueLabel,
} from '@/Components/Dashboard/dashboardHelpers';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { ProductionTaskItem, SparcContentItem } from '@/types/sparc';

export type TaskTimeFilter = 'all' | 'today' | 'upcoming';
export type TaskScopeFilter = 'team_ongoing' | 'mine' | 'completed';

export interface FlattenedDashboardTask {
    id: string;
    title: string;
    taskType: ProductionTaskItem['taskType'];
    status: ProductionTaskItem['status'];
    assignedTo: string;
    dueDate: string;
    parentItem: SparcContentItem;
}

interface TeamTodoCardProps {
    today: string;
    allTasks: FlattenedDashboardTask[];
    ongoingTeamTaskCount: number;
    currentUserName?: string | null;
    taskTimeFilter: TaskTimeFilter;
    taskScope: TaskScopeFilter;
    togglingTaskId: string | null;
    canUpdateTasks: boolean;
    canQuickAdd: boolean;
    onChangeTimeFilter: (next: TaskTimeFilter) => void;
    onChangeScope: (next: TaskScopeFilter) => void;
    onToggleTaskStatus: (e: React.MouseEvent, task: FlattenedDashboardTask) => void;
    onSelectItem: (item: SparcContentItem) => void;
    onOpenQuickAdd: () => void;
}

export const TeamTodoCard: React.FC<TeamTodoCardProps> = ({
    today,
    allTasks,
    ongoingTeamTaskCount,
    currentUserName,
    taskTimeFilter,
    taskScope,
    togglingTaskId,
    canUpdateTasks,
    canQuickAdd,
    onChangeTimeFilter,
    onChangeScope,
    onToggleTaskStatus,
    onSelectItem,
    onOpenQuickAdd,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());

    const visibleTasks = useMemo(() => {
        return allTasks.filter((t) => {
            if (taskScope === 'completed') {
                return t.status === 'done';
            }
            if (t.status === 'done') {
                return false;
            }
            if (taskScope === 'mine' && currentUserName) {
                const firstName = currentUserName.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
                if (firstName && !t.assignedTo.toLowerCase().includes(firstName)) {
                    return false;
                }
            }
            if (taskTimeFilter === 'today') {
                return t.dueDate <= today;
            }
            if (taskTimeFilter === 'upcoming') {
                return t.dueDate > today;
            }
            return true;
        });
    }, [allTasks, taskScope, taskTimeFilter, currentUserName, today]);

    const subtitleText =
        taskScope === 'team_ongoing'
            ? `${ongoingTeamTaskCount.toLocaleString('id-ID')} tugas prioritas tim`
            : taskScope === 'mine'
              ? 'Tugas yang ditugaskan ke saya'
              : 'Sub-tugas telah diselesaikan';

    return (
        <motion.section
            aria-labelledby="team-todo-heading"
            whileHover={shouldReduceMotion ? undefined : { y: -1 }}
            transition={{ duration: 0.16, ease: MD3_EASING.standard }}
            className={cn(
                DASHBOARD_CARD_CLASS,
                'flex-1 flex flex-col justify-between hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 min-w-0'
            )}
        >
            <div>
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <h2
                            id="team-todo-heading"
                            className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] leading-snug"
                        >
                            To-do tim
                        </h2>
                        <p className="mt-0.5 text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                            {subtitleText}
                        </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        <DropdownMenu.Root>
                            <DropdownMenu.Trigger asChild>
                                <button
                                    type="button"
                                    aria-label="Filter daftar to-do tim"
                                    title="Filter To-do"
                                    className={cn(
                                        'inline-flex h-9 items-center gap-1.5 px-2.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50',
                                        DASHBOARD_FOCUS_RING
                                    )}
                                >
                                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span className="hidden sm:inline">
                                        {taskScope === 'completed'
                                            ? 'Selesai'
                                            : taskTimeFilter === 'today'
                                              ? 'Hari ini'
                                              : taskTimeFilter === 'upcoming'
                                                ? 'Mendatang'
                                                : taskScope === 'mine'
                                                  ? 'Saya'
                                                  : 'Semua'}
                                    </span>
                                    <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                                </button>
                            </DropdownMenu.Trigger>
                            <DropdownMenu.Portal>
                                <DropdownMenu.Content
                                    align="end"
                                    sideOffset={6}
                                    className="z-50 w-56 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] p-1.5 shadow-[var(--md-elevation-3)]"
                                >
                                    <div className="px-2.5 py-1 text-xs font-semibold text-[var(--md-sys-color-on-surface-muted)]">
                                        Cakupan
                                    </div>
                                    {(
                                        [
                                            { id: 'team_ongoing', label: `Semua tugas tim (${ongoingTeamTaskCount})` },
                                            { id: 'mine', label: 'Tugas saya' },
                                            { id: 'completed', label: 'Sub-tugas selesai' },
                                        ] as Array<{ id: TaskScopeFilter; label: string }>
                                    ).map((opt) => (
                                        <DropdownMenu.Item
                                            key={opt.id}
                                            onSelect={() => onChangeScope(opt.id)}
                                            className={cn(
                                                'flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer outline-none',
                                                taskScope === opt.id
                                                    ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold'
                                                    : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)]'
                                            )}
                                        >
                                            <span>{opt.label}</span>
                                            {taskScope === opt.id && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                                        </DropdownMenu.Item>
                                    ))}

                                    {taskScope !== 'completed' && (
                                        <>
                                            <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]/60" />
                                            <div className="px-2.5 py-1 text-xs font-semibold text-[var(--md-sys-color-on-surface-muted)]">
                                                Tenggat
                                            </div>
                                            {(
                                                [
                                                    { id: 'all', label: 'Semua waktu' },
                                                    { id: 'today', label: 'Hari ini & lewat' },
                                                    { id: 'upcoming', label: 'Mendatang' },
                                                ] as Array<{ id: TaskTimeFilter; label: string }>
                                            ).map((opt) => (
                                                <DropdownMenu.Item
                                                    key={opt.id}
                                                    onSelect={() => onChangeTimeFilter(opt.id)}
                                                    className={cn(
                                                        'flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer outline-none',
                                                        taskTimeFilter === opt.id
                                                            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold'
                                                            : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)]'
                                                    )}
                                                >
                                                    <span>{opt.label}</span>
                                                    {taskTimeFilter === opt.id && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                                                </DropdownMenu.Item>
                                            ))}
                                        </>
                                    )}
                                </DropdownMenu.Content>
                            </DropdownMenu.Portal>
                        </DropdownMenu.Root>

                        {canQuickAdd && (
                            <button
                                type="button"
                                onClick={onOpenQuickAdd}
                                aria-label="Tambah tugas atau konten baru"
                                title="Tambah Sub-Tugas / Konten"
                                className={cn(
                                    'w-9 h-9 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] flex items-center justify-center transition-colors cursor-pointer active:scale-95 disabled:opacity-50',
                                    DASHBOARD_FOCUS_RING
                                )}
                            >
                                <Plus className="w-4 h-4" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>

                {visibleTasks.length === 0 ? (
                    <div className="mt-5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] px-4 py-6 text-center flex flex-col items-center gap-2">
                        <CheckCircle2
                            className="w-6 h-6 text-[var(--sparc-brand-green)]"
                            aria-hidden="true"
                        />
                        <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                            Belum ada to-do pada filter ini
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                            {canQuickAdd
                                ? 'Tambahkan sub-tugas produksi baru untuk memantau progres tim.'
                                : 'Sub-tugas produksi dari item konten aktif akan muncul di sini.'}
                        </p>
                        {canQuickAdd && (
                            <button
                                type="button"
                                onClick={onOpenQuickAdd}
                                className={cn(
                                    'mt-1 inline-flex h-9 items-center gap-1.5 px-3.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container)] text-xs font-semibold text-[var(--md-sys-color-on-surface)] transition-colors active:scale-[0.98] cursor-pointer disabled:opacity-50',
                                    DASHBOARD_FOCUS_RING
                                )}
                            >
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Tambah tugas</span>
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="mt-4 divide-y divide-[var(--md-sys-color-outline-variant)]/55">
                        {visibleTasks.slice(0, 5).map((task) => {
                            const isDone = task.status === 'done';
                            const isSaving = togglingTaskId === task.id;
                            const due = formatDueLabel(task.dueDate, today);

                            return (
                                <div
                                    key={task.id}
                                    className="py-2.5 px-2 -mx-2 rounded-xl hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors duration-150 flex items-center justify-between gap-3 min-w-0"
                                >
                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={(e) => onToggleTaskStatus(e, task)}
                                            aria-pressed={isDone}
                                            aria-label={
                                                isDone
                                                    ? `Buka kembali tugas ${task.title}`
                                                    : `Tandai selesai tugas ${task.title}`
                                            }
                                            title={
                                                canUpdateTasks
                                                    ? isDone
                                                        ? 'Tandai belum selesai'
                                                        : 'Tandai selesai'
                                                    : 'Hanya baca'
                                            }
                                            style={
                                                isDone
                                                    ? {
                                                          backgroundColor: 'var(--sparc-brand-navy)',
                                                          borderColor: 'var(--sparc-brand-navy)',
                                                          color: 'var(--md-sys-color-on-primary)',
                                                      }
                                                    : undefined
                                            }
                                            className={cn(
                                                'w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer active:scale-90 disabled:opacity-50 disabled:cursor-not-allowed',
                                                DASHBOARD_FOCUS_RING,
                                                !isDone &&
                                                    'border-[var(--md-sys-color-outline)] bg-[var(--md-sys-color-surface)] text-transparent hover:border-[var(--sparc-brand-navy)]'
                                            )}
                                        >
                                            <Check
                                                className={cn(
                                                    'w-3.5 h-3.5',
                                                    isSaving && 'motion-safe:animate-pulse'
                                                )}
                                                aria-hidden="true"
                                            />
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => onSelectItem(task.parentItem)}
                                            className={cn(
                                                'min-w-0 flex-1 text-left rounded-md py-0.5 cursor-pointer active:opacity-85',
                                                DASHBOARD_FOCUS_RING
                                            )}
                                        >
                                            <span
                                                className={cn(
                                                    'block text-sm font-medium leading-snug line-clamp-1 [overflow-wrap:anywhere] min-w-0',
                                                    isDone
                                                        ? 'line-through text-[var(--md-sys-color-on-surface-muted)]'
                                                        : 'text-[var(--md-sys-color-on-surface)]'
                                                )}
                                            >
                                                {task.title}
                                            </span>
                                        </button>
                                    </div>

                                    <span
                                        className={cn(
                                            'text-xs font-medium tabular-nums whitespace-nowrap shrink-0',
                                            due.isOverdue && !isDone
                                                ? 'text-[var(--md-sys-color-error)] font-semibold'
                                                : 'text-[var(--md-sys-color-on-surface-muted)]'
                                        )}
                                    >
                                        {due.text}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            <div className="mt-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/55 flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                    {visibleTasks.filter((t) => t.status !== 'done').length.toLocaleString('id-ID')} aktif,{' '}
                    {allTasks.filter((t) => t.status === 'done').length.toLocaleString('id-ID')} selesai
                </span>
                <Link
                    href="/content?view=kanban"
                    className={cn(
                        'inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-on-surface)] hover:text-[var(--sparc-brand-blue)] transition-colors rounded-md px-1.5 py-1 active:opacity-85',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    <span>Semua tugas</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
            </div>
        </motion.section>
    );
};
