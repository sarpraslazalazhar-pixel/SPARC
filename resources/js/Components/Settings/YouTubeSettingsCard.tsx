import React, { useState } from 'react';
import { router, useForm } from '@inertiajs/react';
import {
    AlertCircle,
    Check,
    CheckCircle2,
    ChevronDown,
    Copy,
    RefreshCw,
    Save,
    Sparkles,
    Unlink,
} from 'lucide-react';
import { YoutubeIcon } from '@/Components/Icons';
import { SecretInput } from '@/Components/Integrations/SecretInput';
import { Button } from '@/Components/UI/Button';
import { ConfirmDialog } from '@/Components/UI/ConfirmDialog';
import { Input } from '@/Components/UI/Input';
import { useToast } from '@/Components/UI/Toast';
import { copyToClipboard } from '@/lib/utils';
import type { YouTubeConnectionSettings } from '@/types/sparc';

const DEFAULT_YOUTUBE_SCOPES = [
    'https://www.googleapis.com/auth/youtube.readonly',
    'https://www.googleapis.com/auth/yt-analytics.readonly',
    'https://www.googleapis.com/auth/youtube.upload',
];

const OPTIONAL_YOUTUBE_SCOPES = [
    {
        key: 'https://www.googleapis.com/auth/yt-analytics.readonly',
        label: 'YouTube Analytics API v2 (Views 28h, Watch Time, Demografi & Sumber Trafik)',
    },
    {
        key: 'https://www.googleapis.com/auth/youtube.upload',
        label: 'Direct Upload & Penjadwalan Tayang Video / Shorts langsung dari SPARC',
    },
];

export const YouTubeSettingsCard: React.FC<{ youtube?: YouTubeConnectionSettings }> = ({ youtube }) => {
    const { success: toastSuccess, error: toastError } = useToast();

    const [copiedUri, setCopiedUri] = useState(false);
    const [showEditCreds, setShowEditCreds] = useState(!youtube?.hasClientSecret);
    const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
    const [isTestingYt, setIsTestingYt] = useState(false);
    const [isRefreshingToken, setIsRefreshingToken] = useState(false);
    const [isSyncingProfile, setIsSyncingProfile] = useState(false);
    const [isSyncingDemographics, setIsSyncingDemographics] = useState(false);
    const [disconnectModalOpen, setDisconnectModalOpen] = useState(false);
    const [isDisconnecting, setIsDisconnecting] = useState(false);

    const ytForm = useForm({
        client_id: youtube?.clientId ?? '',
        client_secret: '',
        clear_client_secret: false,
        requested_scopes: youtube?.requestedScopes ?? DEFAULT_YOUTUBE_SCOPES,
    });

    const toggleScope = (scopeKey: string) => {
        const current = ytForm.data.requested_scopes;
        const next = current.includes(scopeKey)
            ? current.filter((s) => s !== scopeKey)
            : [...current, scopeKey];
        ytForm.setData('requested_scopes', next);
    };

    const handleCopyRedirectUri = async () => {
        const uri =
            youtube?.redirectUri ||
            (typeof window !== 'undefined'
                ? `${window.location.origin}/settings/youtube/oauth/callback`
                : '/settings/youtube/oauth/callback');
        const ok = await copyToClipboard(uri);
        if (ok) {
            setCopiedUri(true);
            setTimeout(() => setCopiedUri(false), 2500);
            toastSuccess('Tautan Disalin', 'Authorized Redirect URI YouTube telah disalin ke clipboard.');
        }
    };

    const handleSaveCredentials = (e: React.FormEvent) => {
        e.preventDefault();
        ytForm.patch('/settings/youtube', {
            preserveScroll: true,
            onSuccess: () => {
                ytForm.setData((prev) => ({
                    ...prev,
                    client_secret: '',
                    clear_client_secret: false,
                }));
                setShowEditCreds(false);
            },
            onError: () => {
                toastError('Penyimpanan Gagal', 'Periksa kembali Google Client ID dan Client Secret.');
            },
        });
    };

    const handleGoogleLogin = (e: React.MouseEvent) => {
        e.preventDefault();
        setIsConnectingGoogle(true);

        ytForm.patch('/settings/youtube', {
            preserveScroll: true,
            onSuccess: () => {
                window.location.href = '/settings/youtube/oauth/redirect';
            },
            onError: () => {
                setIsConnectingGoogle(false);
                toastError('Konfigurasi Gagal Disimpan', 'Periksa kembali Google Client ID dan Client Secret Anda.');
            },
        });
    };

    const handleSelectChannel = (channelId: string) => {
        router.post(
            '/settings/youtube/select-channel',
            { channel_id: channelId },
            { preserveScroll: true }
        );
    };

    const handleTestConnection = () => {
        setIsTestingYt(true);
        router.post(
            '/settings/youtube/test',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsTestingYt(false),
            }
        );
    };

    const handleRefreshToken = () => {
        setIsRefreshingToken(true);
        router.post(
            '/settings/youtube/refresh-token',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsRefreshingToken(false),
            }
        );
    };

    const handleSyncProfile = () => {
        setIsSyncingProfile(true);
        router.post(
            '/settings/youtube/sync-profile',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsSyncingProfile(false),
            }
        );
    };

    const handleSyncDemographics = () => {
        setIsSyncingDemographics(true);
        router.post(
            '/settings/youtube/sync-demographics',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsSyncingDemographics(false),
            }
        );
    };

    const handleDisconnect = () => {
        setIsDisconnecting(true);
        router.delete('/settings/youtube/disconnect', {
            preserveScroll: true,
            onSuccess: () => setDisconnectModalOpen(false),
            onFinish: () => setIsDisconnecting(false),
        });
    };

    const redirectUriDisplay =
        youtube?.redirectUri ||
        (typeof window !== 'undefined'
            ? `${window.location.origin}/settings/youtube/oauth/callback`
            : '/settings/youtube/oauth/callback');

    return (
        <>
            <div className="p-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
                {/* Header */}
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] flex items-center justify-center shrink-0">
                            <YoutubeIcon className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                Integrasi YouTube Data &amp; Analytics API
                            </h3>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                Otorisasi Google OAuth 2.0, sinkronisasi video/Shorts &amp; direct upload
                            </p>
                        </div>
                    </div>

                    {youtube?.connected ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] max-w-[180px] truncate">
                                <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{youtube.customUrl || youtube.channelTitle || 'Terhubung'}</span>
                            </span>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/50"
                                isLoading={isDisconnecting}
                                onClick={() => setDisconnectModalOpen(true)}
                                title="Putuskan koneksi YouTube"
                            >
                                <Unlink className="w-3 h-3" aria-hidden="true" /> Putuskan
                            </Button>
                        </div>
                    ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-muted)] shrink-0">
                            Belum Terhubung
                        </span>
                    )}
                </div>

                {/* Connected Channel Metadata */}
                {youtube?.connected && (
                    <div className="space-y-3">
                        <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-secondary-container)]/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2.5 min-w-0">
                                {youtube.thumbnailUrl && (
                                    <img
                                        src={youtube.thumbnailUrl}
                                        alt={youtube.channelTitle || 'YouTube Channel'}
                                        className="w-9 h-9 rounded-full object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0"
                                    />
                                )}
                                <div className="space-y-0.5 min-w-0">
                                    <div className="flex flex-wrap items-center gap-x-2 font-bold text-[var(--md-sys-color-on-secondary-container)]">
                                        <span className="truncate">{youtube.channelTitle || 'Channel YouTube'}</span>
                                        {youtube.customUrl && (
                                            <span className="text-[11px] font-medium opacity-85">{youtube.customUrl}</span>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-2.5 text-[11px] text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                                        {youtube.subscriberCount !== null && youtube.subscriberCount !== undefined && (
                                            <span>{youtube.subscriberCount.toLocaleString('id-ID')} subscriber</span>
                                        )}
                                        {youtube.videoCount !== null && youtube.videoCount !== undefined && (
                                            <span>{youtube.videoCount.toLocaleString('id-ID')} video</span>
                                        )}
                                        {youtube.viewCount !== null && youtube.viewCount !== undefined && (
                                            <span>{youtube.viewCount.toLocaleString('id-ID')} total views</span>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div className="text-right">
                                <span className="sparc-code-id tabular-nums text-[11px] font-semibold text-[var(--md-sys-color-on-secondary-container)] block">
                                    {youtube.hasRefreshToken ? 'OAuth Aktif (Auto-Refresh)' : 'Token Akses Aktif'}
                                </span>
                                {youtube.lastSyncedAt && (
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] tabular-nums block">
                                        Terakhir Sync: {youtube.lastSyncedAt}
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Capabilities & Actions */}
                        <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                    Kapabilitas Google OAuth aktif
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        isLoading={isSyncingProfile}
                                        onClick={handleSyncProfile}
                                    >
                                        Sync Profil &amp; Analytics
                                    </Button>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        isLoading={isSyncingDemographics}
                                        onClick={handleSyncDemographics}
                                    >
                                        Sync Demografi
                                    </Button>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        isLoading={isRefreshingToken}
                                        onClick={handleRefreshToken}
                                    >
                                        Refresh Token
                                    </Button>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        isLoading={isTestingYt}
                                        onClick={handleTestConnection}
                                    >
                                        Uji Koneksi
                                    </Button>
                                </div>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                                {[
                                    { key: 'basic', label: 'Profil & Video', ok: youtube.capabilities?.basic ?? true },
                                    { key: 'analytics', label: 'Analytics 28h', ok: youtube.capabilities?.analytics ?? false },
                                    { key: 'upload', label: 'Direct Upload', ok: youtube.capabilities?.upload ?? false },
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

                            {/* Quota Meter */}
                            {youtube.quotaUsage && (
                                <div className="pt-2.5 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-1.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                        <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                            Estimasi Kuota YouTube Data API ({youtube.quotaUsage.date}):
                                        </span>
                                        <span className="sparc-code-id tabular-nums font-bold text-[var(--md-sys-color-on-surface)]">
                                            {youtube.quotaUsage.used_units.toLocaleString('id-ID')} / {youtube.quotaUsage.daily_limit.toLocaleString('id-ID')} unit ({youtube.quotaUsage.usage_pct}%)
                                        </span>
                                    </div>
                                    <div className="w-full h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden">
                                        <div
                                            className={`h-full rounded-full ${
                                                youtube.quotaUsage.usage_pct >= 80
                                                    ? 'bg-[var(--md-sys-color-tertiary)]'
                                                    : 'bg-[var(--md-sys-color-secondary)]'
                                            }`}
                                            style={{ width: `${Math.min(100, Math.max(3, youtube.quotaUsage.usage_pct))}%` }}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* Multi-Channel Picker */}
                {(youtube?.candidateChannels?.length ?? 0) > 1 && (
                    <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-tertiary-container)]/60 space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[var(--md-sys-color-on-tertiary-container)]">
                                Pilih Channel YouTube Aktif:
                            </span>
                            <span className="text-[11px] font-medium tabular-nums text-[var(--md-sys-color-on-tertiary-container)]">
                                {youtube?.candidateChannels?.length} channel ditemukan
                            </span>
                        </div>
                        <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/60 rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] px-3">
                            {youtube?.candidateChannels?.map((ch) => (
                                <div key={ch.channelId} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                                    <div className="min-w-0">
                                        <span className={`block truncate text-[var(--md-sys-color-on-surface)] ${ch.channelId === youtube?.channelId ? 'font-bold' : 'font-medium'}`}>
                                            {ch.title} {ch.customUrl ? `(${ch.customUrl})` : ''}
                                        </span>
                                        <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                            {(ch.subscriberCount ?? 0).toLocaleString('id-ID')} subscriber • {(ch.videoCount ?? 0).toLocaleString('id-ID')} video
                                        </span>
                                    </div>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant={ch.channelId === youtube?.channelId ? 'primary' : 'outline'}
                                        disabled={ch.channelId === youtube?.channelId}
                                        onClick={() => handleSelectChannel(ch.channelId)}
                                    >
                                        {ch.channelId === youtube?.channelId ? 'Sedang Digunakan' : 'Pilih Channel'}
                                    </Button>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Setup Guide when disconnected */}
                {!youtube?.connected && (
                    <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-primary-container)]/50 text-xs space-y-2">
                        <div className="flex items-center gap-2 font-bold text-[var(--md-sys-color-on-primary-container)]">
                            <Sparkles className="w-4 h-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                            <span>3 Langkah Setup YouTube di Google Cloud Console:</span>
                        </div>
                        <ol className="list-decimal list-inside space-y-1 text-[var(--md-sys-color-on-surface-variant)] text-[11px] leading-relaxed">
                            <li>Aktifkan <strong>YouTube Data API v3</strong> dan <strong>YouTube Analytics API</strong> di Google Cloud Console.</li>
                            <li>Salin <strong>Authorized Redirect URI</strong> di bawah ke OAuth 2.0 Client ID (tipe Web Application).</li>
                            <li>Isi <strong>Client ID</strong> (atau gunakan dari <code>.env</code>) &amp; <strong>Client Secret</strong>, lalu klik Hubungkan.</li>
                        </ol>
                    </div>
                )}

                {/* Redirect URI Box */}
                <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                            Authorized Redirect URI (Google Cloud):
                        </span>
                        <button
                            type="button"
                            onClick={handleCopyRedirectUri}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--md-sys-color-primary)] hover:underline cursor-pointer rounded px-1.5 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                        >
                            {copiedUri ? <Check className="w-3 h-3 text-[var(--md-sys-color-secondary)]" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                            {copiedUri ? 'Disalin!' : 'Salin URI'}
                        </button>
                    </div>
                    <div className="px-2.5 py-2 rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[11px] font-mono break-all text-[var(--md-sys-color-on-surface-variant)] select-all">
                        {redirectUriDisplay}
                    </div>
                    <div className="flex items-start gap-1.5 pt-0.5 text-[11px] text-[var(--md-sys-color-on-surface-muted)] leading-normal">
                        <AlertCircle className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                            Untuk produksi permanen tanpa kedaluwarsa 7 hari, publikasikan OAuth Consent Screen ke status <strong>In Production</strong> (atau Internal Workspace).
                        </span>
                    </div>
                </div>

                {/* Credentials Summary or Edit Form */}
                {youtube?.hasClientSecret && !showEditCreds ? (
                    <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between gap-3 text-xs">
                        <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-1.5 font-bold text-[var(--md-sys-color-on-surface)]">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--md-sys-color-secondary)] shrink-0" aria-hidden="true" />
                                <span>Kredensial Google OAuth Terkonfigurasi</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 text-[11px] text-[var(--md-sys-color-on-surface-variant)] font-mono truncate">
                                <span className="truncate max-w-[260px]">
                                    Client ID ({youtube.clientIdSource === 'env' ? 'dari .env' : 'tersimpan'}): {youtube.clientId}
                                </span>
                                <span>Secret: Terenkripsi</span>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => setShowEditCreds(true)}
                            className="text-[11px] font-bold text-[var(--md-sys-color-primary)] hover:underline cursor-pointer rounded px-1.5 py-1 shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                        >
                            Ubah Kredensial
                        </button>
                    </div>
                ) : (
                    <form onSubmit={handleSaveCredentials} className="space-y-3" noValidate>
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                Kredensial Google OAuth 2.0:
                            </span>
                            {youtube?.hasClientSecret && (
                                <button
                                    type="button"
                                    onClick={() => setShowEditCreds(false)}
                                    className="text-[11px] font-bold text-[var(--md-sys-color-on-surface-muted)] hover:underline cursor-pointer rounded px-1.5 py-0.5"
                                >
                                    Batal Ubah
                                </button>
                            )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <Input
                                label="Google Client ID"
                                placeholder="xxx.apps.googleusercontent.com"
                                helperText={
                                    youtube?.clientIdSource === 'env'
                                        ? 'Terbaca otomatis dari konfigurasi .env (YOUTUBE_CLIENT_ID).'
                                        : undefined
                                }
                                value={ytForm.data.client_id}
                                onChange={(e) => ytForm.setData('client_id', e.target.value)}
                                error={ytForm.errors.client_id}
                            />
                            <SecretInput
                                label="Google Client Secret"
                                value={ytForm.data.client_secret}
                                onChange={(val) => ytForm.setData('client_secret', val)}
                                hasStoredSecret={Boolean(youtube?.hasClientSecret)}
                                clearChecked={ytForm.data.clear_client_secret}
                                onClearChange={(next) => ytForm.setData('clear_client_secret', next)}
                                placeholder="GOCSPX-..."
                                error={ytForm.errors.client_secret}
                            />
                        </div>
                        <div className="flex justify-end">
                            <Button
                                type="submit"
                                variant="outline"
                                size="sm"
                                isLoading={ytForm.processing}
                                icon={<Save className="w-3.5 h-3.5" aria-hidden="true" />}
                            >
                                Simpan Kredensial YouTube
                            </Button>
                        </div>
                    </form>
                )}

                {/* Smart Scopes */}
                <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2">
                    <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] block">
                        Cakupan Izin Google OAuth (Smart Scopes):
                    </span>
                    <div className="space-y-1.5 text-[11px]">
                        {OPTIONAL_YOUTUBE_SCOPES.map((sc) => (
                            <label
                                key={sc.key}
                                className="flex items-start gap-2 cursor-pointer text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                            >
                                <input
                                    type="checkbox"
                                    className="mt-0.5 rounded border-[var(--md-sys-color-outline)] accent-[var(--md-sys-color-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1"
                                    checked={ytForm.data.requested_scopes.includes(sc.key)}
                                    onChange={() => toggleScope(sc.key)}
                                />
                                <span>{sc.label}</span>
                            </label>
                        ))}
                    </div>
                </div>

                {/* Primary Google OAuth Button */}
                <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    className="w-full justify-center"
                    isLoading={isConnectingGoogle}
                    onClick={handleGoogleLogin}
                    icon={<YoutubeIcon className="w-4 h-4 shrink-0" aria-hidden="true" />}
                >
                    {isConnectingGoogle
                        ? 'Menghubungkan ke Google…'
                        : youtube?.connected
                          ? 'Perbarui Otorisasi Google (Ganti Channel)'
                          : 'Hubungkan via Google OAuth'}
                </Button>

                {/* Sync Logs */}
                {(youtube?.syncLogs?.length ?? 0) > 0 && (
                    <details className="group pt-3 border-t border-[var(--md-sys-color-outline-variant)]">
                        <summary className="text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)] cursor-pointer flex items-center justify-between select-none py-1 hover:text-[var(--md-sys-color-on-surface)] rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1">
                            <span className="tabular-nums">Riwayat Log YouTube API ({youtube?.syncLogs?.length})</span>
                            <ChevronDown className="w-3.5 h-3.5 group-open:rotate-180 transition-transform motion-reduce:transition-none" aria-hidden="true" />
                        </summary>
                        <div className="mt-2 rounded-xl bg-[var(--md-sys-color-surface-container-low)] divide-y divide-[var(--md-sys-color-outline-variant)]/60 max-h-[220px] overflow-y-auto px-3">
                            {youtube?.syncLogs?.map((log) => (
                                <div key={log.id} className="py-2.5 text-[11px] space-y-0.5">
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

            <ConfirmDialog
                isOpen={disconnectModalOpen}
                onClose={() => !isDisconnecting && setDisconnectModalOpen(false)}
                onConfirm={handleDisconnect}
                title="Putuskan Koneksi YouTube"
                description={
                    youtube?.channelTitle
                        ? `Integrasi channel "${youtube.channelTitle}" akan diputuskan dari SPARC. Anda dapat menghubungkannya kembali melalui Google OAuth.`
                        : 'Integrasi channel YouTube saat ini akan diputuskan dari SPARC.'
                }
                confirmLabel="Putuskan Channel"
                variant="danger"
                isLoading={isDisconnecting}
            />
        </>
    );
};
