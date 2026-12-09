import React, { useEffect, useMemo, useState } from 'react';
import { router } from '@inertiajs/react';
import {
    AlertCircle,
    CheckCircle2,
    ExternalLink,
    Link2,
    RefreshCw,
} from 'lucide-react';
import { InstagramIcon } from '@/Components/Icons';
import { Badge } from '@/Components/UI/Badge';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { ContentIdBadge, PlatformChip } from '@/Components/UI/Semantics';
import { useToast } from '@/Components/UI/Toast';
import { isValidHttpUrl, safeExternalHref } from '@/lib/urlSafety';
import { cn } from '@/lib/utils';
import type { SparcContentItem } from '@/types/sparc';

export interface RecentIgMediaItem {
    id: string;
    permalink: string;
    caption?: string;
    media_type?: string;
    like_count?: number;
    comments_count?: number;
}

let cachedRecentIgMedia: RecentIgMediaItem[] | null = null;
let inflightRecentIgFetch: Promise<RecentIgMediaItem[]> | null = null;

export async function fetchRecentInstagramMedia(forceRefresh = false): Promise<RecentIgMediaItem[]> {
    if (!forceRefresh && cachedRecentIgMedia !== null) {
        return cachedRecentIgMedia;
    }
    if (!forceRefresh && inflightRecentIgFetch !== null) {
        return inflightRecentIgFetch;
    }

    inflightRecentIgFetch = fetch('/content/instagram/recent-media', {
        headers: { Accept: 'application/json' },
    })
        .then(async (res) => {
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            const data = (await res.json()) as {
                success?: boolean;
                media?: RecentIgMediaItem[];
            };
            const list = data.success && Array.isArray(data.media) ? data.media : [];
            cachedRecentIgMedia = list;
            return list;
        })
        .finally(() => {
            inflightRecentIgFetch = null;
        });

    return inflightRecentIgFetch;
}

export interface InstagramRecentPickerProps {
    media: RecentIgMediaItem[];
    isLoading: boolean;
    errorMessage?: string | null;
    selectedPermalink?: string;
    usedInOtherRows?: Set<string>;
    onSelect: (mediaItem: RecentIgMediaItem) => void;
    onRefresh?: () => void;
}

/**
 * Shared inline picker displaying recent Instagram Graph API posts so users can pick a live link in one click.
 */
export const InstagramRecentPicker: React.FC<InstagramRecentPickerProps> = ({
    media,
    isLoading,
    errorMessage,
    selectedPermalink = '',
    usedInOtherRows,
    onSelect,
    onRefresh,
}) => {
    const cleanSelected = selectedPermalink.trim();

    return (
        <div className="rounded-xl bg-[var(--md-sys-color-surface-container-low)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                    <InstagramIcon className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
                    <span>Pilih Postingan IG Terbaru</span>
                </span>
                {onRefresh && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        isLoading={isLoading}
                        icon={<RefreshCw className="w-3 h-3" aria-hidden="true" />}
                        onClick={onRefresh}
                    >
                        Muat Ulang
                    </Button>
                )}
            </div>

            {isLoading && media.length === 0 ? (
                <div className="space-y-2">
                    {Array.from({ length: 2 }).map((_, idx) => (
                        <div
                            key={idx}
                            className="p-2.5 rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] space-y-1.5 motion-safe:animate-pulse"
                        >
                            <div className="h-3 w-32 rounded bg-[var(--md-sys-color-surface-container-high)]" />
                            <div className="h-3.5 w-3/4 rounded bg-[var(--md-sys-color-surface-container-high)]" />
                        </div>
                    ))}
                </div>
            ) : errorMessage ? (
                <div className="p-3 rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] flex items-start gap-2 text-xs text-[var(--md-sys-color-on-surface-muted)]">
                    <AlertCircle className="w-4 h-4 text-[var(--md-sys-color-tertiary)] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{errorMessage}</span>
                </div>
            ) : media.length === 0 ? (
                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] py-2">
                    Belum ada postingan Instagram terbaru atau integrasi Instagram belum terhubung.
                </p>
            ) : (
                <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/55 rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] max-h-52 overflow-y-auto">
                    {media.map((post) => {
                        const isPickedHere = cleanSelected !== '' && cleanSelected === post.permalink;
                        const isUsedElsewhere = Boolean(usedInOtherRows?.has(post.permalink));

                        return (
                            <div
                                key={post.id}
                                className={cn(
                                    'px-3 py-2.5 flex items-start justify-between gap-3 transition-colors',
                                    isPickedHere
                                        ? 'bg-[var(--md-sys-color-primary-container)]/35'
                                        : 'hover:bg-[var(--md-sys-color-surface-container-low)]'
                                )}
                            >
                                <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                                        <span className="font-semibold text-[var(--md-sys-color-primary)]">
                                            {post.media_type === 'VIDEO'
                                                ? 'Reels / Video'
                                                : post.media_type === 'CAROUSEL_ALBUM'
                                                  ? 'Carousel'
                                                  : 'Foto / Feed'}
                                        </span>
                                        <span className="tabular-nums text-[var(--md-sys-color-on-surface-muted)]">
                                            {(post.like_count ?? 0).toLocaleString('id-ID')} suka
                                        </span>
                                        <span className="tabular-nums text-[var(--md-sys-color-on-surface-muted)]">
                                            {(post.comments_count ?? 0).toLocaleString('id-ID')} komentar
                                        </span>
                                        {isPickedHere && <Badge variant="primary">Dipilih</Badge>}
                                        {isUsedElsewhere && <Badge variant="warning">Dipakai baris lain</Badge>}
                                    </div>
                                    <p className="text-xs font-medium text-[var(--md-sys-color-on-surface)] line-clamp-2">
                                        {post.caption || '(Tanpa caption)'}
                                    </p>
                                    <span className="text-[11px] font-mono text-[var(--md-sys-color-on-surface-muted)] truncate block">
                                        {post.permalink}
                                    </span>
                                </div>

                                <Button
                                    type="button"
                                    size="sm"
                                    variant={isPickedHere ? 'primary' : 'outline'}
                                    disabled={isUsedElsewhere}
                                    className="whitespace-nowrap shrink-0 mt-0.5"
                                    onClick={() => onSelect(post)}
                                >
                                    {isPickedHere ? 'Dipilih' : isUsedElsewhere ? 'Terpakai' : 'Pilih'}
                                </Button>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export interface BulkPublishModalProps {
    isOpen: boolean;
    onClose: () => void;
    items: SparcContentItem[];
    orderedIds?: string[];
    extraBulkPayload?: {
        priority?: string | null;
        pic_name?: string | null;
    };
    onSubmitted?: () => void;
}

export const BulkPublishModal: React.FC<BulkPublishModalProps> = ({
    isOpen,
    onClose,
    items,
    orderedIds,
    extraBulkPayload,
    onSubmitted,
}) => {
    const { success: toastSuccess, error: toastError } = useToast();

    const [urlsById, setUrlsById] = useState<Record<string, string>>({});
    const [urlErrorsById, setUrlErrorsById] = useState<Record<string, string>>({});
    const [deferMissingLinks, setDeferMissingLinks] = useState(false);
    const [activePickerItemId, setActivePickerItemId] = useState<string | null>(null);
    const [recentIgMedia, setRecentIgMedia] = useState<RecentIgMediaItem[]>(() => cachedRecentIgMedia ?? []);
    const [isLoadingIg, setIsLoadingIg] = useState(false);
    const [igError, setIgError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!isOpen) {
            setActivePickerItemId(null);
            setUrlErrorsById({});
            setDeferMissingLinks(false);
            return;
        }
        const initialUrls: Record<string, string> = {};
        for (const item of items) {
            initialUrls[item.id] = item.publishedUrl ?? '';
        }
        setUrlsById(initialUrls);
        setUrlErrorsById({});
        setDeferMissingLinks(false);
        setActivePickerItemId(items.length === 1 ? items[0].id : null);
    }, [isOpen, items]);

    const loadRecentIg = async (force = false) => {
        setIsLoadingIg(true);
        setIgError(null);
        try {
            const media = await fetchRecentInstagramMedia(force);
            setRecentIgMedia(media);
        } catch {
            setIgError('Tidak dapat mengambil postingan Instagram terbaru saat ini. Tempel tautan secara manual.');
        } finally {
            setIsLoadingIg(false);
        }
    };

    const handleTogglePicker = (itemId: string) => {
        if (activePickerItemId === itemId) {
            setActivePickerItemId(null);
            return;
        }
        setActivePickerItemId(itemId);
        if (recentIgMedia.length === 0 && !isLoadingIg) {
            void loadRecentIg(false);
        }
    };

    const filledCount = useMemo(
        () =>
            items.filter((item) => {
                const val = (urlsById[item.id] ?? '').trim();
                return val !== '';
            }).length,
        [items, urlsById]
    );

    const handleUrlChange = (itemId: string, nextVal: string) => {
        setUrlsById((prev) => ({ ...prev, [itemId]: nextVal }));
        setUrlErrorsById((prev) => {
            if (!prev[itemId]) {
                return prev;
            }
            const next = { ...prev };
            delete next[itemId];
            return next;
        });
    };

    const validateAndSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (items.length === 0 || isSubmitting) {
            return;
        }

        const nextErrors: Record<string, string> = {};
        for (const item of items) {
            const val = (urlsById[item.id] ?? '').trim();
            if (val === '' && !deferMissingLinks) {
                nextErrors[item.id] = 'Masukkan tautan postingan atau aktifkan opsi terbit tanpa link dulu.';
            } else if (val !== '' && !isValidHttpUrl(val)) {
                nextErrors[item.id] = 'Tautan harus berupa URL http:// atau https:// yang valid.';
            }
        }

        if (Object.keys(nextErrors).length > 0) {
            setUrlErrorsById(nextErrors);
            return;
        }

        setIsSubmitting(true);

        if (items.length === 1 && !extraBulkPayload?.priority && !extraBulkPayload?.pic_name) {
            const single = items[0];
            const cleanUrl = (urlsById[single.id] ?? '').trim();
            router.patch(
                `/content/${single.id}/status`,
                {
                    status: 'published',
                    published_url: cleanUrl || null,
                    defer_link: deferMissingLinks && cleanUrl === '',
                    ...(orderedIds ? { ordered_ids: orderedIds } : {}),
                },
                {
                    preserveScroll: true,
                    onSuccess: () => {
                        toastSuccess(
                            cleanUrl ? 'Konten Ditandai Published' : 'Published (Pengingat Dikirim)',
                            cleanUrl
                                ? `${single.contentId} telah tayang dan tautan disinkronkan.`
                                : `${single.contentId} ditandai Published dan pengingat link dikirim ke HUMAS.`
                        );
                        onSubmitted?.();
                        onClose();
                    },
                    onError: (errors) => {
                        const msg =
                            (errors && Object.values(errors)[0]) ||
                            'Pastikan tautan publikasi valid dan akun memiliki izin tayang.';
                        toastError('Gagal Menyimpan Publikasi', String(msg));
                    },
                    onFinish: () => setIsSubmitting(false),
                }
            );
            return;
        }

        const publishedUrlsMap: Record<string, string | null> = {};
        for (const item of items) {
            const cleanUrl = (urlsById[item.id] ?? '').trim();
            publishedUrlsMap[item.id] = cleanUrl || null;
        }

        router.post(
            '/content/bulk',
            {
                ids: items.map((i) => i.id),
                status: 'published',
                published_urls: publishedUrlsMap,
                defer_missing_links: deferMissingLinks,
                ...(extraBulkPayload?.priority ? { priority: extraBulkPayload.priority } : {}),
                ...(extraBulkPayload?.pic_name ? { pic_name: extraBulkPayload.pic_name } : {}),
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    toastSuccess(
                        'Publikasi Massal Berhasil',
                        `${items.length} rencana konten diperbarui ke Published (${filledCount}/${items.length} link terisi).`
                    );
                    onSubmitted?.();
                    onClose();
                },
                onError: (errors) => {
                    const msg =
                        (errors && Object.values(errors)[0]) ||
                        'Periksa tautan publikasi per item sebelum menyimpan massal.';
                    toastError('Publikasi Massal Gagal', String(msg));
                },
                onFinish: () => setIsSubmitting(false),
            }
        );
    };

    const isSingle = items.length === 1;
    const canSubmit = items.length > 0 && (filledCount === items.length || deferMissingLinks);

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => !isSubmitting && onClose()}
            maxWidth={isSingle ? 'lg' : '2xl'}
            title={
                isSingle
                    ? `Publikasikan Konten: ${items[0]?.contentId ?? ''}`
                    : `Publikasikan ${items.length} Konten (Published)`
            }
            description="Lampirkan tautan postingan media sosial (atau pilih dari Instagram terbaru) agar HaloAPU dan metrik terhubung otomatis."
        >
            <form onSubmit={validateAndSubmit} className="space-y-4" noValidate>
                {/* Progress Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] text-xs">
                    <span className="font-medium text-[var(--md-sys-color-on-surface-variant)]">
                        Progres tautan publikasi
                    </span>
                    <Badge
                        variant={filledCount === items.length ? 'success' : 'warning'}
                        className="tabular-nums"
                    >
                        {filledCount} / {items.length} link terisi
                    </Badge>
                </div>

                {/* Per-item URL Rows */}
                <div className="rounded-xl bg-[var(--md-sys-color-surface-container-low)] divide-y divide-[var(--md-sys-color-outline-variant)]/55 max-h-[52dvh] overflow-y-auto">
                    {items.map((item) => {
                        const rowVal = urlsById[item.id] ?? '';
                        const rowErr = urlErrorsById[item.id];
                        const isPickerOpen = activePickerItemId === item.id;
                        const safeCurrent = safeExternalHref(rowVal);
                        const ticketLabel = item.haloapuTicketId || item.ticketId;

                        const usedInOtherRows = new Set<string>();
                        for (const other of items) {
                            if (other.id !== item.id) {
                                const otherVal = (urlsById[other.id] ?? '').trim();
                                if (otherVal !== '') {
                                    usedInOtherRows.add(otherVal);
                                }
                            }
                        }

                        return (
                            <div key={item.id} className="p-3.5 space-y-2.5">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0 space-y-1 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <ContentIdBadge contentId={item.contentId} />
                                            <PlatformChip platform={item.platform} compact />
                                            {ticketLabel && (
                                                <Badge variant="info" className="sparc-code-id">
                                                    HaloAPU #{ticketLabel}
                                                </Badge>
                                            )}
                                        </div>
                                        <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-2">
                                            {item.title}
                                        </p>
                                    </div>

                                    {safeCurrent && (
                                        <a
                                            href={safeCurrent}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--md-sys-color-primary)] hover:underline active:opacity-80 shrink-0 rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                        >
                                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                            <span>Buka</span>
                                        </a>
                                    )}
                                </div>

                                <div className="flex flex-col sm:flex-row sm:items-start gap-2">
                                    <div className="flex-1 min-w-0">
                                        <Input
                                            aria-label={`Tautan publikasi untuk ${item.contentId}`}
                                            type="url"
                                            reserveHelperSpace={false}
                                            placeholder="https://instagram.com/p/..."
                                            value={rowVal}
                                            onChange={(e) => handleUrlChange(item.id, e.target.value)}
                                            error={rowErr}
                                        />
                                    </div>
                                    <Button
                                        type="button"
                                        variant={isPickerOpen ? 'secondary' : 'outline'}
                                        size="md"
                                        className="shrink-0 whitespace-nowrap"
                                        icon={<InstagramIcon className="w-3.5 h-3.5" />}
                                        onClick={() => handleTogglePicker(item.id)}
                                    >
                                        {isPickerOpen ? 'Tutup IG' : 'Pilih IG'}
                                    </Button>
                                </div>

                                {isPickerOpen && (
                                    <InstagramRecentPicker
                                        media={recentIgMedia}
                                        isLoading={isLoadingIg}
                                        errorMessage={igError}
                                        selectedPermalink={rowVal}
                                        usedInOtherRows={usedInOtherRows}
                                        onRefresh={() => void loadRecentIg(true)}
                                        onSelect={(post) => {
                                            handleUrlChange(item.id, post.permalink);
                                            if (!isSingle) {
                                                setActivePickerItemId(null);
                                            }
                                        }}
                                    />
                                )}
                            </div>
                        );
                    })}
                </div>

                {/* Defer Link Option */}
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] cursor-pointer text-xs">
                    <input
                        type="checkbox"
                        disabled={isSubmitting}
                        checked={deferMissingLinks}
                        onChange={(e) => {
                            setDeferMissingLinks(e.target.checked);
                            if (e.target.checked) {
                                setUrlErrorsById((prev) => {
                                    const filtered: Record<string, string> = {};
                                    for (const [k, msg] of Object.entries(prev)) {
                                        if ((urlsById[k] ?? '').trim() !== '') {
                                            filtered[k] = msg;
                                        }
                                    }
                                    return filtered;
                                });
                            }
                        }}
                        className="mt-0.5 w-4 h-4 rounded accent-[var(--md-sys-color-primary)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                    />
                    <div className="space-y-0.5 min-w-0">
                        <span className="font-semibold text-[var(--md-sys-color-on-surface)] block">
                            Izinkan terbit tanpa link dulu (kirim pengingat ke HUMAS)
                        </span>
                        <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] block">
                            Konten tetap ditandai Published dan notifikasi tindak lanjut otomatis dikirim ke akun HUMAS di SPARC maupun HaloAPU.
                        </span>
                    </div>
                </label>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isSubmitting}
                        onClick={onClose}
                    >
                        Batal
                    </Button>
                    <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        isLoading={isSubmitting}
                        disabled={!canSubmit || isSubmitting}
                        icon={
                            canSubmit ? (
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                            )
                        }
                    >
                        {isSingle ? 'Simpan & Tandai Published' : `Publikasikan ${items.length} Konten`}
                    </Button>
                </div>
            </form>
        </Modal>
    );
};
