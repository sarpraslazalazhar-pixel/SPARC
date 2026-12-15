import React, { useState } from 'react';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertCircle,
    Check,
    CheckCircle2,
    ChevronDown,
    Clock,
    Copy,
    Layers,
    Plug,
    RefreshCw,
    Save,
    Server,
    Sliders,
    Sparkles,
    Unlink,
    Users,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Button } from '@/Components/UI/Button';
import { ConfirmDialog } from '@/Components/UI/ConfirmDialog';
import { Input } from '@/Components/UI/Input';
import { AiProviderCard } from '@/Components/AiProviderCard';
import { BrandProfileCard } from '@/Components/BrandProfileCard';
import { SecretInput } from '@/Components/Integrations/SecretInput';
import { YouTubeSettingsCard } from '@/Components/Settings/YouTubeSettingsCard';
import { PillarManager } from '@/Components/PillarManager';
import { PlatformChip } from '@/Components/UI/Semantics';
import { useToast } from '@/Components/UI/Toast';
import { copyToClipboard } from '@/lib/utils';
import type { SparcSystemSettings } from '@/types/sparc';

interface SettingsPageProps {
    settings: SparcSystemSettings;
    inactivePillars: Array<{ id: number; key: string; label: string; accent: string }>;
}

export default function SettingsIndex({ settings, inactivePillars }: SettingsPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const canViewIntegrations = Boolean(props.auth?.can?.viewIntegrations || props.auth?.can?.manageIntegrations);
    const { success: toastSuccess, error: toastError } = useToast();
    const [isSyncing, setIsSyncing] = useState(false);
    const [isSyncingAccounts, setIsSyncingAccounts] = useState(false);
    const [isConnectingFb, setIsConnectingFb] = useState(false);
    const [disconnectModalOpen, setDisconnectModalOpen] = useState(false);
    const [isDisconnectingIg, setIsDisconnectingIg] = useState(false);
    const [isTestingIg, setIsTestingIg] = useState(false);
    const [selectedCandidateId, setSelectedCandidateId] = useState(settings.instagram?.accountId ?? '');
    const [copiedUri, setCopiedUri] = useState(false);
    const [showEditCreds, setShowEditCreds] = useState(!settings.instagram?.hasAppSecret);
    const [isRefreshingToken, setIsRefreshingToken] = useState(false);
    const [isSyncingProfile, setIsSyncingProfile] = useState(false);

    const defaultScopes = settings.instagram?.requestedScopes ?? [
        'instagram_basic',
        'pages_show_list',
        'pages_read_engagement',
        'instagram_manage_insights',
        'instagram_content_publish',
        'instagram_manage_comments',
        'ads_read',
    ];

    const form = useForm({
        monthly_content_target: settings.monthlyContentTarget ?? 24,
        working_hours_start: settings.workingHoursStart ?? '08:00',
        working_hours_end: settings.workingHoursEnd ?? '17:00',
        polling_interval_seconds: settings.pollingIntervalSeconds ?? 30,
    });
    const igForm = useForm({
        app_id: settings.instagram?.appId ?? '',
        app_secret: '',
        account_id: settings.instagram?.accountId ?? '',
        access_token: '',
        requested_scopes: defaultScopes,
    });
    const [isTestingHaloApu, setIsTestingHaloApu] = useState(false);
    const haloApuForm = useForm({
        is_enabled: settings.haloApu?.isEnabled ?? false,
        base_url: settings.haloApu?.baseUrl ?? '',
        api_token: '',
        webhook_secret: '',
        clear_api_token: false,
        clear_webhook_secret: false,
        auto_solve_on_publish: settings.haloApu?.autoSolveOnPublish ?? true,
    });

    const handleSaveHaloApu = (e: React.FormEvent) => {
        e.preventDefault();
        haloApuForm.patch('/settings/haloapu', {
            preserveScroll: true,
            onSuccess: () => {
                haloApuForm.setData((prev) => ({
                    ...prev,
                    api_token: '',
                    webhook_secret: '',
                    clear_api_token: false,
                    clear_webhook_secret: false,
                }));
            },
            onError: () => {
                toastError('Penyimpanan Gagal', 'Periksa URL Base atau kredensial HaloAPU.');
            },
        });
    };

    const handleTestHaloApu = () => {
        setIsTestingHaloApu(true);
        router.post(
            '/settings/haloapu/test',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsTestingHaloApu(false),
            }
        );
    };

    const toggleOptionalScope = (scopeKey: string) => {
        const current = igForm.data.requested_scopes;
        const next = current.includes(scopeKey)
            ? current.filter((s) => s !== scopeKey)
            : [...current, scopeKey];
        igForm.setData('requested_scopes', next);
    };

    const handleRefreshIgToken = () => {
        setIsRefreshingToken(true);
        router.post(
            '/settings/instagram/refresh-token',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsRefreshingToken(false),
            }
        );
    };

    const handleSyncIgProfile = () => {
        setIsSyncingProfile(true);
        router.post(
            '/settings/instagram/sync-profile',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsSyncingProfile(false),
            }
        );
    };

    const [isSyncingAds, setIsSyncingAds] = useState(false);
    const handleSyncAds = () => {
        setIsSyncingAds(true);
        router.post(
            '/settings/instagram/sync-ads',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsSyncingAds(false),
            }
        );
    };

    const handleCopyRedirectUri = async () => {
        const uri = settings.instagram?.redirectUri || `${window.location.origin}/settings/instagram/oauth/callback`;
        const ok = await copyToClipboard(uri);
        if (ok) {
            setCopiedUri(true);
            setTimeout(() => setCopiedUri(false), 2500);
            toastSuccess('Tautan Disalin', 'Valid OAuth Redirect URI telah disalin ke clipboard.');
        }
    };

    const handleFacebookLogin = (e: React.MouseEvent) => {
        e.preventDefault();
        setIsConnectingFb(true);

        // Save app_id, app_secret, and selected OAuth scopes before redirecting
        igForm.patch('/settings/instagram', {
            preserveScroll: true,
            onSuccess: () => {
                window.location.href = '/settings/instagram/oauth/redirect';
            },
            onError: () => {
                setIsConnectingFb(false);
                toastError('Konfigurasi Gagal Disimpan', 'Periksa kembali Meta App ID dan App Secret Anda.');
            },
        });
    };

    const handleSaveInstagram = (e: React.FormEvent) => {
        e.preventDefault();
        igForm.patch('/settings/instagram', {
            preserveScroll: true,
            onSuccess: () => {
                igForm.setData((prev) => ({
                    ...prev,
                    app_secret: '',
                    access_token: '',
                }));
            },
            onError: () => {
                toastError('Penyimpanan Gagal', 'Gagal menyimpan kredensial Instagram Graph API.');
            },
        });
    };

    const handleTestInstagram = () => {
        setIsTestingIg(true);
        router.post(
            '/settings/instagram/test',
            {
                account_id: igForm.data.account_id,
                access_token: igForm.data.access_token,
            },
            {
                preserveScroll: true,
                onFinish: () => setIsTestingIg(false),
            }
        );
    };

    const handleDisconnectInstagram = () => {
        setIsDisconnectingIg(true);
        router.delete('/settings/instagram/disconnect', {
            preserveScroll: true,
            onSuccess: () => setDisconnectModalOpen(false),
            onFinish: () => setIsDisconnectingIg(false),
        });
    };

    const handleSelectCandidateAccount = (accId: string) => {
        setSelectedCandidateId(accId);
        router.post(
            '/settings/instagram/select-account',
            { account_id: accId },
            { preserveScroll: true }
        );
    };

    const handleSaveSettings = (e: React.FormEvent) => {
        e.preventDefault();
        form.patch('/settings', {
            preserveScroll: true,
            onError: () => {
                toastError(
                    'Validasi Konfigurasi Gagal',
                    'Periksa rentang target bulanan (1–500) dan interval polling (15–120 detik).'
                );
            },
        });
    };

    const handleSyncHaloApu = () => {
        setIsSyncing(true);
        router.post(
            '/settings/haloapu/sync',
            {},
            {
                preserveScroll: true,
                onError: () => {
                    toastError('Sinkronisasi Gagal', 'Koneksi REST API HALO APU sedang tidak merespons.');
                },
                onFinish: () => setIsSyncing(false),
            }
        );
    };

    const handleSyncHumasAccounts = () => {
        setIsSyncingAccounts(true);
        router.post(
            '/settings/haloapu/sync-accounts',
            {},
            {
                preserveScroll: true,
                onError: () => {
                    toastError('Sinkronisasi Akun Gagal', 'Koneksi REST API HALO APU sedang tidak merespons.');
                },
                onFinish: () => setIsSyncingAccounts(false),
            }
        );
    };

    return (
        <AppLayout title="System Settings">
            <Head title="Settings - SPARC" />

            <PageHeader
                actions={
                    canViewIntegrations ? (
                        <Link
                            href="/integrations"
                            className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-colors focus-visible:transition-none"
                        >
                            <Plug className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Konektor Kustom</span>
                        </Link>
                    ) : undefined
                } />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Column: Operational Parameters & Taxonomy */}
                <div className="lg:col-span-7 space-y-5">
                    <AiProviderCard ai={settings.ai} />

                    <BrandProfileCard accountTheme={settings.accountTheme} />

                    <form
                        onSubmit={handleSaveSettings}
                        className="p-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4"
                        noValidate
                    >
                        <div className="flex items-center gap-2 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
                            <Sliders className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                            <div>
                                <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                    Parameter Operasional Ruang Kerja
                                </h3>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Target dashboard, jam kerja, dan polling notifikasi
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <Input
                                type="number"
                                min={1}
                                max={500}
                                label="Target Publikasi Bulanan (Konten)"
                                required
                                value={form.data.monthly_content_target}
                                onChange={(e) =>
                                    form.setData('monthly_content_target', Number(e.target.value))
                                }
                                error={form.errors.monthly_content_target}
                            />

                            <Input
                                type="number"
                                min={15}
                                max={120}
                                label="Interval Polling Notifikasi (Detik)"
                                required
                                value={form.data.polling_interval_seconds}
                                onChange={(e) =>
                                    form.setData('polling_interval_seconds', Number(e.target.value))
                                }
                                error={form.errors.polling_interval_seconds}
                            />

                            <Input
                                type="time"
                                label="Jam Mulai Kerja"
                                required
                                value={form.data.working_hours_start}
                                onChange={(e) =>
                                    form.setData('working_hours_start', e.target.value)
                                }
                                error={form.errors.working_hours_start}
                            />

                            <Input
                                type="time"
                                label="Jam Selesai Kerja"
                                required
                                value={form.data.working_hours_end}
                                onChange={(e) => form.setData('working_hours_end', e.target.value)}
                                error={form.errors.working_hours_end}
                            />
                        </div>

                        <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex justify-end">
                            <Button
                                type="submit"
                                variant="primary"
                                size="md"
                                isLoading={form.processing}
                                icon={<Save className="w-3.5 h-3.5" aria-hidden="true" />}
                            >
                                Simpan Konfigurasi
                            </Button>
                        </div>
                    </form>

                    {/* Active Taxonomy Reference */}
                    <div className="p-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
                        <div className="flex items-center gap-2 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
                            <Layers className="w-4 h-4 text-[var(--md-sys-color-secondary)]" aria-hidden="true" />
                            <div>
                                <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                    Standar Pilar Komunikasi &amp; Kanal Resmi
                                </h3>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Kelola pilar (taksonomi konten) dan kanal resmi. Pilar yang dinonaktifkan tetap tampil pada konten lama.
                                </p>
                            </div>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)] mb-2">
                                    Pilar komunikasi aktif
                                </h4>
                                <PillarManager inactivePillars={inactivePillars} />
                            </div>

                            <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60">
                                <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)] mb-2">
                                    Kanal distribusi resmi
                                </h4>
                                <div className="flex flex-wrap gap-2">
                                    {(settings.platforms ?? []).map((pl) => (
                                        <PlatformChip key={pl.key} platform={pl.key} />
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right Column: HALO APU & Instagram Integration */}
                <div className="lg:col-span-5 space-y-5">
                    <div className="p-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
                        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
                            <div className="flex items-center gap-2.5">
                                <Server className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" aria-hidden="true" />
                                <div>
                                    <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                        Integrasi REST API HALO APU
                                    </h3>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        Sinkronisasi tiket permohonan publikasi unit kerja Humas
                                    </p>
                                </div>
                            </div>

                            <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                                    settings.haloApu?.isEnabled
                                        ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                                        : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]'
                                }`}
                            >
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                {settings.haloApu?.isEnabled ? 'Terhubung' : 'Belum Aktif'}
                            </span>
                        </div>

                        {/* Configuration Form */}
                        <form onSubmit={handleSaveHaloApu} className="space-y-3.5" noValidate>
                            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)]">
                                <div className="space-y-0.5">
                                    <span className="text-xs font-bold text-[var(--md-sys-color-on-surface)] block">
                                        Aktifkan Integrasi HaloAPU
                                    </span>
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] block">
                                        Sinkronkan permohonan publikasi dan webhook status tiket secara otomatis.
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={haloApuForm.data.is_enabled}
                                    aria-label="Aktifkan integrasi HaloAPU"
                                    onClick={() => haloApuForm.setData('is_enabled', !haloApuForm.data.is_enabled)}
                                    className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 ${
                                        haloApuForm.data.is_enabled
                                            ? 'bg-[var(--md-sys-color-primary-filled)]'
                                            : 'bg-[var(--md-sys-color-outline)]'
                                    }`}
                                >
                                    <span
                                        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-[var(--md-sys-color-on-primary)] shadow transition-transform duration-150 ${
                                            haloApuForm.data.is_enabled ? 'translate-x-5' : 'translate-x-0'
                                        }`}
                                    />
                                </button>
                            </div>

                            <Input
                                label="Base URL HaloAPU"
                                placeholder="https://haloapu.id"
                                value={haloApuForm.data.base_url}
                                onChange={(e) => haloApuForm.setData('base_url', e.target.value)}
                                error={haloApuForm.errors.base_url}
                            />

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <SecretInput
                                    label="API Bearer Token"
                                    value={haloApuForm.data.api_token}
                                    onChange={(val) => haloApuForm.setData('api_token', val)}
                                    hasStoredSecret={Boolean(settings.haloApu?.hasApiToken)}
                                    clearChecked={haloApuForm.data.clear_api_token}
                                    onClearChange={(next) => haloApuForm.setData('clear_api_token', next)}
                                    placeholder="Salin dari HaloAPU"
                                    error={haloApuForm.errors.api_token}
                                />
                                <SecretInput
                                    label="Webhook HMAC Secret"
                                    value={haloApuForm.data.webhook_secret}
                                    onChange={(val) => haloApuForm.setData('webhook_secret', val)}
                                    hasStoredSecret={Boolean(settings.haloApu?.hasWebhookSecret)}
                                    clearChecked={haloApuForm.data.clear_webhook_secret}
                                    onClearChange={(next) => haloApuForm.setData('clear_webhook_secret', next)}
                                    placeholder="Salin dari HaloAPU"
                                    error={haloApuForm.errors.webhook_secret}
                                />
                            </div>

                            <label
                                htmlFor="haloapu-auto-solve"
                                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] cursor-pointer"
                            >
                                <div className="space-y-0.5">
                                    <span className="text-xs font-bold text-[var(--md-sys-color-on-surface)] block">
                                        Auto-Solve Saat Konten Published
                                    </span>
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] block">
                                        Tiket HaloAPU otomatis berstatus Selesai (solve) saat tayang di medsos.
                                    </span>
                                </div>
                                <input
                                    id="haloapu-auto-solve"
                                    type="checkbox"
                                    className="h-4 w-4 rounded accent-[var(--md-sys-color-primary)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed"
                                    checked={haloApuForm.data.auto_solve_on_publish}
                                    onChange={(e) => haloApuForm.setData('auto_solve_on_publish', e.target.checked)}
                                />
                            </label>

                            <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-1.5 text-xs">
                                <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)] block">
                                    Endpoint webhook SPARC (didaftarkan di HaloAPU)
                                </span>
                                <code className="block px-2.5 py-1.5 rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] font-mono text-[11px] text-[var(--md-sys-color-on-surface)] select-all break-all">
                                    {typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/haloapu` : '/api/webhooks/haloapu'}
                                </code>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="md"
                                    isLoading={isTestingHaloApu}
                                    onClick={handleTestHaloApu}
                                >
                                    Tes Koneksi
                                </Button>
                                <Button
                                    type="submit"
                                    variant="primary"
                                    size="md"
                                    isLoading={haloApuForm.processing}
                                >
                                    Simpan Konfigurasi
                                </Button>
                            </div>
                        </form>

                        <div className="pt-3.5 border-t border-[var(--md-sys-color-outline-variant)] space-y-3">
                            <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between gap-2 text-xs">
                                <span className="text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5" aria-hidden="true" /> Sinkronisasi Terakhir:
                                </span>
                                <span className="sparc-code-id tabular-nums font-bold text-[var(--md-sys-color-on-surface)]">
                                    {settings.haloApu?.lastSyncAt || settings.lastSyncAt}
                                </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="md"
                                    className="w-full justify-center"
                                    isLoading={isSyncing}
                                    icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                                    onClick={handleSyncHaloApu}
                                >
                                    Sinkronisasi Tiket HALO APU
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="md"
                                    className="w-full justify-center"
                                    isLoading={isSyncingAccounts}
                                    icon={<Users className="w-3.5 h-3.5" aria-hidden="true" />}
                                    onClick={handleSyncHumasAccounts}
                                >
                                    Sinkronkan Akun HUMAS
                                </Button>
                            </div>

                            <div className="space-y-2 pt-2">
                                <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                    Riwayat log sinkronisasi
                                </h4>
                                <div className="rounded-xl bg-[var(--md-sys-color-surface-container-low)] divide-y divide-[var(--md-sys-color-outline-variant)]/60 max-h-[240px] overflow-y-auto px-3">
                                    {(settings.haloApuLogs ?? []).map((log) => (
                                        <div
                                            key={log.id}
                                            className="py-2.5 space-y-1 text-xs"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                                    {log.timestamp}
                                                </span>
                                                <span className="sparc-code-id tabular-nums text-[11px] font-bold text-[var(--md-sys-color-secondary)]">
                                                    {log.latencyMs} ms (+{log.fetched} tiket)
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                {log.note}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Instagram Graph API Integration Card */}
                    <div className="p-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
                        {/* Header Status */}
                        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
                                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                        Integrasi Instagram Graph API
                                    </h3>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        Otorisasi resmi Meta &amp; sinkronisasi metrik performa postingan
                                    </p>
                                </div>
                            </div>

                            {settings.instagram?.connected ? (
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> @{settings.instagram.username}
                                    </span>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/50"
                                        isLoading={isDisconnectingIg}
                                        onClick={() => setDisconnectModalOpen(true)}
                                        title="Putuskan akun Instagram"
                                    >
                                        <Unlink className="w-3 h-3" aria-hidden="true" /> Putuskan
                                    </Button>
                                </div>
                            ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-muted)]">
                                    Belum Terhubung
                                </span>
                            )}
                        </div>

                        {/* Connection Metadata Tonal Block */}
                        {settings.instagram?.connected && (
                            <div className="space-y-3">
                                <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-secondary-container)]/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex items-center gap-2.5">
                                        {settings.instagram.profilePictureUrl && (
                                            <img
                                                src={settings.instagram.profilePictureUrl}
                                                alt={settings.instagram.username}
                                                className="w-9 h-9 rounded-full object-cover border border-[var(--md-sys-color-outline-variant)]"
                                            />
                                        )}
                                        <div className="space-y-0.5">
                                            <div className="flex flex-wrap items-center gap-x-2.5 font-bold text-[var(--md-sys-color-on-secondary-container)]">
                                                <span>@{settings.instagram.username}</span>
                                                {settings.instagram.followersCount !== null && settings.instagram.followersCount !== undefined && (
                                                    <span className="tabular-nums font-semibold">
                                                        {settings.instagram.followersCount.toLocaleString('id-ID')} pengikut
                                                    </span>
                                                )}
                                            </div>
                                            {settings.instagram.pageName && (
                                                <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] block">
                                                    Page: {settings.instagram.pageName}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        {settings.instagram.tokenDaysRemaining !== null && settings.instagram.tokenDaysRemaining !== undefined ? (
                                            <span className="sparc-code-id tabular-nums text-[11px] font-semibold text-[var(--md-sys-color-on-secondary-container)] block">
                                                Token Aktif ({settings.instagram.tokenDaysRemaining} hari tersisa)
                                            </span>
                                        ) : (
                                            <span className="sparc-code-id tabular-nums text-[11px] font-semibold text-[var(--md-sys-color-on-secondary-container)] block">
                                                Token Aktif (60 Hari)
                                            </span>
                                        )}
                                        {settings.instagram.lastSyncedAt && (
                                            <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] tabular-nums block">
                                                Terakhir Sync: {settings.instagram.lastSyncedAt}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Capability Inspector Section */}
                                <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                            Kapabilitas token aktif (/me/permissions)
                                        </span>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                isLoading={isSyncingProfile}
                                                onClick={handleSyncIgProfile}
                                            >
                                                Sync Profil &amp; Insights
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                isLoading={isSyncingAds}
                                                onClick={handleSyncAds}
                                            >
                                                Sync Ads API
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                isLoading={isRefreshingToken}
                                                onClick={handleRefreshIgToken}
                                            >
                                                Perpanjang Token
                                            </Button>
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[11px]">
                                        {[
                                            { key: 'basic', label: 'Profil & Media', ok: settings.instagram.capabilities?.basic ?? true },
                                            { key: 'insights', label: 'Insights 28h', ok: settings.instagram.capabilities?.insights ?? false },
                                            { key: 'publish', label: 'Direct Publish', ok: settings.instagram.capabilities?.publish ?? false },
                                            { key: 'comments', label: 'Moderasi Komentar', ok: settings.instagram.capabilities?.comments ?? false },
                                            { key: 'ads', label: 'Meta Ads', ok: settings.instagram.capabilities?.ads ?? false },
                                        ].map((cap) => (
                                            <div
                                                key={cap.key}
                                                className={`px-2 py-1.5 rounded-lg flex items-center gap-1.5 font-semibold ${
                                                    cap.ok
                                                        ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                                                        : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-muted)]'
                                                }`}
                                            >
                                                <CheckCircle2 className={`w-3 h-3 shrink-0 ${cap.ok ? 'text-[var(--md-sys-color-secondary)]' : 'opacity-40'}`} aria-hidden="true" />
                                                <span className="truncate">{cap.label}</span>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Rate-Limit Quota Meter */}
                                    {settings.instagram.rateLimitUsage && (
                                        <div className="pt-2.5 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-1.5">
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                                <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                                    Kuota Meta Graph API ({settings.instagram.rateLimitUsage.source || 'x-app-usage'}):
                                                </span>
                                                <div className="flex flex-wrap items-center gap-x-3 sparc-code-id tabular-nums font-bold text-[var(--md-sys-color-on-surface)]">
                                                    <span>Call {settings.instagram.rateLimitUsage.call_pct}%</span>
                                                    <span>CPU {settings.instagram.rateLimitUsage.cpu_pct}%</span>
                                                    <span>Time {settings.instagram.rateLimitUsage.time_pct}%</span>
                                                </div>
                                            </div>
                                            <div className="w-full h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden">
                                                <div
                                                    className={`h-full rounded-full ${
                                                        Math.max(
                                                            settings.instagram.rateLimitUsage.call_pct,
                                                            settings.instagram.rateLimitUsage.cpu_pct,
                                                            settings.instagram.rateLimitUsage.time_pct
                                                        ) >= 80
                                                            ? 'bg-[var(--md-sys-color-tertiary)]'
                                                            : 'bg-[var(--md-sys-color-secondary)]'
                                                    }`}
                                                    style={{
                                                        width: `${Math.min(
                                                            100,
                                                            Math.max(
                                                                4,
                                                                settings.instagram.rateLimitUsage.call_pct,
                                                                settings.instagram.rateLimitUsage.cpu_pct,
                                                                settings.instagram.rateLimitUsage.time_pct
                                                            )
                                                        )}%`,
                                                    }}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Multi-Account Candidate Selection (if > 1 accounts found on Facebook Page) */}
                        {(settings.instagram?.candidateAccounts?.length ?? 0) > 1 && (
                            <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-tertiary-container)]/60 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-[var(--md-sys-color-on-tertiary-container)]">
                                        Pilih Akun Instagram yang Digunakan:
                                    </span>
                                    <span className="text-[11px] font-medium tabular-nums text-[var(--md-sys-color-on-tertiary-container)]">
                                        {settings.instagram?.candidateAccounts?.length} akun ditemukan
                                    </span>
                                </div>
                                <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/60 rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] px-3">
                                    {settings.instagram?.candidateAccounts?.map((acc) => (
                                        <div
                                            key={acc.accountId}
                                            className="py-2.5 flex items-center justify-between gap-2 text-xs"
                                        >
                                            <div>
                                                <span className={`text-[var(--md-sys-color-on-surface)] ${acc.accountId === settings.instagram?.accountId ? 'font-bold' : 'font-medium'}`}>
                                                    @{acc.username}
                                                </span>
                                                {acc.pageName && (
                                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] block">
                                                        Page: {acc.pageName}
                                                    </span>
                                                )}
                                            </div>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={acc.accountId === settings.instagram?.accountId ? 'primary' : 'outline'}
                                                disabled={acc.accountId === settings.instagram?.accountId}
                                                onClick={() => handleSelectCandidateAccount(acc.accountId)}
                                            >
                                                {acc.accountId === settings.instagram?.accountId ? 'Sedang Digunakan' : 'Gunakan Akun Ini'}
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Main OAuth Section: Facebook Login */}
                        <div className="space-y-3.5">
                            {/* Pre-requisite Guide if not connected */}
                            {!settings.instagram?.connected && (
                                <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-primary-container)]/50 text-xs space-y-2">
                                    <div className="flex items-center gap-2 font-bold text-[var(--md-sys-color-on-primary-container)]">
                                        <Sparkles className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                        <span>3 Syarat Menghubungkan Instagram:</span>
                                    </div>
                                    <ol className="list-decimal list-inside space-y-1 text-[var(--md-sys-color-on-surface-variant)] text-[11px] leading-relaxed">
                                        <li>Akun Instagram wajib bertipe <strong>Profesional / Bisnis</strong> (Gratis via HP).</li>
                                        <li>Instagram ditautkan ke <strong>Halaman Facebook (Page)</strong> via <em>Edit Profil ke Halaman</em>.</li>
                                        <li>Login menggunakan akun Facebook yang menjadi <strong>Admin</strong> Halaman tersebut.</li>
                                    </ol>
                                </div>
                            )}

                            {/* Meta Developer Setup Helper Box */}
                            <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Valid OAuth Redirect URI:
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleCopyRedirectUri}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--md-sys-color-primary)] hover:underline cursor-pointer rounded px-1.5 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none active:opacity-80"
                                    >
                                        {copiedUri ? <Check className="w-3 h-3 text-[var(--md-sys-color-secondary)]" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                                        {copiedUri ? 'Disalin!' : 'Salin URI'}
                                    </button>
                                </div>
                                <div className="px-2.5 py-2 rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[11px] font-mono break-all text-[var(--md-sys-color-on-surface-variant)] select-all">
                                    {settings.instagram?.redirectUri || (typeof window !== 'undefined' ? `${window.location.origin}/settings/instagram/oauth/callback` : '/settings/instagram/oauth/callback')}
                                </div>
                                <div className="flex items-start gap-1.5 pt-0.5 text-[11px] text-[var(--md-sys-color-on-surface-muted)] leading-normal">
                                    <AlertCircle className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0 mt-0.5" aria-hidden="true" />
                                    <span>
                                        Pastikan di Meta Developers (<em>Pengaturan Dasar</em>) terisi <strong>Domain:</strong>{' '}
                                        <code>{typeof window !== 'undefined' ? window.location.hostname : 'domain-sparc'}</code> dan platform{' '}
                                        <strong>Situs Web:</strong>{' '}
                                        <code>{typeof window !== 'undefined' ? `${window.location.origin}/` : '/'}</code>.
                                    </span>
                                </div>
                            </div>

                            {/* Credentials summary or edit form */}
                            {settings.instagram?.hasAppSecret && !showEditCreds ? (
                                <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between gap-3 text-xs">
                                    <div className="space-y-0.5">
                                        <div className="flex items-center gap-1.5 font-bold text-[var(--md-sys-color-on-surface)]">
                                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--md-sys-color-secondary)]" aria-hidden="true" />
                                            <span>Kredensial Meta App Terkonfigurasi</span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-x-3 text-[11px] text-[var(--md-sys-color-on-surface-variant)] font-mono tabular-nums">
                                            <span>App ID: {settings.instagram.appId}</span>
                                            <span>Secret: Tersimpan (Terenkripsi)</span>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setShowEditCreds(true)}
                                        className="text-[11px] font-bold text-[var(--md-sys-color-primary)] hover:underline cursor-pointer rounded px-1.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none active:opacity-80"
                                    >
                                        Ubah Kredensial
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                            Kredensial Meta App:
                                        </span>
                                        {settings.instagram?.hasAppSecret && (
                                            <button
                                                type="button"
                                                onClick={() => setShowEditCreds(false)}
                                                className="text-[11px] font-bold text-[var(--md-sys-color-on-surface-muted)] hover:underline cursor-pointer rounded px-1.5 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none active:opacity-80"
                                            >
                                                Batal Ubah
                                            </button>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                        <Input
                                            label="Meta App ID"
                                            placeholder="Contoh: 123456789012345"
                                            value={igForm.data.app_id}
                                            onChange={(e) => igForm.setData('app_id', e.target.value)}
                                            error={igForm.errors.app_id}
                                        />
                                        <SecretInput
                                            label="Meta App Secret"
                                            value={igForm.data.app_secret}
                                            onChange={(val) => igForm.setData('app_secret', val)}
                                            hasStoredSecret={Boolean(settings.instagram?.hasAppSecret)}
                                            placeholder="Contoh: a1b2c3d4e5f6…"
                                            error={igForm.errors.app_secret}
                                        />
                                    </div>
                                </div>
                            )}

                            {/* Smart OAuth Scope Selection */}
                            <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2">
                                <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] block">
                                    Cakupan Izin OAuth Meta (Smart Scopes):
                                </span>
                                <div className="space-y-1.5 text-[11px]">
                                    {[
                                        {
                                            key: 'instagram_manage_insights',
                                            label: 'Analitik Mendalam (Reach, Views, Saves, Shares & Jam Aktif Audiens)',
                                        },
                                        {
                                            key: 'instagram_content_publish',
                                            label: 'Direct Publishing & Penjadwalan Otomatis (Feed, Carousel, Reels)',
                                        },
                                        {
                                            key: 'instagram_manage_comments',
                                            label: 'Kotak Masuk & Moderasi Komentar Publik (Balas, Sembunyikan, Hapus)',
                                        },
                                        {
                                            key: 'business_management',
                                            label: 'Akses Business Portfolio / Business Manager (Aktifkan jika Halaman ada di Meta Business Suite)',
                                        },
                                        {
                                            key: 'ads_read',
                                            label: 'Meta Marketing API (Monitoring Iklan, Kampanye, Spend & Clicks)',
                                        },
                                    ].map((sc) => (
                                        <label
                                            key={sc.key}
                                            className="flex items-start gap-2 cursor-pointer text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                                        >
                                            <input
                                                type="checkbox"
                                                className="mt-0.5 rounded border-[var(--md-sys-color-outline)] accent-[var(--md-sys-color-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1"
                                                checked={igForm.data.requested_scopes.includes(sc.key)}
                                                onChange={() => toggleOptionalScope(sc.key)}
                                            />
                                            <span>{sc.label}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* Prominent Action Button */}
                            <Button
                                type="button"
                                variant="primary"
                                size="lg"
                                className="w-full justify-center"
                                isLoading={isConnectingFb}
                                onClick={handleFacebookLogin}
                                icon={
                                    <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                                    </svg>
                                }
                            >
                                {isConnectingFb
                                    ? 'Menghubungkan ke Meta…'
                                    : settings.instagram?.connected
                                      ? 'Perbarui Otorisasi Meta (Ganti Akun)'
                                      : 'Hubungkan via Facebook Login'}
                            </Button>
                        </div>

                        {/* Collapsible Advanced: Manual Token Fallback */}
                        <details className="group pt-3 border-t border-[var(--md-sys-color-outline-variant)]">
                            <summary className="text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)] cursor-pointer flex items-center justify-between select-none py-1 hover:text-[var(--md-sys-color-on-surface)] rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1">
                                <span>Mode Lanjutan: Input Token Manual (Cadangan)</span>
                                <ChevronDown className="w-3.5 h-3.5 group-open:rotate-180 transition-transform motion-reduce:transition-none" aria-hidden="true" />
                            </summary>
                            <form onSubmit={handleSaveInstagram} className="space-y-3 pt-3" noValidate>
                                <Input
                                    label="Instagram Business Account ID / Page ID"
                                    placeholder="Contoh: 17841400000000000"
                                    value={igForm.data.account_id}
                                    onChange={(e) => igForm.setData('account_id', e.target.value)}
                                    error={igForm.errors.account_id}
                                />

                                <SecretInput
                                    label="Meta User / Page Access Token"
                                    value={igForm.data.access_token}
                                    onChange={(val) => igForm.setData('access_token', val)}
                                    hasStoredSecret={Boolean(settings.instagram?.hasAccessToken)}
                                    placeholder="EAA…"
                                    error={igForm.errors.access_token}
                                />

                                <div className="pt-2 flex items-center gap-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="md"
                                        className="flex-1 justify-center"
                                        disabled={(!igForm.data.account_id && !settings.instagram?.accountId) || isTestingIg}
                                        isLoading={isTestingIg}
                                        icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                                        onClick={handleTestInstagram}
                                    >
                                        Uji Koneksi Meta
                                    </Button>
                                    <Button
                                        type="submit"
                                        variant="primary"
                                        size="md"
                                        className="flex-1 justify-center"
                                        disabled={igForm.processing}
                                        isLoading={igForm.processing}
                                        icon={<Save className="w-3.5 h-3.5" aria-hidden="true" />}
                                    >
                                        Simpan Manual
                                    </Button>
                                </div>
                            </form>
                        </details>

                        {/* Graph API Sync Telemetry Logs */}
                        {(settings.instagram?.syncLogs?.length ?? 0) > 0 && (
                            <details className="group pt-3 border-t border-[var(--md-sys-color-outline-variant)]">
                                <summary className="text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)] cursor-pointer flex items-center justify-between select-none py-1 hover:text-[var(--md-sys-color-on-surface)] rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1">
                                    <span className="tabular-nums">Riwayat Log Meta Graph API ({settings.instagram?.syncLogs?.length})</span>
                                    <ChevronDown className="w-3.5 h-3.5 group-open:rotate-180 transition-transform motion-reduce:transition-none" aria-hidden="true" />
                                </summary>
                                <div className="mt-2 rounded-xl bg-[var(--md-sys-color-surface-container-low)] divide-y divide-[var(--md-sys-color-outline-variant)]/60 max-h-[220px] overflow-y-auto px-3">
                                    {settings.instagram?.syncLogs?.map((log) => (
                                        <div
                                            key={log.id}
                                            className="py-2.5 text-[11px] space-y-0.5"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="sparc-code-id font-bold text-[var(--md-sys-color-on-surface)]">
                                                    {log.operation}
                                                </span>
                                                <div className="flex items-center gap-2 sparc-code-id tabular-nums text-[11px] font-semibold">
                                                    <span className={log.status === 'success' ? 'text-[var(--md-sys-color-secondary)]' : 'text-[var(--md-sys-color-error)]'}>
                                                        {log.latencyMs} ms
                                                    </span>
                                                    <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                                        {log.timestamp}
                                                    </span>
                                                </div>
                                            </div>
                                            <p className="text-[var(--md-sys-color-on-surface-muted)]">{log.note}</p>
                                        </div>
                                    ))}
                                </div>
                            </details>
                        )}
                    </div>

                    <YouTubeSettingsCard youtube={settings.youtube} />
                </div>
            </div>

            <ConfirmDialog
                isOpen={disconnectModalOpen}
                onClose={() => !isDisconnectingIg && setDisconnectModalOpen(false)}
                onConfirm={handleDisconnectInstagram}
                title="Putuskan Koneksi Instagram"
                description={
                    settings.instagram?.username
                        ? `Integrasi akun @${settings.instagram.username} akan diputuskan dari SPARC. Anda dapat menghubungkannya kembali melalui otorisasi Meta.`
                        : 'Integrasi akun Instagram saat ini akan diputuskan dari SPARC.'
                }
                confirmLabel="Putuskan Akun"
                variant="danger"
                isLoading={isDisconnectingIg}
            />
        </AppLayout>
    );
}
