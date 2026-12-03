import React, { useMemo, useState } from 'react';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowRight,
    CheckCircle2,
    Eye,
    EyeOff,
    Mail,
    Search,
    Server,
    Shield,
    Sparkles,
    Trash2,
    UserPlus,
    Users,
} from 'lucide-react';
import { InstagramIcon } from '@/Components/Icons';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import {
    ROLE_META,
    RoleBadge,
    type UserRoleKey,
} from '@/Components/UI/Semantics';
import { useToast } from '@/Components/UI/Toast';
import type { SparcContentItem, SparcSystemSettings, SparcTeamMember } from '@/types/sparc';

interface TeamPageProps {
    team?: SparcTeamMember[];
    contentItems?: SparcContentItem[];
    haloApuStatus?: SparcSystemSettings['haloApu'];
}
const ROLE_KEYS: UserRoleKey[] = [
    'admin',
    'manager',
    'planner',
    'creator',
    'viewer',
];
function generateRandomPassword(): string {
    const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';
    const digits = '23456789';
    const symbols = '!@#$%&*';
    let pwd = '';
    for (let i = 0; i < 6; i++) pwd += letters[Math.floor(Math.random() * letters.length)];
    for (let i = 0; i < 3; i++) pwd += digits[Math.floor(Math.random() * digits.length)];
    for (let i = 0; i < 2; i++) pwd += symbols[Math.floor(Math.random() * symbols.length)];
    return pwd.split('').sort(() => Math.random() - 0.5).join('');
}

export default function TeamIndex({ team = [], contentItems = [], haloApuStatus }: TeamPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const { error: toastError } = useToast();

    const [searchQuery, setSearchQuery] = useState('');
    const [roleFilter, setRoleFilter] = useState<'all' | UserRoleKey>('all');
    const [inviteModalOpen, setInviteModalOpen] = useState(false);
    const [updatingId, setUpdatingId] = useState<string | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<SparcTeamMember | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const filteredTeam = useMemo(() => {
        return team.filter((member) => {
            if (roleFilter !== 'all' && !member.roles.includes(roleFilter)) {
                return false;
            }
            if (searchQuery.trim() !== '') {
                const q = searchQuery.toLowerCase();
                const inName = member.name.toLowerCase().includes(q);
                const inEmail = member.email.toLowerCase().includes(q);
                if (!inName && !inEmail) {
                    return false;
                }
            }
            return true;
        });
    }, [team, roleFilter, searchQuery]);

    const inviteForm = useForm({
        name: '',
        email: '',
        role: 'creator' as UserRoleKey,
        roles: ['creator'] as UserRoleKey[],
        password: '',
    });
    const [showPassword, setShowPassword] = useState(false);

    const handleGeneratePassword = () => {
        const newPwd = generateRandomPassword();
        inviteForm.setData('password', newPwd);
        setShowPassword(true);
    };


    const handleUpdateRole = (memberId: string, newRole: UserRoleKey) => {
        setUpdatingId(memberId);
        router.patch(
            `/team/${memberId}/role`,
            { role: newRole },
            {
                preserveScroll: true,
                onFinish: () => setUpdatingId(null),
            }
        );
    };

    const handleConfirmDelete = () => {
        if (!deleteTarget) return;
        setIsDeleting(true);
        router.delete(`/team/${deleteTarget.id}`, {
            preserveScroll: true,
            onSuccess: () => {
                setDeleteTarget(null);
            },
            onFinish: () => setIsDeleting(false),
        });
    };

    const handleInviteSubmit = (e: React.FormEvent) => {
        inviteForm.post('/team/invite', {
            preserveScroll: true,
            onSuccess: () => {
                setInviteModalOpen(false);
                inviteForm.reset();
            },
            onError: () => {
                toastError(
                    'Validasi Undangan Gagal',
                    'Periksa nama lengkap, format email kedinasan, dan pilihan peran.'
                );
            },
        });
    };

    const totalOverdue = useMemo(
        () => team.reduce((sum, m) => sum + m.overdueTasks, 0),
        [team]
    );

    return (
        <AppLayout title="Team & Integration">
            <Head title="Team & Integration - SPARC" />

            <PageHeader
                title="Team & Integration"
                subtitle="Direktori anggota tim HUMAS, matriks otorisasi 6-peran SPARC v3, dan pemantauan kapasitas produksi mingguan"
                actions={
                    can?.inviteTeam ? (
                        <Button
                            variant="primary"
                            size="md"
                            icon={<UserPlus className="w-4 h-4" aria-hidden="true" />}
                            onClick={() => {
                                inviteForm.clearErrors();
                                setInviteModalOpen(true);
                            }}
                        >
                            Undang Anggota
                        </Button>
                    ) : undefined
                }
            />

            <div className="space-y-5">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Anggota tim terdaftar
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-black text-[var(--md-sys-color-on-surface)] mt-1 block">
                            {team.length} personel
                        </span>
                    </div>
                    <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Konten dalam alur aktif
                        </span>
                        <span className="sparc-code-id tabular-nums text-2xl font-black text-[var(--md-sys-color-primary)] mt-1 block">
                            {contentItems.filter((c) => c.status !== 'published').length} rencana
                        </span>
                    </div>
                    <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                        <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                            Tugas melewati tenggat
                        </span>
                        <span
                            className={`sparc-code-id tabular-nums text-2xl font-black mt-1 block ${
                                totalOverdue > 0
                                    ? 'text-[var(--md-sys-color-error)]'
                                    : 'text-[var(--md-sys-color-secondary)]'
                            }`}
                        >
                            {totalOverdue} tugas
                        </span>
                    </div>
                </div>

                {/* Ecosystem Integration Status Strip */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <span className="w-9 h-9 rounded-xl bg-[var(--sparc-pastel-pink-bg)] text-[var(--md-sys-color-error)] border border-[var(--sparc-pastel-pink-bd)] flex items-center justify-center shrink-0">
                                <InstagramIcon className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="font-bold text-[var(--md-sys-color-on-surface)]">
                                        Instagram Graph API
                                    </span>
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                            props.instagramStatus?.connected
                                                ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                                                : 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]'
                                        }`}
                                    >
                                        {props.instagramStatus?.connected
                                            ? `@${props.instagramStatus.username || 'terhubung'}`
                                            : 'Belum Terhubung'}
                                    </span>
                                </div>
                                {props.instagramStatus?.connected ? (
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--md-sys-color-on-surface-muted)] mt-0.5 tabular-nums">
                                        <span>{(props.instagramStatus.followersCount ?? 0).toLocaleString('id-ID')} pengikut</span>
                                        <span>Sync: {props.instagramStatus.lastSyncedAt || 'Aktif'}</span>
                                    </div>
                                ) : (
                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] truncate mt-0.5">
                                        Hubungkan akun Instagram Bisnis di Pengaturan untuk sinkronisasi otomatis.
                                    </p>
                                )}
                            </div>
                        </div>
                        <Link
                            href={props.instagramStatus?.connected ? '/instagram/library' : can?.manageSettings ? '/settings' : '/report'}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline whitespace-nowrap shrink-0 rounded-md px-1.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:opacity-80"
                        >
                            <span>
                                {props.instagramStatus?.connected ? 'Lihat Konten' : can?.manageSettings ? 'Pengaturan' : 'Laporan'}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                    </div>

                    <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <span className="w-9 h-9 rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
                                <Server className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="font-bold text-[var(--md-sys-color-on-surface)]">
                                        REST API HALO APU
                                    </span>
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                            haloApuStatus?.isEnabled
                                                ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                                                : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]'
                                        }`}
                                    >
                                        {haloApuStatus?.isEnabled ? 'Aktif' : 'Nonaktif'}
                                    </span>
                                </div>
                                <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] truncate mt-0.5 tabular-nums">
                                    {haloApuStatus?.isEnabled
                                        ? `Sync terakhir: ${haloApuStatus.lastSyncAt || '-'}`
                                        : 'Konfigurasi webhook & sinkronisasi tiket di menu Pengaturan.'}
                                </p>
                            </div>
                        </div>
                        <Link
                            href="/incoming"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline whitespace-nowrap shrink-0 rounded-md px-1.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:opacity-80"
                        >
                            <span>Tiket Masuk</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                    </div>
                </div>
                {can?.viewTeamWorkload && (
                    <div className="p-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                    Kapasitas Beban Kerja Tim Minggu Ini (Khusus Pimpinan &amp; Admin)
                                </h3>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Deteksi dini anggota yang membutuhkan realokasi PIC produksi
                                </p>
                            </div>
                            <Shield className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {team
                                .filter((m) => m.primaryRole !== 'viewer')
                                .map((member) => {
                                    const pct = Math.min(
                                        100,
                                        Math.round(
                                            (member.effortHours / Math.max(1, member.capacityHours)) * 100
                                        )
                                    );
                                    const overloaded = pct >= 88 || member.overdueTasks > 0;
                                    return (
                                        <div
                                            key={member.id}
                                            className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2.5"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <img
                                                        src={member.avatar}
                                                        alt={member.name}
                                                        className="w-7 h-7 rounded-full object-cover border border-[var(--md-sys-color-outline-variant)]"
                                                    />
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-bold text-[var(--md-sys-color-on-surface)] truncate">
                                                            {member.name}
                                                        </p>
                                                        <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                            {ROLE_META[member.primaryRole]?.label}
                                                        </p>
                                                    </div>
                                                </div>
                                                {overloaded ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]">
                                                        <AlertTriangle className="w-3 h-3" aria-hidden="true" /> Padat
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Optimal
                                                    </span>
                                                )}
                                            </div>

                                            <div>
                                                <div className="flex items-center justify-between text-[11px] mb-1">
                                                    <span className="text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                                                        Estimasi {member.effortHours}j / {member.capacityHours}j
                                                    </span>
                                                    <span className="sparc-code-id tabular-nums font-bold text-[var(--md-sys-color-on-surface)]">
                                                        {pct}%
                                                    </span>
                                                </div>
                                                <div className="h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full ${
                                                            overloaded
                                                                ? 'bg-[var(--md-sys-color-error)]'
                                                                : 'bg-[var(--md-sys-color-primary)]'
                                                        }`}
                                                        style={{ width: `${pct}%` }}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                        </div>
                    </div>
                )}

                {/* Search & Role Filter */}
                <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-3.5 rounded-2xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-sm">
                        <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none" aria-hidden="true" />
                        <input
                            type="search"
                            aria-label="Cari nama atau email anggota tim"
                            placeholder="Cari nama atau email kedinasan…"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full h-9 pl-9 pr-3 text-xs bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] rounded-lg outline-none hover:border-[var(--md-sys-color-outline)] focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:border-[var(--md-sys-color-primary)] focus-visible:transition-none disabled:opacity-50 text-[var(--md-sys-color-on-surface)]"
                        />
                    </div>

                    <select
                        aria-label="Filter berdasarkan peran RBAC"
                        value={roleFilter}
                        onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRoleKey)}
                        className="h-9 text-xs bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-3 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer outline-none hover:border-[var(--md-sys-color-outline)] focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        <option value="all">Peran: Semua Anggota</option>
                        {ROLE_KEYS.map((rk) => (
                            <option key={rk} value={rk}>
                                {ROLE_META[rk].label}
                            </option>
                        ))}
                    </select>
                </div>

                {/* Team Directory Table */}
                <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                    <th className="py-3 px-4">Personel HUMAS</th>
                                    <th className="py-3 px-3">Peran RBAC</th>
                                    <th className="py-3 px-3 text-right">Tugas Aktif</th>
                                    <th className="py-3 px-3 text-right">Tenggat Minggu Ini</th>
                                    <th className="py-3 px-3 text-right">Terlambat</th>
                                    <th className="py-3 px-4 text-right">Status Sesi</th>
                                    {can?.inviteTeam && (
                                        <th className="py-3 px-4 text-right">Kelola</th>
                                    )}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                {filteredTeam.length === 0 ? (
                                    <tr>
                                        <td colSpan={can?.inviteTeam ? 7 : 6} className="py-10 text-center text-[var(--md-sys-color-on-surface-muted)]">
                                            <Users className="w-7 h-7 mx-auto mb-2 opacity-60" aria-hidden="true" />
                                            Tidak ada personel yang sesuai filter pencarian.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredTeam.map((member) => (
                                        <tr key={member.id} className="notion-row">
                                            <td className="py-3.5 px-4">
                                                <div className="flex items-center gap-3">
                                                    <img
                                                        src={member.avatar}
                                                        alt={member.name}
                                                        className="w-8 h-8 rounded-full object-cover border border-[var(--md-sys-color-outline-variant)]"
                                                    />
                                                    <div>
                                                        <div className="font-bold text-[var(--md-sys-color-on-surface)]">
                                                            {member.name}
                                                        </div>
                                                        <div className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] flex items-center gap-1">
                                                            <Mail className="w-3 h-3" aria-hidden="true" />
                                                            {member.email}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-3">
                                                <div className="flex flex-wrap gap-1">
                                                    {member.roles.map((r) => (
                                                        <RoleBadge key={r} role={r} />
                                                    ))}
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-3 text-right sparc-code-id tabular-nums font-bold text-[var(--md-sys-color-on-surface)]">
                                                {member.activeTasks}
                                            </td>
                                            <td className="py-3.5 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                {member.dueThisWeek}
                                            </td>
                                            <td
                                                className={`py-3.5 px-3 text-right sparc-code-id tabular-nums font-bold ${
                                                    member.overdueTasks > 0
                                                        ? 'text-[var(--md-sys-color-error)]'
                                                        : 'text-[var(--md-sys-color-on-surface-muted)]'
                                                }`}
                                            >
                                                {member.overdueTasks}
                                            </td>
                                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                                    {member.status}
                                                </span>
                                            </td>
                                            {can?.inviteTeam && (
                                                <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1.5 justify-end">
                                                        <select
                                                            aria-label={`Ubah peran ${member.name}`}
                                                            value={member.primaryRole}
                                                            disabled={updatingId === member.id}
                                                            onChange={(e) =>
                                                                handleUpdateRole(
                                                                    member.id,
                                                                    e.target.value as UserRoleKey
                                                                )
                                                            }
                                                            className="h-9 text-xs font-medium bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-2.5 cursor-pointer outline-none hover:border-[var(--md-sys-color-outline)] focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none disabled:opacity-50 disabled:cursor-not-allowed text-[var(--md-sys-color-on-surface)]"
                                                        >
                                                            {ROLE_KEYS.map((rk) => (
                                                                <option key={rk} value={rk}>
                                                                    {ROLE_META[rk].label}
                                                                </option>
                                                            ))}
                                                        </select>
                                                        {member.id !== String(props.auth?.user?.id) && (
                                                            <button
                                                                type="button"
                                                                title={`Hapus ${member.name}`}
                                                                aria-label={`Hapus ${member.name}`}
                                                                onClick={() => setDeleteTarget(member)}
                                                                className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/50 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:scale-95"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            )}
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Invite Member Modal (`POST /team/invite`) */}
            <Modal
                isOpen={inviteModalOpen}
                onClose={() => setInviteModalOpen(false)}
                title="Tambah Personel Tim HUMAS"
                description="Daftarkan akun staf baru dan tentukan peran akses di ruang kerja SPARC"
                maxWidth="md"
            >
                <form onSubmit={handleInviteSubmit} className="space-y-4" noValidate>
                    <Input
                        label="Nama Lengkap"
                        required
                        placeholder="Contoh: Sinta Maharani"
                        value={inviteForm.data.name}
                        onChange={(e) => inviteForm.setData('name', e.target.value)}
                        error={inviteForm.errors.name}
                    />

                    <Input
                        type="email"
                        label="Email Kedinasan"
                        required
                        placeholder="sinta.humas@instansi.go.id"
                        value={inviteForm.data.email}
                        onChange={(e) => inviteForm.setData('email', e.target.value)}
                        error={inviteForm.errors.email}
                    />

                    {/* Role Selection Dropdown */}
                    <div className="space-y-1.5">
                        <label htmlFor="invite-role" className="block text-xs font-bold text-[var(--md-sys-color-on-surface)]">
                            Peran / Hak Akses
                        </label>
                        <select
                            id="invite-role"
                            value={inviteForm.data.role}
                            onChange={(e) => {
                                const newRole = e.target.value as UserRoleKey;
                                inviteForm.setData((prev) => ({
                                    ...prev,
                                    role: newRole,
                                    roles: [newRole],
                                }));
                            }}
                            className="w-full h-9 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] px-3 text-xs text-[var(--md-sys-color-on-surface)] font-medium outline-none hover:border-[var(--md-sys-color-outline)] focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none disabled:opacity-50 cursor-pointer"
                        >
                            {ROLE_KEYS.map((rk) => (
                                <option key={rk} value={rk}>
                                    {ROLE_META[rk].label}
                                </option>
                            ))}
                        </select>
                        <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] leading-relaxed">
                            {ROLE_META[inviteForm.data.role]?.description}
                        </p>
                    </div>

                    {/* Password Input with Auto Generate */}
                    <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between">
                            <label htmlFor="invite-password" className="block text-xs font-bold text-[var(--md-sys-color-on-surface)]">
                                Kata Sandi Awal (Opsional)
                            </label>
                            <button
                                type="button"
                                onClick={handleGeneratePassword}
                                className="text-[11px] text-[var(--md-sys-color-primary)] hover:underline font-bold inline-flex items-center gap-1 cursor-pointer rounded px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none active:opacity-80"
                            >
                                <Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" aria-hidden="true" />
                                Auto Generate
                            </button>
                        </div>
                        <div className="relative">
                            <input
                                id="invite-password"
                                type={showPassword ? 'text' : 'password'}
                                value={inviteForm.data.password}
                                onChange={(e) => inviteForm.setData('password', e.target.value)}
                                placeholder="Kosongkan jika ingin sistem mengacak otomatis"
                                className="w-full h-9 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] px-3 pr-9 text-xs text-[var(--md-sys-color-on-surface)] outline-none hover:border-[var(--md-sys-color-outline)] focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:border-[var(--md-sys-color-primary)] focus-visible:transition-none disabled:opacity-50 font-mono"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                aria-label="Tampilkan kata sandi"
                                className="absolute right-2.5 top-2 text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] cursor-pointer rounded p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none active:opacity-80"
                            >
                                {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                            </button>
                        </div>
                        {inviteForm.data.password && (
                            <span className="text-[11px] text-[var(--md-sys-color-tertiary)] font-medium block">
                                Pastikan Anda menyalin kata sandi ini untuk diberikan ke personel terkait.
                            </span>
                        )}
                    </div>

                    <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            disabled={inviteForm.processing}
                            onClick={() => setInviteModalOpen(false)}
                        >
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            isLoading={inviteForm.processing}
                            icon={<UserPlus className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                            Simpan Personel
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Delete Member Confirmation Modal */}
            <Modal
                isOpen={Boolean(deleteTarget)}
                onClose={() => setDeleteTarget(null)}
                title="Hapus Personel Tim HUMAS"
                description={`Apakah Anda yakin ingin menghapus ${deleteTarget?.name} (${deleteTarget?.email}) dari sistem? Tindakan ini akan menghapus akun pengguna secara permanen.`}
                maxWidth="sm"
            >
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--md-sys-color-outline-variant)]">
                    <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        disabled={isDeleting}
                        onClick={() => setDeleteTarget(null)}
                    >
                        Batal
                    </Button>
                    <Button
                        type="button"
                        variant="danger"
                        size="md"
                        icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                        isLoading={isDeleting}
                        onClick={handleConfirmDelete}
                    >
                        Hapus Personel
                    </Button>
                </div>
            </Modal>
        </AppLayout>
    );
}
