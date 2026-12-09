import { router } from '@inertiajs/react';
import {
    normalizeWorkflowStatus,
    type CanonicalWorkflowStatus,
} from '@/Components/UI/Semantics';
import type { SparcContentItem } from '@/types/sparc';

export interface KanbanWorkspaceBadges {
    incoming: number;
    readyToPublish: number;
    reviewApproval: number;
    unrepliedComments?: number;
}

export interface KanbanNotificationItem {
    id: string;
    type: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message: string;
    actionUrl?: string;
    createdAt: string;
    timeLabel?: string;
    readAt: string | null;
}

export interface KanbanWorkspaceNotifications {
    unreadCount: number;
    items: KanbanNotificationItem[];
    serverTime: string;
}

export interface KanbanOptimisticPatch {
    cardId: string;
    toStatus: CanonicalWorkflowStatus;
    orderedIds?: string[];
}

export interface EnqueueKanbanMutationInput {
    url: string;
    method?: 'PATCH' | 'POST';
    payload: {
        status: CanonicalWorkflowStatus;
        ordered_ids?: string[];
        [key: string]: unknown;
    };
    patch: KanbanOptimisticPatch;
    errorTitle: string;
    errorFallback: string;
}

export type KanbanQueueEvent =
    | {
          type: 'success';
          cardId: string;
          patch: KanbanOptimisticPatch;
          workspaceBadges?: KanbanWorkspaceBadges;
          workspaceNotifications?: KanbanWorkspaceNotifications;
      }
    | {
          type: 'error';
          cardId: string;
          title: string;
          message: string;
      }
    | {
          type: 'drained';
      }
    | {
          type: 'state';
      };

type KanbanQueueListener = (event: KanbanQueueEvent) => void;

interface QueuedKanbanJob {
    id: number;
    url: string;
    method: 'PATCH' | 'POST';
    payload: EnqueueKanbanMutationInput['payload'];
    patch: KanbanOptimisticPatch;
    errorTitle: string;
    errorFallback: string;
    enqueuedAt: number;
}

interface CompletedKanbanPatch {
    id: number;
    patch: KanbanOptimisticPatch;
    completedAt: number;
}

interface KanbanMutationSuccessResponse {
    ok?: boolean;
    id?: string;
    status?: string;
    publishedUrl?: string | null;
    workspaceBadges?: KanbanWorkspaceBadges;
    workspaceNotifications?: KanbanWorkspaceNotifications;
}

interface LaravelValidationErrorPayload {
    message?: string;
    errors?: Record<string, string | string[]>;
}

const COMPLETED_PATCH_MAX_AGE_MS = 15_000;
const KEEPALIVE_MAX_BYTES = 60_000;

let nextJobSeq = 0;
const pendingQueue: QueuedKanbanJob[] = [];
let inFlightJob: QueuedKanbanJob | null = null;
let completedPatches: CompletedKanbanPatch[] = [];
let isProcessing = false;
let isPageUnloading = false;
let activeOverlapGets = 0;
let reconciliationPending = false;

const listeners = new Set<KanbanQueueListener>();

function emit(event: KanbanQueueEvent): void {
    for (const listener of listeners) {
        try {
            listener(event);
        } catch {
            // Listener isolation prevents one page subscriber from breaking queue flush
        }
    }
}

function resolveXsrfToken(): string {
    if (typeof document === 'undefined') {
        return '';
    }
    const cookieMatch = document.cookie.match(/XSRF-TOKEN=([^;]+)/);
    if (cookieMatch) {
        return decodeURIComponent(cookieMatch[1]);
    }
    return '';
}

function resolveMetaCsrfToken(): string {
    if (typeof document === 'undefined') {
        return '';
    }
    const meta = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]');
    return meta?.content ?? '';
}

function buildRequestHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
    };
    const xsrf = resolveXsrfToken();
    if (xsrf) {
        headers['X-XSRF-TOKEN'] = xsrf;
    } else {
        const metaToken = resolveMetaCsrfToken();
        if (metaToken) {
            headers['X-CSRF-TOKEN'] = metaToken;
        }
    }
    return headers;
}

async function parseJsonSafe<T>(response: Response): Promise<T | null> {
    try {
        const text = await response.text();
        if (!text) {
            return null;
        }
        return JSON.parse(text) as T;
    } catch {
        return null;
    }
}

function extractFirstErrorField(
    errors?: Record<string, string | string[]>
): string | null {
    if (!errors) {
        return null;
    }
    for (const val of Object.values(errors)) {
        if (typeof val === 'string' && val.trim() !== '') {
            return val;
        }
        if (Array.isArray(val) && typeof val[0] === 'string' && val[0].trim() !== '') {
            return val[0];
        }
    }
    return null;
}

function pruneExpiredCompletedPatches(now = Date.now()): void {
    if (completedPatches.length === 0) {
        return;
    }
    completedPatches = completedPatches.filter(
        (entry) => now - entry.completedAt <= COMPLETED_PATCH_MAX_AGE_MS
    );
}

function dropDependentQueuedJobs(failedJob: QueuedKanbanJob): void {
    for (let i = pendingQueue.length - 1; i >= 0; i--) {
        const queued = pendingQueue[i];
        const sameCard = queued.patch.cardId === failedJob.patch.cardId;
        const sameTargetReorder =
            queued.url === '/content/reorder' &&
            queued.payload.status === failedJob.payload.status;
        if (sameCard || sameTargetReorder) {
            pendingQueue.splice(i, 1);
        }
    }
}

async function executeJob(job: QueuedKanbanJob): Promise<void> {
    const serializedBody = JSON.stringify(job.payload);
    const headers = buildRequestHeaders();

    let response: Response;
    try {
        response = await fetch(job.url, {
            method: job.method,
            headers,
            credentials: 'same-origin',
            body: serializedBody,
            ...(serializedBody.length < KEEPALIVE_MAX_BYTES ? { keepalive: true } : {}),
        });
    } catch {
        if (isPageUnloading) {
            return;
        }
        dropDependentQueuedJobs(job);
        emit({
            type: 'error',
            cardId: job.patch.cardId,
            title: job.errorTitle,
            message: job.errorFallback,
        });
        return;
    }

    if (!response.ok) {
        if (isPageUnloading) {
            return;
        }
        const errorData = await parseJsonSafe<LaravelValidationErrorPayload>(response);
        dropDependentQueuedJobs(job);

        if (response.status === 419) {
            emit({
                type: 'error',
                cardId: job.patch.cardId,
                title: 'Sesi Keamanan Kedaluwarsa',
                message: 'Sesi halaman telah habis. Muat ulang halaman lalu coba kembali.',
            });
            return;
        }

        const statusErrorRaw = errorData?.errors?.status;
        const statusError =
            typeof statusErrorRaw === 'string'
                ? statusErrorRaw
                : Array.isArray(statusErrorRaw)
                  ? statusErrorRaw[0]
                  : undefined;

        const resolvedMessage =
            statusError ||
            extractFirstErrorField(errorData?.errors) ||
            (typeof errorData?.message === 'string' && errorData.message.trim() !== ''
                ? errorData.message
                : job.errorFallback);

        emit({
            type: 'error',
            cardId: job.patch.cardId,
            title: statusError ? 'Perubahan Status Ditolak' : job.errorTitle,
            message: resolvedMessage,
        });
        return;
    }

    const data = await parseJsonSafe<KanbanMutationSuccessResponse>(response);

    if (activeOverlapGets > 0 || reconciliationPending) {
        pruneExpiredCompletedPatches();
        completedPatches.push({
            id: job.id,
            patch: job.patch,
            completedAt: Date.now(),
        });
        if (completedPatches.length > 40) {
            completedPatches = completedPatches.slice(-40);
        }
    }

    try {
        router.flushAll();
    } catch {
        // Ignore if router is not initialized yet (e.g. unit environment)
    }

    emit({
        type: 'success',
        cardId: job.patch.cardId,
        patch: job.patch,
        workspaceBadges: data?.workspaceBadges,
        workspaceNotifications: data?.workspaceNotifications,
    });
}

async function processQueue(): Promise<void> {
    if (isProcessing || isPageUnloading) {
        return;
    }
    isProcessing = true;
    try {
        while (pendingQueue.length > 0 && !isPageUnloading) {
            const nextJob = pendingQueue.shift();
            if (!nextJob) {
                break;
            }
            inFlightJob = nextJob;
            emit({ type: 'state' });
            await executeJob(nextJob);
            inFlightJob = null;
        }
    } finally {
        isProcessing = false;
        inFlightJob = null;
        emit({ type: 'state' });
        if (pendingQueue.length === 0 && !isPageUnloading) {
            emit({ type: 'drained' });
        }
    }
}

function flushRemainingOnPageHide(): void {
    isPageUnloading = true;
    if (pendingQueue.length === 0) {
        return;
    }

    const remaining = pendingQueue.splice(0, pendingQueue.length);
    const headers = buildRequestHeaders();

    for (const job of remaining) {
        const serializedBody = JSON.stringify(job.payload);
        try {
            void fetch(job.url, {
                method: job.method,
                headers,
                credentials: 'same-origin',
                body: serializedBody,
                keepalive: serializedBody.length < KEEPALIVE_MAX_BYTES,
            });
        } catch {
            // Best-effort flush during browser unload
        }
    }
}

if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushRemainingOnPageHide);
    window.addEventListener('pageshow', () => {
        isPageUnloading = false;
        if (pendingQueue.length > 0) {
            void processQueue();
        }
    });
}

/**
 * Enqueue a Kanban drag/reorder/status mutation into the global background queue.
 * Decoupled from Inertia's `syncRequestStream` so quick page switches never abort in-flight saves.
 */
export function enqueueKanbanMutation(input: EnqueueKanbanMutationInput): void {
    const job: QueuedKanbanJob = {
        id: ++nextJobSeq,
        url: input.url,
        method: input.method ?? 'PATCH',
        payload: input.payload,
        patch: input.patch,
        errorTitle: input.errorTitle,
        errorFallback: input.errorFallback,
        enqueuedAt: Date.now(),
    };

    // Coalesce consecutive intra-column reorder operations on the same column
    const tail = pendingQueue[pendingQueue.length - 1];
    if (
        tail &&
        job.url === '/content/reorder' &&
        tail.url === '/content/reorder' &&
        tail.payload.status === job.payload.status
    ) {
        pendingQueue[pendingQueue.length - 1] = job;
    } else {
        pendingQueue.push(job);
    }

    emit({ type: 'state' });
    void processQueue();
}

export function hasPendingKanbanMutations(): boolean {
    return inFlightJob !== null || pendingQueue.length > 0;
}

export function markKanbanOverlapGetStarted(willReconcile: boolean): void {
    activeOverlapGets += 1;
    if (willReconcile) {
        reconciliationPending = true;
    }
}

export function markKanbanOverlapGetFinished(): void {
    activeOverlapGets = Math.max(0, activeOverlapGets - 1);
}

export function setKanbanReconciliationPending(pending: boolean): void {
    reconciliationPending = pending;
}

export function pruneCompletedKanbanPatchesBefore(timestamp: number): void {
    completedPatches = completedPatches.filter((entry) => entry.completedAt > timestamp);
}

export function clearCompletedKanbanPatches(): void {
    completedPatches = [];
    reconciliationPending = false;
}

/**
 * Apply a single Kanban optimistic patch onto a content item array immutably.
 */
export function applyKanbanPatchToItems(
    items: SparcContentItem[],
    patch: KanbanOptimisticPatch
): SparcContentItem[] {
    if (items.length === 0) {
        return items;
    }

    const orderById = new Map<string, number>();
    if (patch.orderedIds && patch.orderedIds.length > 0) {
        patch.orderedIds.forEach((id, idx) => {
            orderById.set(String(id), idx);
        });
    }

    return items.map((row) => {
        const nextOrder = orderById.get(row.id);
        if (row.id === patch.cardId) {
            return {
                ...row,
                status: patch.toStatus,
                kanbanOrder: nextOrder !== undefined ? nextOrder : row.kanbanOrder,
            };
        }
        if (nextOrder !== undefined && normalizeWorkflowStatus(row.status) === patch.toStatus) {
            return {
                ...row,
                kanbanOrder: nextOrder,
            };
        }
        return row;
    });
}

/**
 * Overlay any in-flight, queued, or un-reconciled Kanban mutations onto server-provided `contentItems`
 * so navigating quickly to/from Kanban or Calendar never flickers stale database state.
 */
export function applyPendingKanbanPatches(serverItems: SparcContentItem[]): SparcContentItem[] {
    pruneExpiredCompletedPatches();

    const orderedPatches: KanbanOptimisticPatch[] = [];
    for (const entry of completedPatches) {
        orderedPatches.push(entry.patch);
    }
    if (inFlightJob) {
        orderedPatches.push(inFlightJob.patch);
    }
    for (const queued of pendingQueue) {
        orderedPatches.push(queued.patch);
    }

    if (orderedPatches.length === 0 || serverItems.length === 0) {
        return serverItems;
    }

    let next = serverItems;
    for (const patch of orderedPatches) {
        next = applyKanbanPatchToItems(next, patch);
    }

    return next;
}

export function subscribeKanbanQueue(listener: KanbanQueueListener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
