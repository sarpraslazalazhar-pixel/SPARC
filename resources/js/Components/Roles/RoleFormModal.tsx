import React, { useEffect, useState } from 'react';
import { useForm } from '@inertiajs/react';
import { KeyRound, Save, ShieldPlus } from 'lucide-react';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { Select } from '@/Components/UI/Select';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import type { RoleSummary } from '@/types/sparc';

export interface RoleFormModalProps {
    isOpen: boolean;
    onClose: () => void;
    mode: 'create' | 'edit';
    role?: RoleSummary | null;
    templateRoles?: RoleSummary[];
    maxLevel?: number;
}

export const RoleFormModal: React.FC<RoleFormModalProps> = ({
    isOpen,
    onClose,
    mode,
    role,
    templateRoles = [],
    maxLevel = 99,
}) => {
    const { error: toastError } = useToast();
    const [templateSlug, setTemplateSlug] = useState<string>('');

    const form = useForm({
        name: '',
        slug: '',
        description: '',
        level: 30,
        permissions: [] as string[],
    });

    useEffect(() => {
        if (!isOpen) {
            return;
        }
        form.clearErrors();
        if (mode === 'edit' && role) {
            form.setData({
                name: role.name,
                slug: role.slug,
                description: role.description ?? '',
                level: role.level,
                permissions: role.permissions,
            });
            setTemplateSlug('');
        } else {
            form.setData({
                name: '',
                slug: '',
                description: '',
                level: Math.min(30, maxLevel),
                permissions: [],
            });
            setTemplateSlug('');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, mode, role?.id]);

    const handleTemplateChange = (slug: string) => {
        setTemplateSlug(slug);
        if (!slug) {
            form.setData('permissions', []);
            return;
        }
        const matched = templateRoles.find((r) => r.slug === slug);
        form.setData('permissions', matched ? [...matched.permissions] : []);
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (mode === 'edit' && role) {
            form.patch(`/roles/${role.id}`, {
                preserveScroll: true,
                onSuccess: () => onClose(),
                onError: () => {
                    toastError('Perubahan Gagal', 'Periksa nama, deskripsi, atau batas level peran.');
                },
            });
            return;
        }

        form.post('/roles', {
            preserveScroll: true,
            onSuccess: () => {
                form.reset();
                onClose();
            },
            onError: () => {
                toastError('Pembuatan Peran Gagal', 'Periksa nama, slug, dan batas level peran.');
            },
        });
    };

    const isLevelLocked = mode === 'edit' && Boolean(role?.isSystem || role?.isSuperAdmin);

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => {
                if (!form.processing) {
                    onClose();
                }
            }}
            title={mode === 'edit' ? `Ubah Detail Peran` : 'Buat Peran Kustom Baru'}
            description={
                mode === 'edit'
                    ? `Perbarui label dan deskripsi peran "${role?.name ?? ''}".`
                    : 'Definisikan peran RBAC baru untuk mengatur hak akses tim secara granular.'
            }
            maxWidth="md"
        >
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <Input
                    label="Nama Peran"
                    required
                    placeholder="Contoh: Koordinator Kampanye"
                    value={form.data.name}
                    onChange={(e) => form.setData('name', e.target.value)}
                    error={form.errors.name}
                />

                {mode === 'create' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Input
                            label="Slug Peran (Opsional)"
                            placeholder="koordinator_kampanye"
                            value={form.data.slug}
                            onChange={(e) => form.setData('slug', e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                            error={form.errors.slug}
                            helperText="Kosongkan untuk generate otomatis."
                        />
                        <Input
                            type="number"
                            label="Level Hirarki"
                            min={1}
                            max={maxLevel}
                            value={form.data.level}
                            onChange={(e) => form.setData('level', Number(e.target.value))}
                            error={form.errors.level}
                            helperText={`Rentang 1–${maxLevel} (di bawah peran Anda).`}
                        />
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Input
                            label="Slug Sistem"
                            value={form.data.slug}
                            disabled
                            helperText="Slug tidak dapat diubah setelah dibuat."
                        />
                        <Input
                            type="number"
                            label="Level Hirarki"
                            min={1}
                            max={role?.isSuperAdmin ? 100 : maxLevel}
                            disabled={isLevelLocked}
                            value={form.data.level}
                            onChange={(e) => form.setData('level', Number(e.target.value))}
                            error={form.errors.level}
                            helperText={
                                isLevelLocked
                                    ? 'Level peran sistem terkunci untuk keamanan.'
                                    : `Rentang 1–${maxLevel}.`
                            }
                        />
                    </div>
                )}

                {mode === 'create' && templateRoles.length > 0 && (
                    <Select
                        label="Salin Izin Awal dari Peran (Opsional)"
                        value={templateSlug}
                        onChange={(e) => handleTemplateChange(e.target.value)}
                        helperText={
                            templateSlug
                                ? `${form.data.permissions.length} izin disalin. Anda masih dapat mengubahnya di matriks.`
                                : 'Mulai kosong atau duplikasi izin dari peran yang sudah ada.'
                        }
                    >
                        <option value="">Mulai tanpa izin awal</option>
                        {templateRoles.map((r) => (
                            <option key={r.id} value={r.slug}>
                                {r.name} ({r.permissions.length} izin)
                            </option>
                        ))}
                    </Select>
                )}

                <Textarea
                    label="Deskripsi Peran"
                    rows={2}
                    placeholder="Jelaskan tanggung jawab dan ruang lingkup peran ini…"
                    value={form.data.description}
                    onChange={(e) => form.setData('description', e.target.value)}
                    error={form.errors.description}
                />

                <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        disabled={form.processing}
                        onClick={onClose}
                    >
                        Batal
                    </Button>
                    <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        isLoading={form.processing}
                        icon={
                            mode === 'edit' ? (
                                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                                <ShieldPlus className="w-3.5 h-3.5" aria-hidden="true" />
                            )
                        }
                    >
                        {mode === 'edit' ? 'Simpan Perubahan' : 'Buat Peran'}
                    </Button>
                </div>
            </form>
        </Modal>
    );
};

export const RoleSlugTag: React.FC<{ slug: string }> = ({ slug }) => (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
        <KeyRound className="w-3 h-3 opacity-70" aria-hidden="true" />
        {slug}
    </span>
);
