import React, { useEffect, useMemo, useState } from 'react';
import { Link, router, useForm, usePage } from '@inertiajs/react';
import {
    DndContext,
    DragOverlay,
    closestCenter,
    type DragEndEvent,
    type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy } from '@dnd-kit/sortable';
import { AnimatePresence, motion } from 'framer-motion';
import {
    Bookmark,
    Clock,
    ExternalLink,
    Eye,
    FileText,
    Grid3x3,
    GripHorizontal,
    Heart,
    Layers,
    MessageCircle,
    Plus,
    RefreshCw,
    Save,
    Trash2,
    Video,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { Badge } from '@/Components/UI/Badge';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { SortableCardItem, useKanbanSensors } from '@/Components/UI/KanbanDnd';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Select } from '@/Components/UI/Select';
import { ContentIdBadge } from '@/Components/UI/Semantics';
import { Sheet } from '@/Components/UI/Sheet';
import { Tabs } from '@/Components/UI/Tabs';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import { MD3_EASING } from '@/lib/motion';
import { runChunkedInstagramSync, runQuickNewPostCheck, type InstagramSyncMode } from '@/lib/instagramSync';
import type { SparcSystemSettings } from '@/types/sparc';

export interface PlannedGridSlot {
    slotKey: string;
    sourceType: 'content_item' | 'custom_slot';
    entityId: string;
    contentId?: string | null;
    title: string;
    format: 'single' | 'carousel' | 'reels';
    status: 'draft' | 'in_design' | 'approved';
    workflowStatus?: string;
    publishDate?: string | null;
    imageUrl?: string | null;
    canvaUrl?: string | null;
    figmaUrl?: string | null;
    notes?: string | null;
    position: number;
}

export interface LiveInstagramPostTile {
    id: string;
    contentId?: string | null;
    title: string;
    format: 'single' | 'carousel' | 'reels';
    imageUrl?: string | null;
    mediaUrl?: string | null;
    permalink?: string | null;
    publishDate?: string | null;
    reach?: number | null;
    views: number;
    likes: number;
    commentsCount: number;
    saves?: number | null;
    shares: number;
}

interface GridIndexProps {
    igProfile?: SparcSystemSettings['instagram'];
    plannedSlots?: PlannedGridSlot[];
    livePosts?: LiveInstagramPostTile[];
    totalLiveCount?: number;
}

export default function GridIndex({
    igProfile,
    plannedSlots: initialPlanned = [],
    livePosts = [],
    totalLiveCount,
}: GridIndexProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const { info, success: toastSuccess, error: toastError } = useToast();
    const sensors = useKanbanSensors();

    const [planned, setPlanned] = useState<PlannedGridSlot[]>(initialPlanned);
    useEffect(() => {
        setPlanned(initialPlanned);
    }, [initialPlanned]);
    const [showOnlyLive, setShowOnlyLive] = useState(true);

    const [activeDragId, setActiveDragId] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<'feed' | 'thumbnails'>('feed');
    const [sheetOpen, setSheetOpen] = useState(false);
    const [editingSlot, setEditingSlot] = useState<PlannedGridSlot | null>(null);
    const [isReordering, setIsReordering] = useState(false);
    const [isSyncingIg, setIsSyncingIg] = useState(false);
    const [syncProgressCount, setSyncProgressCount] = useState(0);
    const [visibleLiveCount, setVisibleLiveCount] = useState(30);
    const [isSyncingArchive, setIsSyncingArchive] = useState(false);
    const [isLoadingMoreLive, setIsLoadingMoreLive] = useState(false);
    const [isDeletingSlot, setIsDeletingSlot] = useState(false);


    useEffect(() => {
        if (!can?.managePublishing) {
            return;
        }
        let cancelled = false;
        void runQuickNewPostCheck().then((res) => {
            if (!cancelled && res.importedCount > 0) {
                toastSuccess(
                    'Postingan Instagram Baru Ditemukan',
                    `${res.importedCount.toLocaleString('id-ID')} postingan baru ditambahkan ke Visual Grid.`
                );
                router.reload({ only: ['livePosts', 'totalLiveCount'] });
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const slotForm = useForm<{
        slot_id: number | null;
        title: string;
        format: 'single' | 'carousel' | 'reels';
        status: 'draft' | 'in_design' | 'approved';
        image_url: string;
        image_file: File | null;
        canva_url: string;
        figma_url: string;
        notes: string;
    }>({
        slot_id: null,
        title: '',
        format: 'single',
        status: 'draft',
        image_url: '',
        image_file: null,
        canva_url: '',
        figma_url: '',
        notes: '',
    });

    const activeDragSlot = useMemo(
        () => (activeDragId ? planned.find((s) => s.slotKey === activeDragId) ?? null : null),
        [activeDragId, planned]
    );

    const profileUsername =
        igProfile?.username || props.instagramStatus?.username || 'humas.official';
    const profileName =
        igProfile?.name || props.instagramStatus?.name || 'Humas & Informasi Publik';
    const profileBio =
        igProfile?.biography || props.instagramStatus?.biography || '';
    const profileAvatar =
        igProfile?.profilePictureUrl || props.instagramStatus?.profilePictureUrl || '';
    const followersCount =
        igProfile?.followersCount ?? props.instagramStatus?.followersCount ?? null;
    const followsCount = igProfile?.followsCount ?? null;
    const mediaCount =
        igProfile?.mediaCount ?? props.instagramStatus?.mediaCount ?? livePosts.length;
    const bestHours =
        igProfile?.bestPostingHours ?? props.instagramStatus?.bestPostingHours ?? [];
    const isConnected = Boolean(igProfile?.connected || props.instagramStatus?.connected);

    const openNewSlotSheet = () => {
        setEditingSlot(null);
        slotForm.clearErrors();
        slotForm.setData({
            slot_id: null,
            title: `Draft Visual #${planned.length + 1}`,
            format: 'single',
            status: 'draft',
            image_url: '',
            image_file: null,
            canva_url: '',
            figma_url: '',
            notes: '',
        });
        setShowOnlyLive(false);
        setSheetOpen(true);
    };

    const openEditSlotSheet = (slot: PlannedGridSlot) => {
        setEditingSlot(slot);
        slotForm.clearErrors();
        slotForm.setData({
            slot_id: slot.sourceType === 'custom_slot' ? Number(slot.entityId) : null,
            title: slot.title,
            format: slot.format,
            status: slot.status,
            image_url: slot.imageUrl || '',
            image_file: null,
            canva_url: slot.canvaUrl || '',
            figma_url: slot.figmaUrl || '',
            notes: slot.notes || '',
        });
        setSheetOpen(true);
    };

    const handleSubmitSlot = (e: React.FormEvent) => {
        e.preventDefault();

        if (editingSlot && editingSlot.sourceType === 'content_item') {
            router.patch(
                `/content/${editingSlot.entityId}`,
                {
                    title: slotForm.data.title,
                    result_design_url:
                        slotForm.data.image_url ||
                        slotForm.data.canva_url ||
                        slotForm.data.figma_url ||
                        null,
                    caption: slotForm.data.notes || null,
                },
                {
                    preserveScroll: true,
                    onSuccess: () => setSheetOpen(false),
                    onError: () =>
                        toastError('Gagal Menyimpan', 'Periksa kembali tautan dan judul konten.'),
                }
            );
            return;
        }

        slotForm.post('/grid/slots', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => setSheetOpen(false),
        });
    };

    const handleDeleteCustomSlot = () => {
        if (!editingSlot || editingSlot.sourceType !== 'custom_slot') {
            return;
        }
        setIsDeletingSlot(true);
        router.delete(`/grid/slots/${editingSlot.entityId}`, {
            preserveScroll: true,
            onSuccess: () => setSheetOpen(false),
            onFinish: () => setIsDeletingSlot(false),
        });
    };

    const persistOrder = (orderedList: PlannedGridSlot[]) => {
        if (orderedList.length === 0) {
            return;
        }
        setIsReordering(true);
        router.patch(
            '/grid/reorder',
            {
                ordered_keys: orderedList.map((s) => s.slotKey),
            },
            {
                preserveScroll: true,
                preserveState: true,
                onFinish: () => setIsReordering(false),
            }
        );
    };

    const handleDragStart = (event: DragStartEvent) => {
        setActiveDragId(String(event.active.id));
    };

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        setActiveDragId(null);

        if (!over || active.id === over.id) {
            return;
        }

        const oldIndex = planned.findIndex((s) => s.slotKey === String(active.id));
        const newIndex = planned.findIndex((s) => s.slotKey === String(over.id));
        if (oldIndex < 0 || newIndex < 0) {
            return;
        }

        const reordered = arrayMove(planned, oldIndex, newIndex).map((s, idx) => ({
            ...s,
            position: idx,
        }));
        setPlanned(reordered);
        info('Menyimpan Urutan Grid...', `Slot dipindahkan ke urutan #${newIndex + 1}.`);
        persistOrder(reordered);
    };

    const handleSyncLiveIg = async (mode: InstagramSyncMode = 'smart') => {
        if (mode === 'archive') {
            setIsSyncingArchive(true);
        } else {
            setIsSyncingIg(true);
        }
        setSyncProgressCount(0);
        const res = await runChunkedInstagramSync({
            mode,
            onProgress: (p) => setSyncProgressCount(p.fetchedCount),
        });
        setIsSyncingIg(false);
        setIsSyncingArchive(false);
        if (!res.success) {
            toastError('Gagal Menarik Feed IG', res.error || 'Terjadi kesalahan saat menyinkronkan Instagram.');

            return;
        }
        toastSuccess(
            'Feed Instagram Berhasil Disinkronkan!',
            `${res.syncedCount.toLocaleString('id-ID')} postingan diperbarui (${res.importedCount.toLocaleString('id-ID')} postingan baru asli diimpor ke Visual Grid).`
        );
        router.reload();
    };

    const getPlannedBadge = (status: PlannedGridSlot['status']) => {
        switch (status) {
            case 'approved':
                return <Badge variant="success">Siap Tayang</Badge>;
            case 'in_design':
                return <Badge variant="primary">Proses Desain</Badge>;
            default:
                return <Badge variant="warning">Draft Rencana</Badge>;
        }
    };

    const renderPlannedTile = (slot: PlannedGridSlot, index: number, isOverlay = false) => (
        <div
            className={`group relative aspect-square bg-[var(--md-sys-color-surface-container)] rounded-xl overflow-hidden border-2 border-dashed border-[var(--md-sys-color-primary)]/40 transition-[border-color,box-shadow] duration-150 flex flex-col justify-between p-3 ${
                isOverlay
                    ? 'md-drag-overlay cursor-grabbing'
                    : 'hover:border-[var(--md-sys-color-primary)] hover:shadow-[var(--md-elevation-2)] cursor-grab active:cursor-grabbing'
            }`}
        >
            {slot.imageUrl ? (
                <img
                    src={slot.imageUrl}
                    alt={slot.title}
                    className="absolute inset-0 w-full h-full object-cover"
                />
            ) : (
                <div className="absolute inset-0 bg-[var(--md-sys-color-surface-container-low)] flex flex-col items-center justify-center p-3 text-center">
                    <div className="w-9 h-9 rounded-lg bg-[var(--md-sys-color-surface)] flex items-center justify-center text-[var(--md-sys-color-primary)] mb-1.5 border border-[var(--md-sys-color-outline-variant)]">
                        {slot.format === 'reels' ? (
                            <Video className="w-4 h-4" />
                        ) : slot.format === 'carousel' ? (
                            <Layers className="w-4 h-4" />
                        ) : (
                            <FileText className="w-4 h-4" />
                        )}
                    </div>
                    <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-2">
                        {slot.title}
                    </span>
                    {slot.publishDate && (
                        <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-muted)] mt-1">
                            Target: {slot.publishDate}
                        </span>
                    )}
                </div>
            )}

            <div className="absolute inset-0 bg-[var(--md-sys-color-inverse-surface)]/80 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-3 text-[var(--md-sys-color-inverse-on-surface)] z-10">
                <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold tabular-nums bg-[var(--md-sys-color-surface)]/15 px-2 py-0.5 rounded-lg inline-flex items-center gap-1">
                        <GripHorizontal className="w-3 h-3" /> Rencana #{index + 1}
                    </span>
                    {getPlannedBadge(slot.status)}
                </div>

                <div className="space-y-0.5">
                    {slot.contentId && (
                        <span className="sparc-code-id tabular-nums text-[11px] opacity-85 block">
                            {slot.contentId}
                        </span>
                    )}
                    <p className="text-xs font-semibold line-clamp-2">{slot.title}</p>
                    <span className="text-[11px] opacity-80 mt-1 block">
                        Seret untuk atur urutan, klik untuk edit visual
                    </span>
                </div>
            </div>

            <div className="relative z-0 self-end bg-[var(--md-sys-color-inverse-surface)]/85 text-[var(--md-sys-color-inverse-on-surface)] p-1 rounded-md text-[11px]">
                {slot.format === 'reels' ? (
                    <Video className="w-3.5 h-3.5" />
                ) : slot.format === 'carousel' ? (
                    <Layers className="w-3.5 h-3.5" />
                ) : (
                    <span className="font-semibold px-0.5 tabular-nums">4:5</span>
                )}
            </div>
        </div>
    );

    return (
        <AppLayout title="Visual Grid 3x3 Instagram">
            <PageHeader
                title="Visual Grid 3x3 Instagram"
                subtitle="Pratinjau estetika feed 3 kolom dari postingan yang telah tayang di akun Instagram resmi."
                meta={
                    <Badge variant={isConnected ? 'success' : 'default'}>
                        {isConnected ? `@${profileUsername}` : 'Mode Pratinjau'}
                    </Badge>
                }
                actions={
                    <>
                        {can?.managePublishing && (
                            <>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="md"
                                    disabled={isSyncingIg || isSyncingArchive}
                                    isLoading={isSyncingArchive}
                                    icon={<RefreshCw className="w-4 h-4" />}
                                    onClick={() => handleSyncLiveIg('archive')}
                                >
                                    {isSyncingArchive ? `Arsip (${syncProgressCount})...` : 'Tarik Semua Arsip'}
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="md"
                                    disabled={isSyncingIg || isSyncingArchive}
                                    isLoading={isSyncingIg}
                                    icon={<RefreshCw className="w-4 h-4" />}
                                    onClick={() => handleSyncLiveIg('smart')}
                                >
                                    {isSyncingIg && syncProgressCount > 0 ? `Cek Terbaru (${syncProgressCount})...` : 'Sync Konten Baru'}
                                </Button>
                            </>
                        )}
                        {(can?.editContent || can?.manageAssets) && (
                            <Button
                                type="button"
                                variant="outline"
                                size="md"
                                icon={<Plus className="w-4 h-4" />}
                                onClick={openNewSlotSheet}
                            >
                                Tambah Slot Draft
                            </Button>
                        )}
                        {(can?.editContent || can?.managePublishing) && !showOnlyLive && planned.length > 0 && (
                            <Button
                                type="button"
                                variant="primary"
                                size="md"
                                isLoading={isReordering}
                                icon={<Save className="w-4 h-4" />}
                                onClick={() => persistOrder(planned)}
                            >
                                Simpan Urutan
                            </Button>
                        )}
                    </>
                }
                toolbar={
                    <div className="w-full flex flex-wrap items-center justify-between gap-3">
                        <Tabs
                            ariaLabel="Mode kanvas visual"
                            tabs={[
                                {
                                    id: 'feed',
                                    label: 'Feed Instagram (Grid 3x3)',
                                    icon: <Grid3x3 className="w-4 h-4" />,
                                },
                                {
                                    id: 'thumbnails',
                                    label: 'Cover Reels (9:16)',
                                    icon: <Video className="w-4 h-4" />,
                                },
                            ]}
                            activeTab={activeTab}
                            onChange={(id) => setActiveTab(id as 'feed' | 'thumbnails')}
                        />

                        <div className="flex flex-wrap items-center gap-2.5">
                            {planned.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setShowOnlyLive(!showOnlyLive)}
                                    className={`h-9 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none ${
                                        !showOnlyLive
                                            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/40'
                                            : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] hover:text-[var(--md-sys-color-on-surface)]'
                                    }`}
                                >
                                    <Layers className="w-3.5 h-3.5 shrink-0" />
                                    <span className="tabular-nums">
                                        {!showOnlyLive ? 'Tampilkan Feed Asli IG Saja' : `Simulasi Draft Rencana (${planned.length})`}
                                    </span>
                                </button>
                            )}
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] hidden xl:block">
                                {showOnlyLive
                                    ? 'Hanya menampilkan postingan yang benar-benar tayang di akun Instagram.'
                                    : 'Mode simulasi: seret kartu draft rencana untuk melihat komposisi estetika feed 3x3.'}
                            </p>
                        </div>
                    </div>
                }
            />

            <div className="space-y-6">
                <AnimatePresence mode="wait" initial={false}>
                    {activeTab === 'feed' ? (
                        <motion.div
                            key="feed-grid"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ duration: 0.16, ease: MD3_EASING.decelerate }}
                            className="max-w-4xl mx-auto space-y-6"
                        >
                            {/* Authentic Instagram Profile Header */}
                            <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-6 rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-6">
                                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full p-1 border-2 border-[var(--md-sys-color-primary)]/45 bg-[var(--md-sys-color-surface)] shrink-0">
                                    <div className="w-full h-full rounded-full bg-[var(--md-sys-color-surface-container)] flex items-center justify-center overflow-hidden">
                                        {profileAvatar ? (
                                            <img
                                                src={profileAvatar}
                                                alt={profileUsername}
                                                className="w-full h-full rounded-full object-cover"
                                            />
                                        ) : (
                                            <div className="w-full h-full rounded-full bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] font-bold flex items-center justify-center text-lg">
                                                {profileUsername.slice(0, 2).toUpperCase()}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="space-y-2 flex-1 min-w-0">
                                    <div className="flex items-center gap-2.5 flex-wrap">
                                        <h2 className="text-base font-bold text-[var(--md-sys-color-on-surface)]">
                                            @{profileUsername}
                                        </h2>
                                        <Badge variant={isConnected ? 'success' : 'default'}>
                                            {isConnected ? 'Live Meta Graph API' : 'Mode Pratinjau'}
                                        </Badge>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--md-sys-color-on-surface)] tabular-nums">
                                        <span>
                                            <strong className="sparc-code-id font-bold">
                                                {mediaCount.toLocaleString('id-ID')}
                                            </strong>{' '}
                                            kiriman
                                        </span>
                                        <span>
                                            <strong className="sparc-code-id font-bold">
                                                {followersCount !== null
                                                    ? followersCount.toLocaleString('id-ID')
                                                    : '-'}
                                            </strong>{' '}
                                            pengikut
                                        </span>
                                        {followsCount !== null && (
                                            <span>
                                                <strong className="sparc-code-id font-bold">
                                                    {followsCount.toLocaleString('id-ID')}
                                                </strong>{' '}
                                                mengikuti
                                            </span>
                                        )}
                                    </div>

                                    <div className="space-y-0.5">
                                        <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                            {profileName}
                                        </p>
                                        {profileBio ? (
                                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] whitespace-pre-line line-clamp-2">
                                                {profileBio}
                                            </p>
                                        ) : null}
                                        {igProfile?.website && (
                                            <a
                                                href={igProfile.website}
                                                target="_blank"
                                                rel="noreferrer"
                                                className={`text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline inline-flex items-center gap-1 rounded px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                            >
                                                {igProfile.website} <ExternalLink className="w-3 h-3" />
                                            </a>
                                        )}
                                    </div>

                                    {bestHours.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                                            <span className="inline-flex items-center gap-1 text-[var(--md-sys-color-on-surface-muted)] font-medium">
                                                <Clock className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" /> Jam Tayang Terbaik:
                                            </span>
                                            {bestHours.map((bh) => (
                                                <span
                                                    key={bh}
                                                    className="px-2 py-0.5 rounded-lg bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold tabular-nums"
                                                >
                                                    {bh}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* TOP ZONE: REORDERABLE PLANNED CONTENT & CUSTOM SLOTS (Hanya jika mode simulasi draft diaktifkan) */}
                            {!showOnlyLive && planned.length > 0 && (
                                <div className="space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                                        <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums">
                                            Zona Rencana Tayang &amp; Draft Visual ({planned.length})
                                        </h3>
                                        <span className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                            Seret kartu untuk menyimulasikan urutan masuk ke feed 3x3
                                        </span>
                                    </div>

                                    <DndContext
                                        sensors={sensors}
                                        collisionDetection={closestCenter}
                                        onDragStart={handleDragStart}
                                        onDragEnd={handleDragEnd}
                                    >
                                        <SortableContext
                                            items={planned.map((s) => s.slotKey)}
                                            strategy={rectSortingStrategy}
                                        >
                                            <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                                                {planned.map((slot, index) => (
                                                    <SortableCardItem
                                                        key={slot.slotKey}
                                                        id={slot.slotKey}
                                                        className="rounded-xl"
                                                        onClick={() => openEditSlotSheet(slot)}
                                                    >
                                                        {renderPlannedTile(slot, index)}
                                                    </SortableCardItem>
                                                ))}
                                            </div>
                                        </SortableContext>

                                        <DragOverlay>
                                            {activeDragSlot
                                                ? renderPlannedTile(
                                                      activeDragSlot,
                                                      planned.findIndex(
                                                          (s) => s.slotKey === activeDragSlot.slotKey
                                                      ),
                                                      true
                                                  )
                                                : null}
                                        </DragOverlay>
                                    </DndContext>
                                </div>
                            )}
                            {/* BOTTOM ZONE: LOCKED LIVE INSTAGRAM FEED */}
                            <div className="space-y-2.5 pt-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                                    <div className="flex items-center gap-2">
                                        <Grid3x3 className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                                        <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums">
                                            Feed Instagram Asli: {(totalLiveCount ?? livePosts.length).toLocaleString('id-ID')} kiriman tayang
                                        </h3>
                                    </div>
                                    <span className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        Postingan riil akun @{profileUsername}
                                    </span>
                                </div>

                                {livePosts.length === 0 ? (
                                    <div className="p-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-center space-y-3">
                                        <div className="w-12 h-12 rounded-xl bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-primary)] mx-auto flex items-center justify-center">
                                            <Grid3x3 className="w-6 h-6" />
                                        </div>
                                        <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                            Belum ada postingan Instagram yang tersinkronisasi
                                        </p>
                                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] max-w-md mx-auto">
                                            Hanya postingan yang benar-benar tayang di akun Instagram yang ditampilkan di sini.
                                        </p>
                                        {can?.managePublishing && (
                                            <Button
                                                variant="primary"
                                                size="md"
                                                isLoading={isSyncingIg}
                                                icon={<RefreshCw className="w-4 h-4" />}
                                                onClick={() => handleSyncLiveIg('smart')}
                                            >
                                                {isSyncingIg && syncProgressCount > 0 ? `Menarik IG (${syncProgressCount})...` : 'Tarik Kiriman dari Instagram Sekarang'}
                                            </Button>
                                        )}
                                    </div>
                                ) : (
                                    <div className="space-y-4">
                                    <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                                        {livePosts.slice(0, visibleLiveCount).map((post, idx) => (
                                            <div
                                                key={post.id}
                                                className="group relative aspect-square bg-[var(--md-sys-color-surface-container)] rounded-xl overflow-hidden border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]"
                                            >
                                                {post.imageUrl ? (
                                                    <img
                                                        src={post.imageUrl}
                                                        alt={post.title}
                                                        loading={idx < 3 ? 'eager' : 'lazy'}
                                                        className="w-full h-full object-cover"
                                                    />
                                                ) : (
                                                    <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-[var(--md-sys-color-surface-container-low)]">
                                                        <Video className="w-6 h-6 text-[var(--md-sys-color-primary)] mb-1.5" />
                                                        <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-3">
                                                            {post.title}
                                                        </span>
                                                    </div>
                                                )}

                                                <div className="absolute top-2 right-2 bg-[var(--md-sys-color-inverse-surface)]/80 text-[var(--md-sys-color-inverse-on-surface)] p-1 rounded-md text-[11px]">
                                                    {post.format === 'reels' ? (
                                                        <Video className="w-3.5 h-3.5" />
                                                    ) : post.format === 'carousel' ? (
                                                        <Layers className="w-3.5 h-3.5" />
                                                    ) : (
                                                        <Grid3x3 className="w-3.5 h-3.5" />
                                                    )}
                                                </div>

                                                <div className="absolute inset-0 bg-[var(--md-sys-color-inverse-surface)]/85 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex flex-col justify-between p-3 text-[var(--md-sys-color-inverse-on-surface)]">
                                                    <div className="flex items-center justify-between text-[11px]">
                                                        <span className="px-2 py-0.5 rounded-full bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] font-semibold">
                                                            Live IG
                                                        </span>
                                                        {post.publishDate && (
                                                            <span className="sparc-code-id tabular-nums opacity-85">
                                                                {post.publishDate}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <div className="space-y-2">
                                                        <p className="text-xs font-semibold line-clamp-2">{post.title}</p>
                                                        <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-semibold tabular-nums">
                                                            <span className="inline-flex items-center gap-1">
                                                                <Heart className="w-3 h-3 fill-current" />
                                                                {post.likes.toLocaleString('id-ID')}
                                                            </span>
                                                            <span className="inline-flex items-center gap-1">
                                                                <MessageCircle className="w-3 h-3" />
                                                                {post.commentsCount.toLocaleString('id-ID')}
                                                            </span>
                                                            {post.views > 0 && (
                                                                <span className="inline-flex items-center gap-1">
                                                                    <Eye className="w-3 h-3" />
                                                                    {post.views.toLocaleString('id-ID')}
                                                                </span>
                                                            )}
                                                            {post.saves !== null && post.saves !== undefined && (
                                                                <span className="inline-flex items-center gap-1">
                                                                    <Bookmark className="w-3 h-3" />
                                                                    {post.saves.toLocaleString('id-ID')}
                                                                </span>
                                                            )}
                                                        </div>

                                                        {post.permalink && (
                                                            <a
                                                                href={post.permalink}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className={`inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-primary-container)] hover:underline rounded px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                            >
                                                                Buka di Instagram <ExternalLink className="w-3 h-3" />
                                                            </a>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                    {(livePosts.length > visibleLiveCount || (totalLiveCount ?? livePosts.length) > livePosts.length) && (
                                        <div className="flex justify-center pt-1">
                                            <Button
                                                type="button"
                                                variant="secondary"
                                                size="md"
                                                isLoading={isLoadingMoreLive}
                                                onClick={() => {
                                                    if (livePosts.length > visibleLiveCount) {
                                                        setVisibleLiveCount((c) => c + 30);
                                                    } else {
                                                        const nextLimit = livePosts.length + 60;
                                                        setIsLoadingMoreLive(true);
                                                        router.get(
                                                            '/grid',
                                                            { live_limit: nextLimit },
                                                            {
                                                                preserveState: true,
                                                                preserveScroll: true,
                                                                only: ['livePosts', 'totalLiveCount'],
                                                                onFinish: () => {
                                                                    setVisibleLiveCount(nextLimit);
                                                                    setIsLoadingMoreLive(false);
                                                                },
                                                            }
                                                        );
                                                    }
                                                }}
                                            >
                                                Tampilkan kiriman lebih lama (sisa {Math.max(0, (totalLiveCount ?? livePosts.length) - Math.min(visibleLiveCount, livePosts.length)).toLocaleString('id-ID')})
                                            </Button>
                                        </div>
                                    )}
                                    </div>
                                )}
                            </div>
                        </motion.div>
                    ) : (
                        <motion.div
                            key="thumbnails-grid"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ duration: 0.16, ease: MD3_EASING.decelerate }}
                            className="max-w-5xl mx-auto space-y-5"
                        >
                            <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-5 rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
                                <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Pratinjau Cover Reels 9:16 (Rencana &amp; Tayang)
                                </h3>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                    {[
                                        ...(!showOnlyLive
                                            ? planned
                                                  .filter((s) => s.format === 'reels')
                                                  .map((s) => ({
                                                      key: s.slotKey,
                                                      title: s.title,
                                                      img: s.imageUrl,
                                                      badge: 'Rencana Reels',
                                                  }))
                                            : []),
                                        ...livePosts
                                            .filter((p) => p.format === 'reels')
                                            .map((p) => ({
                                                key: p.id,
                                                title: p.title,
                                                img: p.imageUrl,
                                                badge: `${p.views.toLocaleString('id-ID')} views`,
                                            })),
                                    ].map((reel) => (
                                        <div
                                            key={reel.key}
                                            className="aspect-[9/16] relative rounded-xl overflow-hidden bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]"
                                        >
                                            {reel.img ? (
                                                <img
                                                    src={reel.img}
                                                    alt={reel.title}
                                                    className="w-full h-full object-cover"
                                                />
                                            ) : (
                                                <div className="w-full h-full flex items-center justify-center text-[var(--md-sys-color-on-surface-muted)]">
                                                    <Video className="w-8 h-8" />
                                                </div>
                                            )}
                                            <div className="absolute inset-x-0 bottom-0 bg-[var(--md-sys-color-inverse-surface)]/85 text-[var(--md-sys-color-inverse-on-surface)] flex flex-col justify-end p-3">
                                                <Badge variant="primary" className="self-start text-[10px] mb-1 tabular-nums">
                                                    {reel.badge}
                                                </Badge>
                                                <p className="text-xs font-semibold line-clamp-2">{reel.title}</p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Slot Create/Edit Slide-over */}
            <Sheet
                isOpen={sheetOpen}
                onClose={() => setSheetOpen(false)}
                title={
                    editingSlot
                        ? editingSlot.sourceType === 'content_item'
                            ? `Visual Konten ${editingSlot.contentId || ''}`
                            : 'Edit Slot Draft Grid'
                        : 'Tambah Slot Draft Grid Baru'
                }
                description={editingSlot?.title || 'Simulasikan tampilan visual pada kanvas 3 kolom Instagram'}
                width="lg"
            >
                <form onSubmit={handleSubmitSlot} className="space-y-4">
                    {editingSlot?.contentId && (
                        <div className="p-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2">
                                <ContentIdBadge contentId={editingSlot.contentId} />
                                <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                    Terhubung langsung ke Content Plan
                                </span>
                            </div>
                            <Link
                                href="/content"
                                className={`inline-flex items-center gap-1 font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                            >
                                Buka Content Plan <ExternalLink className="w-3.5 h-3.5" />
                            </Link>
                        </div>
                    )}

                    <Input
                        label="Judul Konten / Slot Visual"
                        required
                        value={slotForm.data.title}
                        onChange={(e) => slotForm.setData('title', e.target.value)}
                        error={slotForm.errors.title}
                    />

                    {(!editingSlot || editingSlot.sourceType === 'custom_slot') && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Select
                                label="Format Visual"
                                value={slotForm.data.format}
                                onChange={(e) =>
                                    slotForm.setData(
                                        'format',
                                        e.target.value as 'single' | 'carousel' | 'reels'
                                    )
                                }
                            >
                                <option value="single">Single Feed (1:1 / 4:5)</option>
                                <option value="carousel">Carousel Multi-Slide</option>
                                <option value="reels">Reels Cover (9:16)</option>
                            </Select>

                            <Select
                                label="Status Kesiapan"
                                value={slotForm.data.status}
                                onChange={(e) =>
                                    slotForm.setData(
                                        'status',
                                        e.target.value as 'draft' | 'in_design' | 'approved'
                                    )
                                }
                            >
                                <option value="draft">Draft Rencana</option>
                                <option value="in_design">Proses Desain</option>
                                <option value="approved">Siap Tayang</option>
                            </Select>
                        </div>
                    )}

                    <Input
                        label="URL Gambar Pratinjau (HTTPS)"
                        placeholder="https://..."
                        value={slotForm.data.image_url}
                        onChange={(e) => slotForm.setData('image_url', e.target.value)}
                        error={slotForm.errors.image_url}
                    />

                    {(!editingSlot || editingSlot.sourceType === 'custom_slot') && (
                        <div className="space-y-1">
                            <label className="block text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                Atau Unggah Gambar Pratinjau dari Komputer
                            </label>
                            <input
                                type="file"
                                accept="image/*"
                                onChange={(e) =>
                                    slotForm.setData('image_file', e.target.files?.[0] ?? null)
                                }
                                className="w-full text-xs rounded-lg file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[var(--md-sys-color-primary-filled)] file:text-[var(--md-sys-color-on-primary)] cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none"
                            />
                        </div>
                    )}

                    {slotForm.data.image_url && (
                        <div className="w-32 h-32 rounded-xl overflow-hidden border border-[var(--md-sys-color-outline-variant)]">
                            <img
                                src={slotForm.data.image_url}
                                alt="Preview"
                                className="w-full h-full object-cover"
                            />
                        </div>
                    )}

                    {(!editingSlot || editingSlot.sourceType === 'custom_slot') && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Input
                                label="Tautan Canva"
                                placeholder="https://canva.com/design/..."
                                value={slotForm.data.canva_url}
                                onChange={(e) => slotForm.setData('canva_url', e.target.value)}
                            />
                            <Input
                                label="Tautan Figma"
                                placeholder="https://figma.com/file/..."
                                value={slotForm.data.figma_url}
                                onChange={(e) => slotForm.setData('figma_url', e.target.value)}
                            />
                        </div>
                    )}

                    <Textarea
                        label="Catatan Konsep Visual / Draft Caption"
                        rows={3}
                        value={slotForm.data.notes}
                        onChange={(e) => slotForm.setData('notes', e.target.value)}
                    />

                    <div className="pt-4 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2">
                        <div>
                            {editingSlot?.sourceType === 'custom_slot' && (
                                <Button
                                    type="button"
                                    variant="danger"
                                    size="sm"
                                    isLoading={isDeletingSlot}
                                    icon={<Trash2 className="w-3.5 h-3.5" />}
                                    onClick={handleDeleteCustomSlot}
                                >
                                    Hapus Slot
                                </Button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="secondary"
                                size="md"
                                onClick={() => setSheetOpen(false)}
                            >
                                Batal
                            </Button>
                            <Button
                                type="submit"
                                variant="primary"
                                size="md"
                                isLoading={slotForm.processing}
                            >
                                Simpan Slot Grid
                            </Button>
                        </div>
                    </div>
                </form>
            </Sheet>
        </AppLayout>
    );
}
