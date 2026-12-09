import React, { useEffect, useMemo, useState } from 'react';
import { Link, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    CalendarClock,
    CheckCheck,
    CheckCircle2,
    Circle,
    Clock,
    ExternalLink,
    FileText,
    HelpCircle,
    Image as ImageIcon,
    Info,
    Layers,
    Link2,
    Plus,
    Search,
    Send,
    ShieldCheck,
    Sparkles,
    Upload,
    Video,
    X,
    XCircle,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Select } from '@/Components/UI/Select';
import { ContentIdBadge, PlatformChip } from '@/Components/UI/Semantics';
import { Tabs } from '@/Components/UI/Tabs';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import { safeExternalHref } from '@/lib/urlSafety';
import type {
    InstagramScheduleItem,
    SparcContentItem,
    SparcPublication,
    SparcSystemSettings,
} from '@/types/sparc';

type PublishingRecord = SparcPublication & { captionDraft?: string | null };

const PLATFORM_DISPLAY_LABELS: Record<string, string> = {
    instagram: 'Instagram',
    tiktok: 'TikTok',
    youtube: 'YouTube',
    website: 'Website Resmi',
    whatsapp: 'WhatsApp',
    facebook: 'Facebook',
    x: 'X',
};

interface PublishingPageProps {
    today?: string;
    contentItems?: SparcContentItem[];
    publications?: SparcPublication[];
    igSchedules?: InstagramScheduleItem[];
    isLocalStorage?: boolean;
    instagramSettings?: SparcSystemSettings['instagram'];
}

export default function PublishingIndex({
    today = '2026-10-27',
    contentItems = [],
    publications = [],
    igSchedules = [],
    isLocalStorage = false,
    instagramSettings,
}: PublishingPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const { error: toastError, success: toastSuccess } = useToast();

    const [pubs, setPubs] = useState<SparcPublication[]>(publications);
    useEffect(() => {
        setPubs(publications);
    }, [publications]);

    const [activeTab, setActiveTab] = useState<'queue' | 'schedules' | 'published'>('queue');
    const [platformFilter, setPlatformFilter] = useState('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [showGuide, setShowGuide] = useState(true);
    const [expandedCaptions, setExpandedCaptions] = useState<Record<string, boolean>>({});

    const [urlInputs, setUrlInputs] = useState<Record<string, string>>({});
    const [publishingId, setPublishingId] = useState<string | null>(null);
    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [igModalPub, setIgModalPub] = useState<SparcPublication | null>(null);
    const [cancellingScheduleId, setCancellingScheduleId] = useState<string | null>(null);

    const bestPostingHours =
        instagramSettings?.bestPostingHours ?? props.instagramStatus?.bestPostingHours ?? [];

    const igPublishForm = useForm<{
        publication_id: string;
        content_item_id: string;
        media_type: 'IMAGE' | 'CAROUSEL' | 'REELS';
        publish_mode: 'immediate' | 'scheduled';
        scheduled_at: string;
        caption: string;
        cover_url: string;
        share_to_feed: boolean;
        media_urls: string;
        media_files: File[];
    }>({
        publication_id: '',
        content_item_id: '',
        media_type: 'IMAGE',
        publish_mode: 'immediate',
        scheduled_at: `${today}T19:00`,
        caption: '',
        cover_url: '',
        share_to_feed: true,
        media_urls: '',
        media_files: [],
    });

    const openIgPublishModal = (pub: SparcPublication) => {
        const linkedItem = contentItems.find(
            (ci) => ci.id === pub.contentItemId || ci.contentId === pub.contentId
        );
        const rawFormat = (pub.format || linkedItem?.format || '').toLowerCase();
        const inferredMediaType: 'IMAGE' | 'CAROUSEL' | 'REELS' =
            rawFormat.includes('reel') || rawFormat.includes('video')
                ? 'REELS'
                : rawFormat.includes('carousel')
                  ? 'CAROUSEL'
                  : 'IMAGE';

        const defaultSched = pub.scheduledAt
            ? pub.scheduledAt.replace(' ', 'T').slice(0, 16)
            : `${today}T19:00`;

        const candidateDesignUrl = pub.mediaPreviewUrl || linkedItem?.resultDesignUrl || '';
        const prefillMediaUrl =
            candidateDesignUrl.startsWith('https://') &&
            !candidateDesignUrl.includes('canva.com') &&
            !candidateDesignUrl.includes('figma.com') &&
            !candidateDesignUrl.includes('drive.google.com')
                ? candidateDesignUrl
                : '';

        igPublishForm.clearErrors();
        igPublishForm.setData({
            publication_id: pub.id,
            content_item_id: pub.contentItemId ?? '',
            media_type: inferredMediaType,
            publish_mode: 'immediate',
            scheduled_at: defaultSched,
            caption: (pub as PublishingRecord).captionDraft || pub.caption || linkedItem?.caption || '',
            cover_url: '',
            share_to_feed: true,
            media_urls: prefillMediaUrl,
            media_files: [],
        });
        setIgModalPub(pub);
    };

    const handleSubmitIgPublish = (e: React.FormEvent) => {
        e.preventDefault();
        igPublishForm.post('/publishing/instagram/publish', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                setIgModalPub(null);
            },
            onError: (errs) => {
                const firstErr = Object.values(errs)[0];
                if (firstErr) {
                    toastError('Validasi Publikasi Instagram', firstErr);
                }
            },
        });
    };

    const handleCancelIgSchedule = (scheduleId: string) => {
        setCancellingScheduleId(scheduleId);
        router.delete(`/publishing/instagram/schedules/${scheduleId}`, {
            preserveScroll: true,
            onFinish: () => setCancellingScheduleId(null),
        });
    };

    const toggleCaptionExpand = (id: string) => {
        setExpandedCaptions((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    // Filtered lists
    const pendingPubs = useMemo(() => {
        return pubs.filter((p) => {
            if (Boolean(p.publishedActualAt)) return false;
            if (platformFilter !== 'all' && p.platform !== platformFilter) return false;
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase();
                const matchTitle = p.title.toLowerCase().includes(q);
                const matchCode = p.contentId.toLowerCase().includes(q);
                const matchPic = p.picName.toLowerCase().includes(q);
                if (!matchTitle && !matchCode && !matchPic) return false;
            }
            return true;
        });
    }, [pubs, platformFilter, searchQuery]);

    const completedPubs = useMemo(() => {
        return pubs.filter((p) => {
            if (!p.publishedActualAt) return false;
            if (platformFilter !== 'all' && p.platform !== platformFilter) return false;
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase();
                const matchTitle = p.title.toLowerCase().includes(q);
                const matchCode = p.contentId.toLowerCase().includes(q);
                const matchPic = p.picName.toLowerCase().includes(q);
                if (!matchTitle && !matchCode && !matchPic) return false;
            }
            return true;
        });
    }, [pubs, platformFilter, searchQuery]);

    const activeSchedules = useMemo(() => {
        return igSchedules.filter((s) => ['queued', 'processing', 'failed'].includes(s.status));
    }, [igSchedules]);

    const dueTodayCount = useMemo(
        () =>
            pubs.filter(
                (p) => !p.publishedActualAt && p.scheduledAt.slice(0, 10) <= today
            ).length,
        [pubs, today]
    );

    const createSlotForm = useForm({
        content_item_id: contentItems[0]?.id ?? '',
        platform: 'instagram',
        scheduled_at: `${today}T16:30`,
    });

    const handleToggleChecklist = (pubId: string, itemKey: string, currentChecked: boolean) => {
        if (!can?.managePublishing) {
            return;
        }
        const nextChecked = !currentChecked;
        const previousSnapshot = pubs;

        setPubs((curr) =>
            curr.map((p) => {
                if (p.id !== pubId) return p;
                return {
                    ...p,
                    checklist: p.checklist.map((c) =>
                        c.key === itemKey ? { ...c, checked: nextChecked } : c
                    ),
                };
            })
        );

        router.patch(
            `/publications/${pubId}/checklist`,
            { key: itemKey, checked: nextChecked },
            {
                preserveScroll: true,
                preserveState: true,
                onError: () => {
                    setPubs(previousSnapshot);
                    toastError('Gagal Memperbarui Checklist', 'Perubahan status pra-publikasi belum tersimpan.');
                },
            }
        );
    };

    const handleBulkChecklist = (pubId: string, checkAll: boolean) => {
        if (!can?.managePublishing) return;
        const previousSnapshot = pubs;

        setPubs((curr) =>
            curr.map((p) => {
                if (p.id !== pubId) return p;
                return {
                    ...p,
                    checklist: p.checklist.map((c) => ({ ...c, checked: checkAll })),
                };
            })
        );

        router.patch(
            `/publications/${pubId}/checklist`,
            { key: '__all__', checked: checkAll },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: () => {
                    if (checkAll) {
                        toastSuccess('Semua Checklist Lolos QC', 'Siap untuk dipublikasikan.');
                    }
                },
                onError: () => {
                    setPubs(previousSnapshot);
                    toastError('Gagal Memperbarui Checklist', 'Gagal memproses centang massal.');
                },
            }
        );
    };

    const handleMarkPublished = (e: React.FormEvent, pub: SparcPublication) => {
        e.preventDefault();
        const url = (urlInputs[pub.id] ?? '').trim();
        if (!url) {
            toastError('URL Bukti Tayang Wajib Diisi', 'Masukkan tautan postingan resmi (https://...).');
            return;
        }
        setPublishingId(pub.id);
        router.post(
            `/publications/${pub.id}/publish`,
            { published_url: url },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setUrlInputs((prev) => ({ ...prev, [pub.id]: '' }));
                },
                onError: (errors) => {
                    toastError(
                        'Publikasi Belum Dapat Diselesaikan',
                        errors.published_url || 'Pastikan seluruh checklist kanal telah dicentang.'
                    );
                },
                onFinish: () => setPublishingId(null),
            }
        );
    };

    const handleCreateSlot = (e: React.FormEvent) => {
        e.preventDefault();
        createSlotForm.post('/publications', {
            preserveScroll: true,
            onSuccess: () => {
                setCreateModalOpen(false);
            },
            onError: () => {
                toastError('Gagal Membuat Slot', 'Pilih konten dan waktu penayangan yang valid.');
            },
        });
    };

    const isIgConnected = Boolean(instagramSettings?.connected || props.instagramStatus?.connected);
    const igUsername = instagramSettings?.username || props.instagramStatus?.username || 'instagram';

    return (
        <AppLayout title="Publishing & Optimization">
            <PageHeader
                title="Publishing & Optimization"
                subtitle="Pusat kendali mutu (QC) pra-publikasi kanal, penayangan otomatis Meta Graph API, dan konfirmasi bukti tayang."
                meta={
                    isIgConnected ? (
                        <Link
                            href="/instagram/library"
                            className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-medium bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] border border-[var(--md-sys-color-outline-variant)]/60 hover:opacity-90 transition-opacity active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                        >
                            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>@{igUsername}</span>
                        </Link>
                    ) : can?.manageSettings ? (
                        <Link
                            href="/settings"
                            className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-medium bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] border border-[var(--md-sys-color-outline-variant)]/60 hover:underline transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                        >
                            Hubungkan IG
                        </Link>
                    ) : null
                }
                actions={
                    <>
                        <Button
                            type="button"
                            variant="outline"
                            size="md"
                            icon={<HelpCircle className="w-4 h-4" />}
                            onClick={() => setShowGuide((v) => !v)}
                        >
                            {showGuide ? 'Tutup Panduan' : 'Panduan Alur'}
                        </Button>
                        {can?.managePublishing && (
                            <Button
                                variant="primary"
                                size="md"
                                icon={<Plus className="w-4 h-4" />}
                                onClick={() => {
                                    createSlotForm.clearErrors();
                                    setCreateModalOpen(true);
                                }}
                            >
                                Slot Publikasi Baru
                            </Button>
                        )}
                    </>
                }
            />

            <div className="space-y-5">
                {/* Visual Pipeline Guide Banner (Flat single container, zero nested cards) */}
                {showGuide && (
                    <div className="p-4 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] space-y-3">
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2 min-w-0">
                                <ShieldCheck className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" aria-hidden="true" />
                                <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Cara Kerja Meja Publikasi SPARC v3
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowGuide(false)}
                                aria-label="Tutup panduan"
                                title="Tutup panduan"
                                className={`inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] transition-colors active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--md-sys-color-outline-variant)]/60 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 text-xs">
                            <div className="pb-3 md:pb-0 md:pr-4 space-y-1">
                                <span className="font-semibold text-[var(--md-sys-color-primary)] inline-flex items-center gap-2">
                                    <span className="w-5 h-5 rounded-md bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] text-xs inline-flex items-center justify-center font-semibold tabular-nums">
                                        1
                                    </span>
                                    Quality Control (QC)
                                </span>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                                    Centang kelayakan naskah, kesesuaian rasio desain/cover, mention akun pimpinan/mitra, dan tagar resmi per kanal.
                                </p>
                            </div>

                            <div className="py-3 md:py-0 md:px-4 space-y-1">
                                <span className="font-semibold text-[var(--md-sys-color-primary)] inline-flex items-center gap-2">
                                    <span className="w-5 h-5 rounded-md bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] text-xs inline-flex items-center justify-center font-semibold tabular-nums">
                                        2
                                    </span>
                                    Eksekusi Penayangan
                                </span>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                                    <strong>Instagram:</strong> Publish instan atau jadwalkan otomatis via Meta Graph API.{' '}
                                    <strong>Kanal Lain:</strong> Tayangkan di medsos terkait, lalu tempelkan URL bukti postingan.
                                </p>
                            </div>

                            <div className="pt-3 md:pt-0 md:pl-4 space-y-1">
                                <span className="font-semibold text-[var(--md-sys-color-primary)] inline-flex items-center gap-2">
                                    <span className="w-5 h-5 rounded-md bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] text-xs inline-flex items-center justify-center font-semibold tabular-nums">
                                        3
                                    </span>
                                    Otomatisasi Lanjutan
                                </span>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                                    Status konten terkunci sebagai <strong>Published</strong>, analitik performa aktif, dan tiket HaloAPU yang terhubung <strong>otomatis diselesaikan (Solve)</strong>.
                                </p>
                            </div>
                        </div>
                    </div>
                )}

                {/* Summary KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Antrean QC pra-publikasi
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1 block">
                            {pubs.filter((p) => !p.publishedActualAt).length}
                        </span>
                    </div>
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Jadwal hari ini / terlewat
                        </span>
                        <span
                            className={`sparc-code-id tabular-nums text-2xl font-bold mt-1 block ${
                                dueTodayCount > 0
                                    ? 'text-[var(--md-sys-color-tertiary)]'
                                    : 'text-[var(--md-sys-color-on-surface)]'
                            }`}
                        >
                            {dueTodayCount}
                        </span>
                    </div>
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Jadwal auto-publish IG
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-primary)] mt-1 block">
                            {activeSchedules.length}
                        </span>
                    </div>
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Telah resmi tayang
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-secondary)] mt-1 block">
                            {pubs.filter((p) => Boolean(p.publishedActualAt)).length}
                        </span>
                    </div>
                </div>

                {/* Filter Bar: Tabs, Platform, and Quick Search */}
                <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-3.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <Tabs
                        tabs={[
                            {
                                id: 'queue',
                                label: 'Antrean QC',
                                count: pendingPubs.length,
                            },
                            {
                                id: 'schedules',
                                label: 'Jadwal Auto-Publish IG',
                                count: activeSchedules.length,
                            },
                            {
                                id: 'published',
                                label: 'Riwayat Tayang',
                                count: completedPubs.length,
                            },
                        ]}
                        activeTab={activeTab}
                        onChange={(id) => setActiveTab(id as 'queue' | 'schedules' | 'published')}
                    />

                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            aria-label="Filter kanal publikasi"
                            value={platformFilter}
                            onChange={(e) => setPlatformFilter(e.target.value)}
                            className={`h-9 text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-3 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer transition-colors hover:border-[var(--md-sys-color-outline)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                        >
                            <option value="all">Semua Kanal Distribusi</option>
                            <option value="instagram">Instagram</option>
                            <option value="tiktok">TikTok</option>
                            <option value="youtube">YouTube</option>
                            <option value="website">Website Resmi</option>
                            <option value="whatsapp">WhatsApp Broadcast</option>
                        </select>

                        <div className="relative w-full sm:w-56">
                            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none" />
                            <input
                                type="search"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Cari judul atau kode..."
                                className={`w-full h-9 pl-8 pr-3 text-xs rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] hover:border-[var(--md-sys-color-outline)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                            />
                        </div>
                    </div>
                </div>

                {/* TAB 1: QC PRE-PUBLISH QUEUE */}
                {activeTab === 'queue' && (
                    <div className="space-y-4">
                        {pendingPubs.length === 0 ? (
                            <div className="p-12 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-center space-y-2">
                                <CheckCircle2 className="w-9 h-9 text-[var(--md-sys-color-secondary)] mx-auto" />
                                <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Seluruh antrean pra-publikasi telah tuntas
                                </p>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                    Konten yang telah disetujui pimpinan ke tahap <strong>Siap Tayang</strong> di Content Planner akan otomatis muncul di sini.
                                </p>
                            </div>
                        ) : (
                            pendingPubs.map((pub) => {
                                const checkedCount = pub.checklist.filter((c) => c.checked).length;
                                const totalCount = pub.checklist.length;
                                const allReady = totalCount > 0 && checkedCount === totalCount;
                                const schedDate = pub.scheduledAt.slice(0, 10);
                                const isOverdue = schedDate < today;
                                const isToday = schedDate === today;

                                const linkedItem = contentItems.find(
                                    (ci) => ci.id === pub.contentItemId || ci.contentId === pub.contentId
                                );
                                const designUrl = safeExternalHref(pub.mediaPreviewUrl || linkedItem?.resultDesignUrl);
                                const isCaptionExpanded = Boolean(expandedCaptions[pub.id]);
                                const captionText =
                                    (pub as PublishingRecord).captionDraft ||
                                    pub.caption ||
                                    linkedItem?.caption ||
                                    '';
                                const platformDisplayName =
                                    PLATFORM_DISPLAY_LABELS[pub.platform] ?? pub.platform;

                                return (
                                    <div
                                        key={pub.id}
                                        className={`bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border shadow-[var(--md-elevation-1)] p-5 space-y-4 transition-[border-color,box-shadow] duration-150 ${
                                            allReady
                                                ? 'border-[var(--md-sys-color-secondary)]/60'
                                                : 'border-[var(--md-sys-color-outline-variant)]'
                                        }`}
                                    >
                                        {/* Card Header */}
                                        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 pb-3 border-b border-[var(--md-sys-color-outline-variant)]/70">
                                            <div className="space-y-1.5 min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <ContentIdBadge contentId={pub.contentId} />
                                                    <PlatformChip platform={pub.platform} />
                                                    {linkedItem?.haloapuTicketId && (
                                                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[var(--md-sys-color-info-container)] text-[var(--md-sys-color-on-info-container)] tabular-nums">
                                                            Tiket #{linkedItem.haloapuTicketId} (Auto-solve aktif)
                                                        </span>
                                                    )}
                                                    {isOverdue && (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] tabular-nums">
                                                            <AlertTriangle className="w-3 h-3" /> Melewati Jadwal ({pub.scheduledAt})
                                                        </span>
                                                    )}
                                                    {isToday && (
                                                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] tabular-nums">
                                                            <Clock className="w-3 h-3" />
                                                            <span>Tayang Hari Ini</span>
                                                            <span>{pub.scheduledAt.slice(11, 16)} WIB</span>
                                                        </span>
                                                    )}
                                                    {!isOverdue && !isToday && (
                                                        <span className="sparc-code-id tabular-nums text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                                            Rencana Tayang: {pub.scheduledAt} WIB
                                                        </span>
                                                    )}
                                                </div>

                                                <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                                    {pub.title}
                                                </h3>
                                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                                    Penanggung Jawab Distribusi: <strong>{pub.picName}</strong>
                                                </p>
                                            </div>

                                            <div className="flex items-center gap-2 shrink-0 self-start">
                                                {/* Checklist Status Pill */}
                                                <span
                                                    className={`sparc-code-id tabular-nums px-2.5 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1.5 ${
                                                        allReady
                                                            ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] border-[var(--md-sys-color-secondary)]/35'
                                                            : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)]'
                                                    }`}
                                                >
                                                    {allReady ? (
                                                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--md-sys-color-secondary)]" />
                                                    ) : (
                                                        <Circle className="w-3.5 h-3.5" />
                                                    )}
                                                    QC {checkedCount}/{totalCount}
                                                </span>

                                                {/* Bulk Check All QC Shortcut */}
                                                {can?.managePublishing && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        icon={<CheckCheck className="w-3.5 h-3.5" />}
                                                        onClick={() => handleBulkChecklist(pub.id, !allReady)}
                                                        title={allReady ? 'Batalkan seluruh centang' : 'Centang semua butir QC'}
                                                    >
                                                        {allReady ? 'Reset QC' : 'Centang Semua'}
                                                    </Button>
                                                )}
                                            </div>
                                        </div>

                                        {/* Material & Caption Inspection Strip (flat tonal strip, no nested bordered card) */}
                                        {(designUrl || captionText) && (
                                            <div className="p-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] space-y-2 text-xs">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] inline-flex items-center gap-1.5">
                                                        <FileText className="w-3.5 h-3.5" /> Materi &amp; Naskah Tayang
                                                    </span>
                                                    {designUrl && (
                                                        <a
                                                            href={designUrl}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className={`inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                        >
                                                            Buka Desain / Video Final <ExternalLink className="w-3 h-3" />
                                                        </a>
                                                    )}
                                                </div>

                                                {captionText && (
                                                    <div className="text-xs text-[var(--md-sys-color-on-surface)] space-y-1">
                                                        <p className={isCaptionExpanded ? 'whitespace-pre-wrap' : 'line-clamp-2'}>
                                                            {captionText}
                                                        </p>
                                                        {captionText.length > 120 && (
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleCaptionExpand(pub.id)}
                                                                className={`text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded px-0.5 cursor-pointer active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                            >
                                                                {isCaptionExpanded ? 'Sembunyikan' : 'Baca Caption Lengkap'}
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {/* Channel Pre-Publish Optimization Checklist */}
                                        <div className="space-y-2">
                                            <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                                                Quality Control Pra-Publikasi ({platformDisplayName})
                                            </span>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                {pub.checklist.map((item) => (
                                                    <button
                                                        key={item.key}
                                                        type="button"
                                                        disabled={!can?.managePublishing}
                                                        onClick={() =>
                                                            handleToggleChecklist(
                                                                pub.id,
                                                                item.key,
                                                                item.checked
                                                            )
                                                        }
                                                        className={`p-2.5 rounded-lg border text-left flex items-start gap-2.5 text-xs transition-colors cursor-pointer active:scale-[0.99] disabled:opacity-60 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none ${
                                                            item.checked
                                                                ? 'bg-[var(--md-sys-color-secondary-container)]/50 border-[var(--md-sys-color-secondary)]/40 text-[var(--md-sys-color-on-surface)]'
                                                                : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] hover:border-[var(--md-sys-color-primary)]/50'
                                                        }`}
                                                    >
                                                        {item.checked ? (
                                                            <CheckCircle2 className="w-4 h-4 text-[var(--md-sys-color-secondary)] shrink-0 mt-0.5" />
                                                        ) : (
                                                            <Circle className="w-4 h-4 text-[var(--md-sys-color-on-surface-muted)] shrink-0 mt-0.5" />
                                                        )}
                                                        <span className="font-medium leading-snug">
                                                            {item.label}
                                                        </span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Active Instagram Schedule Status Banner */}
                                        {pub.platform === 'instagram' && (() => {
                                            const activeSched = igSchedules.find(
                                                (s) =>
                                                    (s.publicationSlotId === pub.id ||
                                                        (pub.contentItemId &&
                                                            s.contentItemId ===
                                                                pub.contentItemId.replace(/^ci-/, ''))) &&
                                                    ['queued', 'processing', 'failed'].includes(s.status)
                                            );
                                            if (!activeSched) {
                                                return null;
                                            }
                                            return (
                                                <div
                                                    className={`p-3 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 ${
                                                        activeSched.status === 'failed'
                                                            ? 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]'
                                                            : 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                                                    }`}
                                                >
                                                    <div className="space-y-0.5 min-w-0">
                                                        <div className="flex flex-wrap items-center gap-2 font-semibold tabular-nums">
                                                            <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                                                            <span>
                                                                {activeSched.status === 'queued'
                                                                    ? `Auto-Publish Terjadwal (${activeSched.mediaType}): ${activeSched.scheduledAt} WIB`
                                                                    : activeSched.status === 'processing'
                                                                      ? `Sedang Diproses Meta Graph API (${activeSched.mediaType})...`
                                                                      : `Eksekusi Auto-Publish Gagal (${activeSched.mediaType})`}
                                                            </span>
                                                        </div>
                                                        {activeSched.errorMessage && (
                                                            <p className="text-xs opacity-90">
                                                                {activeSched.errorMessage}
                                                            </p>
                                                        )}
                                                    </div>
                                                    {can?.managePublishing && (
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant="ghost"
                                                            isLoading={cancellingScheduleId === activeSched.id}
                                                            icon={<XCircle className="w-3.5 h-3.5" />}
                                                            onClick={() => handleCancelIgSchedule(activeSched.id)}
                                                        >
                                                            Batalkan Jadwal
                                                        </Button>
                                                    )}
                                                </div>
                                            );
                                        })()}

                                        {/* Execution Gate Area */}
                                        {can?.managePublishing && (
                                            <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-2.5">
                                                {!allReady ? (
                                                    <div className="px-3 py-2 rounded-lg bg-[var(--md-sys-color-surface-container-low)] text-xs text-[var(--md-sys-color-on-surface-muted)] flex items-center gap-2">
                                                        <Info className="w-4 h-4 text-[var(--md-sys-color-tertiary)] shrink-0" />
                                                        <span>
                                                            Lengkapi <strong className="tabular-nums">{totalCount - checkedCount}</strong> checklist QC di atas untuk mengaktifkan tombol eksekusi publikasi.
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <div className="px-3 py-2 rounded-lg bg-[var(--md-sys-color-secondary-container)]/60 text-xs text-[var(--md-sys-color-on-secondary-container)] flex items-center justify-between gap-2">
                                                        <span className="font-semibold flex items-center gap-1.5">
                                                            <CheckCircle2 className="w-4 h-4 text-[var(--md-sys-color-secondary)]" />
                                                            Lolos Quality Control: pilih metode penayangan.
                                                        </span>
                                                    </div>
                                                )}

                                                <form
                                                    onSubmit={(e) => handleMarkPublished(e, pub)}
                                                    className="flex flex-col lg:flex-row lg:items-center gap-2.5"
                                                    noValidate
                                                >
                                                    <div className="relative flex-1">
                                                        <Link2 className="w-4 h-4 absolute left-3 top-2.5 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none" />
                                                        <input
                                                            type="url"
                                                            aria-label={`URL bukti tayang ${pub.contentId}`}
                                                            placeholder={
                                                                allReady
                                                                    ? 'Opsi B: Tempel URL postingan tayang resmi (https://instagram.com/p/... atau tiktok.com/...)'
                                                                    : 'Selesaikan QC untuk mengaktifkan input URL bukti tayang'
                                                            }
                                                            disabled={!allReady}
                                                            value={urlInputs[pub.id] ?? ''}
                                                            onChange={(e) =>
                                                                setUrlInputs((prev) => ({
                                                                    ...prev,
                                                                    [pub.id]: e.target.value,
                                                                }))
                                                            }
                                                            className={`w-full h-9 pl-9 pr-3 text-xs rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                        />
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                                        {pub.platform === 'instagram' && (
                                                            <Button
                                                                type="button"
                                                                variant="primary"
                                                                size="md"
                                                                disabled={!allReady}
                                                                title="Publikasikan langsung atau jadwalkan otomatis via Meta Graph API"
                                                                icon={<Sparkles className="w-4 h-4" />}
                                                                onClick={() => openIgPublishModal(pub)}
                                                            >
                                                                Direct Publish / Jadwal IG
                                                            </Button>
                                                        )}
                                                        <Button
                                                            type="submit"
                                                            variant={pub.platform === 'instagram' ? 'outline' : 'primary'}
                                                            size="md"
                                                            disabled={!allReady}
                                                            isLoading={publishingId === pub.id}
                                                            icon={<Send className="w-4 h-4" />}
                                                        >
                                                            Tandai Resmi Tayang
                                                        </Button>
                                                    </div>
                                                </form>
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                )}

                {/* TAB 2: SCHEDULED INSTAGRAM QUEUE */}
                {activeTab === 'schedules' && (
                    <div className="space-y-4">
                        <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-3 text-xs">
                            <div className="flex items-center gap-2">
                                <CalendarClock className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
                                <span>
                                    Scheduler otomatis berjalan setiap <strong>1 menit</strong> via command <code>instagram:process-scheduled</code>.
                                </span>
                            </div>
                            <span className="font-semibold text-[var(--md-sys-color-primary)] tabular-nums">
                                {activeSchedules.length} Antrean Aktif
                            </span>
                        </div>

                        {activeSchedules.length === 0 ? (
                            <div className="p-12 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-center space-y-2">
                                <CalendarClock className="w-9 h-9 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                                <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Tidak ada jadwal Auto-Publish Instagram aktif
                                </p>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                    Buka antrean pra-publikasi di atas dan gunakan tombol <strong>Direct Publish / Jadwal IG</strong> untuk menjadwalkan penayangan otomatis.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {activeSchedules.map((sched) => (
                                    <div
                                        key={sched.id}
                                        className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                    >
                                        <div className="space-y-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                {sched.contentCode && <ContentIdBadge contentId={sched.contentCode} />}
                                                <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                                                    {sched.mediaType}
                                                </span>
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                                        sched.status === 'queued'
                                                            ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]'
                                                            : sched.status === 'processing'
                                                              ? 'bg-[var(--md-sys-color-info-container)] text-[var(--md-sys-color-on-info-container)]'
                                                              : 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]'
                                                    }`}
                                                >
                                                    {sched.status === 'queued'
                                                        ? 'Menunggu Jam Tayang'
                                                        : sched.status === 'processing'
                                                          ? 'Sedang Diproses Meta'
                                                          : 'Gagal Dieksekusi'}
                                                </span>
                                            </div>
                                            <h4 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                {sched.contentTitle || `Publikasi #${sched.publicationSlotId}`}
                                            </h4>
                                            <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] flex items-center gap-1.5 tabular-nums">
                                                <Clock className="w-3.5 h-3.5" />
                                                Waktu Tayang: <strong>{sched.scheduledAt} WIB</strong>
                                            </p>
                                            {sched.errorMessage && (
                                                <p className="text-xs text-[var(--md-sys-color-error)] font-medium pt-1">
                                                    Penyebab: {sched.errorMessage}
                                                </p>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-2 shrink-0">
                                            {safeExternalHref(sched.permalink) && (
                                                <a
                                                    href={safeExternalHref(sched.permalink) ?? undefined}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className={`inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                >
                                                    Buka di IG <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                                </a>
                                            )}
                                            {can?.managePublishing && sched.status === 'queued' && (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="ghost"
                                                    isLoading={cancellingScheduleId === sched.id}
                                                    icon={<XCircle className="w-3.5 h-3.5" />}
                                                    onClick={() => handleCancelIgSchedule(sched.id)}
                                                >
                                                    Batalkan Jadwal
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* TAB 3: PUBLISHED HISTORY */}
                {activeTab === 'published' && (
                    <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                        {completedPubs.length === 0 ? (
                            <div className="p-12 text-center space-y-2">
                                <CheckCircle2 className="w-9 h-9 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                                <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Belum ada riwayat publikasi resmi pada filter ini
                                </p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                            <th className="py-3 px-4">Kode &amp; Judul</th>
                                            <th className="py-3 px-3">Kanal</th>
                                            <th className="py-3 px-3">Waktu Tayang Aktual</th>
                                            <th className="py-3 px-3">Metrik Ringkas</th>
                                            <th className="py-3 px-3">Creator</th>
                                            <th className="py-3 px-4">Tautan Bukti Tayang</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                        {completedPubs.map((pub) => (
                                            <tr key={pub.id} className="notion-row">
                                                <td className="py-3 px-4 max-w-sm">
                                                    <div className="space-y-0.5 min-w-0">
                                                        <ContentIdBadge contentId={pub.contentId} />
                                                        <span className="font-semibold text-[var(--md-sys-color-on-surface)] block truncate">
                                                            {pub.title}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <PlatformChip platform={pub.platform} />
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap font-medium text-[var(--md-sys-color-on-surface)]">
                                                    <span className="sparc-code-id tabular-nums">
                                                        {pub.publishedActualAt || '-'}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap text-xs">
                                                    {pub.metrics ? (
                                                        <div className="inline-flex items-center gap-3 sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            <span>
                                                                Reach:{' '}
                                                                <strong className="text-[var(--md-sys-color-on-surface)]">
                                                                    {pub.metrics.reach !== null
                                                                        ? pub.metrics.reach.toLocaleString('id-ID')
                                                                        : '-'}
                                                                </strong>
                                                            </span>
                                                            <span>
                                                                Likes:{' '}
                                                                <strong className="text-[var(--md-sys-color-on-surface)]">
                                                                    {(pub.metrics.likes ?? 0).toLocaleString('id-ID')}
                                                                </strong>
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <span className="text-[var(--md-sys-color-on-surface-muted)]">-</span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap text-[var(--md-sys-color-on-surface-muted)]">
                                                    {pub.picName}
                                                </td>
                                                <td className="py-3 px-4 whitespace-nowrap">
                                                    {safeExternalHref(pub.publishedUrl) ? (
                                                        <a
                                                            href={safeExternalHref(pub.publishedUrl) ?? undefined}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className={`inline-flex items-center gap-1 font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                        >
                                                            Lihat Postingan <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                                        </a>
                                                    ) : (
                                                        <span className="text-[var(--md-sys-color-on-surface-muted)] italic">
                                                            Tanpa URL
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Create Publication Slot Modal */}
            <Modal
                isOpen={createModalOpen}
                onClose={() => setCreateModalOpen(false)}
                title="Tambah Slot Publikasi Kanal"
                description="Siapkan checklist optimasi pra-publikasi untuk kanal distribusi tambahan"
                maxWidth="md"
            >
                <form onSubmit={handleCreateSlot} className="space-y-4" noValidate>
                    <Select
                        label="Pilih Rencana Konten"
                        value={createSlotForm.data.content_item_id}
                        onChange={(e) => createSlotForm.setData('content_item_id', e.target.value)}
                        error={createSlotForm.errors.content_item_id}
                    >
                        {contentItems.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.contentId}: {item.title}
                            </option>
                        ))}
                    </Select>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Select
                            label="Kanal Distribusi"
                            value={createSlotForm.data.platform}
                            onChange={(e) => createSlotForm.setData('platform', e.target.value)}
                            error={createSlotForm.errors.platform}
                        >
                            <option value="instagram">Instagram</option>
                            <option value="tiktok">TikTok</option>
                            <option value="youtube">YouTube</option>
                            <option value="website">Website Resmi</option>
                            <option value="whatsapp">WhatsApp Broadcast</option>
                        </Select>

                        <Input
                            type="datetime-local"
                            label="Jadwal Publikasi"
                            required
                            value={createSlotForm.data.scheduled_at}
                            onChange={(e) => createSlotForm.setData('scheduled_at', e.target.value)}
                            error={createSlotForm.errors.scheduled_at}
                        />
                    </div>

                    <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            disabled={createSlotForm.processing}
                            onClick={() => setCreateModalOpen(false)}
                        >
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            isLoading={createSlotForm.processing}
                        >
                            Buat Checklist Kanal
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Direct Publish & Auto-Schedule Instagram Modal */}
            <Modal
                isOpen={Boolean(igModalPub)}
                onClose={() => setIgModalPub(null)}
                title="Direct Publish & Auto-Schedule Instagram"
                description={
                    igModalPub
                        ? `${igModalPub.contentId}: ${igModalPub.title}`
                        : 'Publikasi langsung atau penjadwalan otomatis via Meta Graph API'
                }
                maxWidth="xl"
            >
                <form onSubmit={handleSubmitIgPublish} className="space-y-4" noValidate>
                    {!isIgConnected && (
                        <div className="p-3 rounded-lg bg-[var(--md-sys-color-tertiary-container)] text-xs text-[var(--md-sys-color-on-tertiary-container)] flex items-center justify-between gap-2">
                            <span>
                                Akun Instagram Bisnis belum terhubung untuk Direct Publish. Anda tetap dapat mengaktifkan Auto-Publish Terjadwal, namun pastikan akun dihubungkan sebelum jam tayang tiba.
                            </span>
                            {can?.manageSettings && (
                                <Link
                                    href="/settings"
                                    className={`font-semibold underline shrink-0 rounded px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                >
                                    Pengaturan
                                </Link>
                            )}
                        </div>
                    )}

                    {/* Format Selector */}
                    <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                            Format Publikasi Instagram
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                            {(
                                [
                                    { id: 'IMAGE', label: 'Feed Foto', sub: '1 Gambar (1:1 / 4:5)', icon: ImageIcon },
                                    { id: 'CAROUSEL', label: 'Carousel', sub: '2-10 Slide', icon: Layers },
                                    { id: 'REELS', label: 'Reels Video', sub: '9:16 + Resumable', icon: Video },
                                ] as const
                            ).map((fmt) => {
                                const Icon = fmt.icon;
                                const active = igPublishForm.data.media_type === fmt.id;
                                return (
                                    <button
                                        key={fmt.id}
                                        type="button"
                                        onClick={() => igPublishForm.setData('media_type', fmt.id)}
                                        className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none ${
                                            active
                                                ? 'bg-[var(--md-sys-color-primary-container)]/50 border-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-surface)]'
                                                : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                                        }`}
                                    >
                                        <div className="flex items-center gap-1.5 text-xs font-semibold">
                                            <Icon className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                                            <span>{fmt.label}</span>
                                        </div>
                                        <span className="text-[11px] opacity-80 block mt-0.5">{fmt.sub}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Execution Mode Selector */}
                    <div className="space-y-2">
                        <label className="block text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                            Mode Eksekusi Penayangan
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup" aria-label="Mode eksekusi penayangan">
                            <label
                                className={`p-3 rounded-lg border text-left cursor-pointer transition-colors active:scale-[0.98] focus-within:ring-2 focus-within:ring-[var(--md-sys-color-primary)] focus-within:ring-offset-1 ${
                                    igPublishForm.data.publish_mode === 'immediate'
                                        ? 'bg-[var(--md-sys-color-secondary-container)]/50 border-[var(--md-sys-color-secondary)] text-[var(--md-sys-color-on-surface)]'
                                        : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)]'
                                }`}
                            >
                                <input
                                    type="radio"
                                    name="ig_publish_mode"
                                    value="immediate"
                                    checked={igPublishForm.data.publish_mode === 'immediate'}
                                    onChange={() => igPublishForm.setData('publish_mode', 'immediate')}
                                    className="sr-only"
                                />
                                <div className="text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap">
                                    <Send className="w-3.5 h-3.5 text-[var(--md-sys-color-secondary)] shrink-0" />
                                    <span>Publish Sekarang ke IG</span>
                                </div>
                                <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                    Tayangkan detik ini juga dan simpan permalink otomatis ke laporan.
                                </p>
                            </label>

                            <label
                                className={`p-3 rounded-lg border text-left cursor-pointer transition-colors active:scale-[0.98] focus-within:ring-2 focus-within:ring-[var(--md-sys-color-primary)] focus-within:ring-offset-1 ${
                                    igPublishForm.data.publish_mode === 'scheduled'
                                        ? 'bg-[var(--md-sys-color-primary-container)]/50 border-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-surface)]'
                                        : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)]'
                                }`}
                            >
                                <input
                                    type="radio"
                                    name="ig_publish_mode"
                                    value="scheduled"
                                    checked={igPublishForm.data.publish_mode === 'scheduled'}
                                    onChange={() => igPublishForm.setData('publish_mode', 'scheduled')}
                                    className="sr-only"
                                />
                                <div className="text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap">
                                    <CalendarClock className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
                                    <span>Auto-Publish Terjadwal</span>
                                </div>
                                <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                    Dieksekusi otomatis oleh sistem SPARC tepat pada jadwal tayang.
                                </p>
                            </label>
                        </div>

                        {igPublishForm.data.publish_mode === 'scheduled' && (
                            <div className="p-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-2">
                                <Input
                                    type="datetime-local"
                                    label="Waktu Tayang Otomatis (WIB)"
                                    required
                                    value={igPublishForm.data.scheduled_at}
                                    onChange={(e) => igPublishForm.setData('scheduled_at', e.target.value)}
                                    error={igPublishForm.errors.scheduled_at}
                                />
                                {bestPostingHours.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                        <span className="text-[var(--md-sys-color-on-surface-muted)] font-semibold">
                                            Jam Audiens Aktif (WIB):
                                        </span>
                                        {bestPostingHours.map((bh) => (
                                            <button
                                                key={bh}
                                                type="button"
                                                onClick={() => {
                                                    const datePrefix =
                                                        igPublishForm.data.scheduled_at.slice(0, 10) || today;
                                                    igPublishForm.setData(
                                                        'scheduled_at',
                                                        `${datePrefix}T${bh.slice(0, 5)}`
                                                    );
                                                }}
                                                className={`px-2 py-0.5 rounded-lg bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold tabular-nums hover:opacity-90 cursor-pointer active:scale-95 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                            >
                                                {bh}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Hybrid Media Source */}
                    <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                                <Upload className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                                Sumber Media (Upload File / URL HTTPS Publik)
                            </span>
                            {igPublishForm.data.media_type === 'REELS' && (
                                <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                    Resumable Binary Upload Aktif
                                </span>
                            )}
                        </div>

                        {isLocalStorage && igPublishForm.data.media_type !== 'REELS' && (
                            <div className="p-2.5 rounded-lg bg-[var(--md-sys-color-tertiary-container)] text-xs text-[var(--md-sys-color-on-tertiary-container)]">
                                <strong>Catatan Localhost:</strong> Server Anda berjalan di domain lokal. Meta Graph API mewajibkan URL HTTPS publik untuk <strong>Foto / Carousel</strong>. Untuk <strong>Reels</strong>, unggah berkas video lokal MP4/MOV langsung didukung tanpa URL publik.
                            </div>
                        )}

                        <div className="space-y-1">
                            <label className="block text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                {igPublishForm.data.media_type === 'REELS'
                                    ? 'Unggah Berkas Video MP4/MOV dari Komputer'
                                    : 'Unggah Berkas Gambar/Video'}
                            </label>
                            <input
                                type="file"
                                multiple={igPublishForm.data.media_type === 'CAROUSEL'}
                                accept={
                                    igPublishForm.data.media_type === 'REELS'
                                        ? 'video/mp4,video/quicktime'
                                        : 'image/jpeg,image/png,video/mp4'
                                }
                                onChange={(e) => {
                                    const files = e.target.files ? Array.from(e.target.files) : [];
                                    igPublishForm.setData('media_files', files);
                                }}
                                className={`w-full text-xs rounded-lg file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[var(--md-sys-color-primary-filled)] file:text-[var(--md-sys-color-on-primary)] hover:file:opacity-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                            />
                            {igPublishForm.data.media_files.length > 0 && (
                                <p className="text-xs text-[var(--md-sys-color-secondary)] font-semibold">
                                    {igPublishForm.data.media_files.length} berkas dipilih:{' '}
                                    {igPublishForm.data.media_files.map((f) => f.name).join(', ')}
                                </p>
                            )}
                            {igPublishForm.progress && (
                                <div className="w-full h-2 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden mt-1">
                                    <div
                                        className="h-full bg-[var(--md-sys-color-primary)]"
                                        style={{ width: `${igPublishForm.progress.percentage ?? 0}%` }}
                                    />
                                </div>
                            )}
                        </div>

                        <Textarea
                            label={
                                igPublishForm.data.media_type === 'CAROUSEL'
                                    ? 'Atau Tempel Tautan Media HTTPS Publik (1 URL per baris, 2-10 slide)'
                                    : 'Atau Tempel Tautan Media HTTPS Publik (File .jpg / .mp4)'
                            }
                            rows={igPublishForm.data.media_type === 'CAROUSEL' ? 3 : 2}
                            placeholder={
                                igPublishForm.data.media_type === 'CAROUSEL'
                                    ? 'https://cdn.instansi.go.id/slide-1.jpg\nhttps://cdn.instansi.go.id/slide-2.jpg'
                                    : 'https://cdn.instansi.go.id/materi-resmi.jpg'
                            }
                            value={igPublishForm.data.media_urls}
                            onChange={(e) => igPublishForm.setData('media_urls', e.target.value)}
                            error={igPublishForm.errors.media_urls}
                        />

                        {igPublishForm.data.media_type === 'REELS' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                <Input
                                    label="URL Cover Reels (Opsional, HTTPS)"
                                    placeholder="https://cdn.instansi.go.id/cover-9x16.jpg"
                                    value={igPublishForm.data.cover_url}
                                    onChange={(e) => igPublishForm.setData('cover_url', e.target.value)}
                                />
                                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--md-sys-color-on-surface)] pt-5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={igPublishForm.data.share_to_feed}
                                        onChange={(e) =>
                                            igPublishForm.setData('share_to_feed', e.target.checked)
                                        }
                                        className={`rounded border-[var(--md-sys-color-outline)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                    />
                                    Tampilkan juga di Grid Profil Utama
                                </label>
                            </div>
                        )}
                    </div>

                    <Textarea
                        label="Caption Resmi & Hashtag (Maks. 2.200 Karakter)"
                        rows={4}
                        value={igPublishForm.data.caption}
                        onChange={(e) => igPublishForm.setData('caption', e.target.value)}
                        error={igPublishForm.errors.caption}
                    />

                    <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            disabled={igPublishForm.processing}
                            onClick={() => setIgModalPub(null)}
                        >
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            isLoading={igPublishForm.processing}
                            icon={
                                igPublishForm.data.publish_mode === 'scheduled' ? (
                                    <CalendarClock className="w-4 h-4" />
                                ) : (
                                    <Send className="w-4 h-4" />
                                )
                            }
                        >
                            {igPublishForm.data.publish_mode === 'scheduled'
                                ? 'Simpan Jadwal Auto-Publish'
                                : 'Publish Sekarang ke Instagram'}
                        </Button>
                    </div>
                </form>
            </Modal>
        </AppLayout>
    );
}
