import React, { useEffect, useMemo, useState } from 'react';
import { router } from '@inertiajs/react';
import { CheckSquare, Lock, RotateCcw, Save, Search, ShieldCheck } from 'lucide-react';
import { Badge } from '@/Components/UI/Badge';
import { Button } from '@/Components/UI/Button';
import { RoleBadge } from '@/Components/UI/Semantics';
import { useToast } from '@/Components/UI/Toast';
import type { PermissionGroup, RoleSummary } from '@/types/sparc';

interface PermissionMatrixProps {
    role: RoleSummary | null;
    permissionGroups: PermissionGroup[];
    actorPermissions?: string[];
    isActorSuperAdmin?: boolean;
}

export const PermissionMatrix: React.FC<PermissionMatrixProps> = ({
    role,
    permissionGroups,
    actorPermissions = [],
    isActorSuperAdmin = false,
}) => {
    const { error: toastError } = useToast();
    const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
    const [permSearch, setPermSearch] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setSelectedKeys(role?.permissions ? [...role.permissions] : []);
    }, [role?.id, role?.permissions]);

    const filteredGroups = useMemo(() => {
        const q = permSearch.trim().toLowerCase();
        if (!q) {
            return permissionGroups;
        }
        return permissionGroups
            .map((group) => ({
                ...group,
                permissions: group.permissions.filter(
                    (p) =>
                        p.name.toLowerCase().includes(q) ||
                        p.key.toLowerCase().includes(q) ||
                        (p.description ?? '').toLowerCase().includes(q) ||
                        group.label.toLowerCase().includes(q)
                ),
            }))
            .filter((group) => group.permissions.length > 0);
    }, [permissionGroups, permSearch]);

    const hasUnsavedChanges = useMemo(() => {
        if (!role) {
            return false;
        }
        const original = new Set(role.permissions);
        if (original.size !== selectedKeys.length) {
            return true;
        }
        return selectedKeys.some((k) => !original.has(k));
    }, [role, selectedKeys]);

    if (!role) {
        return (
            <div className="p-8 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-center space-y-2">
                <ShieldCheck className="w-8 h-8 mx-auto text-[var(--md-sys-color-on-surface-muted)]" aria-hidden="true" />
                <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                    Pilih peran untuk melihat matriks izin
                </p>
                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                    Klik salah satu peran di daftar sebelah kiri untuk memeriksa atau mengubah hak aksesnya.
                </p>
            </div>
        );
    }

    const canEditMatrix = Boolean(role.can.syncPermissions) && !role.isSuperAdmin;
    const actorPermSet = new Set(actorPermissions);

    const toggleKey = (key: string) => {
        if (!canEditMatrix) {
            return;
        }
        setSelectedKeys((prev) =>
            prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
        );
    };

    const toggleGroup = (group: PermissionGroup) => {
        if (!canEditMatrix) {
            return;
        }
        const editableKeys = group.permissions
            .filter((p) => isActorSuperAdmin || actorPermSet.has(p.key))
            .map((p) => p.key);

        if (editableKeys.length === 0) {
            return;
        }

        const allSelected = editableKeys.every((k) => selectedKeys.includes(k));
        if (allSelected) {
            setSelectedKeys((prev) => prev.filter((k) => !editableKeys.includes(k)));
        } else {
            setSelectedKeys((prev) => Array.from(new Set([...prev, ...editableKeys])));
        }
    };

    const handleSaveMatrix = () => {
        if (!canEditMatrix) {
            return;
        }
        setSaving(true);
        router.put(
            `/roles/${role.id}/permissions`,
            { permissions: selectedKeys },
            {
                preserveScroll: true,
                onFinish: () => setSaving(false),
                onError: (errors) => {
                    toastError(
                        'Gagal Menyimpan Matriks',
                        Object.values(errors)[0] || 'Perubahan izin ditolak oleh kebijakan otorisasi.'
                    );
                },
            }
        );
    };

    const totalPermissionCount = permissionGroups.reduce((sum, g) => sum + g.permissions.length, 0);

    return (
        <section
            aria-label={`Matriks izin untuk ${role.name}`}
            className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden flex flex-col"
        >
            {/* Header */}
            <div className="p-5 border-b border-[var(--md-sys-color-outline-variant)] flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-[var(--md-sys-color-on-surface)] truncate">
                            {role.name}
                        </h2>
                        <RoleBadge
                            role={role.slug}
                            label={role.name}
                            isSystem={role.isSystem}
                            isSuperAdmin={role.isSuperAdmin}
                        />
                        {role.isSystem ? (
                            <Badge variant="default">Sistem</Badge>
                        ) : (
                            <Badge variant="primary">Kustom</Badge>
                        )}
                    </div>
                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                        {role.description || 'Belum ada deskripsi untuk peran ini.'}
                    </p>
                </div>

                <div className="flex items-center gap-3 shrink-0 text-xs tabular-nums">
                    <div className="text-right">
                        <span className="block font-bold text-[var(--md-sys-color-on-surface)]">
                            {selectedKeys.length} / {totalPermissionCount} izin
                        </span>
                        <span className="block text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                            Level {role.level} ({role.usersCount} personel)
                        </span>
                    </div>
                </div>
            </div>

            {/* Guard Banner */}
            {role.isSuperAdmin ? (
                <div className="px-5 py-3 bg-[var(--md-sys-color-primary-container)]/45 border-b border-[var(--md-sys-color-outline-variant)] flex items-center gap-2.5 text-xs text-[var(--md-sys-color-on-primary-container)]">
                    <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                        Peran Super Admin memiliki akses penuh secara bawaan untuk mencegah terkuncinya sistem.
                    </span>
                </div>
            ) : !role.can.syncPermissions ? (
                <div className="px-5 py-3 bg-[var(--md-sys-color-surface-container-low)] border-b border-[var(--md-sys-color-outline-variant)] flex items-center gap-2.5 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                    <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                        Mode baca saja. Anda memerlukan izin pengelolaan peran dan level lebih tinggi untuk mengubah matriks ini.
                    </span>
                </div>
            ) : null}

            {/* Matrix Search Toolbar */}
            <div className="px-5 py-3 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/55 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 max-w-sm">
                    <Search
                        className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none"
                        aria-hidden="true"
                    />
                    <input
                        type="search"
                        aria-label="Filter izin pada matriks"
                        placeholder="Cari nama atau kunci izin…"
                        value={permSearch}
                        onChange={(e) => setPermSearch(e.target.value)}
                        className="w-full h-9 pl-8 pr-3 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-2 outline-transparent -outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--md-sys-color-primary)]"
                    />
                </div>

                {canEditMatrix && (
                    <div className="flex items-center gap-2 shrink-0">
                        {hasUnsavedChanges && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={saving}
                                icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={() => setSelectedKeys([...role.permissions])}
                            >
                                Reset
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="primary"
                            size="md"
                            isLoading={saving}
                            disabled={!hasUnsavedChanges}
                            icon={<Save className="w-3.5 h-3.5" aria-hidden="true" />}
                            onClick={handleSaveMatrix}
                        >
                            Simpan Matriks Izin
                        </Button>
                    </div>
                )}
            </div>

            {/* Domain Permission Groups (Flat hairline-separated sections, zero cards-in-cards) */}
            <div className="divide-y divide-[var(--md-sys-color-outline-variant)]">
                {filteredGroups.length === 0 ? (
                    <div className="py-12 px-5 text-center space-y-2">
                        <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                            Izin tidak ditemukan
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                            Tidak ada kunci atau deskripsi izin yang cocok dengan pencarian Anda.
                        </p>
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setPermSearch('')}
                        >
                            Hapus Pencarian
                        </Button>
                    </div>
                ) : (
                    filteredGroups.map((group) => {
                        const activeInGroup = group.permissions.filter((p) =>
                            selectedKeys.includes(p.key)
                        ).length;
                        const allChecked =
                            group.permissions.length > 0 &&
                            activeInGroup === group.permissions.length;

                        return (
                            <div key={group.group} className="p-5 space-y-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                            {group.label}
                                        </h3>
                                        <span className="text-xs tabular-nums text-[var(--md-sys-color-on-surface-muted)]">
                                            {activeInGroup}/{group.permissions.length} aktif
                                        </span>
                                    </div>
                                    {canEditMatrix && (
                                        <button
                                            type="button"
                                            onClick={() => toggleGroup(group)}
                                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline cursor-pointer rounded px-1.5 py-1 outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)]"
                                        >
                                            <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                                            <span>{allChecked ? 'Kosongkan grup' : 'Pilih semua'}</span>
                                        </button>
                                    )}
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1">
                                    {group.permissions.map((perm) => {
                                        const checked = selectedKeys.includes(perm.key);
                                        const actorOwnsPerm =
                                            isActorSuperAdmin || actorPermSet.has(perm.key);
                                        const rowDisabled = !canEditMatrix || !actorOwnsPerm;

                                        return (
                                            <label
                                                key={perm.key}
                                                className={`min-h-[44px] py-2 px-2.5 -mx-2.5 rounded-xl flex items-start gap-3 transition-colors ${
                                                    rowDisabled
                                                        ? 'cursor-default opacity-75'
                                                        : 'cursor-pointer hover:bg-[var(--md-sys-color-surface-container-low)]'
                                                }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    disabled={rowDisabled}
                                                    onChange={() => toggleKey(perm.key)}
                                                    className="mt-1 h-4 w-4 rounded accent-[var(--md-sys-color-primary)] cursor-pointer disabled:cursor-not-allowed outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)]"
                                                />
                                                <div className="min-w-0 flex-1 space-y-0.5">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                                            {perm.name}
                                                        </span>
                                                        <code className="text-[11px] font-mono text-[var(--md-sys-color-on-surface-muted)]">
                                                            {perm.key}
                                                        </code>
                                                    </div>
                                                    {perm.description && (
                                                        <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] leading-snug">
                                                            {perm.description}
                                                        </p>
                                                    )}
                                                </div>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </section>
    );
};
