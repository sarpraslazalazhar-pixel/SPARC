import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Head, router, usePage } from '@inertiajs/react';
import {
    AlertCircle,
    AlertTriangle,
    Edit3,
    Gauge,
    Layers,
    Mail,
    Phone,
    Search,
    Trash2,
    UserPlus,
    Users,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { MemberFormModal } from '@/Components/Team/MemberFormModal';
import { Badge } from '@/Components/UI/Badge';
import { Button } from '@/Components/UI/Button';
import { ConfirmDialog } from '@/Components/UI/ConfirmDialog';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Select } from '@/Components/UI/Select';
import { RoleBadge } from '@/Components/UI/Semantics';
import { Tabs } from '@/Components/UI/Tabs';
import { useToast } from '@/Components/UI/Toast';
import { cn } from '@/lib/utils';
import type {
    AssignableRoleOption,
    SparcContentItem,
    SparcTeamMember,
    TeamDirectoryStats,
    TeamMemberOption,
    TeamSummary,
} from '@/types/sparc';

interface TeamPageProps {
    team: SparcTeamMember[];
    allMembers?: TeamMemberOption[];
    teams: TeamSummary[];
    roles: AssignableRoleOption[];
    stats?: TeamDirectoryStats;
    contentItems?: SparcContentItem[];
    filters?: {
        search?: string;
        role?: string;
        team_id?: string;
        status?: string;
        tab?: string;
    };
}

export default function TeamIndex({
    team = [],
    allMembers,
    teams = [],
    roles = [],
    stats,
    contentItems = [],
    filters = {},
}: TeamPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const actor = props.auth?.user;
    const pageErrors = (props.errors ?? {}) as Record<string, string>;
    const { error: toastError } = useToast();

    const canInviteMember = Boolean(can?.inviteTeam || can?.manageUsers);

    const initialTab = filters.tab === 'workload' ? filters.tab : 'members';

    const [activeTab, setActiveTab] = useState<'members' | 'workload'>(initialTab);
    const [searchInput, setSearchInput] = useState(filters.search ?? '');
    const [roleFilter, setRoleFilter] = useState(filters.role ?? 'all');
    const [teamFilter, setTeamFilter] = useState(filters.team_id ?? 'all');
    const [statusFilter, setStatusFilter] = useState(filters.status ?? 'all');
    const [isFiltering, setIsFiltering] = useState(false);

    const debounceTimerRef = useRef<number | null>(null);

    // Modals & confirmations
    const [memberModalOpen, setMemberModalOpen] = useState(false);
    const [memberModalMode, setMemberModalMode] = useState<'create' | 'edit'>('create');
    const [editingMember, setEditingMember] = useState<SparcTeamMember | null>(null);
    const [deleteMemberTarget, setDeleteMemberTarget] = useState<SparcTeamMember | null>(null);
    const [isDeletingMember, setIsDeletingMember] = useState(false);


    useEffect(() => {
        if (filters.tab === 'members' || filters.tab === 'workload') {
            setActiveTab(filters.tab);
        }
    }, [filters.tab]);


    useEffect(() => {
        return () => {
            if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
            }
        };
    }, []);

    const pickerMembers: TeamMemberOption[] = useMemo(
        () => (allMembers && allMembers.length > 0 ? allMembers : team),
        [allMembers, team]
    );

    const resolvedStats: TeamDirectoryStats = useMemo(() => {
        if (stats) {
            return stats;
        }
        const activeMembers = team.filter((m) => m.isActive !== false).length;
        const activeTeams = teams.filter((t) => t.isActive).length;
        const overloadedMembers = team.filter(
            (m) => (m.effortHours || 0) > (m.capacityHours || 40)
        ).length;
        const overdueTasks = team.reduce((acc, m) => acc + (m.overdueTasks || 0), 0);
        return {
            totalMembers: team.length,
            activeMembers,
            totalTeams: teams.length,
            activeTeams,
            overloadedMembers,
            overdueTasks,
        };
    }, [stats, team, teams]);

    const applyFilters = (next: {
        search?: string;
        role?: string;
        team_id?: string;
        status?: string;
        tab?: 'members' | 'workload';
    }) => {
        const merged = {
            search: next.search ?? searchInput,
            role: next.role ?? roleFilter,
            team_id: next.team_id ?? teamFilter,
            status: next.status ?? statusFilter,
            tab: next.tab ?? activeTab,
        };

        const query: Record<string, string> = {};
        if (merged.search.trim() !== '') {
            query.search = merged.search.trim();
        }
        if (merged.role !== 'all') {
            query.role = merged.role;
        }
        if (merged.team_id !== 'all') {
            query.team_id = merged.team_id;
        }
        if (merged.status !== 'all') {
            query.status = merged.status;
        }
        if (merged.tab !== 'members') {
            query.tab = merged.tab;
        }

        setIsFiltering(true);
        router.get('/team', query, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
            onFinish: () => setIsFiltering(false),
        });
    };

    const handleSearchChange = (value: string) => {
        setSearchInput(value);
        if (debounceTimerRef.current !== null) {
            window.clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = window.setTimeout(() => {
            applyFilters({ search: value });
        }, 300);
    };

    const handleTabChange = (nextTab: string) => {
        if (nextTab === 'members' || nextTab === 'workload') {
            setActiveTab(nextTab);
            if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
            applyFilters({ tab: nextTab });
        }
    };

    const hasActiveMemberFilters =
        searchInput.trim() !== '' ||
        roleFilter !== 'all' ||
        teamFilter !== 'all' ||
        statusFilter !== 'all';


    const resetFilters = () => {
        if (debounceTimerRef.current !== null) {
            window.clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
        }
        setSearchInput('');
        setRoleFilter('all');
        setTeamFilter('all');
        setStatusFilter('all');
        applyFilters({
            search: '',
            role: 'all',
            team_id: 'all',
            status: 'all',
            tab: activeTab,
        });
    };

    const handleDeleteMember = () => {
        if (!deleteMemberTarget) {
            return;
        }
        setIsDeletingMember(true);
        router.delete(`/team/${deleteMemberTarget.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleteMemberTarget(null),
            onError: () => {
                toastError('Penghapusan Gagal', 'Tidak dapat menghapus anggota atau ini administrator aktif terakhir.');
            },
            onFinish: () => setIsDeletingMember(false),
        });
    };

    const workloadStats = useMemo(() => {
        const totalCapacity = team.reduce((acc, m) => acc + (m.capacityHours || 40), 0);
        const totalEffort = team.reduce((acc, m) => acc + (m.effortHours || 0), 0);
        const overloadedCount = team.filter((m) => (m.effortHours || 0) > (m.capacityHours || 40)).length;
        const overdueTotal = team.reduce((acc, m) => acc + (m.overdueTasks || 0), 0);
        return { totalCapacity, totalEffort, overloadedCount, overdueTotal };
    }, [team]);

    const errorMessages = useMemo(
        () => Object.values(pageErrors).filter((msg): msg is string => typeof msg === 'string' && msg.trim() !== ''),
        [pageErrors]
    );

    const openCreateMember = () => {
        setMemberModalMode('create');
        setEditingMember(null);
        setMemberModalOpen(true);
    };

    const openEditMember = (member: SparcTeamMember) => {
        setMemberModalMode('edit');
        setEditingMember(member);
        setMemberModalOpen(true);
    };

    const resolveMemberRoles = (member: SparcTeamMember) =>
        member.roleDetails && member.roleDetails.length > 0
            ? member.roleDetails
            : [
                  {
                      id: member.primaryRole,
                      slug: String(member.primaryRole),
                      name: member.roleLabel || String(member.primaryRole),
                  },
              ];

    return (
        <AppLayout>
            <Head title="Tim Kerja" />

            <PageHeader
                title="Tim Kerja"
                subtitle="Kelola anggota tim dan kapasitas produksi konten."
                actions={
                    <>
                        {canInviteMember && (
                            <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                className="whitespace-nowrap shrink-0"
                                icon={<UserPlus className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={openCreateMember}
                            >
                                Tambah Anggota
                            </Button>
                        )}
                    </>
                }
            />

            {/* Ringkasan Tim (3 kartu ringkas, datar) */}
            <section aria-label="Ringkasan tim" className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-5">
                <div className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] p-4 flex items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-muted)]">
                            Total Anggota
                        </p>
                        <p className="text-2xl font-semibold tracking-tight text-[var(--md-sys-color-on-surface)] tabular-nums">
                            {resolvedStats.totalMembers}
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            {resolvedStats.activeMembers} akun aktif
                        </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" aria-hidden="true" />
                    </div>
                </div>

                <div className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] p-4 flex items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-muted)]">
                            Tim Aktif
                        </p>
                        <p className="text-2xl font-semibold tracking-tight text-[var(--md-sys-color-on-surface)] tabular-nums">
                            {resolvedStats.activeTeams}
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            Dari {resolvedStats.totalTeams} tim terdaftar
                        </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] flex items-center justify-center shrink-0">
                        <Layers className="w-4 h-4" aria-hidden="true" />
                    </div>
                </div>

                <div className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] p-4 flex items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-muted)]">
                            Beban &amp; Tenggat
                        </p>
                        <p
                            className={cn(
                                'text-2xl font-semibold tracking-tight tabular-nums',
                                resolvedStats.overloadedMembers > 0 || resolvedStats.overdueTasks > 0
                                    ? 'text-[var(--md-sys-color-error)]'
                                    : 'text-[var(--md-sys-color-on-surface)]'
                            )}
                        >
                            {resolvedStats.overloadedMembers} overkapasitas
                        </p>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            {resolvedStats.overdueTasks} konten lewat tenggat
                        </p>
                    </div>
                    <div
                        className={cn(
                            'w-10 h-10 rounded-xl flex items-center justify-center shrink-0',
                            resolvedStats.overloadedMembers > 0 || resolvedStats.overdueTasks > 0
                                ? 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]'
                                : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]'
                        )}
                    >
                        <Gauge className="w-4 h-4" aria-hidden="true" />
                    </div>
                </div>
            </section>

            {errorMessages.length > 0 && (
                <div
                    role="alert"
                    className="mb-5 p-3.5 rounded-xl bg-[var(--md-sys-color-error-container)]/50 border border-[var(--md-sys-color-error)]/30 flex items-start gap-2.5 text-xs text-[var(--md-sys-color-on-surface)]"
                >
                    <AlertCircle className="w-4 h-4 text-[var(--md-sys-color-error)] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-0.5">
                        {errorMessages.map((msg, index) => (
                            <p key={index} className="font-medium">
                                {msg}
                            </p>
                        ))}
                    </div>
                </div>
            )}

            {/* Navigasi Tab */}
            <div className="mb-4">
                <Tabs
                    variant="pills"
                    showIndicator={false}
                    activeTab={activeTab}
                    onChange={handleTabChange}
                    ariaLabel="Navigasi modul tim"
                    tabs={[
                        {
                            id: 'members',
                            label: 'Anggota',
                        },
                        {
                            id: 'workload',
                            label: 'Kapasitas',
                        },
                    ]}
                />
            </div>

            {/* Bar Filter Dedicated (di bawah Tab untuk Anggota & Tim) */}
            {activeTab === 'members' && (
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (debounceTimerRef.current !== null) {
                            window.clearTimeout(debounceTimerRef.current);
                            debounceTimerRef.current = null;
                        }
                        applyFilters({ search: searchInput });
                    }}
                    className="mb-4 flex flex-col md:flex-row md:items-center gap-2.5"
                >
                    <div className="relative flex-1 min-w-0">
                        <Search
                            className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                        />
                        <input
                            type="search"
                            aria-label="Cari anggota berdasarkan nama, username, atau email"
                            placeholder="Cari nama, username, atau email…"
                            value={searchInput}
                            onChange={(e) => handleSearchChange(e.target.value)}
                            className="h-9 w-full pl-8 pr-3 rounded-lg text-xs border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-2 outline-transparent -outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] focus-visible:border-[var(--md-sys-color-primary)] focus-visible:transition-none active:border-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-2 md:flex md:items-center shrink-0">
                    <div className="md:w-40">
                        <Select
                            aria-label="Filter berdasarkan peran"
                            reserveHelperSpace={false}
                            value={roleFilter}
                            onChange={(e) => {
                                setRoleFilter(e.target.value);
                                applyFilters({ role: e.target.value });
                            }}
                        >
                            <option value="all">Semua Peran</option>
                            {roles.map((r) => (
                                <option key={r.slug} value={r.slug}>
                                    {r.name}
                                </option>
                            ))}
                        </Select>
                    </div>

                    <div className="md:w-40">
                        <Select
                            aria-label="Filter berdasarkan tim"
                            reserveHelperSpace={false}
                            value={teamFilter}
                            onChange={(e) => {
                                setTeamFilter(e.target.value);
                                applyFilters({ team_id: e.target.value });
                            }}
                        >
                            <option value="all">Semua Tim</option>
                            {teams.map((t) => (
                                <option key={t.id} value={t.id}>
                                    {t.name}
                                </option>
                            ))}
                        </Select>
                    </div>

                    <div className={cn('md:w-36', !hasActiveMemberFilters && 'col-span-2 md:col-span-1')}>
                        <Select
                            aria-label="Filter berdasarkan status akun"
                            reserveHelperSpace={false}
                            value={statusFilter}
                            onChange={(e) => {
                                setStatusFilter(e.target.value);
                                applyFilters({ status: e.target.value });
                            }}
                        >
                            <option value="all">Semua Status</option>
                            <option value="active">Aktif</option>
                            <option value="inactive">Nonaktif</option>
                        </Select>
                    </div>

                    {hasActiveMemberFilters && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="whitespace-nowrap shrink-0 justify-center"
                            onClick={resetFilters}
                        >
                            Reset
                        </Button>
                    )}
                    </div>
                </form>
            )}

            {/* Daftar anggota */}
            {activeTab === 'members' && (
                <section
                    aria-label="Daftar anggota tim"
                    className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden"
                >
                    {isFiltering ? (
                        <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/55">
                            {Array.from({ length: 4 }).map((_, idx) => (
                                <div
                                    key={idx}
                                    className="p-4 flex items-center justify-between gap-4 motion-safe:animate-pulse"
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-full bg-[var(--md-sys-color-surface-container)]" />
                                        <div className="space-y-1.5">
                                            <div className="h-3.5 w-36 rounded bg-[var(--md-sys-color-surface-container)]" />
                                            <div className="h-3 w-48 rounded bg-[var(--md-sys-color-surface-container)]" />
                                        </div>
                                    </div>
                                    <div className="h-7 w-28 rounded-lg bg-[var(--md-sys-color-surface-container)]" />
                                </div>
                            ))}
                        </div>
                    ) : team.length === 0 ? (
                        <div className="py-12 px-6 text-center space-y-3">
                            <div className="w-11 h-11 rounded-2xl bg-[var(--md-sys-color-surface-container)] flex items-center justify-center mx-auto text-[var(--md-sys-color-on-surface-muted)]">
                                <Users className="w-5 h-5" aria-hidden="true" />
                            </div>
                            <div className="space-y-1">
                                <h2 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                    {hasActiveMemberFilters
                                        ? 'Tidak ada anggota yang cocok dengan filter'
                                        : 'Belum ada anggota tim terdaftar'}
                                </h2>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] max-w-md mx-auto">
                                    {hasActiveMemberFilters
                                        ? 'Ubah kata kunci pencarian, pilihan peran, atau tim untuk melihat anggota lain.'
                                        : 'Tambahkan anggota baru dan tetapkan peran serta timnya di sini.'}
                                </p>
                            </div>
                            <div className="pt-1 flex items-center justify-center gap-2">
                                {hasActiveMemberFilters ? (
                                    <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                                        Reset Filter
                                    </Button>
                                ) : (
                                    canInviteMember && (
                                        <Button
                                            type="button"
                                            variant="primary"
                                            size="sm"
                                            icon={<UserPlus className="w-3.5 h-3.5" aria-hidden="true" />}
                                            onClick={openCreateMember}
                                        >
                                            Tambah Anggota
                                        </Button>
                                    )
                                )}
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* Desktop Table (md+) */}
                            <div className="hidden md:block overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="border-b border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)]/75 text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                            <th className="py-3 px-4">Anggota</th>
                                            <th className="py-3 px-3">Peran</th>
                                            <th className="py-3 px-3">Tim</th>
                                            <th className="py-3 px-3">Status</th>
                                            <th className="py-3 px-3">Beban Kerja</th>
                                            <th className="py-3 px-4 text-right">Aksi</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/55 text-xs">
                                        {team.map((member) => {
                                            const isSelf = Boolean(actor?.id && String(actor.id) === String(member.id));
                                            const isOver = (member.effortHours || 0) > (member.capacityHours || 40);
                                            const memberRoles = resolveMemberRoles(member);

                                            return (
                                                <tr
                                                    key={member.id}
                                                    className="hover:bg-[var(--md-sys-color-surface-container-low)]/55 transition-colors"
                                                >
                                                    <td className="py-3.5 px-4 align-middle">
                                                        <div className="flex items-center gap-3">
                                                            {member.avatar ? (
                                                                <img
                                                                    src={member.avatar}
                                                                    alt={member.name}
                                                                    className="w-9 h-9 rounded-full object-cover shrink-0 bg-[var(--md-sys-color-surface-container)]"
                                                                />
                                                            ) : (
                                                                <div className="w-9 h-9 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold text-xs flex items-center justify-center shrink-0">
                                                                    {member.name.slice(0, 2).toUpperCase()}
                                                                </div>
                                                            )}
                                                            <div className="min-w-0 space-y-0.5">
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                                        {member.name}
                                                                    </span>
                                                                    {member.username && (
                                                                        <span className="sparc-code-id text-[11px] font-medium text-[var(--md-sys-color-primary)]">
                                                                            @{member.username}
                                                                        </span>
                                                                    )}
                                                                    {isSelf && <Badge variant="info">Anda</Badge>}
                                                                </div>
                                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                    <span className="inline-flex items-center gap-1">
                                                                        <Mail className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                                        <span>{member.email}</span>
                                                                    </span>
                                                                    {member.noWa && (
                                                                        <span className="inline-flex items-center gap-1 sparc-code-id">
                                                                            <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                                            <span>{member.noWa}</span>
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </td>

                                                    <td className="py-3.5 px-3 align-middle">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            {memberRoles.map((r) => (
                                                                <RoleBadge
                                                                    key={String(r.slug)}
                                                                    role={String(r.slug)}
                                                                    label={r.name}
                                                                    isSystem={r.isSystem}
                                                                    isSuperAdmin={r.isSuperAdmin}
                                                                />
                                                            ))}
                                                        </div>
                                                    </td>

                                                    <td className="py-3.5 px-3 align-middle">
                                                        {member.teams && member.teams.length > 0 ? (
                                                            <div className="flex flex-wrap gap-1.5 max-w-[220px]">
                                                                {member.teams.map((aff) => (
                                                                    <Badge key={aff.id} variant="neutral">
                                                                        {aff.name}
                                                                        {aff.teamRole === 'lead' ? ' (Ketua)' : ''}
                                                                    </Badge>
                                                                ))}
                                                            </div>
                                                        ) : (
                                                            <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                Belum ada tim
                                                            </span>
                                                        )}
                                                    </td>

                                                    <td className="py-3.5 px-3 align-middle">
                                                        <Badge
                                                            variant={member.isActive !== false ? 'success' : 'neutral'}
                                                            className="whitespace-nowrap shrink-0"
                                                        >
                                                            {member.isActive !== false ? 'Aktif' : 'Nonaktif'}
                                                        </Badge>
                                                    </td>

                                                    <td className="py-3.5 px-3 align-middle">
                                                        <div className="space-y-0.5 min-w-[130px]">
                                                            <div className="flex items-center justify-between gap-2 tabular-nums">
                                                                <span
                                                                    className={cn(
                                                                        'font-semibold',
                                                                        isOver
                                                                            ? 'text-[var(--md-sys-color-error)]'
                                                                            : 'text-[var(--md-sys-color-on-surface)]'
                                                                    )}
                                                                >
                                                                    {member.effortHours}j / {member.capacityHours || 40}j
                                                                </span>
                                                                <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                    {member.activeTasks} tugas
                                                                </span>
                                                            </div>
                                                            {member.overdueTasks > 0 && (
                                                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--md-sys-color-error)] tabular-nums">
                                                                    <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                                    {member.overdueTasks} lewat tenggat
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>

                                                    <td className="py-3.5 px-4 align-middle text-right">
                                                        <div className="inline-flex items-center justify-end gap-1">
                                                            {member.can?.update && (
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    className="whitespace-nowrap shrink-0"
                                                                    aria-label={`Edit anggota ${member.name}`}
                                                                    icon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
                                                                    onClick={() => openEditMember(member)}
                                                                >
                                                                    Edit
                                                                </Button>
                                                            )}
                                                            {member.can?.delete && !isSelf && (
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    className="whitespace-nowrap shrink-0 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/55"
                                                                    aria-label={`Hapus anggota ${member.name}`}
                                                                    icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                                                                    onClick={() => setDeleteMemberTarget(member)}
                                                                >
                                                                    Hapus
                                                                </Button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>

                            {/* Mobile Card List (< md) */}
                            <div className="md:hidden divide-y divide-[var(--md-sys-color-outline-variant)]/55">
                                {team.map((member) => {
                                    const isSelf = Boolean(actor?.id && String(actor.id) === String(member.id));
                                    const isOver = (member.effortHours || 0) > (member.capacityHours || 40);
                                    const memberRoles = resolveMemberRoles(member);

                                    return (
                                        <div key={member.id} className="p-4 space-y-3 text-xs">
                                            <div className="flex items-start justify-between gap-2.5">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    {member.avatar ? (
                                                        <img
                                                            src={member.avatar}
                                                            alt={member.name}
                                                            className="w-9 h-9 rounded-full object-cover shrink-0 bg-[var(--md-sys-color-surface-container)]"
                                                        />
                                                    ) : (
                                                        <div className="w-9 h-9 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold text-xs flex items-center justify-center shrink-0">
                                                            {member.name.slice(0, 2).toUpperCase()}
                                                        </div>
                                                    )}
                                                    <div className="min-w-0 space-y-0.5">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="font-semibold text-sm text-[var(--md-sys-color-on-surface)] truncate">
                                                                {member.name}
                                                            </span>
                                                            {member.username && (
                                                                <span className="sparc-code-id text-[11px] font-medium text-[var(--md-sys-color-primary)]">
                                                                    @{member.username}
                                                                </span>
                                                            )}
                                                            {isSelf && <Badge variant="info">Anda</Badge>}
                                                        </div>
                                                        <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] truncate">
                                                            {member.email}
                                                        </p>
                                                    </div>
                                                </div>

                                                <Badge
                                                    variant={member.isActive !== false ? 'success' : 'neutral'}
                                                    className="whitespace-nowrap shrink-0"
                                                >
                                                    {member.isActive !== false ? 'Aktif' : 'Nonaktif'}
                                                </Badge>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {memberRoles.map((r) => (
                                                    <RoleBadge
                                                        key={String(r.slug)}
                                                        role={String(r.slug)}
                                                        label={r.name}
                                                        isSystem={r.isSystem}
                                                        isSuperAdmin={r.isSuperAdmin}
                                                    />
                                                ))}
                                                {member.teams?.map((aff) => (
                                                    <Badge key={aff.id} variant="neutral">
                                                        {aff.name}
                                                        {aff.teamRole === 'lead' ? ' (Ketua)' : ''}
                                                    </Badge>
                                                ))}
                                            </div>

                                            <div className="flex items-center justify-between gap-2 pt-1">
                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums text-[11px]">
                                                    <span
                                                        className={cn(
                                                            'font-semibold',
                                                            isOver
                                                                ? 'text-[var(--md-sys-color-error)]'
                                                                : 'text-[var(--md-sys-color-on-surface)]'
                                                        )}
                                                    >
                                                        {member.effortHours}j / {member.capacityHours || 40}j
                                                    </span>
                                                    <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                                        {member.activeTasks} tugas
                                                    </span>
                                                    {member.overdueTasks > 0 && (
                                                        <span className="font-semibold text-[var(--md-sys-color-error)]">
                                                            {member.overdueTasks} lewat tenggat
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-1 shrink-0">
                                                    {member.can?.update && (
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            aria-label={`Edit anggota ${member.name}`}
                                                            icon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
                                                            onClick={() => openEditMember(member)}
                                                        >
                                                            Edit
                                                        </Button>
                                                    )}
                                                    {member.can?.delete && !isSelf && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            className="text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/55"
                                                            aria-label={`Hapus anggota ${member.name}`}
                                                            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                                                            onClick={() => setDeleteMemberTarget(member)}
                                                        >
                                                            Hapus
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    )}
                </section>
            )}


            {activeTab === 'workload' && (
                <section aria-label="Distribusi kapasitas kerja tim" className="space-y-4">
                    <div className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--md-sys-color-outline-variant)]/60 overflow-hidden">
                        <div className="p-4 space-y-1">
                            <p className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)]">
                                Total Jam Terjadwal
                            </p>
                            <p className="text-xl font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums">
                                {workloadStats.totalEffort} jam
                            </p>
                        </div>
                        <div className="p-4 space-y-1">
                            <p className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)]">
                                Kapasitas Mingguan Tim
                            </p>
                            <p className="text-xl font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums">
                                {workloadStats.totalCapacity} jam
                            </p>
                        </div>
                        <div className="p-4 space-y-1">
                            <p className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)]">
                                Beban Berlebih
                            </p>
                            <p
                                className={cn(
                                    'text-xl font-semibold tabular-nums',
                                    workloadStats.overloadedCount > 0
                                        ? 'text-[var(--md-sys-color-error)]'
                                        : 'text-[var(--md-sys-color-on-surface)]'
                                )}
                            >
                                {workloadStats.overloadedCount} anggota
                            </p>
                        </div>
                        <div className="p-4 space-y-1">
                            <p className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)]">
                                Konten Lewat Tenggat
                            </p>
                            <p
                                className={cn(
                                    'text-xl font-semibold tabular-nums',
                                    workloadStats.overdueTotal > 0
                                        ? 'text-[var(--md-sys-color-error)]'
                                        : 'text-[var(--md-sys-color-on-surface)]'
                                )}
                            >
                                {workloadStats.overdueTotal} item
                            </p>
                        </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] divide-y divide-[var(--md-sys-color-outline-variant)]/55 overflow-hidden">
                        {team.length === 0 ? (
                            <p className="p-8 text-center text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                Tidak ada data beban kerja untuk ditampilkan.
                            </p>
                        ) : (
                            team.map((member) => {
                                const cap = Math.max(1, member.capacityHours || 40);
                                const pct = Math.min(100, Math.round(((member.effortHours || 0) / cap) * 100));
                                const isOver = (member.effortHours || 0) > cap;
                                const isNear = !isOver && pct >= 80;
                                const memberContent = contentItems
                                    .filter(
                                        (item) =>
                                            item.picName === member.name && item.status !== 'published'
                                    )
                                    .slice(0, 3);

                                return (
                                    <div key={member.id} className="p-4 sm:p-5 space-y-3">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <span className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                    {member.name}
                                                </span>
                                                <RoleBadge
                                                    role={String(member.primaryRole)}
                                                    label={member.roleLabel}
                                                />
                                            </div>
                                            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                                                <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                                    {member.activeTasks} aktif
                                                </span>
                                                <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                                    {member.dueThisWeek} minggu ini
                                                </span>
                                                {member.overdueTasks > 0 && (
                                                    <Badge variant="danger">{member.overdueTasks} terlambat</Badge>
                                                )}
                                                <span
                                                    className={cn(
                                                        'font-semibold',
                                                        isOver
                                                            ? 'text-[var(--md-sys-color-error)]'
                                                            : isNear
                                                              ? 'text-[var(--md-sys-color-tertiary)]'
                                                              : 'text-[var(--md-sys-color-primary)]'
                                                    )}
                                                >
                                                    {member.effortHours}j / {cap}j ({pct}%)
                                                </span>
                                            </div>
                                        </div>

                                        <div className="w-full h-2 rounded-full bg-[var(--md-sys-color-surface-container)] overflow-hidden">
                                            <div
                                                className={cn(
                                                    'h-full rounded-full',
                                                    isOver
                                                        ? 'bg-[var(--md-sys-color-error)]'
                                                        : isNear
                                                          ? 'bg-[var(--md-sys-color-tertiary)]'
                                                          : 'bg-[var(--md-sys-color-primary-filled)]'
                                                )}
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>

                                        {memberContent.length > 0 && (
                                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                                {memberContent.map((item) => (
                                                    <span
                                                        key={item.id}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--md-sys-color-surface-container-low)] text-[11px] text-[var(--md-sys-color-on-surface-variant)] max-w-[260px]"
                                                    >
                                                        <span className="sparc-code-id font-semibold text-[var(--md-sys-color-on-surface)] shrink-0">
                                                            {item.contentId}
                                                        </span>
                                                        <span className="truncate">{item.title}</span>
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                </section>
            )}

            <MemberFormModal
                isOpen={memberModalOpen}
                onClose={() => setMemberModalOpen(false)}
                mode={memberModalMode}
                member={editingMember}
                roles={roles}
                teams={teams}
                currentUserId={actor?.id}
            />

            <ConfirmDialog
                isOpen={Boolean(deleteMemberTarget)}
                onClose={() => !isDeletingMember && setDeleteMemberTarget(null)}
                onConfirm={handleDeleteMember}
                title="Hapus Anggota dari Workspace"
                description={
                    deleteMemberTarget
                        ? `Akun ${deleteMemberTarget.name} (${deleteMemberTarget.email}) akan dihapus dari workspace SPARC.`
                        : ''
                }
                confirmLabel="Hapus Anggota"
                variant="danger"
                isLoading={isDeletingMember}
                confirmTextToType={deleteMemberTarget?.name}
                confirmTextLabel="Ketik nama lengkap anggota"
            />

        </AppLayout>
    );
}
