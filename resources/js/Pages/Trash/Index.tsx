import React, { useEffect, useMemo, useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import { AnimatePresence, motion } from 'framer-motion';
import {
    Trash2,
    RotateCcw,
    AlertTriangle,
    FileText,
    Inbox,
    Image as ImageIcon,
    Calendar,
    User,
} from 'lucide-react';
import { AppLayout } from '@/Layouts/AppLayout';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Button } from '@/Components/UI/Button';
import { Badge } from '@/Components/UI/Badge';
import { Modal } from '@/Components/UI/Modal';
import { useToast } from '@/Components/UI/Toast';
import { MD3_EASING } from '@/lib/motion';

export interface TrashItem {
    id: string;
    sourceId?: string;
    type: 'incoming_ticket' | 'creative_project' | 'grid_slot';
    title: string;
    deletedAt: string;
    deletedBy: string;
    details?: string;
}

interface TrashPageProps {
    sessionTrash?: TrashItem[];
}

const DEFAULT_TRASH_ITEMS: TrashItem[] = [];

export default function TrashIndex({ sessionTrash = [] }: TrashPageProps) {
    const { success, warning } = useToast();

    const mergedItems = useMemo(
        () => [...sessionTrash, ...DEFAULT_TRASH_ITEMS],
        [sessionTrash]
    );

    const [items, setItems] = useState<TrashItem[]>(mergedItems);

    useEffect(() => {
        setItems(mergedItems);
    }, [mergedItems]);

    const [purgeItem, setPurgeItem] = useState<TrashItem | null>(null);
    const [purgeModalOpen, setPurgeModalOpen] = useState(false);
    const [purgeAllModalOpen, setPurgeAllModalOpen] = useState(false);

    const handleRestore = (item: TrashItem) => {
        setItems((prev) => prev.filter((i) => i.id !== item.id));
        success(
            'Konten Berhasil Dipulihkan',
            `"${item.title}" telah dikembalikan ke ruang kerja aktif.`
        );
    };

    const handleConfirmPurge = () => {
        if (!purgeItem) {
            return;
        }
        const deletedTitle = purgeItem.title;
        setItems((prev) => prev.filter((i) => i.id !== purgeItem.id));
        setPurgeModalOpen(false);
        setPurgeItem(null);
        warning(
            'Dihapus Permanen',
            `"${deletedTitle}" telah dihapus permanen dari penyimpanan SPARC.`
        );
    };

    const handleConfirmPurgeAll = () => {
        const count = items.length;
        setItems([]);
        setPurgeAllModalOpen(false);
        warning(
            'Keranjang Sampah Dikosongkan',
            `Seluruh ${count} berkas dalam tempat sampah telah dihapus permanen.`
        );
    };

    const getItemIcon = (type: TrashItem['type']) => {
        switch (type) {
            case 'creative_project':
                return <FileText className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />;
            case 'incoming_ticket':
                return <Inbox className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" aria-hidden="true" />;
            case 'grid_slot':
                return <ImageIcon className="w-4 h-4 text-[var(--md-sys-color-secondary)]" aria-hidden="true" />;
        }
    };

    const getTypeBadge = (type: TrashItem['type']) => {
        switch (type) {
            case 'creative_project':
                return <Badge variant="primary">Proyek Konten</Badge>;
            case 'incoming_ticket':
                return <Badge variant="warning">Tiket HaloAPU</Badge>;
            case 'grid_slot':
                return <Badge variant="success">Aset Visual</Badge>;
        }
    };

    return (
        <AppLayout title="Trash & Recovery">
            <Head title="Trash & Recovery - SPARC" />

            <PageHeader
                title="Trash & Recovery"
                subtitle="Pulihkan konten yang tidak sengaja terhapus atau bersihkan penyimpanan permanen"
                meta={
                    <Badge variant="default" className="tabular-nums">
                        {items.length} berkas
                    </Badge>
                }
                actions={
                    items.length > 0 ? (
                        <Button
                            variant="danger"
                            size="md"
                            icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                            onClick={() => setPurgeAllModalOpen(true)}
                            className="disabled:opacity-50"
                        >
                            Kosongkan Trash
                        </Button>
                    ) : undefined
                }
            />

            <div className="space-y-6">
                <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/70 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)] font-medium">
                        <span className="tabular-nums">
                            Total <strong className="text-[var(--md-sys-color-on-surface)]">{items.length}</strong> berkas di tempat sampah
                        </span>
                        <span className="tabular-nums">Berkas otomatis dihapus permanen setelah 30 hari</span>
                    </div>

                    {items.length === 0 ? (
                        <div className="py-16 text-center px-4">
                            <Trash2 className="w-10 h-10 text-[var(--md-sys-color-on-surface-variant)]/40 mx-auto mb-2.5" aria-hidden="true" />
                            <p className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                Keranjang sampah bersih
                            </p>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-1">
                                Tidak ada draf konten, tiket, atau aset visual yang sedang berada di Trash.
                            </p>
                            <Link
                                href="/content"
                                className="mt-4 inline-flex items-center justify-center h-9 px-3.5 rounded-lg text-xs font-semibold border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:scale-[0.98]"
                            >
                                Kembali ke Content Planner
                            </Link>
                        </div>
                    ) : (
                        <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                            <AnimatePresence initial={false}>
                                {items.map((item) => (
                                    <motion.div
                                        key={item.id}
                                        layout
                                        initial={{ opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, x: -16 }}
                                        transition={{ duration: 0.16, ease: MD3_EASING.decelerate }}
                                        className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 notion-row"
                                    >
                                        <div className="flex items-start gap-3.5 min-w-0">
                                            <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container-high)] mt-0.5 shrink-0">
                                                {getItemIcon(item.type)}
                                            </div>

                                            <div className="space-y-1 min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {getTypeBadge(item.type)}
                                                    <h4 className="text-sm font-bold text-[var(--md-sys-color-on-surface)] break-words">
                                                        {item.title}
                                                    </h4>
                                                </div>
                                                {item.details && (
                                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                                        {item.details}
                                                    </p>
                                                )}
                                                <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--md-sys-color-on-surface-variant)] pt-1">
                                                    <span className="flex items-center gap-1 tabular-nums">
                                                        <Calendar className="w-3.5 h-3.5" aria-hidden="true" /> Dihapus: {item.deletedAt}
                                                    </span>
                                                    <span className="flex items-center gap-1">
                                                        <User className="w-3.5 h-3.5" aria-hidden="true" /> Oleh: {item.deletedBy}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                                            <Button
                                                variant="outline"
                                                size="md"
                                                icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                                                onClick={() => handleRestore(item)}
                                                className="disabled:opacity-50"
                                            >
                                                Pulihkan
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="md"
                                                icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                                                onClick={() => {
                                                    setPurgeItem(item);
                                                    setPurgeModalOpen(true);
                                                }}
                                                className="hover:text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/40"
                                            >
                                                Hapus Permanen
                                            </Button>
                                        </div>
                                    </motion.div>
                                ))}
                            </AnimatePresence>
                        </div>
                    )}
                </div>
            </div>

            {/* Single Item Purge Confirmation Modal */}
            <Modal
                isOpen={purgeModalOpen}
                onClose={() => setPurgeModalOpen(false)}
                title="Hapus Permanen Berkas?"
                description="Tindakan ini bersifat permanen dan tidak dapat dipulihkan kembali."
                maxWidth="sm"
            >
                <div className="space-y-4">
                    <div className="p-3.5 bg-[var(--md-sys-color-error-container)]/60 border border-[var(--md-sys-color-error)]/30 rounded-xl flex items-start gap-2.5 text-xs text-[var(--md-sys-color-on-error-container)]">
                        <AlertTriangle className="w-4 h-4 text-[var(--md-sys-color-error)] shrink-0 mt-0.5" aria-hidden="true" />
                        <p>
                            Apakah Anda yakin ingin menghapus permanen{' '}
                            <span className="font-bold">&ldquo;{purgeItem?.title}&rdquo;</span>?
                        </p>
                    </div>

                    <div className="pt-2 flex items-center justify-end gap-2.5">
                        <Button variant="secondary" size="md" onClick={() => setPurgeModalOpen(false)}>
                            Batal
                        </Button>
                        <Button variant="danger" size="md" onClick={handleConfirmPurge}>
                            Ya, Hapus Permanen
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* Purge All Confirmation Modal (replaces native window.confirm) */}
            <Modal
                isOpen={purgeAllModalOpen}
                onClose={() => setPurgeAllModalOpen(false)}
                title="Kosongkan Seluruh Trash?"
                description={`Menghapus permanen seluruh ${items.length} berkas di keranjang sampah.`}
                maxWidth="sm"
            >
                <div className="space-y-4">
                    <div className="p-3.5 bg-[var(--md-sys-color-error-container)]/60 border border-[var(--md-sys-color-error)]/30 rounded-xl flex items-start gap-2.5 text-xs text-[var(--md-sys-color-on-error-container)]">
                        <AlertTriangle className="w-4 h-4 text-[var(--md-sys-color-error)] shrink-0 mt-0.5" aria-hidden="true" />
                        <p>
                            Seluruh berkas yang dikosongkan tidak dapat dikembalikan lagi ke papan kerja SPARC.
                        </p>
                    </div>

                    <div className="pt-2 flex items-center justify-end gap-2.5">
                        <Button variant="secondary" size="md" onClick={() => setPurgeAllModalOpen(false)}>
                            Batal
                        </Button>
                        <Button variant="danger" size="md" onClick={handleConfirmPurgeAll}>
                            Kosongkan Sekarang
                        </Button>
                    </div>
                </div>
            </Modal>
        </AppLayout>
    );
}
