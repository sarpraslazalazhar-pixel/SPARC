import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    DndContext,
    DragOverlay,
    KeyboardSensor,
    MeasuringStrategy,
    PointerSensor,
    TouchSensor,
    closestCorners,
    pointerWithin,
    rectIntersection,
    useDroppable,
    useSensor,
    useSensors,
    type CollisionDetection,
    type DragEndEvent,
    type DragOverEvent,
    type DragStartEvent,
    type DropAnimation,
    type UniqueIdentifier,
} from '@dnd-kit/core';
import {
    SortableContext,
    arrayMove,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useReducedMotion } from 'framer-motion';
import {
    AlertCircle,
    Check,
    CheckSquare,
    ChevronLeft,
    ChevronRight,
    Copy,
    ExternalLink,
    FolderKanban,
    Link2,
    Lock,
    MessageSquare,
    MoreHorizontal,
    Plus,
    RotateCcw,
    Video,
} from 'lucide-react';
import { Button } from '@/Components/UI/Button';
import {
    DeadlineBadge,
    PlatformChip,
    PriorityBadge,
    WORKFLOW_STATUS_META,
    normalizeWorkflowStatus,
    type CanonicalWorkflowStatus,
} from '@/Components/UI/Semantics';
import { useToast } from '@/Components/UI/Toast';
import { safeExternalHref } from '@/lib/urlSafety';
import { cn } from '@/lib/utils';
import type { SparcContentItem, SparcTeamMember } from '@/types/sparc';

export const KANBAN_WORKFLOW_ORDER: readonly CanonicalWorkflowStatus[] = [
    'inbox',
    'briefing',
    'in_progress',
    'review_approval',
    'ready_to_publish',
    'published',
];

export interface KanbanMovePayload {
    cardId: string;
    fromStatus: CanonicalWorkflowStatus;
    toStatus: CanonicalWorkflowStatus;
    targetColumnVisibleIds: string[];
    targetColumnFullIds: string[];
}

export interface ContentKanbanBoardProps {
    allItems: SparcContentItem[];
    filteredItems: SparcContentItem[];
    today: string;
    team: SparcTeamMember[];
    canEdit: boolean;
    canApprove: boolean;
    canPublish?: boolean;
    currentRole?: string;
    hasActiveFilters: boolean;
    isLoading?: boolean;
    onOpenDetail: (id: string) => void;
    onQuickCreate: (status: CanonicalWorkflowStatus) => void;
    onQuickDuplicate: (id: string) => void;
    onMoveOrReorder: (payload: KanbanMovePayload) => void;
    onQuickStatusChange: (item: SparcContentItem, nextStatus: CanonicalWorkflowStatus) => void;
    onOpenPublishLink?: (item: SparcContentItem, targetColumnFullIds?: string[]) => void;
    onResetFilters: () => void;
}

type ColumnsMap = Record<CanonicalWorkflowStatus, string[]>;

export function sortColumnItems(list: SparcContentItem[]): SparcContentItem[] {
    return [...list].sort((a, b) => {
        const aHasOrder = a.kanbanOrder !== null && a.kanbanOrder !== undefined;
        const bHasOrder = b.kanbanOrder !== null && b.kanbanOrder !== undefined;
        if (aHasOrder && bHasOrder && a.kanbanOrder !== b.kanbanOrder) {
            return (a.kanbanOrder as number) - (b.kanbanOrder as number);
        }
        if (aHasOrder !== bHasOrder) {
            return aHasOrder ? -1 : 1;
        }
        const dateCmp = (a.publishDate || '').localeCompare(b.publishDate || '');
        if (dateCmp !== 0) {
            return dateCmp;
        }
        const aNum = Number(a.id);
        const bNum = Number(b.id);
        if (!Number.isNaN(aNum) && !Number.isNaN(bNum) && aNum !== bNum) {
            return aNum - bNum;
        }
        return String(a.id).localeCompare(String(b.id));
    });
}

function buildColumnsMap(items: SparcContentItem[]): ColumnsMap {
    const grouped: Record<CanonicalWorkflowStatus, SparcContentItem[]> = {
        inbox: [],
        briefing: [],
        in_progress: [],
        review_approval: [],
        ready_to_publish: [],
        published: [],
    };

    for (const item of items) {
        grouped[normalizeWorkflowStatus(item.status)].push(item);
    }

    return {
        inbox: sortColumnItems(grouped.inbox).map((i) => i.id),
        briefing: sortColumnItems(grouped.briefing).map((i) => i.id),
        in_progress: sortColumnItems(grouped.in_progress).map((i) => i.id),
        review_approval: sortColumnItems(grouped.review_approval).map((i) => i.id),
        ready_to_publish: sortColumnItems(grouped.ready_to_publish).map((i) => i.id),
        published: sortColumnItems(grouped.published).map((i) => i.id),
    };
}

function cloneColumnsMap(map: ColumnsMap): ColumnsMap {
    return {
        inbox: [...map.inbox],
        briefing: [...map.briefing],
        in_progress: [...map.in_progress],
        review_approval: [...map.review_approval],
        ready_to_publish: [...map.ready_to_publish],
        published: [...map.published],
    };
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) {
        return false;
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
            return false;
        }
    }
    return true;
}

function buildFullColumnOrderedIds(
    allItems: SparcContentItem[],
    toStatus: CanonicalWorkflowStatus,
    movedCardId: string,
    targetVisibleIds: string[]
): string[] {
    const existingInCol = sortColumnItems(
        allItems.filter(
            (item) => item.id !== movedCardId && normalizeWorkflowStatus(item.status) === toStatus
        )
    ).map((item) => item.id);

    const visibleSet = new Set(targetVisibleIds);
    const hasHiddenItems = existingInCol.some((id) => !visibleSet.has(id));
    if (!hasHiddenItems) {
        return targetVisibleIds;
    }

    // Keep hidden items anchored right after the visible card that preceded them
    const leadingHidden: string[] = [];
    const afterVisibleHidden = new Map<string, string[]>();
    let lastVisibleId: string | null = null;

    for (const id of existingInCol) {
        if (visibleSet.has(id)) {
            lastVisibleId = id;
        } else if (lastVisibleId === null) {
            leadingHidden.push(id);
        } else {
            const bucket = afterVisibleHidden.get(lastVisibleId) ?? [];
            bucket.push(id);
            afterVisibleHidden.set(lastVisibleId, bucket);
        }
    }

    const merged: string[] = [...leadingHidden];
    for (const id of targetVisibleIds) {
        if (!merged.includes(id)) {
            merged.push(id);
        }
        const trailingHidden = afterVisibleHidden.get(id);
        if (trailingHidden) {
            for (const hiddenId of trailingHidden) {
                if (!merged.includes(hiddenId)) {
                    merged.push(hiddenId);
                }
            }
        }
    }

    for (const id of existingInCol) {
        if (!visibleSet.has(id) && !merged.includes(id)) {
            merged.push(id);
        }
    }

    return merged;
}

function resolvePicAvatar(item: SparcContentItem, team: SparcTeamMember[] = []): string | null {
    if (item.picAvatar) {
        return item.picAvatar;
    }
    const matched = team.find(
        (m) => m.name.toLowerCase() === (item.picName || '').toLowerCase()
    );
    return matched?.avatar ?? null;
}

function getInitials(name?: string | null): string {
    const parts = (name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
        return 'SP';
    }
    if (parts.length === 1) {
        return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

const CardAvatar: React.FC<{
    name: string;
    src?: string | null;
}> = ({ name, src }) => {
    const [failed, setFailed] = useState(false);

    if (src && !failed) {
        return (
            <img
                src={src}
                alt={name}
                width={20}
                height={20}
                onError={() => setFailed(true)}
                className="w-5 h-5 rounded-full object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0"
            />
        );
    }

    return (
        <span
            aria-hidden="true"
            className="w-5 h-5 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-outline-variant)] text-[9px] font-semibold flex items-center justify-center shrink-0 select-none"
        >
            {getInitials(name)}
        </span>
    );
};

interface KanbanColumnShellProps {
    statusKey: CanonicalWorkflowStatus;
    count: number;
    isDraggingAny: boolean;
    isRestricted: boolean;
    isBlockedTarget: boolean;
    canAddCard: boolean;
    onQuickCreate: (status: CanonicalWorkflowStatus) => void;
    children: React.ReactNode;
}

const KanbanColumnShell: React.FC<KanbanColumnShellProps> = ({
    statusKey,
    count,
    isDraggingAny,
    isRestricted,
    isBlockedTarget,
    canAddCard,
    onQuickCreate,
    children,
}) => {
    const colId = `content-col-${statusKey}`;
    const { isOver, setNodeRef } = useDroppable({ id: colId });
    const meta = WORKFLOW_STATUS_META[statusKey];
    const StatusIcon = meta.icon;

    return (
        <section
            id={colId}
            ref={setNodeRef}
            aria-label={meta.label}
            className={cn(
                'w-[280px] sm:w-[288px] shrink-0 2xl:w-auto 2xl:flex-1 2xl:min-w-[236px] flex flex-col max-h-full rounded-xl bg-[var(--md-sys-color-surface-container-low)] dark:bg-[var(--md-sys-color-surface-container-lowest)] transition-colors duration-150',
                isOver && !isRestricted && 'ring-2 ring-[var(--md-sys-color-primary)]/70 bg-[var(--md-sys-color-primary-container)]/20',
                isBlockedTarget && 'ring-2 ring-[var(--md-sys-color-tertiary)]/75 bg-[var(--md-sys-color-tertiary-container)]/25',
                isDraggingAny && isRestricted && !isBlockedTarget && 'opacity-75'
            )}
        >
            {/* Sticky Column Header */}
            <header className="px-3 pt-2.5 pb-2 flex items-center justify-between gap-2 shrink-0">
                <div className="inline-flex items-center gap-1.5 min-w-0">
                    <StatusIcon
                        className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)] shrink-0"
                        aria-hidden="true"
                    />
                    <h2 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                        {meta.label}
                    </h2>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {isDraggingAny && isRestricted && (
                        <span
                            title="Tahap ini memerlukan otorisasi peran"
                            className="inline-flex items-center text-[var(--md-sys-color-on-surface-muted)]"
                        >
                            <Lock className="w-3 h-3" aria-hidden="true" />
                        </span>
                    )}
                    <span className="sparc-code-id tabular-nums text-[11px] font-semibold px-1.5 py-0.5 leading-none rounded-md bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]">
                        {count}
                    </span>
                </div>
            </header>

            {/* Vertically Scrollable Cards Area */}
            <div className="flex-1 min-h-0 overflow-y-auto trello-col-scroll px-2 pb-1.5 space-y-2 flex flex-col">
                {children}
            </div>

            {/* Trello-style Column Footer */}
            {canAddCard && (
                <div className="px-2 pb-2 pt-1 shrink-0">
                    <button
                        type="button"
                        onClick={() => onQuickCreate(statusKey)}
                        className="w-full h-8 px-2.5 rounded-lg text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] inline-flex items-center gap-1.5 transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] cursor-pointer active:opacity-85"
                    >
                        <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Tambah kartu</span>
                    </button>
                </div>
            )}
        </section>
    );
};

interface SortableTrelloCardProps {
    item: SparcContentItem;
    canDrag: boolean;
    onOpenDetail: (id: string) => void;
    children: React.ReactNode;
}

const SortableTrelloCard: React.FC<SortableTrelloCardProps> = ({
    item,
    canDrag,
    onOpenDetail,
    children,
}) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({
        id: item.id,
        disabled: !canDrag,
    });

    const style: React.CSSProperties = {
        transform: CSS.Translate.toString(transform),
        transition,
    };

    const canonical = normalizeWorkflowStatus(item.status);

    const interactiveProps = canDrag
        ? { ...attributes, ...listeners }
        : {
              role: 'button' as const,
              tabIndex: 0,
              onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      onOpenDetail(item.id);
                  }
              },
          };

    return (
        <div
            id={item.id}
            ref={setNodeRef}
            style={style}
            data-kanban-card="true"
            {...interactiveProps}
            aria-label={`${item.title}, tahap ${WORKFLOW_STATUS_META[canonical].label}`}
            onClick={() => {
                if (!isDragging) {
                    onOpenDetail(item.id);
                }
            }}
            className={cn(
                'rounded-xl focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] focus-visible:transition-none touch-manipulation select-none',
                canDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                isDragging &&
                    'border-2 border-dashed border-[var(--md-sys-color-primary)]/45 bg-[var(--md-sys-color-primary-container)]/35'
            )}
        >
            <div className={cn(isDragging && 'invisible pointer-events-none')}>
                {children}
            </div>
        </div>
    );
};

export const ContentKanbanBoard: React.FC<ContentKanbanBoardProps> = ({
    allItems,
    filteredItems,
    today,
    team,
    canEdit,
    canApprove,
    canPublish,
    hasActiveFilters,
    isLoading = false,
    onOpenDetail,
    onQuickCreate,
    onQuickDuplicate,
    onMoveOrReorder,
    onQuickStatusChange,
    onOpenPublishLink,
    onResetFilters,
}) => {
    const shouldReduceMotion = useReducedMotion();
    const { error: toastError } = useToast();

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 5,
            },
        }),
        useSensor(TouchSensor, {
            activationConstraint: {
                delay: 180,
                tolerance: 6,
            },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    );

    const [columnsState, setColumnsState] = useState<ColumnsMap>(() =>
        buildColumnsMap(filteredItems)
    );
    const columnsRef = useRef<ColumnsMap>(columnsState);
    columnsRef.current = columnsState;

    const [activeDragId, setActiveDragId] = useState<string | null>(null);
    const [activeOriginStatus, setActiveOriginStatus] = useState<CanonicalWorkflowStatus | null>(
        null
    );
    const [activeCardWidth, setActiveCardWidth] = useState<number>(272);
    const [blockedDropCol, setBlockedDropCol] = useState<CanonicalWorkflowStatus | null>(null);

    const originStatusRef = useRef<CanonicalWorkflowStatus | null>(null);
    const preDragColumnsRef = useRef<ColumnsMap | null>(null);
    const lastOverIdRef = useRef<UniqueIdentifier | null>(null);
    const lastTransferRef = useRef<{ col: CanonicalWorkflowStatus; overId: string } | null>(null);

    useEffect(() => {
        if (activeDragId !== null) {
            return;
        }
        const nextMap = buildColumnsMap(filteredItems);
        columnsRef.current = nextMap;
        setColumnsState(nextMap);
    }, [filteredItems, activeDragId]);

    const itemById = useMemo(() => {
        const map = new Map<string, SparcContentItem>();
        for (const item of allItems) {
            map.set(item.id, item);
        }
        for (const item of filteredItems) {
            map.set(item.id, item);
        }
        return map;
    }, [allItems, filteredItems]);

    const activeDragItem = activeDragId ? itemById.get(activeDragId) ?? null : null;

    const canPublishStatus = canPublish ?? canEdit;
    const canDragAny = canEdit || canApprove || canPublishStatus;

    const canDropToColumn = useCallback(
        (
            targetStatus: CanonicalWorkflowStatus,
            originStatus?: CanonicalWorkflowStatus | null
        ): boolean => {
            if (!canDragAny) {
                return false;
            }
            if (originStatus && targetStatus === originStatus) {
                return true;
            }
            if (targetStatus === 'ready_to_publish' && !canApprove) {
                return false;
            }
            if (targetStatus === 'published' && !canPublishStatus) {
                return false;
            }
            return true;
        },
        [canDragAny, canApprove, canPublishStatus]
    );

    const resolveColumnFromOverId = useCallback(
        (overId: string, cols: ColumnsMap): CanonicalWorkflowStatus | null => {
            if (overId.startsWith('content-col-')) {
                const suffix = overId.replace('content-col-', '');
                return KANBAN_WORKFLOW_ORDER.includes(suffix as CanonicalWorkflowStatus)
                    ? (suffix as CanonicalWorkflowStatus)
                    : null;
            }
            for (const statusKey of KANBAN_WORKFLOW_ORDER) {
                if (cols[statusKey].includes(overId)) {
                    return statusKey;
                }
            }
            return null;
        },
        []
    );

    const trelloCollisionDetection: CollisionDetection = useCallback((args) => {
        const pointerCollisions = pointerWithin(args);
        if (pointerCollisions.length > 0) {
            const cardHits = pointerCollisions.filter(
                (c) => !String(c.id).startsWith('content-col-')
            );
            if (cardHits.length > 0) {
                lastOverIdRef.current = cardHits[0].id;
                return [cardHits[0]];
            }
            const colHit = pointerCollisions.find((c) =>
                String(c.id).startsWith('content-col-')
            );
            if (colHit) {
                lastOverIdRef.current = colHit.id;
                return [colHit];
            }
        }

        const rectCollisions = rectIntersection(args);
        if (rectCollisions.length > 0) {
            const cardHits = rectCollisions.filter(
                (c) => !String(c.id).startsWith('content-col-')
            );
            if (cardHits.length > 0) {
                const cardIdSet = new Set(cardHits.map((c) => c.id));
                const scopedContainers = args.droppableContainers.filter((dc) =>
                    cardIdSet.has(dc.id)
                );
                const best = closestCorners({
                    ...args,
                    droppableContainers: scopedContainers,
                });
                if (best.length > 0) {
                    lastOverIdRef.current = best[0].id;
                    return [best[0]];
                }
            }
            const colHit = rectCollisions.find((c) =>
                String(c.id).startsWith('content-col-')
            );
            if (colHit) {
                lastOverIdRef.current = colHit.id;
                return [colHit];
            }
        }

        const cornerHits = closestCorners(args);
        if (cornerHits.length > 0) {
            lastOverIdRef.current = cornerHits[0].id;
            return [cornerHits[0]];
        }

        return lastOverIdRef.current ? [{ id: lastOverIdRef.current }] : [];
    }, []);

    const handleDragStart = (event: DragStartEvent) => {
        const id = String(event.active.id);
        const startCol = resolveColumnFromOverId(id, columnsRef.current);
        preDragColumnsRef.current = cloneColumnsMap(columnsRef.current);
        originStatusRef.current = startCol;
        lastOverIdRef.current = null;
        lastTransferRef.current = null;
        setBlockedDropCol(null);
        setActiveOriginStatus(startCol);
        setActiveDragId(id);

        const initialWidth = event.active.rect.current.initial?.width;
        setActiveCardWidth(initialWidth && initialWidth > 0 ? Math.round(initialWidth) : 272);
    };

    const handleDragOver = (event: DragOverEvent) => {
        const { active, over } = event;
        if (!over) {
            if (blockedDropCol !== null) {
                setBlockedDropCol(null);
            }
            return;
        }

        const activeId = String(active.id);
        const overId = String(over.id);
        if (activeId === overId) {
            if (blockedDropCol !== null) {
                setBlockedDropCol(null);
            }
            return;
        }

        const currentCols = columnsRef.current;
        const activeCol = resolveColumnFromOverId(activeId, currentCols);
        const overCol = resolveColumnFromOverId(overId, currentCols);
        if (!activeCol || !overCol) {
            return;
        }

        if (!canDropToColumn(overCol, originStatusRef.current)) {
            if (blockedDropCol !== overCol) {
                setBlockedDropCol(overCol);
            }
            return;
        }

        if (blockedDropCol !== null) {
            setBlockedDropCol(null);
        }

        if (activeCol === overCol) {
            // Once the pointer leaves the initial transfer target card, allow subsequent intra-column swaps
            if (
                lastTransferRef.current &&
                (lastTransferRef.current.col !== overCol || lastTransferRef.current.overId !== overId)
            ) {
                lastTransferRef.current = null;
            }
            return;
        }

        const sourceList = currentCols[activeCol].filter((id) => id !== activeId);
        const targetList = currentCols[overCol].filter((id) => id !== activeId);

        let insertIndex: number;
        if (overId.startsWith('content-col-')) {
            insertIndex = targetList.length;
        } else {
            const overIndex = targetList.indexOf(overId);
            const translatedRect = active.rect.current.translated;
            const isBelowOverItem =
                translatedRect !== null &&
                translatedRect.top > over.rect.top + over.rect.height / 2;
            insertIndex =
                overIndex >= 0 ? overIndex + (isBelowOverItem ? 1 : 0) : targetList.length;
        }

        const nextTargetList = [...targetList];
        nextTargetList.splice(insertIndex, 0, activeId);

        const nextCols: ColumnsMap = {
            ...currentCols,
            [activeCol]: sourceList,
            [overCol]: nextTargetList,
        };

        lastTransferRef.current = { col: overCol, overId };
        columnsRef.current = nextCols;
        setColumnsState(nextCols);
    };

    const handleDragCancel = () => {
        if (preDragColumnsRef.current) {
            const restored = cloneColumnsMap(preDragColumnsRef.current);
            columnsRef.current = restored;
            setColumnsState(restored);
        }
        preDragColumnsRef.current = null;
        originStatusRef.current = null;
        lastOverIdRef.current = null;
        lastTransferRef.current = null;
        setBlockedDropCol(null);
        setActiveOriginStatus(null);
        setActiveDragId(null);
    };

    const handleDragEnd = (event: DragEndEvent) => {
        const originStatus = originStatusRef.current;
        const preDrag = preDragColumnsRef.current;
        const lastTransfer = lastTransferRef.current;
        const snapshotCols = cloneColumnsMap(columnsRef.current);

        preDragColumnsRef.current = null;
        originStatusRef.current = null;
        lastOverIdRef.current = null;
        lastTransferRef.current = null;
        setBlockedDropCol(null);
        setActiveOriginStatus(null);
        setActiveDragId(null);

        const { active, over } = event;
        if (!over || !originStatus || !preDrag) {
            if (preDrag) {
                columnsRef.current = preDrag;
                setColumnsState(preDrag);
            }
            return;
        }

        const activeId = String(active.id);
        const overId = String(over.id);
        const overCol = resolveColumnFromOverId(overId, snapshotCols);
        if (!overCol) {
            columnsRef.current = preDrag;
            setColumnsState(preDrag);
            return;
        }

        if (!canDropToColumn(overCol, originStatus)) {
            columnsRef.current = preDrag;
            setColumnsState(preDrag);
            if (overCol === 'ready_to_publish') {
                toastError(
                    'Perpindahan Tahap Dibatasi',
                    'Tahap "Siap Tayang" memerlukan persetujuan Kepala HUMAS atau Administrator.'
                );
            } else if (overCol === 'published') {
                toastError(
                    'Perpindahan Tahap Dibatasi',
                    'Tahap "Published" hanya dapat ditandai oleh Creator, Kepala HUMAS, atau Administrator.'
                );
            }
            return;
        }

        const currentActiveCol = resolveColumnFromOverId(activeId, snapshotCols);
        let nextTargetIds = [...snapshotCols[overCol]];
        const statusChanged = originStatus !== overCol;

        if (currentActiveCol && currentActiveCol !== overCol) {
            nextTargetIds = nextTargetIds.filter((id) => id !== activeId);
            if (overId.startsWith('content-col-')) {
                nextTargetIds.push(activeId);
            } else {
                const overIdx = nextTargetIds.indexOf(overId);
                const translatedRect = active.rect.current.translated;
                const isBelowOverItem =
                    translatedRect !== null &&
                    translatedRect.top > over.rect.top + over.rect.height / 2;
                const insertAt = overIdx >= 0 ? overIdx + (isBelowOverItem ? 1 : 0) : nextTargetIds.length;
                nextTargetIds.splice(insertAt, 0, activeId);
            }
        } else if (currentActiveCol === overCol) {
            if (statusChanged) {
                // Keep exact midpoint insertion placed by handleDragOver unless pointer moved to a different card
                const isSameTransferTarget =
                    lastTransfer !== null &&
                    lastTransfer.col === overCol &&
                    lastTransfer.overId === overId;
                if (!overId.startsWith('content-col-') && overId !== activeId && !isSameTransferTarget) {
                    const oldIndex = nextTargetIds.indexOf(activeId);
                    const newIndex = nextTargetIds.indexOf(overId);
                    if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
                        nextTargetIds = arrayMove(nextTargetIds, oldIndex, newIndex);
                    }
                }
            } else if (overId.startsWith('content-col-')) {
                const oldIndex = nextTargetIds.indexOf(activeId);
                const lastCardId = nextTargetIds[nextTargetIds.length - 1];
                const lastCardEl = lastCardId ? document.getElementById(lastCardId) : null;
                const lastCardRect = lastCardEl?.getBoundingClientRect();
                const translatedRect = active.rect.current.translated;
                const draggedBelowLastCard =
                    lastCardRect !== undefined &&
                    translatedRect !== null &&
                    translatedRect.top + translatedRect.height / 2 > lastCardRect.bottom;
                if (draggedBelowLastCard && oldIndex !== -1 && oldIndex !== nextTargetIds.length - 1) {
                    nextTargetIds = arrayMove(nextTargetIds, oldIndex, nextTargetIds.length - 1);
                }
            } else {
                const oldIndex = nextTargetIds.indexOf(activeId);
                const newIndex = nextTargetIds.indexOf(overId);
                if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
                    nextTargetIds = arrayMove(nextTargetIds, oldIndex, newIndex);
                }
            }
        }

        const orderChanged = !arraysEqual(preDrag[overCol], nextTargetIds);

        if (!statusChanged && !orderChanged) {
            columnsRef.current = preDrag;
            setColumnsState(preDrag);
            return;
        }

        const targetColumnFullIds = buildFullColumnOrderedIds(
            allItems,
            overCol,
            activeId,
            nextTargetIds
        );

        const draggedItem = itemById.get(activeId);
        if (
            statusChanged &&
            overCol === 'published' &&
            draggedItem &&
            !safeExternalHref(draggedItem.publishedUrl) &&
            onOpenPublishLink
        ) {
            columnsRef.current = preDrag;
            setColumnsState(preDrag);
            onOpenPublishLink(draggedItem, targetColumnFullIds);
            return;
        }

        const committed: ColumnsMap = {
            ...snapshotCols,
            [overCol]: nextTargetIds,
        };
        if (statusChanged && currentActiveCol && currentActiveCol !== overCol) {
            committed[currentActiveCol] = committed[currentActiveCol].filter(
                (id) => id !== activeId
            );
        }
        columnsRef.current = committed;
        setColumnsState(committed);

        onMoveOrReorder({
            cardId: activeId,
            fromStatus: originStatus,
            toStatus: overCol,
            targetColumnVisibleIds: nextTargetIds,
            targetColumnFullIds,
        });
    };

    // Horizontal board overflow, edge chevrons & empty-canvas drag-to-pan
    const boardScrollRef = useRef<HTMLDivElement | null>(null);
    const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });
    const [isPanning, setIsPanning] = useState(false);

    const updateScrollEdges = useCallback(() => {
        const el = boardScrollRef.current;
        if (!el) {
            setScrollEdges({ left: false, right: false });
            return;
        }
        const left = el.scrollLeft > 4;
        const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
        setScrollEdges((prev) =>
            prev.left === left && prev.right === right ? prev : { left, right }
        );
    }, []);

    useEffect(() => {
        updateScrollEdges();
        const el = boardScrollRef.current;
        if (!el) {
            return;
        }
        const ro = new ResizeObserver(updateScrollEdges);
        ro.observe(el);
        window.addEventListener('resize', updateScrollEdges);
        return () => {
            ro.disconnect();
            window.removeEventListener('resize', updateScrollEdges);
        };
    }, [updateScrollEdges, filteredItems.length, isLoading]);

    const scrollBoardBy = (dx: number) => {
        boardScrollRef.current?.scrollBy({ left: dx, behavior: shouldReduceMotion ? 'auto' : 'smooth' });
    };

    const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (activeDragId !== null || e.button !== 0 || e.pointerType !== 'mouse') {
            return;
        }
        const target = e.target as HTMLElement | null;
        if (
            !target ||
            target.closest(
                '[data-kanban-card="true"], button, a, input, select, textarea, [role="button"], [role="menuitem"]'
            )
        ) {
            return;
        }
        const el = boardScrollRef.current;
        if (!el || el.scrollWidth <= el.clientWidth + 4) {
            return;
        }

        const startX = e.clientX;
        const startScrollLeft = el.scrollLeft;
        let moved = false;

        const onPointerMove = (moveEvent: PointerEvent) => {
            const deltaX = moveEvent.clientX - startX;
            if (!moved && Math.abs(deltaX) > 3) {
                moved = true;
                setIsPanning(true);
            }
            if (moved) {
                el.scrollLeft = startScrollLeft - deltaX;
            }
        };

        const onPointerUp = () => {
            setIsPanning(false);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerUp);
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);
    };

    const dropAnimationConfig: DropAnimation | null = shouldReduceMotion
        ? null
        : {
              duration: 180,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          };

    const renderCardBody = (item: SparcContentItem, isOverlay = false) => {
        const canonical = normalizeWorkflowStatus(item.status);
        const isDone = canonical === 'published';
        const showPriority = item.priority === 'critical' || item.priority === 'tinggi';
        const doneTasks = item.tasks?.filter((t) => t.status === 'done').length ?? 0;
        const totalTasks = item.tasks?.length ?? 0;
        const revisionCount = item.comments?.filter((c) => c.isRevisionNote).length ?? 0;
        const safeDesignUrl = safeExternalHref(item.resultDesignUrl);

        const contextText = item.revisionNote
            ? `Revisi: ${item.revisionNote}`
            : item.requesterName
              ? `Pemohon: ${item.requesterName}`
              : item.activityTitle || null;

        return (
            <div
                className={cn(
                    'trello-kanban-card rounded-xl p-3 space-y-2 group',
                    isOverlay && 'trello-drag-overlay cursor-grabbing'
                )}
            >
                {/* Row 1: Priority (when high/critical) + Platform + ID + Quick Menu */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        {showPriority && <PriorityBadge priority={item.priority} compact />}
                        <PlatformChip platform={item.platform} format={item.format} compact />
                        <span className="sparc-code-id tabular-nums text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)] truncate">
                            {item.contentId}
                        </span>
                    </div>

                    {!isOverlay && (
                        <DropdownMenu.Root>
                            <DropdownMenu.Trigger asChild>
                                <button
                                    type="button"
                                    aria-label={`Aksi kartu ${item.contentId}`}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onKeyDown={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                    className="w-7 h-7 -mr-1 rounded-lg inline-flex items-center justify-center text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] opacity-75 group-hover:opacity-100 focus-visible:opacity-100 transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] cursor-pointer shrink-0"
                                >
                                    <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                                </button>
                            </DropdownMenu.Trigger>

                            <DropdownMenu.Portal>
                                <DropdownMenu.Content
                                    align="end"
                                    sideOffset={4}
                                    onClick={(e) => e.stopPropagation()}
                                    className="z-50 min-w-48 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] p-1.5 shadow-[var(--md-elevation-3)] outline-none"
                                >
                                    <DropdownMenu.Item
                                        onSelect={() => onOpenDetail(item.id)}
                                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] focus:bg-[var(--md-sys-color-surface-container)] cursor-pointer outline-none"
                                    >
                                        <span>Buka rincian</span>
                                    </DropdownMenu.Item>

                                    {safeDesignUrl && (
                                        <DropdownMenu.Item asChild>
                                            <a
                                                href={safeDesignUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container)] focus:bg-[var(--md-sys-color-surface-container)] cursor-pointer outline-none"
                                            >
                                                <span>Lihat video atau desain</span>
                                                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                            </a>
                                        </DropdownMenu.Item>
                                    )}

                                    {canEdit && (
                                        <DropdownMenu.Item
                                            onSelect={() => onQuickDuplicate(item.id)}
                                            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] focus:bg-[var(--md-sys-color-surface-container)] cursor-pointer outline-none"
                                        >
                                            <Copy className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)]" aria-hidden="true" />
                                            <span>Duplikat</span>
                                        </DropdownMenu.Item>
                                    )}

                                    {canDragAny && (
                                        <>
                                            <DropdownMenu.Separator className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]/70" />
                                            <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--md-sys-color-on-surface-muted)]">
                                                Pindah ke tahap
                                            </div>
                                            {KANBAN_WORKFLOW_ORDER.map((statusKey) => {
                                                const meta = WORKFLOW_STATUS_META[statusKey];
                                                const Icon = meta.icon;
                                                const isCurrent = canonical === statusKey;
                                                const allowed = canDropToColumn(statusKey);

                                                return (
                                                    <DropdownMenu.Item
                                                        key={statusKey}
                                                        disabled={!allowed || isCurrent}
                                                        onSelect={() => onQuickStatusChange(item, statusKey)}
                                                        className={cn(
                                                            'flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs outline-none transition-colors',
                                                            isCurrent
                                                                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold'
                                                                : allowed
                                                                  ? 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] focus:bg-[var(--md-sys-color-surface-container)] cursor-pointer'
                                                                  : 'text-[var(--md-sys-color-on-surface-disabled)] opacity-55 cursor-not-allowed'
                                                        )}
                                                    >
                                                        <span className="flex items-center gap-2 min-w-0">
                                                            <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
                                                            <span className="truncate">{meta.label}</span>
                                                        </span>
                                                        {isCurrent ? (
                                                            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                                        ) : !allowed ? (
                                                            <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                        ) : null}
                                                    </DropdownMenu.Item>
                                                );
                                            })}
                                        </>
                                    )}
                                </DropdownMenu.Content>
                            </DropdownMenu.Portal>
                        </DropdownMenu.Root>
                    )}
                </div>

                {/* Row 2: Crisp Title + Optional Quiet Context Line */}
                <div className="space-y-1 min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--md-sys-color-on-surface)] leading-snug line-clamp-2 [overflow-wrap:break-word]">
                        {item.title}
                    </p>
                    {contextText && (
                        <p
                            title={contextText}
                            className={cn(
                                'text-[11px] truncate flex items-center gap-1',
                                item.revisionNote
                                    ? 'text-[var(--md-sys-color-tertiary)] font-medium'
                                    : 'text-[var(--md-sys-color-on-surface-muted)]'
                            )}
                        >
                            {item.revisionNote && (
                                <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                            )}
                            <span className="truncate">{contextText}</span>
                        </p>
                    )}
                </div>

                {/* Row 3: Deadline, Counts & PIC Avatar */}
                <div className="pt-1 flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <DeadlineBadge
                            date={
                                canonical === 'ready_to_publish' || canonical === 'published'
                                    ? item.publishDate
                                    : item.productionDeadline
                            }
                            kind={
                                canonical === 'ready_to_publish' || canonical === 'published'
                                    ? 'publish'
                                    : 'production'
                            }
                            isDone={isDone}
                            todayStr={today}
                        />
                        {item.isCarryOver && (
                            <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] whitespace-nowrap">
                                Bulan lalu
                            </span>
                        )}
                        {totalTasks > 0 && (
                            <span
                                title="Progres sub-tugas produksi"
                                className="tabular-nums inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)]"
                            >
                                <CheckSquare className="w-3 h-3 shrink-0" aria-hidden="true" />
                                {doneTasks}/{totalTasks}
                            </span>
                        )}
                        {revisionCount > 0 && (
                            <span
                                title={`${revisionCount} catatan revisi`}
                                className="tabular-nums inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--md-sys-color-tertiary)]"
                            >
                                <MessageSquare className="w-3 h-3 shrink-0" aria-hidden="true" />
                                {revisionCount}
                            </span>
                        )}
                        {safeDesignUrl && !isOverlay && (
                            <a
                                href={safeDesignUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                                aria-label={`Buka hasil video atau desain ${item.contentId}`}
                                title="Buka hasil video atau desain"
                                className="inline-flex items-center text-[var(--md-sys-color-primary)] hover:opacity-80 rounded p-0.5 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] focus-visible:transition-none"
                            >
                                <Video className="w-3.5 h-3.5" aria-hidden="true" />
                            </a>
                        )}
                        {(canonical === 'ready_to_publish' || canonical === 'published') &&
                            !safeExternalHref(item.publishedUrl) &&
                            (canPublishStatus && onOpenPublishLink && !isOverlay ? (
                                <button
                                    type="button"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onKeyDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenPublishLink(item);
                                    }}
                                    title="Klik untuk melampirkan tautan publikasi"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] hover:opacity-90 active:opacity-80 disabled:opacity-50 cursor-pointer whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] focus-visible:transition-none"
                                >
                                    <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>Menunggu Link</span>
                                </button>
                            ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] whitespace-nowrap">
                                    <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>Menunggu Link</span>
                                </span>
                            ))}
                    </div>

                    <div
                        title={
                            item.picName && item.picName !== 'Belum Ditugaskan'
                                ? `PIC: ${item.picName}`
                                : 'Belum ada PIC'
                        }
                        className="inline-flex items-center gap-1.5 shrink-0"
                    >
                        {item.picName && item.picName !== 'Belum Ditugaskan' ? (
                            <>
                                <CardAvatar
                                    name={item.picName}
                                    src={resolvePicAvatar(item, team)}
                                />
                                <span className="max-w-[72px] truncate text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                    {item.picName.trim().split(/\s+/)[0]}
                                </span>
                            </>
                        ) : (
                            <span className="text-[11px] font-medium text-[var(--md-sys-color-tertiary)]">
                                Tanpa PIC
                            </span>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    if (isLoading) {
        return (
            <div
                aria-busy="true"
                aria-label="Memuat papan rencana konten"
                className="trello-board-scroll flex flex-nowrap gap-3 overflow-x-auto overflow-y-hidden pb-3 items-stretch h-[calc(100dvh-14.25rem)] min-h-[480px]"
            >
                {KANBAN_WORKFLOW_ORDER.map((statusKey) => (
                    <div
                        key={statusKey}
                        className="w-[280px] sm:w-[288px] shrink-0 2xl:w-auto 2xl:flex-1 2xl:min-w-[236px] rounded-xl bg-[var(--md-sys-color-surface-container-low)] dark:bg-[var(--md-sys-color-surface-container-lowest)] p-3 space-y-2.5"
                    >
                        <div className="h-4 w-28 rounded shimmer-placeholder" />
                        <div className="h-24 rounded-xl shimmer-placeholder" />
                        <div className="h-24 rounded-xl shimmer-placeholder" />
                        <div className="h-20 rounded-xl shimmer-placeholder" />
                    </div>
                ))}
            </div>
        );
    }

    if (allItems.length > 0 && filteredItems.length === 0 && hasActiveFilters) {
        return (
            <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] p-12 text-center space-y-3">
                <FolderKanban
                    className="w-9 h-9 text-[var(--md-sys-color-on-surface-muted)] mx-auto"
                    aria-hidden="true"
                />
                <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                    Tidak ada kartu konten yang sesuai filter
                </p>
                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] max-w-md mx-auto leading-relaxed">
                    Sesuaikan kata kunci pencarian atau atur ulang filter untuk menampilkan seluruh kartu pada bulan ini.
                </p>
                <div className="pt-1 flex items-center justify-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="md"
                        icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                        onClick={onResetFilters}
                    >
                        Reset filter
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="relative min-w-0">
            {/* Subtle Floating Horizontal Scroll Chevrons when Board Overflows */}
            {scrollEdges.left && !activeDragId && (
                <button
                    type="button"
                    aria-label="Geser papan ke kiri"
                    onClick={() => scrollBoardBy(-320)}
                    className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full items-center justify-center bg-[var(--md-sys-color-surface)]/95 dark:bg-[var(--md-sys-color-surface-container-high)]/95 border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-2)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] active:scale-95"
                >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
            )}
            {scrollEdges.right && !activeDragId && (
                <button
                    type="button"
                    aria-label="Geser papan ke kanan"
                    onClick={() => scrollBoardBy(320)}
                    className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full items-center justify-center bg-[var(--md-sys-color-surface)]/95 dark:bg-[var(--md-sys-color-surface-container-high)]/95 border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] shadow-[var(--md-elevation-2)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer transition-colors focus-visible:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] active:scale-95"
                >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
            )}

            <DndContext
                sensors={sensors}
                collisionDetection={trelloCollisionDetection}
                measuring={{
                    droppable: {
                        strategy: MeasuringStrategy.Always,
                    },
                }}
                autoScroll={{
                    enabled: true,
                    threshold: { x: 0.16, y: 0.15 },
                    acceleration: 12,
                }}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDragEnd={handleDragEnd}
                onDragCancel={handleDragCancel}
            >
                <div
                    ref={boardScrollRef}
                    onScroll={updateScrollEdges}
                    onPointerDown={handleBoardPointerDown}
                    className={cn(
                        'trello-board-scroll flex flex-nowrap gap-3 overflow-x-auto overflow-y-hidden pb-3 items-stretch h-[calc(100dvh-14.25rem)] min-h-[480px] overscroll-x-contain',
                        isPanning ? 'cursor-grabbing select-none' : 'cursor-default'
                    )}
                >
                    {KANBAN_WORKFLOW_ORDER.map((statusKey) => {
                        const colIds = columnsState[statusKey];
                        const isRestricted = !canDropToColumn(statusKey, activeOriginStatus);
                        const isBlockedTarget = blockedDropCol === statusKey;

                        return (
                            <KanbanColumnShell
                                key={statusKey}
                                statusKey={statusKey}
                                count={colIds.length}
                                isDraggingAny={activeDragId !== null}
                                isRestricted={isRestricted}
                                isBlockedTarget={isBlockedTarget}
                                canAddCard={canEdit && canDropToColumn(statusKey)}
                                onQuickCreate={onQuickCreate}
                            >
                                <SortableContext
                                    items={colIds}
                                    strategy={verticalListSortingStrategy}
                                >
                                    {colIds.map((id) => {
                                        const cardItem = itemById.get(id);
                                        if (!cardItem) {
                                            return null;
                                        }
                                        return (
                                            <SortableTrelloCard
                                                key={id}
                                                item={cardItem}
                                                canDrag={canDragAny}
                                                onOpenDetail={onOpenDetail}
                                            >
                                                {renderCardBody(cardItem, false)}
                                            </SortableTrelloCard>
                                        );
                                    })}

                                    {colIds.length === 0 && (
                                        <div
                                            className={cn(
                                                'flex-1 min-h-[140px] flex items-center justify-center rounded-lg border border-dashed p-4 text-center text-xs transition-colors',
                                                isBlockedTarget
                                                    ? 'border-[var(--md-sys-color-tertiary)] text-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)]/20'
                                                    : 'border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-muted)]'
                                            )}
                                        >
                                            {activeDragId
                                                ? isRestricted
                                                    ? 'Tahap memerlukan otorisasi peran'
                                                    : 'Lepaskan kartu di sini'
                                                : 'Tarik kartu ke tahap ini'}
                                        </div>
                                    )}
                                </SortableContext>
                            </KanbanColumnShell>
                        );
                    })}
                </div>

                <DragOverlay dropAnimation={dropAnimationConfig}>
                    {activeDragItem ? (
                        <div style={{ width: activeCardWidth }}>
                            {renderCardBody(activeDragItem, true)}
                        </div>
                    ) : null}
                </DragOverlay>
            </DndContext>
        </div>
    );
};
