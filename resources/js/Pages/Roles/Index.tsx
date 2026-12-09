import React, { useEffect, useMemo, useState } from 'react';
import { Head, router, usePage } from '@inertiajs/react';
import {
    AlertCircle,
    Edit3,
    KeyRound,
    Lock,
    Search,
    ShieldCheck,
    ShieldPlus,
    Trash2,
    Users,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { PermissionMatrix } from '@/Components/Roles/PermissionMatrix';
import { RoleFormModal, RoleSlugTag } from '@/Components/Roles/RoleFormModal';
import { Badge } from '@/Components/UI/Badge';
import { Button } from '@/Components/UI/Button';
import { ConfirmDialog } from '@/Components/UI/ConfirmDialog';
import { PageHeader } from '@/Components/UI/PageHeader';
import { RoleBadge } from '@/Components/UI/Semantics';
import { Tabs } from '@/Components/UI/Tabs';
import { useToast } from '@/Components/UI/Toast';
import type {
    AssignableRoleOption,
    PermissionGroup,
    RoleSummary,
    RoleUserSummary,
} from '@/types/sparc';

interface RolesPageProps {
    roles: RoleSummary[];
    permissionGroups: PermissionGroup[];
    usersSummary: RoleUserSummary[];
    assignableRoles: AssignableRoleOption[];
    filters?: {
        search?: string;
    };
}

export default function RolesIndex({
    roles = [],
    permissionGroups = [],
    usersSummary = [],
    assignableRoles = [],
    filters = {},
}: RolesPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const actor = props.auth?.user;
    const actorPermissions = props.auth?.permissions ?? [];
    const isActorSuperAdmin = Boolean(actor?.isSuperAdmin);
    const { error: toastError } = useToast();

    const [activeTab, setActiveTab] = useState<'matrix' | 'assignments'>('matrix');
    const [searchInput, setSearchInput] = useState(filters.search ?? '');
    const [selectedRoleId, setSelectedRoleId] = useState<number | null>(() => roles[0]?.id ?? null);
    const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
    const [modalOpen, setModalOpen] = useState(false);
    const [editingRole, setEditingRole] = useState<RoleSummary | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<RoleSummary | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isFiltering, setIsFiltering] = useState(false);
    const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
    const [userSearch, setUserSearch] = useState('');

    useEffect(() => {
        if (roles.length === 0) {
            setSelectedRoleId(null);
            return;
        }
        if (selectedRoleId === null || !roles.some((r) => r.id === selectedRoleId)) {
            setSelectedRoleId(roles[0].id);
        }
    }, [roles, selectedRoleId]);

    const activeRole = useMemo(
        () => roles.find((r) => r.id === selectedRoleId) ?? roles[0] ?? null,
        [roles, selectedRoleId]
    );

    const handleSearchSubmit = (value: string) => {
        setSearchInput(value);
        setIsFiltering(true);
        router.get(
            '/roles',
            value.trim() ? { search: value.trim() } : {},
            {
                preserveState: true,
                preserveScroll: true,
                replace: true,
                onFinish: () => setIsFiltering(false),
            }
        );
    };

    const handleDeleteRole = () => {
        if (!deleteTarget) {
            return;
        }
        setIsDeleting(true);
        router.delete(`/roles/${deleteTarget.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleteTarget(null),
            onError: (errors) => {
                toastError(
                    'Gagal Menghapus Peran',
                    Object.values(errors)[0] || 'Peran sistem atau peran yang masih digunakan tidak dapat dihapus.'
                );
            },
            onFinish: () => setIsDeleting(false),
        });
    };

    const handleAssignUserRole = (userId: string, roleSlug: string) => {
        setUpdatingUserId(userId);
        router.patch(
            `/team/${userId}/role`,
            { role: roleSlug },
            {
                preserveScroll: true,
                onError: (errors) => {
                    toastError(
                        'Penugasan Peran Ditolak',
                        Object.values(errors)[0] || 'Anda tidak memiliki otorisasi mengubah peran personel ini.'
                    );
                },
                onFinish: () => setUpdatingUserId(null),
            }
        );
    };

    const filteredUsers = useMemo(() => {
        const q = userSearch.trim().toLowerCase();
        if (!q) {
            return usersSummary;
        }
        return usersSummary.filter(
            (u) =>
                u.name.toLowerCase().includes(q) ||
                u.email.toLowerCase().includes(q) ||
                u.roles.some((r) => r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q))
        );
    }, [usersSummary, userSearch]);

    const actorMaxAssignableLevel = useMemo(() => {
        if (isActorSuperAdmin) {
            return 99;
        }
        const highest = Math.max(1, ...(actor?.roles?.map((r) => r.level ?? 1) ?? [1]));
        return Math.max(1, highest - 1);
    }, [actor?.roles, isActorSuperAdmin]);

    const pageErrors = (props.errors ?? {}) as Record<string, string>;

    return (
        <AppLayout title="Peran & Hak Akses">
            <Head title="Peran & Hak Akses - SPARC" />

            <PageHeader
                title="Peran & Hak Akses"
                subtitle="Kelola definisi peran, matriks izin per domain operasional, dan penugasan otorisasi personel HUMAS."
                meta={
                    <Badge variant="primary" className="tabular-nums">
                        {roles.length} peran
                    </Badge>
                }
                actions={
                    can?.manageRoles ? (
                        <Button
                            variant="primary"
                            size="md"
                            icon={<ShieldPlus className="w-4 h-4" aria-hidden="true" />}
                            onClick={() => {
                                setModalMode('create');
                                setEditingRole(null);
                                setModalOpen(true);
                            }}
                        >
                            Buat Peran Baru
                        </Button>
                    ) : undefined
                }
                toolbar={
                    <Tabs
                        activeTab={activeTab}
                        onChange={(tab) => setActiveTab(tab as 'matrix' | 'assignments')}
                        ariaLabel="Navigasi Pengelolaan RBAC"
                        tabs={[
                            {
                                id: 'matrix',
                                label: 'Peran & Matriks Izin',
                                icon: <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />,
                                count: roles.length,
                            },
                            {
                                id: 'assignments',
                                label: 'Penugasan Personel',
                                icon: <Users className="w-3.5 h-3.5" aria-hidden="true" />,
                                count: usersSummary.length,
                            },
                        ]}
                    />
                }
            />

            {pageErrors.role && (
                <div
                    role="alert"
                    className="mb-4 p-3.5 rounded-xl bg-[var(--md-sys-color-error-container)] border border-[var(--md-sys-color-error)]/30 text-xs font-medium text-[var(--md-sys-color-on-error-container)] flex items-center gap-2.5"
                >
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{pageErrors.role}</span>
                </div>
            )}

            {activeTab === 'matrix' ? (
                <div className="space-y-4">
                    {/* Filter Row */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="relative flex-1 max-w-sm">
                            <Search
                                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none"
                                aria-hidden="true"
                            />
                            <input
                                type="search"
                                aria-label="Cari peran berdasarkan nama atau slug"
                                placeholder="Cari nama peran, slug, atau deskripsi…"
                                value={searchInput}
                                onChange={(e) => handleSearchSubmit(e.target.value)}
                                className="w-full h-9 pl-9 pr-3 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-2 outline-transparent -outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--md-sys-color-primary)]"
                            />
                        </div>
                        {searchInput && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleSearchSubmit('')}
                            >
                                Reset Filter
                            </Button>
                        )}
                    </div>

                    {isFiltering ? (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                            <div className="lg:col-span-5 h-72 rounded-2xl shimmer-placeholder border border-[var(--md-sys-color-outline-variant)]" />
                            <div className="lg:col-span-7 h-96 rounded-2xl shimmer-placeholder border border-[var(--md-sys-color-outline-variant)]" />
                        </div>
                    ) : roles.length === 0 ? (
                        <div className="py-14 px-6 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-center space-y-2.5">
                            <ShieldCheck
                                className="w-9 h-9 mx-auto text-[var(--md-sys-color-on-surface-muted)]"
                                aria-hidden="true"
                            />
                            <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                {searchInput ? 'Peran tidak ditemukan' : 'Belum ada peran terdaftar'}
                            </p>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] max-w-md mx-auto">
                                {searchInput
                                    ? 'Tidak ada peran yang cocok dengan kata kunci pencarian saat ini.'
                                    : 'Tambahkan peran kustom untuk membagi kewenangan tim HUMAS.'}
                            </p>
                            <div className="pt-1 flex items-center justify-center gap-2">
                                {searchInput ? (
                                    <Button variant="secondary" size="sm" onClick={() => handleSearchSubmit('')}>
                                        Reset Pencarian
                                    </Button>
                                ) : (
                                    can?.manageRoles && (
                                        <Button
                                            variant="primary"
                                            size="md"
                                            icon={<ShieldPlus className="w-4 h-4" aria-hidden="true" />}
                                            onClick={() => {
                                                setModalMode('create');
                                                setEditingRole(null);
                                                setModalOpen(true);
                                            }}
                                        >
                                            Buat Peran Baru
                                        </Button>
                                    )
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                            {/* Left: Role Directory Table */}
                            <div className="lg:col-span-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                                <div className="px-4 py-3 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between">
                                    <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Daftar Peran Workspace
                                    </span>
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                        Pilih baris untuk atur izin
                                    </span>
                                </div>

                                <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/70">
                                    {roles.map((role) => {
                                        const isSelected = activeRole?.id === role.id;
                                        const deleteDisabledReason = role.isSystem
                                            ? 'Peran sistem bawaan tidak dapat dihapus'
                                            : role.usersCount > 0
                                              ? `Masih digunakan oleh ${role.usersCount} personel`
                                              : !role.can.delete
                                                ? 'Anda tidak memiliki izin menghapus peran ini'
                                                : undefined;

                                        return (
                                            <div
                                                key={role.id}
                                                className={`p-4 transition-colors ${
                                                    isSelected
                                                        ? 'bg-[var(--md-sys-color-primary-container)]/35'
                                                        : 'hover:bg-[var(--md-sys-color-surface-container-low)]'
                                                }`}
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => setSelectedRoleId(role.id)}
                                                                aria-current={isSelected ? 'true' : undefined}
                                                                className="text-sm font-bold text-[var(--md-sys-color-on-surface)] hover:text-[var(--md-sys-color-primary)] whitespace-nowrap text-left cursor-pointer rounded-md outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)]"
                                                            >
                                                                {role.name}
                                                            </button>
                                                            {role.isSystem ? (
                                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]">
                                                                    <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                                                    Sistem
                                                                </span>
                                                            ) : (
                                                                <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                                                    Kustom
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                                            <RoleSlugTag slug={role.slug} />
                                                            <span>Level {role.level}</span>
                                                            <span>{role.usersCount} personel</span>
                                                            <span>{role.permissions.length} izin</span>
                                                        </div>
                                                        {role.description && (
                                                            <p className="mt-1.5 text-xs text-[var(--md-sys-color-on-surface-variant)] line-clamp-2">
                                                                {role.description}
                                                            </p>
                                                        )}
                                                    </div>

                                                    {(role.can.update || can?.manageRoles) && (
                                                        <div className="flex items-center gap-1 shrink-0">
                                                            {role.can.update && (
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    aria-label={`Ubah detail ${role.name}`}
                                                                    title={`Ubah detail ${role.name}`}
                                                                    onClick={() => {
                                                                        setModalMode('edit');
                                                                        setEditingRole(role);
                                                                        setModalOpen(true);
                                                                    }}
                                                                >
                                                                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                                                                </Button>
                                                            )}
                                                            {can?.manageRoles && (
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    disabled={Boolean(deleteDisabledReason)}
                                                                    aria-label={`Hapus peran ${role.name}`}
                                                                    title={deleteDisabledReason ?? `Hapus peran ${role.name}`}
                                                                    onClick={() => setDeleteTarget(role)}
                                                                    className={
                                                                        deleteDisabledReason
                                                                            ? undefined
                                                                            : 'text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/50'
                                                                    }
                                                                >
                                                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                                                </Button>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Right: Domain-Grouped Permission Matrix */}
                            <div className="lg:col-span-7 min-w-0">
                                <PermissionMatrix
                                    role={activeRole}
                                    permissionGroups={permissionGroups}
                                    actorPermissions={actorPermissions}
                                    isActorSuperAdmin={isActorSuperAdmin}
                                />
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="relative flex-1 max-w-sm">
                            <Search
                                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none"
                                aria-hidden="true"
                            />
                            <input
                                type="search"
                                aria-label="Cari personel atau peran"
                                placeholder="Cari nama, email, atau peran personel…"
                                value={userSearch}
                                onChange={(e) => setUserSearch(e.target.value)}
                                className="w-full h-9 pl-9 pr-3 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-2 outline-transparent -outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--md-sys-color-primary)]"
                            />
                        </div>
                        <span className="text-xs text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                            {filteredUsers.length} dari {usersSummary.length} personel
                        </span>
                    </div>

                    <div className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                        <th className="py-3 px-4">Personel</th>
                                        <th className="py-3 px-3">Peran aktif</th>
                                        <th className="py-3 px-3">Status akun</th>
                                        <th className="py-3 px-4 text-right">Ubah peran utama</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                    {filteredUsers.length === 0 ? (
                                        <tr>
                                            <td colSpan={4} className="py-12 px-4 text-center space-y-2">
                                                <Users className="w-7 h-7 mx-auto text-[var(--md-sys-color-on-surface-muted)]" aria-hidden="true" />
                                                <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                                    Personel tidak ditemukan
                                                </p>
                                                <Button
                                                    type="button"
                                                    variant="secondary"
                                                    size="sm"
                                                    onClick={() => setUserSearch('')}
                                                >
                                                    Reset Filter
                                                </Button>
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredUsers.map((member) => {
                                            const canEditThisUser =
                                                Boolean(can?.assignRoles || can?.manageRoles) &&
                                                member.canAssignRole;

                                            return (
                                                <tr key={member.id} className="notion-row">
                                                    <td className="py-3 px-4">
                                                        <div className="flex items-center gap-3 min-w-0">
                                                            <img
                                                                src={member.avatar}
                                                                alt={member.name}
                                                                width={32}
                                                                height={32}
                                                                className="w-8 h-8 rounded-full object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0"
                                                            />
                                                            <div className="min-w-0">
                                                                <p className="font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                                    {member.name}
                                                                </p>
                                                                <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] truncate">
                                                                    {member.email}
                                                                </p>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3">
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {member.roles.map((r) => (
                                                                <RoleBadge
                                                                    key={r.slug}
                                                                    role={r.slug}
                                                                    label={r.name}
                                                                    isSystem={r.isSystem}
                                                                />
                                                            ))}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <Badge variant={member.isActive ? 'success' : 'default'}>
                                                            {member.isActive ? 'Aktif' : 'Nonaktif'}
                                                        </Badge>
                                                    </td>
                                                    <td className="py-3 px-4 text-right whitespace-nowrap">
                                                        {canEditThisUser ? (
                                                            <select
                                                                aria-label={`Ubah peran utama ${member.name}`}
                                                                value={member.primaryRole}
                                                                disabled={updatingUserId === member.id}
                                                                onChange={(e) =>
                                                                    handleAssignUserRole(member.id, e.target.value)
                                                                }
                                                                className="h-9 text-xs font-medium bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-2.5 text-[var(--md-sys-color-on-surface)] cursor-pointer outline-2 outline-transparent -outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                                                            >
                                                                {!assignableRoles.some(
                                                                    (r) => r.slug === member.primaryRole
                                                                ) && (
                                                                    <option value={member.primaryRole} disabled>
                                                                        {member.roles.find(
                                                                            (r) => r.slug === member.primaryRole
                                                                        )?.name ?? member.primaryRole}
                                                                    </option>
                                                                )}
                                                                {assignableRoles.map((r) => (
                                                                    <option key={r.id} value={r.slug}>
                                                                        {r.name}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        ) : (
                                                            <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                Terkunci oleh hirarki
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            <RoleFormModal
                isOpen={modalOpen}
                onClose={() => setModalOpen(false)}
                mode={modalMode}
                role={editingRole}
                templateRoles={roles}
                maxLevel={actorMaxAssignableLevel}
            />

            <ConfirmDialog
                isOpen={Boolean(deleteTarget)}
                onClose={() => setDeleteTarget(null)}
                onConfirm={handleDeleteRole}
                isLoading={isDeleting}
                title="Hapus Peran Kustom"
                description={`Peran "${deleteTarget?.name ?? ''}" akan dihapus permanen. Pastikan tidak ada alur yang bergantung padanya.`}
                confirmLabel="Hapus Peran"
                confirmTextToType={deleteTarget?.name}
                confirmTextLabel="Ketik nama peran untuk menghapus"
                variant="danger"
            />
        </AppLayout>
    );
}
