import React, { useEffect, useMemo, useState } from 'react';
import { Link, router, useForm, usePage } from '@inertiajs/react';
import {
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    ExternalLink,
    Eye,
    EyeOff,
    Filter,
    Heart,
    Image as ImageIcon,
    Layers,
    LayoutList,
    Lightbulb,
    MessageCircle,
    RefreshCw,
    Search,
    Send,
    Sparkles,
    Trash2,
    X,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Select } from '@/Components/UI/Select';
import { ContentIdBadge } from '@/Components/UI/Semantics';
import { Tabs } from '@/Components/UI/Tabs';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import type { InstagramPublicComment, SparcSystemSettings, SparcTeamMember } from '@/types/sparc';

export interface PostWithCommentsSummary {
    igMediaId: string;
    contentItemId?: string | null;
    contentCode?: string;
    contentTitle?: string;
    mediaCaptionExcerpt?: string;
    mediaPermalink?: string;
    mediaThumbnailUrl?: string;
    commentsCount: number;
    unrepliedCount: number;
}

interface CommentsPageProps {
    comments: InstagramPublicComment[];
    summary: {
        total: number;
        unreplied: number;
        replied: number;
        hidden: number;
        converted: number;
    };
    postsWithComments?: PostWithCommentsSummary[];
    filters: {
        status: string;
        q: string;
        content_item_id?: string;
        media_id?: string;
    };
    team: SparcTeamMember[];
    instagramSettings?: SparcSystemSettings['instagram'];
}

const QUICK_REPLIES = [
    'Terima kasih atas tanggapannya! Informasi resmi lebih lanjut dapat diakses melalui tautan bio kami.',
    'Halo, terima kasih atas pertanyaannya. Tim layanan kami siap membantu melalui kanal pengaduan resmi.',
    'Apresiasi setinggi-tingginya atas masukan Anda bagi peningkatan kualitas layanan publik kami.',
];

export default function CommentsIndex({
    comments = [],
    summary = { total: 0, unreplied: 0, replied: 0, hidden: 0, converted: 0 },
    postsWithComments = [],
    filters = { status: 'all', q: '', content_item_id: '', media_id: '' },
    team = [],
    instagramSettings,
}: CommentsPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const { error: toastError } = useToast();

    const [isSyncing, setIsSyncing] = useState(false);
    const [selectedStatus, setSelectedStatus] = useState(filters.status || 'all');
    const [selectedMediaId, setSelectedMediaId] = useState(filters.media_id || 'all');
    const [searchText, setSearchText] = useState(filters.q ?? '');
    const [viewMode, setViewMode] = useState<'grouped' | 'stream'>('grouped');
    const [collapsedPosts, setCollapsedPosts] = useState<Record<string, boolean>>({});

    useEffect(() => {
        setSelectedStatus(filters.status || 'all');
        setSelectedMediaId(filters.media_id || 'all');
        setSearchText(filters.q ?? '');
    }, [filters.status, filters.media_id, filters.q]);

    const [openReplyId, setOpenReplyId] = useState<string | null>(null);
    const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
    const [sendingReplyId, setSendingReplyId] = useState<string | null>(null);
    const [busyActionId, setBusyActionId] = useState<string | null>(null);
    const [convertTarget, setConvertTarget] = useState<InstagramPublicComment | null>(null);

    const convertForm = useForm({
        title: '',
        format: 'reels',
        pillar: 'edukasi',
        pic_name: team[0]?.name ?? 'Tim HUMAS',
    });

    const igHandleLabel = props.instagramStatus?.username
        ? `@${props.instagramStatus.username}`
        : 'Akun IG Resmi';

    const applyFilter = (
        nextStatus: string = selectedStatus,
        nextMediaId: string = selectedMediaId,
        nextQ: string = searchText
    ) => {
        const cleanStatus = nextStatus || 'all';
        const cleanMediaId = nextMediaId || 'all';
        setSelectedStatus(cleanStatus);
        setSelectedMediaId(cleanMediaId);

        const queryParams: Record<string, string> = {};
        if (cleanStatus !== 'all') {
            queryParams.status = cleanStatus;
        }
        if (cleanMediaId !== 'all') {
            queryParams.media_id = cleanMediaId;
        }
        if (nextQ.trim() !== '') {
            queryParams.q = nextQ.trim();
        }

        router.get('/instagram/comments', queryParams, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    const handleSyncComments = () => {
        setIsSyncing(true);
        router.post(
            '/instagram/comments/sync',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsSyncing(false),
            }
        );
    };

    const handleSendReply = (e: React.FormEvent, comment: InstagramPublicComment) => {
        e.preventDefault();
        const msg = (replyDrafts[comment.id] ?? '').trim();
        if (!msg) {
            toastError('Balasan Kosong', 'Ketik pesan balasan resmi terlebih dahulu.');
            return;
        }
        setSendingReplyId(comment.id);
        router.post(
            `/instagram/comments/${comment.id}/reply`,
            { message: msg },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setReplyDrafts((prev) => ({ ...prev, [comment.id]: '' }));
                    setOpenReplyId(null);
                },
                onFinish: () => setSendingReplyId(null),
            }
        );
    };

    const handleToggleHide = (comment: InstagramPublicComment) => {
        setBusyActionId(comment.id);
        router.patch(
            `/instagram/comments/${comment.id}/hide`,
            { hide: !comment.isHidden },
            {
                preserveScroll: true,
                onFinish: () => setBusyActionId(null),
            }
        );
    };

    const handleDeleteComment = (comment: InstagramPublicComment) => {
        if (!confirm(`Hapus permanen komentar dari @${comment.username} dari Instagram?`)) {
            return;
        }
        setBusyActionId(comment.id);
        router.delete(`/instagram/comments/${comment.id}`, {
            preserveScroll: true,
            onFinish: () => setBusyActionId(null),
        });
    };

    const openConvertModal = (comment: InstagramPublicComment) => {
        setConvertTarget(comment);
        const snippet = comment.text.trim() ? comment.text.slice(0, 60) : 'Komentar Audiens IG';
        convertForm.setData({
            title: `Tanggapan @${comment.username}: ${snippet}`,
            format: 'reels',
            pillar: 'edukasi',
            pic_name: team[0]?.name ?? 'Tim HUMAS',
        });
    };

    const submitConvert = (e: React.FormEvent) => {
        e.preventDefault();
        if (!convertTarget) {
            return;
        }
        convertForm.post(`/instagram/comments/${convertTarget.id}/convert`, {
            preserveScroll: true,
            onSuccess: () => setConvertTarget(null),
        });
    };

    const toggleCollapsePost = (postKey: string) => {
        setCollapsedPosts((prev) => ({ ...prev, [postKey]: !prev[postKey] }));
    };

    // Instant client-side + server-synced filtered comments
    const filteredComments = useMemo(() => {
        const qLower = searchText.trim().toLowerCase();
        return comments.filter((cm) => {
            if (selectedMediaId && selectedMediaId !== 'all' && cm.igMediaId !== selectedMediaId) {
                return false;
            }
            if (selectedStatus === 'unreplied' && (cm.isReplied || cm.isHidden)) {
                return false;
            }
            if (selectedStatus === 'replied' && !cm.isReplied) {
                return false;
            }
            if (selectedStatus === 'hidden' && !cm.isHidden) {
                return false;
            }
            if (selectedStatus === 'converted' && !cm.convertedContentItemId) {
                return false;
            }
            if (qLower !== '') {
                const hay = `${cm.username} ${cm.text} ${cm.contentTitle ?? ''} ${cm.mediaCaptionExcerpt ?? ''}`.toLowerCase();
                if (!hay.includes(qLower)) {
                    return false;
                }
            }
            return true;
        });
    }, [comments, selectedMediaId, selectedStatus, searchText]);

    // Group comments by target post
    const groupedByPost = useMemo(() => {
        const map = new Map<
            string,
            {
                key: string;
                mediaId?: string;
                contentCode?: string;
                contentTitle?: string;
                mediaCaptionExcerpt?: string;
                mediaPermalink?: string;
                mediaThumbnailUrl?: string;
                unrepliedCount: number;
                comments: InstagramPublicComment[];
            }
        >();

        filteredComments.forEach((cm) => {
            const postKey = cm.igMediaId || cm.contentItemId || cm.mediaPermalink || 'unlinked';
            if (!map.has(postKey)) {
                map.set(postKey, {
                    key: postKey,
                    mediaId: cm.igMediaId,
                    contentCode: cm.contentCode ?? undefined,
                    contentTitle: cm.contentTitle ?? undefined,
                    mediaCaptionExcerpt: cm.mediaCaptionExcerpt ?? undefined,
                    mediaPermalink: cm.mediaPermalink ?? undefined,
                    mediaThumbnailUrl: cm.mediaThumbnailUrl ?? undefined,
                    unrepliedCount: 0,
                    comments: [],
                });
            }
            const group = map.get(postKey)!;
            group.comments.push(cm);
            if (!cm.isReplied && !cm.isHidden) {
                group.unrepliedCount++;
            }
        });

        return Array.from(map.values()).sort((a, b) => b.unrepliedCount - a.unrepliedCount);
    }, [filteredComments]);

    // Active filtered post summary if user selected a single post
    const activeFilteredPost = useMemo(() => {
        if (!selectedMediaId || selectedMediaId === 'all') return null;
        return (
            postsWithComments.find((p) => p.igMediaId === selectedMediaId) ||
            groupedByPost.find((g) => g.mediaId === selectedMediaId) ||
            null
        );
    }, [selectedMediaId, postsWithComments, groupedByPost]);

    // Helper: Render single comment item (flat row in grouped view, standalone card in stream view)
    const renderCommentItem = (cm: InstagramPublicComment, showPostHeader = false) => {
        const isReplyOpen = openReplyId === cm.id;
        const isBusy = busyActionId === cm.id;

        const innerContent = (
            <div className="space-y-3">
                {/* Comment Content */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-[var(--md-sys-color-on-surface)]">
                                @{cm.username}
                            </span>
                            <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                {cm.commentedAt}
                            </span>
                            {cm.likeCount > 0 && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--md-sys-color-error)] font-semibold tabular-nums">
                                    <Heart className="w-3 h-3 fill-current" />
                                    <span>{cm.likeCount}</span>
                                </span>
                            )}
                            {cm.isReplied ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                    <CheckCircle2 className="w-3 h-3" /> Sudah Dibalas
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
                                    Menunggu Balasan
                                </span>
                            )}
                            {cm.isHidden && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                                    <EyeOff className="w-3 h-3" /> Disembunyikan di IG
                                </span>
                            )}
                            {cm.convertedContentCode && (
                                <Link
                                    href="/content"
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                >
                                    <Lightbulb className="w-3 h-3" /> Ide {cm.convertedContentCode}
                                </Link>
                            )}
                        </div>

                        <p className="text-sm text-[var(--md-sys-color-on-surface)] leading-relaxed">
                            {cm.text.trim() ? (
                                cm.text
                            ) : (
                                <span className="italic text-[var(--md-sys-color-on-surface-muted)]">
                                    [Stiker / GIF Instagram]
                                </span>
                            )}
                        </p>
                    </div>

                    {/* Moderation Actions */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {(can?.updateTasks || can?.managePublishing) && (
                            <>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant={isReplyOpen ? 'primary' : 'outline'}
                                    icon={<Send className="w-3 h-3" />}
                                    onClick={() => setOpenReplyId(isReplyOpen ? null : cm.id)}
                                >
                                    Balas
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isBusy}
                                    icon={cm.isHidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                                    onClick={() => handleToggleHide(cm)}
                                >
                                    {cm.isHidden ? 'Tampilkan' : 'Sembunyikan'}
                                </Button>
                            </>
                        )}

                        {can?.editContent && !cm.convertedContentItemId && (
                            <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                icon={<Lightbulb className="w-3 h-3" />}
                                onClick={() => openConvertModal(cm)}
                            >
                                Jadikan Ide Konten
                            </Button>
                        )}

                        {(can?.managePublishing || can?.approveContent) && (
                            <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isBusy}
                                className="text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/40"
                                onClick={() => handleDeleteComment(cm)}
                                title="Hapus permanen dari Instagram"
                                aria-label={`Hapus komentar @${cm.username}`}
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                        )}
                    </div>
                </div>

                {/* Official Reply Bubble */}
                {cm.replyText && (
                    <div className="ml-4 pl-3.5 py-2.5 pr-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border-l-2 border-[var(--md-sys-color-secondary)] text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-[var(--md-sys-color-secondary)]">
                                Balasan Resmi ({cm.repliedBy || 'HUMAS'})
                            </span>
                            {cm.repliedAt && (
                                <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-muted)]">
                                    {cm.repliedAt}
                                </span>
                            )}
                        </div>
                        <p className="text-[var(--md-sys-color-on-surface)]">{cm.replyText}</p>
                    </div>
                )}

                {/* Inline Reply Composer */}
                {isReplyOpen && (
                    <form
                        onSubmit={(e) => handleSendReply(e, cm)}
                        className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/70 space-y-2.5"
                    >
                        <Textarea
                            label={`Balas sebagai ${igHandleLabel}`}
                            rows={2}
                            value={replyDrafts[cm.id] ?? ''}
                            onChange={(e) =>
                                setReplyDrafts((prev) => ({
                                    ...prev,
                                    [cm.id]: e.target.value,
                                }))
                            }
                            placeholder="Ketik balasan resmi institusi..."
                        />

                        {/* Quick Replies chips */}
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] font-semibold flex items-center gap-1">
                                <Sparkles className="w-3 h-3 text-[var(--md-sys-color-tertiary)]" /> Template Cepat:
                            </span>
                            {QUICK_REPLIES.map((tmpl, idx) => (
                                <button
                                    key={idx}
                                    type="button"
                                    onClick={() =>
                                        setReplyDrafts((prev) => ({
                                            ...prev,
                                            [cm.id]: tmpl,
                                        }))
                                    }
                                    className={`text-[11px] px-2.5 py-1 rounded-lg bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] transition-colors cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                >
                                    Tanggapan #{idx + 1}
                                </button>
                            ))}
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                            <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => setOpenReplyId(null)}
                            >
                                Batal
                            </Button>
                            <Button
                                type="submit"
                                size="sm"
                                variant="primary"
                                isLoading={sendingReplyId === cm.id}
                                icon={<Send className="w-3 h-3" />}
                            >
                                Kirim ke Instagram
                            </Button>
                        </div>
                    </form>
                )}
            </div>
        );

        if (!showPostHeader) {
            return (
                <div
                    key={cm.id}
                    className={`p-4 transition-colors ${cm.isHidden ? 'opacity-75 bg-[var(--md-sys-color-surface-container-low)]/50' : ''}`}
                >
                    {innerContent}
                </div>
            );
        }

        return (
            <div
                key={cm.id}
                className={`rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border shadow-[var(--md-elevation-1)] overflow-hidden transition-colors ${
                    cm.isHidden
                        ? 'border-[var(--md-sys-color-tertiary)]/50 opacity-80'
                        : 'border-[var(--md-sys-color-outline-variant)]'
                }`}
            >
                <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)]">
                    <div className="flex items-center gap-2.5 min-w-0">
                        {cm.mediaThumbnailUrl ? (
                            <img
                                src={cm.mediaThumbnailUrl}
                                alt="Post thumbnail"
                                className="w-8 h-8 rounded-lg object-cover shrink-0 border border-[var(--md-sys-color-outline-variant)]"
                            />
                        ) : (
                            <div className="w-8 h-8 rounded-lg bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
                                <ImageIcon className="w-4 h-4" />
                            </div>
                        )}
                        <div className="min-w-0 flex items-center gap-1.5">
                            {cm.contentCode && <ContentIdBadge contentId={cm.contentCode} />}
                            <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] truncate block max-w-sm">
                                {cm.contentTitle || cm.mediaCaptionExcerpt || 'Postingan Instagram'}
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {cm.igMediaId && (
                            <button
                                type="button"
                                onClick={() => applyFilter(selectedStatus, cm.igMediaId, searchText)}
                                className={`text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline inline-flex items-center gap-1 rounded px-1.5 py-0.5 cursor-pointer active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                title="Filter hanya komentar untuk postingan ini"
                            >
                                <Filter className="w-3 h-3" /> Hanya Post Ini
                            </button>
                        )}
                        {cm.mediaPermalink && (
                            <a
                                href={cm.mediaPermalink}
                                target="_blank"
                                rel="noreferrer"
                                className={`text-xs font-semibold text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-primary)] inline-flex items-center gap-1 rounded px-1.5 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                            >
                                Buka IG <ExternalLink className="w-3 h-3" />
                            </a>
                        )}
                    </div>
                </div>

                <div className="p-4">{innerContent}</div>
            </div>
        );
    };

    return (
        <AppLayout title="Moderasi Komentar Instagram">
            <PageHeader
                title="Moderasi Komentar Instagram"
                subtitle="Satu meja kerja terpusat untuk memantau tanggapan audiens publik, deteksi postingan, balasan resmi, dan penjaringan ide konten."
                meta={
                    <span className="inline-flex items-center h-7 px-2.5 rounded-lg text-xs font-medium bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border border-[var(--md-sys-color-outline-variant)]">
                        {igHandleLabel}
                    </span>
                }
                actions={
                    <Button
                        type="button"
                        variant="primary"
                        size="md"
                        isLoading={isSyncing}
                        icon={<RefreshCw className="w-4 h-4" />}
                        onClick={handleSyncComments}
                    >
                        Tarik Komentar IG
                    </Button>
                }
            />

            <div className="space-y-5">
                {/* Metrics Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Total komentar
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1 block">
                            {summary.total}
                        </span>
                    </div>
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Belum dibalas
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-tertiary)] mt-1 block">
                            {summary.unreplied}
                        </span>
                    </div>
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Sudah dibalas
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-secondary)] mt-1 block">
                            {summary.replied}
                        </span>
                    </div>
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Disembunyikan
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface-variant)] mt-1 block">
                            {summary.hidden}
                        </span>
                    </div>
                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] col-span-2 sm:col-span-1">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Jadi ide konten
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-primary)] mt-1 block">
                            {summary.converted}
                        </span>
                    </div>
                </div>

                {/* Filter Toolbar: Status Tabs, Post Dropdown, Search & View Switcher */}
                <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-4 rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-3.5">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        {/* Status Tabs */}
                        <Tabs
                            tabs={[
                                { id: 'all', label: 'Semua', count: summary.total },
                                { id: 'unreplied', label: 'Belum Dibalas', count: summary.unreplied },
                                { id: 'replied', label: 'Dibalas', count: summary.replied },
                                { id: 'hidden', label: 'Disembunyikan', count: summary.hidden },
                                { id: 'converted', label: 'Ide Konten', count: summary.converted },
                            ]}
                            activeTab={selectedStatus}
                            onChange={(id) => applyFilter(id, selectedMediaId, searchText)}
                        />

                        {/* View Mode Toggle Switcher */}
                        <div className="flex items-center gap-1 bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] p-1 rounded-lg shrink-0 self-start lg:self-center">
                            <button
                                type="button"
                                onClick={() => setViewMode('grouped')}
                                className={`flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none ${
                                    viewMode === 'grouped'
                                        ? 'bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-primary)] shadow-[var(--md-elevation-1)]'
                                        : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                }`}
                                title="Kelompokkan komentar berdasarkan postingan Instagram"
                            >
                                <Layers className="w-3.5 h-3.5" /> Per Postingan
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('stream')}
                                className={`flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none ${
                                    viewMode === 'stream'
                                        ? 'bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-primary)] shadow-[var(--md-elevation-1)]'
                                        : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                }`}
                                title="Tampilan linimasa semua komentar dengan label postingan"
                            >
                                <LayoutList className="w-3.5 h-3.5" /> Semua Komen
                            </button>
                        </div>
                    </div>

                    {/* Secondary Row: Post Selector & Search Input */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60">
                        {/* Dropdown Filter Postingan Spesifik */}
                        <div className="flex items-center gap-2 w-full sm:w-auto">
                            <Filter className="w-4 h-4 text-[var(--md-sys-color-on-surface-muted)] shrink-0" />
                            <select
                                aria-label="Filter postingan Instagram"
                                value={selectedMediaId}
                                onChange={(e) => applyFilter(selectedStatus, e.target.value, searchText)}
                                className={`w-full sm:w-80 h-9 px-3 text-xs rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                            >
                                <option value="all">
                                    Semua Postingan ({postsWithComments.length} postingan aktif)
                                </option>
                                {postsWithComments.map((p) => {
                                    const titleLabel = p.contentTitle || p.mediaCaptionExcerpt?.slice(0, 40) || 'Postingan IG';
                                    const codePrefix = p.contentCode ? `[${p.contentCode}] ` : '';
                                    return (
                                        <option key={p.igMediaId} value={p.igMediaId}>
                                            {codePrefix}{titleLabel} ({p.commentsCount} komen{p.unrepliedCount > 0 ? `, ${p.unrepliedCount} baru` : ''})
                                        </option>
                                    );
                                })}
                            </select>
                        </div>

                        {/* Search Input */}
                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                applyFilter(selectedStatus, selectedMediaId, searchText);
                            }}
                            className="relative w-full sm:w-72"
                        >
                            <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none" />
                            <input
                                type="search"
                                aria-label="Cari username atau teks komentar"
                                value={searchText}
                                onChange={(e) => setSearchText(e.target.value)}
                                placeholder="Cari @username atau teks..."
                                className={`w-full h-9 pl-9 pr-3 text-xs rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                            />
                        </form>
                    </div>
                </div>

                {/* Active Post Filter Ribbon (if filtering single post) */}
                {Boolean(selectedMediaId && selectedMediaId !== 'all') && (
                    <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-primary)]/25 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-3 min-w-0">
                            {activeFilteredPost?.mediaThumbnailUrl ? (
                                <img
                                    src={activeFilteredPost.mediaThumbnailUrl}
                                    alt="Post thumbnail"
                                    className="w-9 h-9 rounded-lg object-cover shrink-0 border border-[var(--md-sys-color-outline-variant)]"
                                />
                            ) : (
                                <div className="w-9 h-9 rounded-lg bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] flex items-center justify-center shrink-0">
                                    <ImageIcon className="w-4 h-4" />
                                </div>
                            )}
                            <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-2">
                                    <span className="font-medium text-xs opacity-85">
                                        Fokus postingan
                                    </span>
                                    {activeFilteredPost?.contentCode && (
                                        <span className="sparc-code-id font-semibold px-1.5 py-0.5 rounded bg-[var(--md-sys-color-surface)]/60 text-[11px] tabular-nums">
                                            {activeFilteredPost.contentCode}
                                        </span>
                                    )}
                                </div>
                                <p className="font-semibold truncate text-sm">
                                    {activeFilteredPost?.contentTitle || activeFilteredPost?.mediaCaptionExcerpt || selectedMediaId}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            {activeFilteredPost?.mediaPermalink && (
                                <a
                                    href={activeFilteredPost.mediaPermalink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className={`text-xs font-semibold hover:underline inline-flex items-center gap-1 rounded px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                >
                                    Buka IG <ExternalLink className="w-3 h-3" />
                                </a>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                icon={<X className="w-3.5 h-3.5" />}
                                onClick={() => applyFilter(selectedStatus, 'all', searchText)}
                            >
                                Reset Fokus Post
                            </Button>
                        </div>
                    </div>
                )}

                {/* Comments Content Display */}
                {filteredComments.length === 0 ? (
                    <div className="p-12 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-center space-y-2">
                        <MessageCircle className="w-9 h-9 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                        <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                            Belum ada komentar publik pada filter ini
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                            Klik tombol <strong>Tarik Komentar IG</strong> di kanan atas untuk menyinkronkan tanggapan audiens terbaru dari Meta Graph API.
                        </p>
                    </div>
                ) : viewMode === 'grouped' ? (
                    /* VIEW 1: GROUPED BY POST (Flat divided rows inside each post group) */
                    <div className="space-y-4">
                        {groupedByPost.map((postGroup) => {
                            const isCollapsed = Boolean(collapsedPosts[postGroup.key]);
                            return (
                                <div
                                    key={postGroup.key}
                                    className="rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] shadow-[var(--md-elevation-1)] overflow-hidden"
                                >
                                    {/* Post Identity Header */}
                                    <div className="p-4 bg-[var(--md-sys-color-surface-container-low)] border-b border-[var(--md-sys-color-outline-variant)] flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                                        <div className="flex items-center gap-3 min-w-0">
                                            {postGroup.mediaThumbnailUrl ? (
                                                <img
                                                    src={postGroup.mediaThumbnailUrl}
                                                    alt="Thumbnail"
                                                    className="w-12 h-12 rounded-lg object-cover shrink-0 border border-[var(--md-sys-color-outline-variant)]"
                                                />
                                            ) : (
                                                <div className="w-12 h-12 rounded-lg bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
                                                    <ImageIcon className="w-6 h-6" />
                                                </div>
                                            )}
                                            <div className="min-w-0 space-y-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {postGroup.contentCode && (
                                                        <ContentIdBadge contentId={postGroup.contentCode} />
                                                    )}
                                                    <span className="text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)]">
                                                        {postGroup.comments.length} Komentar
                                                    </span>
                                                    {postGroup.unrepliedCount > 0 && (
                                                        <span className="text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
                                                            {postGroup.unrepliedCount} Belum Dibalas
                                                        </span>
                                                    )}
                                                </div>
                                                <h4 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] truncate max-w-xl">
                                                    {postGroup.contentTitle || postGroup.mediaCaptionExcerpt || 'Postingan Instagram'}
                                                </h4>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                                            {postGroup.mediaId && selectedMediaId !== postGroup.mediaId && (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="ghost"
                                                    icon={<Filter className="w-3.5 h-3.5" />}
                                                    onClick={() => applyFilter(selectedStatus, postGroup.mediaId!, searchText)}
                                                >
                                                    Fokus Post Ini
                                                </Button>
                                            )}
                                            {postGroup.mediaPermalink && (
                                                <a
                                                    href={postGroup.mediaPermalink}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className={`text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                >
                                                    Buka IG <ExternalLink className="w-3.5 h-3.5" />
                                                </a>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => toggleCollapsePost(postGroup.key)}
                                                aria-label={isCollapsed ? 'Tampilkan komentar' : 'Sembunyikan komentar'}
                                                aria-expanded={!isCollapsed}
                                                className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                title={isCollapsed ? 'Tampilkan Komentar' : 'Sembunyikan Komentar'}
                                            >
                                                {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                                            </button>
                                        </div>
                                    </div>

                                    {/* Flat Divided Comment Rows (zero card-in-card nesting) */}
                                    {!isCollapsed ? (
                                        <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                            {postGroup.comments.map((cm) => renderCommentItem(cm, false))}
                                        </div>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => toggleCollapsePost(postGroup.key)}
                                            className="w-full p-3 text-center text-xs text-[var(--md-sys-color-on-surface-muted)] cursor-pointer hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors whitespace-nowrap disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none"
                                        >
                                            Tampilkan {postGroup.comments.length} komentar
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    /* VIEW 2: STREAM WITH TOP POST CONTEXT RIBBON */
                    <div className="space-y-3.5">
                        {filteredComments.map((cm) => renderCommentItem(cm, true))}
                    </div>
                )}
            </div>

            {/* Convert Comment to Content Idea Modal */}
            <Modal
                isOpen={Boolean(convertTarget)}
                onClose={() => setConvertTarget(null)}
                title="Jadikan Komentar Sebagai Ide Konten"
            >
                <form onSubmit={submitConvert} className="space-y-4">
                    {convertTarget && (
                        <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-xs space-y-1">
                            <span className="font-bold text-[var(--md-sys-color-on-surface)] block">
                                Pertanyaan @{convertTarget.username}:
                            </span>
                            <p className="text-[var(--md-sys-color-on-surface-variant)] italic">
                                &ldquo;{convertTarget.text}&rdquo;
                            </p>
                        </div>
                    )}

                    <Input
                        label="Judul Rencana Konten"
                        required
                        value={convertForm.data.title}
                        onChange={(e) => convertForm.setData('title', e.target.value)}
                        error={convertForm.errors.title}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Select
                            label="Format Produksi"
                            value={convertForm.data.format}
                            onChange={(e) => convertForm.setData('format', e.target.value)}
                        >
                            <option value="reels">Instagram Reels (9:16)</option>
                            <option value="carousel">Carousel Edukasi (4:5)</option>
                            <option value="feed">Single Feed Infografis</option>
                        </Select>
                        <Select
                            label="Pilar Komunikasi"
                            value={convertForm.data.pillar}
                            onChange={(e) => convertForm.setData('pillar', e.target.value)}
                        >
                            <option value="edukasi">Edukasi Publik</option>
                            <option value="kelembagaan">Kelembagaan & Layanan</option>
                            <option value="program">Program Prioritas</option>
                            <option value="inspirasi">Inspirasi & Humanis</option>
                        </Select>
                    </div>

                    <Select
                        label="PIC Perencana"
                        value={convertForm.data.pic_name}
                        onChange={(e) => convertForm.setData('pic_name', e.target.value)}
                    >
                        {(team.length > 0 ? team : [{ id: '1', name: 'Tim HUMAS' }]).map((m) => (
                            <option key={m.id} value={m.name}>
                                {m.name}
                            </option>
                        ))}
                    </Select>

                    <div className="flex justify-end gap-2 pt-2">
                        <Button type="button" variant="ghost" onClick={() => setConvertTarget(null)}>
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            isLoading={convertForm.processing}
                            icon={<Lightbulb className="w-3.5 h-3.5" />}
                        >
                            Simpan ke Inbox Konten
                        </Button>
                    </div>
                </form>
            </Modal>
        </AppLayout>
    );
}
