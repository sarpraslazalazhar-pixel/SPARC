import React, { useMemo, useState } from 'react';
import { Head, Link, router, useHttp, usePage } from '@inertiajs/react';
import {
    Activity,
    AlertCircle,
    CheckCircle2,
    Edit3,
    ExternalLink,
    KeyRound,
    Plug,
    Plus,
    RefreshCw,
    Search,
    Settings,
    ShieldCheck,
    Trash2,
    XCircle,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { IntegrationFormModal } from '@/Components/Integrations/IntegrationFormModal';
import { Badge } from '@/Components/UI/Badge';
import { Button } from '@/Components/UI/Button';
import { ConfirmDialog } from '@/Components/UI/ConfirmDialog';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Select } from '@/Components/UI/Select';
import { useToast } from '@/Components/UI/Toast';
import { safeExternalHref } from '@/lib/urlSafety';
import { cn } from '@/lib/utils';
import type {
    IntegrationProviderOption,
    IntegrationSafePayload,
    SystemIntegrationsSummary,
} from '@/types/sparc';

interface IntegrationsPageProps {
    integrations: IntegrationSafePayload[];
    systemIntegrations: SystemIntegrationsSummary;
    providers: IntegrationProviderOption[];
    filters?: {
        search?: string;
        provider?: string;
        status?: string;
    };
}

interface TestConnectionResponse {
    success?: boolean;
    message?: string;
    integration?: IntegrationSafePayload;
}

const AUTH_LABELS: Record<string, string> = {
    none: 'Tanpa Auth',
    bearer: 'Bearer Token',
    api_key: 'API Key',
    hmac: 'HMAC Secret',
    basic: 'Basic Auth',
    oauth2: 'OAuth 2.0',
};

function formatSyncTimeLabel(val?: string | null): string {
    const cleaned = (val ?? '').replace(/\bWIB\b/gi, '').trim();
    if (!cleaned || !val) {
        return 'Belum pernah';
    }
    return val.trim();
}

export default function IntegrationsIndex({
    integrations = [],
    systemIntegrations,
    providers = [],
    filters = {},
}: IntegrationsPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const pageErrors = (props.errors ?? {}) as Record<string, string>;
    const { success: toastSuccess, error: toastError } = useToast();

    const canManageIntegrations = Boolean(can?.manageIntegrations || can?.manageSettings);
    const canManageSettings = Boolean(can?.manageSettings);

    const [searchInput, setSearchInput] = useState(filters.search ?? '');
    const [providerFilter, setProviderFilter] = useState(filters.provider ?? 'all');
    const [statusFilter, setStatusFilter] = useState(filters.status ?? 'all');
    const [isFiltering, setIsFiltering] = useState(false);

    const [modalOpen, setModalOpen] = useState(false);
    const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
    const [editingIntegration, setEditingIntegration] = useState<IntegrationSafePayload | null>(null);

    const [deleteTarget, setDeleteTarget] = useState<IntegrationSafePayload | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [togglingId, setTogglingId] = useState<number | null>(null);
    const [testingId, setTestingId] = useState<number | null>(null);

    const testHttp = useHttp<Record<string, never>, TestConnectionResponse>({});

    const providerLabelMap = useMemo(() => {
        const map: Record<string, string> = {};
        for (const p of providers) {
            map[p.value] = p.label;
        }
        return map;
    }, [providers]);

    const applyFilters = (next: {
        search?: string;
        provider?: string;
        status?: string;
    }) => {
        const merged = {
            search: next.search ?? searchInput,
            provider: next.provider ?? providerFilter,
            status: next.status ?? statusFilter,
        };

        const query: Record<string, string> = {};
        if (merged.search.trim() !== '') {
            query.search = merged.search.trim();
        }
        if (merged.provider !== 'all') {
            query.provider = merged.provider;
        }
        if (merged.status !== 'all') {
            query.status = merged.status;
        }

        setIsFiltering(true);
        router.get('/integrations', query, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
            onFinish: () => setIsFiltering(false),
        });
    };

    const hasActiveFilters =
        searchInput.trim() !== '' || providerFilter !== 'all' || statusFilter !== 'all';

    const resetFilters = () => {
        setSearchInput('');
        setProviderFilter('all');
        setStatusFilter('all');
        applyFilters({ search: '', provider: 'all', status: 'all' });
    };

    const handleToggleActive = (item: IntegrationSafePayload) => {
        if (!item.can.toggle) {
            return;
        }
        setTogglingId(item.id);
        router.patch(
            `/integrations/${item.id}/toggle`,
            { is_active: !item.isActive },
            {
                preserveScroll: true,
                onError: () => {
                    toastError('Gagal Mengubah Status', 'Tidak dapat mengubah status aktif integrasi ini.');
                },
                onFinish: () => setTogglingId(null),
            }
        );
    };

    const handleTestConnection = async (item: IntegrationSafePayload) => {
        if (!item.can.test || testingId !== null) {
            return;
        }
        setTestingId(item.id);
        try {
            const payload = await testHttp.post(`/integrations/${item.id}/test`, {
                headers: { Accept: 'application/json' },
            });
            if (payload?.success) {
                toastSuccess(
                    'Koneksi Berhasil',
                    payload.message || `Endpoint ${item.name} merespons dengan baik.`
                );
            } else {
                toastError(
                    'Uji Koneksi Gagal',
                    payload?.message || `Endpoint ${item.name} tidak dapat dijangkau atau menolak permintaan.`
                );
            }
            router.reload({ only: ['integrations'] });
        } catch {
            toastError(
                'Uji Koneksi Gagal',
                'Pastikan endpoint HTTPS publik valid dan konektor berada pada status aktif.'
            );
            router.reload({ only: ['integrations'] });
        } finally {
            setTestingId(null);
        }
    };

    const handleDelete = () => {
        if (!deleteTarget) {
            return;
        }
        setIsDeleting(true);
        router.delete(`/integrations/${deleteTarget.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleteTarget(null),
            onError: () => {
                toastError('Penghapusan Gagal', 'Tidak dapat menghapus integrasi pada tingkat akses Anda.');
            },
            onFinish: () => setIsDeleting(false),
        });
    };

    const openCreate = () => {
        setModalMode('create');
        setEditingIntegration(null);
        setModalOpen(true);
    };

    const openEdit = (item: IntegrationSafePayload) => {
        setModalMode('edit');
        setEditingIntegration(item);
        setModalOpen(true);
    };

    const activeCustomCount = useMemo(
        () => integrations.filter((i) => i.isActive).length,
        [integrations]
    );

    const errorMessages = useMemo(
        () => Object.values(pageErrors).filter((msg): msg is string => typeof msg === 'string' && msg.trim() !== ''),
        [pageErrors]
    );

    return (
        <AppLayout>
            <Head title="Integrasi Eksternal" />

            <PageHeader
                actions={
                    <>
                        {canManageSettings && (
                            <Link
                                href="/settings"
                                className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] active:opacity-85 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-colors focus-visible:transition-none"
                            >
                                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Pengaturan Sistem</span>
                            </Link>
                        )}
                        {canManageIntegrations && (
                            <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={openCreate}
                            >
                                Tambah Integrasi
                            </Button>
                        )}
                    </>
                } />

            {errorMessages.length > 0 && (
                <div
                    role="alert"
                    className="mb-5 p-3.5 rounded-xl bg-[var(--md-sys-color-error-container)]/50 border border-[var(--md-sys-color-error)]/30 flex items-start gap-2.5 text-xs text-[var(--md-sys-color-on-surface)]"
                >
                    <AlertCircle className="w-4 h-4 text-[var(--md-sys-color-error)] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-0.5">
                        {errorMessages.map((msg, idx) => (
                            <p key={idx} className="font-medium">
                                {msg}
                            </p>
                        ))}
                    </div>
                </div>
            )}

            {/* System-level built-in connectors overview (flat 3-column surface ladder) */}
            {systemIntegrations && (
                <section aria-label="Konektor sistem bawaan" className="mb-6">
                    <div className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                        <div className="px-4 sm:px-5 py-3 border-b border-[var(--md-sys-color-outline-variant)]/65 bg-[var(--md-sys-color-surface-container-low)]/60 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                                <ShieldCheck className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                <h2 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Konektor Sistem Bawaan
                                </h2>
                            </div>
                            {canManageSettings && (
                                <Link
                                    href="/settings"
                                    className="text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline active:opacity-80 rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                >
                                    Kelola Kredensial
                                </Link>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[var(--md-sys-color-outline-variant)]/60">
                            {/* AI Generator */}
                            <div className="p-4 sm:p-5 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                        AI Generator
                                    </h3>
                                    <Badge variant={systemIntegrations.ai.isConfigured ? 'success' : 'neutral'}>
                                        {systemIntegrations.ai.isConfigured ? 'Terkonfigurasi' : 'Belum Diatur'}
                                    </Badge>
                                </div>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                    Provider {systemIntegrations.ai.provider.toUpperCase()} (model{' '}
                                    <span className="sparc-code-id font-medium text-[var(--md-sys-color-on-surface)]">
                                        {systemIntegrations.ai.model || 'Default'}
                                    </span>
                                    )
                                </p>
                                <div className="flex items-center gap-2 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                    <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>
                                        {systemIntegrations.ai.hasApiKey
                                            ? 'API key tersimpan terenkripsi'
                                            : 'API key belum tersimpan'}
                                    </span>
                                </div>
                            </div>

                            {/* HaloAPU */}
                            <div className="p-4 sm:p-5 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                        HaloAPU Ticketing
                                    </h3>
                                    <Badge variant={systemIntegrations.haloApu.isEnabled ? 'success' : 'neutral'}>
                                        {systemIntegrations.haloApu.isEnabled ? 'Aktif' : 'Nonaktif'}
                                    </Badge>
                                </div>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] truncate">
                                    {systemIntegrations.haloApu.baseUrl || 'Base URL belum ditetapkan'}
                                </p>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                    <span>
                                        Token: {systemIntegrations.haloApu.hasApiToken ? 'Terenkripsi' : 'Kosong'}
                                    </span>
                                    <span>
                                        HMAC: {systemIntegrations.haloApu.hasWebhookSecret ? 'Terenkripsi' : 'Kosong'}
                                    </span>
                                    <span className="tabular-nums">
                                        Sync: {formatSyncTimeLabel(systemIntegrations.haloApu.lastSyncedAt)}
                                    </span>
                                </div>
                            </div>

                            {/* Instagram & Meta Graph */}
                            <div className="p-4 sm:p-5 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Instagram &amp; Meta Graph
                                    </h3>
                                    <Badge variant={systemIntegrations.instagram.isConnected ? 'success' : 'neutral'} className="whitespace-nowrap shrink-0">
                                        {systemIntegrations.instagram.isConnected ? 'Terhubung' : 'Belum Terhubung'}
                                    </Badge>
                                </div>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] truncate">
                                    {systemIntegrations.instagram.username
                                        ? `@${systemIntegrations.instagram.username}`
                                        : 'Belum ada akun Instagram tertaut'}
                                </p>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                    <span className="inline-flex items-center gap-1.5">
                                        <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                        <span>
                                            {systemIntegrations.instagram.hasAccessToken
                                                ? 'Token akses terenkripsi'
                                                : 'Token belum tersimpan'}
                                        </span>
                                    </span>
                                    <span className="tabular-nums">
                                        Sync: {formatSyncTimeLabel(systemIntegrations.instagram.lastSyncedAt)}
                                    </span>
                                </div>
                            </div>

                            {/* YouTube Data & Analytics API */}
                            <div className="p-4 sm:p-5 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                        YouTube Data &amp; Analytics
                                    </h3>
                                    <Badge variant={systemIntegrations.youtube?.isConnected ? 'success' : 'neutral'} className="whitespace-nowrap shrink-0">
                                        {systemIntegrations.youtube?.isConnected ? 'Terhubung' : 'Belum Terhubung'}
                                    </Badge>
                                </div>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] truncate">
                                    {systemIntegrations.youtube?.isConnected
                                        ? `${systemIntegrations.youtube.channelTitle || 'Channel YouTube'}${systemIntegrations.youtube.customUrl ? ` (${systemIntegrations.youtube.customUrl})` : ''}`
                                        : 'Belum ada channel YouTube tertaut'}
                                </p>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                    <span className="inline-flex items-center gap-1.5">
                                        <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                        <span>
                                            {systemIntegrations.youtube?.hasRefreshToken
                                                ? 'OAuth Auto-Refresh aktif'
                                                : systemIntegrations.youtube?.tokenStatus || 'Belum terotorisasi'}
                                        </span>
                                    </span>
                                    <span className="tabular-nums">
                                        Sync: {formatSyncTimeLabel(systemIntegrations.youtube?.lastSyncedAt)}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            )}

            {/* Custom Integrations CRUD Registry */}
            <section
                aria-label="Daftar konektor dan webhook kustom"
                className="rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden"
            >
                <div className="p-4 sm:px-5 border-b border-[var(--md-sys-color-outline-variant)]/65 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    <div className="min-w-0">
                        <h2 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                            Webhook &amp; Konektor Kustom
                        </h2>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                            Rahasia token, HMAC secret, dan custom header dienkripsi di server dan tidak pernah dikirim ulang dalam teks terbuka.
                        </p>
                    </div>

                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            applyFilters({ search: searchInput });
                        }}
                        className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0"
                    >
                        <div className="relative w-full sm:w-48 lg:w-52">
                            <Search
                                className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                                aria-hidden="true"
                            />
                            <input
                                type="search"
                                aria-label="Cari konektor"
                                placeholder="Cari nama atau endpoint…"
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                className="h-9 w-full pl-8 pr-3 rounded-lg text-xs border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-2 outline-transparent -outline-offset-2 focus-visible:outline-[var(--md-sys-color-primary)] focus-visible:border-[var(--md-sys-color-primary)] focus-visible:transition-none"
                            />
                        </div>

                        <div className="w-36 shrink-0">
                            <Select
                                aria-label="Filter provider integrasi"
                                reserveHelperSpace={false}
                                value={providerFilter}
                                onChange={(e) => {
                                    setProviderFilter(e.target.value);
                                    applyFilters({ provider: e.target.value });
                                }}
                            >
                                <option value="all">Semua Provider</option>
                                {providers.map((p) => (
                                    <option key={p.value} value={p.value}>
                                        {p.label}
                                    </option>
                                ))}
                            </Select>
                        </div>

                        <div className="w-36 shrink-0">
                            <Select
                                aria-label="Filter status integrasi"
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
                                <option value="connected">Terhubung</option>
                                <option value="error">Gagal Uji</option>
                                <option value="untested">Belum Diuji</option>
                            </Select>
                        </div>

                        {hasActiveFilters && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="whitespace-nowrap shrink-0"
                                onClick={resetFilters}
                            >
                                Reset
                            </Button>
                        )}
                    </form>
                </div>

                {isFiltering ? (
                    <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/55">
                        {Array.from({ length: 3 }).map((_, idx) => (
                            <div key={idx} className="p-4 flex items-center justify-between gap-4 motion-safe:animate-pulse">
                                <div className="space-y-1.5">
                                    <div className="h-3.5 w-44 rounded bg-[var(--md-sys-color-surface-container)]" />
                                    <div className="h-3 w-64 rounded bg-[var(--md-sys-color-surface-container)]" />
                                </div>
                                <div className="h-8 w-36 rounded-lg bg-[var(--md-sys-color-surface-container)]" />
                            </div>
                        ))}
                    </div>
                ) : integrations.length === 0 ? (
                    <div className="py-12 px-6 text-center space-y-3">
                        <div className="w-11 h-11 rounded-2xl bg-[var(--md-sys-color-surface-container)] flex items-center justify-center mx-auto text-[var(--md-sys-color-on-surface-muted)]">
                            <Plug className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="space-y-1">
                            <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                {hasActiveFilters
                                    ? 'Tidak ada integrasi yang cocok dengan filter'
                                    : 'Belum ada konektor eksternal terdaftar'}
                            </h3>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] max-w-md mx-auto">
                                {hasActiveFilters
                                    ? 'Atur ulang pencarian atau ubah filter provider/status untuk melihat konektor lainnya.'
                                    : 'Tambahkan webhook atau REST API eksternal untuk menghubungkan alur publikasi SPARC dengan layanan lain.'}
                            </p>
                        </div>
                        <div className="pt-1 flex items-center justify-center gap-2">
                            {hasActiveFilters ? (
                                <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                                    Reset Filter
                                </Button>
                            ) : (
                                canManageIntegrations && (
                                    <Button
                                        type="button"
                                        variant="primary"
                                        size="sm"
                                        icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
                                        onClick={openCreate}
                                    >
                                        Tambah Integrasi
                                    </Button>
                                )
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)]/75 text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                    <th className="py-3 px-4">Konektor &amp; Endpoint</th>
                                    <th className="py-3 px-3">Autentikasi &amp; Rahasia</th>
                                    <th className="py-3 px-3">Status Aktif</th>
                                    <th className="py-3 px-3">Hasil Uji Koneksi</th>
                                    <th className="py-3 px-4 text-right">Aksi</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/55 text-xs">
                                {integrations.map((item) => {
                                    const safeHref = safeExternalHref(item.endpointUrl);
                                    const isTestingThis = testingId === item.id;
                                    const isTogglingThis = togglingId === item.id;

                                    return (
                                        <tr
                                            key={item.id}
                                            className="hover:bg-[var(--md-sys-color-surface-container-low)]/55 transition-colors"
                                        >
                                            <td className="py-3.5 px-4 align-top space-y-1 max-w-xs">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                        {item.name}
                                                    </span>
                                                    <Badge variant="info">
                                                        {providerLabelMap[item.provider] ?? item.provider}
                                                    </Badge>
                                                </div>
                                                {item.endpointUrl ? (
                                                    safeHref ? (
                                                        <a
                                                            href={safeHref}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1 sparc-code-id text-[11px] text-[var(--md-sys-color-primary)] hover:underline truncate max-w-full rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                                        >
                                                            <span className="truncate">{item.endpointUrl}</span>
                                                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                        </a>
                                                    ) : (
                                                        <p className="sparc-code-id text-[11px] text-[var(--md-sys-color-on-surface-muted)] truncate">
                                                            {item.endpointUrl}
                                                        </p>
                                                    )
                                                ) : (
                                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                        Endpoint belum diisi
                                                    </p>
                                                )}
                                                {item.description && (
                                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] line-clamp-2">
                                                        {item.description}
                                                    </p>
                                                )}
                                            </td>

                                            <td className="py-3.5 px-3 align-top space-y-1.5">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <Badge variant="neutral">
                                                        {AUTH_LABELS[item.authType] ?? item.authType}
                                                    </Badge>
                                                    {item.hasApiKey && (
                                                        <Badge variant="success">API Key Terenkripsi</Badge>
                                                    )}
                                                    {item.hasWebhookSecret && (
                                                        <Badge variant="success">HMAC Terenkripsi</Badge>
                                                    )}
                                                </div>
                                                {item.hasHeaders && item.headerKeys.length > 0 && (
                                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                        Header: {item.headerKeys.join(', ')}
                                                    </p>
                                                )}
                                            </td>

                                            <td className="py-3.5 px-3 align-top">
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        aria-checked={item.isActive}
                                                        aria-label={`Ubah status aktif ${item.name}`}
                                                        disabled={!item.can.toggle || isTogglingThis}
                                                        onClick={() => handleToggleActive(item)}
                                                        className={cn(
                                                            'relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed',
                                                            item.isActive
                                                                ? 'bg-[var(--md-sys-color-primary-filled)]'
                                                                : 'bg-[var(--md-sys-color-outline)]'
                                                        )}
                                                    >
                                                        <span
                                                            className={cn(
                                                                'pointer-events-none inline-block h-4 w-4 rounded-full bg-[var(--md-sys-color-on-primary)] shadow transition-transform duration-150',
                                                                item.isActive ? 'translate-x-4' : 'translate-x-0'
                                                            )}
                                                        />
                                                    </button>
                                                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface)]">
                                                        {item.isActive ? 'Aktif' : 'Nonaktif'}
                                                    </span>
                                                </div>
                                            </td>

                                            <td className="py-3.5 px-3 align-top space-y-1 max-w-[220px]">
                                                <div className="flex items-center gap-1.5">
                                                    {item.lastStatus === 'connected' ? (
                                                        <Badge variant="success" className="whitespace-nowrap shrink-0">
                                                            <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                            Terhubung
                                                        </Badge>
                                                    ) : item.lastStatus === 'failed' ? (
                                                        <Badge variant="danger" className="whitespace-nowrap shrink-0">
                                                            <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                            Gagal
                                                        </Badge>
                                                    ) : (
                                                        <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                                                            <Activity className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                            Belum Diuji
                                                        </Badge>
                                                    )}
                                                </div>
                                                {item.lastTestedAt && (
                                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                                        {item.lastTestedAt}
                                                    </p>
                                                )}
                                                {item.lastError && (
                                                    <p
                                                        className="text-[11px] text-[var(--md-sys-color-error)] line-clamp-2"
                                                        title={item.lastError}
                                                    >
                                                        {item.lastError}
                                                    </p>
                                                )}
                                            </td>

                                            <td className="py-3.5 px-4 align-top text-right">
                                                <div className="inline-flex items-center justify-end gap-1.5">
                                                    {item.can.test && (
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            className="whitespace-nowrap shrink-0"
                                                            isLoading={isTestingThis}
                                                            disabled={testingId !== null || !item.isActive || !item.endpointUrl}
                                                            icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                                                            onClick={() => handleTestConnection(item)}
                                                        >
                                                            Uji Koneksi
                                                        </Button>
                                                    )}
                                                    {item.can.update && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            className="whitespace-nowrap shrink-0"
                                                            aria-label={`Edit integrasi ${item.name}`}
                                                            icon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
                                                            onClick={() => openEdit(item)}
                                                        >
                                                            Edit
                                                        </Button>
                                                    )}
                                                    {item.can.delete && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            className="whitespace-nowrap shrink-0 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/55"
                                                            aria-label={`Hapus integrasi ${item.name}`}
                                                            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                                                            onClick={() => setDeleteTarget(item)}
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
                )}
            </section>

            <IntegrationFormModal
                isOpen={modalOpen}
                onClose={() => setModalOpen(false)}
                mode={modalMode}
                integration={editingIntegration}
                providers={providers}
            />

            <ConfirmDialog
                isOpen={Boolean(deleteTarget)}
                onClose={() => !isDeleting && setDeleteTarget(null)}
                onConfirm={handleDelete}
                title="Hapus Konektor Integrasi"
                description={
                    deleteTarget
                        ? `Integrasi "${deleteTarget.name}" dan seluruh kredensial terenkripsi di dalamnya akan dihapus permanen.`
                        : ''
                }
                confirmLabel="Hapus Integrasi"
                variant="danger"
                isLoading={isDeleting}
                confirmTextToType={deleteTarget?.name}
                confirmTextLabel="Ketik nama konektor untuk menghapus"
            />
        </AppLayout>
    );
}
