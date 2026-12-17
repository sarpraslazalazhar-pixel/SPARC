export type YouTubeSyncMode = 'smart' | 'archive';

export interface ChunkedYouTubeSyncProgress {
    fetchedCount: number;
    syncedCount: number;
    importedCount: number;
    batchCount: number;
    nextCursor?: string | null;
}

export interface ChunkedYouTubeSyncResult {
    success: boolean;
    syncedCount: number;
    importedCount: number;
    fetchedCount: number;
    savedArchiveCursor?: string | null;
    error?: string;
}

interface SyncBatchResponse {
    success?: boolean;
    fetched_count?: number;
    synced_count?: number;
    imported_count?: number;
    all_existing?: boolean;
    next_cursor?: string | null;
    has_more?: boolean;
    saved_archive_cursor?: string | null;
    error?: string;
    message?: string;
}

function resolveXsrfToken(): string {
    if (typeof document === 'undefined') {
        return '';
    }
    const cookieMatch = document.cookie.match(/XSRF-TOKEN=([^;]+)/);
    if (cookieMatch) {
        return decodeURIComponent(cookieMatch[1]);
    }
    const meta = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]');

    return meta?.content ?? '';
}

async function sleepMs(ms: number): Promise<void> {
    const delay = Promise.withResolvers<void>();
    setTimeout(delay.resolve, ms);
    await delay.promise;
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

/**
 * Sync YouTube videos in cPanel-safe sequential batches (2 quota units per up to 50 videos).
 */
export async function runChunkedYouTubeSync(options?: {
    mode?: YouTubeSyncMode;
    batchSize?: number;
    includeProfile?: boolean;
    resetCursor?: boolean;
    onProgress?: (progress: ChunkedYouTubeSyncProgress) => void;
}): Promise<ChunkedYouTubeSyncResult> {
    const mode: YouTubeSyncMode = options?.mode ?? 'smart';
    const batchSize = options?.batchSize ?? 50;
    const includeProfile = options?.includeProfile ?? true;
    const maxBatches = mode === 'archive' ? 200 : 20;

    let pageToken: string | null = null;
    let hasMore = true;
    let batchCount = 0;
    let totalFetched = 0;
    let totalSynced = 0;
    let totalImported = 0;
    let lastSavedCursor: string | null = null;
    const seenTokens = new Set<string>();

    while (hasMore && batchCount < maxBatches) {
        batchCount += 1;
        const xsrf = resolveXsrfToken();

        let data: SyncBatchResponse | null = null;
        let response: Response;

        try {
            response = await fetch('/content/youtube/sync-batch', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    ...(xsrf ? { 'X-XSRF-TOKEN': xsrf } : {}),
                },
                body: JSON.stringify({
                    page_token: pageToken,
                    batch_size: batchSize,
                    mode,
                    resume: mode === 'archive' && pageToken === null && !options?.resetCursor,
                    reset_cursor: batchCount === 1 && Boolean(options?.resetCursor),
                }),
            });
            data = await parseJsonSafe<SyncBatchResponse>(response);
        } catch (err) {
            return {
                success: false,
                syncedCount: totalSynced,
                importedCount: totalImported,
                fetchedCount: totalFetched,
                savedArchiveCursor: lastSavedCursor,
                error: err instanceof Error ? err.message : 'Koneksi ke server terputus saat sinkronisasi YouTube.',
            };
        }

        if (!response.ok || !data?.success) {
            return {
                success: false,
                syncedCount: totalSynced,
                importedCount: totalImported,
                fetchedCount: totalFetched,
                savedArchiveCursor: data?.saved_archive_cursor ?? lastSavedCursor,
                error: data?.error || data?.message || `Sinkronisasi YouTube gagal (HTTP ${response.status}).`,
            };
        }

        totalFetched += data.fetched_count ?? 0;
        totalSynced += data.synced_count ?? 0;
        totalImported += data.imported_count ?? 0;
        lastSavedCursor = data.saved_archive_cursor ?? null;

        options?.onProgress?.({
            fetchedCount: totalFetched,
            syncedCount: totalSynced,
            importedCount: totalImported,
            batchCount,
            nextCursor: data.next_cursor ?? null,
        });

        const nextToken = data.next_cursor ?? null;
        if (!data.has_more || !nextToken || seenTokens.has(nextToken)) {
            hasMore = false;
        } else {
            seenTokens.add(nextToken);
            pageToken = nextToken;
            await sleepMs(150);
        }
    }

    if (includeProfile) {
        try {
            const xsrf = resolveXsrfToken();
            await fetch('/content/youtube/sync-batch', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    ...(xsrf ? { 'X-XSRF-TOKEN': xsrf } : {}),
                },
                body: JSON.stringify({ finish: true }),
            });
        } catch {
            // Non-blocking channel summary refresh
        }
    }

    return {
        success: true,
        syncedCount: totalSynced,
        importedCount: totalImported,
        fetchedCount: totalFetched,
        savedArchiveCursor: lastSavedCursor,
    };
}

/**
 * Backfill per-video YouTube Analytics (watch time, avg view duration, shares, subscribers gained).
 */
export async function runYouTubeAnalyticsBackfill(options?: {
    batchSize?: number;
    onProgress?: (updated: number, remaining: number) => void;
}): Promise<{ success: boolean; updatedCount: number; remainingCount: number; error?: string }> {
    const batchSize = options?.batchSize ?? 50;
    let totalUpdated = 0;
    let remaining = 0;
    let iterations = 0;

    while (iterations < 100) {
        iterations += 1;
        const xsrf = resolveXsrfToken();
        try {
            const res = await fetch('/content/youtube/sync-analytics-batch', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    ...(xsrf ? { 'X-XSRF-TOKEN': xsrf } : {}),
                },
                body: JSON.stringify({ batch_size: batchSize }),
            });
            const data = await parseJsonSafe<{
                success?: boolean;
                updated_count?: number;
                remaining_count?: number;
                error?: string;
                message?: string;
            }>(res);

            if (!res.ok || !data?.success) {
                return {
                    success: false,
                    updatedCount: totalUpdated,
                    remainingCount: remaining,
                    error: data?.error || data?.message || `HTTP ${res.status}`,
                };
            }

            const updated = data.updated_count ?? 0;
            remaining = data.remaining_count ?? 0;
            totalUpdated += updated;
            options?.onProgress?.(totalUpdated, remaining);

            if (remaining <= 0 || updated === 0) {
                break;
            }
            await sleepMs(150);
        } catch (err) {
            return {
                success: false,
                updatedCount: totalUpdated,
                remainingCount: remaining,
                error: err instanceof Error ? err.message : 'Koneksi terputus.',
            };
        }
    }

    return {
        success: true,
        updatedCount: totalUpdated,
        remainingCount: remaining,
    };
}

export interface FullYouTubeSyncProgress {
    stage: 'catalog' | 'watch_time' | 'analytics_playlists';
    label: string;
    fetchedCount: number;
    syncedCount: number;
    importedCount: number;
    analyticsUpdatedCount: number;
    analyticsRemainingCount: number;
}

export interface FullYouTubeSyncResult {
    success: boolean;
    fetchedCount: number;
    syncedCount: number;
    importedCount: number;
    analyticsUpdatedCount: number;
    error?: string;
}

/**
 * Run complete YouTube synchronization: full video catalog -> watch time backfill -> channel analytics,
 * extended breakdowns (device, playback location, subscriber status), and playlists.
 */
export async function runFullYouTubeSync(options?: {
    resetCursor?: boolean;
    onProgress?: (progress: FullYouTubeSyncProgress) => void;
}): Promise<FullYouTubeSyncResult> {
    let fetchedCount = 0;
    let syncedCount = 0;
    let importedCount = 0;
    let analyticsUpdatedCount = 0;

    options?.onProgress?.({
        stage: 'catalog',
        label: 'Menarik seluruh katalog video YouTube…',
        fetchedCount: 0,
        syncedCount: 0,
        importedCount: 0,
        analyticsUpdatedCount: 0,
        analyticsRemainingCount: 0,
    });

    const catalogResult = await runChunkedYouTubeSync({
        mode: 'archive',
        includeProfile: false,
        resetCursor: options?.resetCursor ?? true,
        onProgress: (p) => {
            fetchedCount = p.fetchedCount;
            syncedCount = p.syncedCount;
            importedCount = p.importedCount;
            options?.onProgress?.({
                stage: 'catalog',
                label: `Menarik katalog video (${p.syncedCount} diproses)…`,
                fetchedCount: p.fetchedCount,
                syncedCount: p.syncedCount,
                importedCount: p.importedCount,
                analyticsUpdatedCount: 0,
                analyticsRemainingCount: 0,
            });
        },
    });

    if (!catalogResult.success) {
        return {
            success: false,
            fetchedCount: catalogResult.fetchedCount,
            syncedCount: catalogResult.syncedCount,
            importedCount: catalogResult.importedCount,
            analyticsUpdatedCount: 0,
            error: catalogResult.error || 'Gagal menarik katalog video YouTube.',
        };
    }

    fetchedCount = catalogResult.fetchedCount;
    syncedCount = catalogResult.syncedCount;
    importedCount = catalogResult.importedCount;

    options?.onProgress?.({
        stage: 'watch_time',
        label: 'Mengambil metrik Watch Time & retensi per video…',
        fetchedCount,
        syncedCount,
        importedCount,
        analyticsUpdatedCount: 0,
        analyticsRemainingCount: 0,
    });

    const backfillResult = await runYouTubeAnalyticsBackfill({
        batchSize: 50,
        onProgress: (updated, remaining) => {
            analyticsUpdatedCount = updated;
            options?.onProgress?.({
                stage: 'watch_time',
                label:
                    remaining > 0
                        ? `Mengambil Watch Time (${updated} selesai, sisa ${remaining})…`
                        : `Watch Time ${updated} video diperbarui…`,
                fetchedCount,
                syncedCount,
                importedCount,
                analyticsUpdatedCount: updated,
                analyticsRemainingCount: remaining,
            });
        },
    });

    if (!backfillResult.success) {
        return {
            success: false,
            fetchedCount,
            syncedCount,
            importedCount,
            analyticsUpdatedCount: backfillResult.updatedCount,
            error: backfillResult.error || 'Gagal menarik Watch Time video YouTube.',
        };
    }

    analyticsUpdatedCount = backfillResult.updatedCount;

    options?.onProgress?.({
        stage: 'analytics_playlists',
        label: 'Menyegarkan analitik channel, demografi, perangkat & playlist…',
        fetchedCount,
        syncedCount,
        importedCount,
        analyticsUpdatedCount,
        analyticsRemainingCount: 0,
    });

    const xsrf = resolveXsrfToken();
    try {
        const res = await fetch('/content/youtube/sync-batch', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...(xsrf ? { 'X-XSRF-TOKEN': xsrf } : {}),
            },
            body: JSON.stringify({
                finish: true,
                include_full_analytics: true,
            }),
        });
        const data = await parseJsonSafe<SyncBatchResponse>(res);
        if (!res.ok || data?.success === false) {
            return {
                success: false,
                fetchedCount,
                syncedCount,
                importedCount,
                analyticsUpdatedCount,
                error: data?.error || data?.message || `Gagal memperbarui analitik & playlist channel (HTTP ${res.status}).`,
            };
        }
    } catch (err) {
        return {
            success: false,
            fetchedCount,
            syncedCount,
            importedCount,
            analyticsUpdatedCount,
            error: err instanceof Error ? err.message : 'Koneksi terputus saat menyegarkan analitik channel.',
        };
    }

    return {
        success: true,
        fetchedCount,
        syncedCount,
        importedCount,
        analyticsUpdatedCount,
    };
}
