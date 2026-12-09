import React, { useEffect, useState } from 'react';
import { useForm } from '@inertiajs/react';
import { KeyRound, Plug, Plus, Save, Trash2 } from 'lucide-react';
import { SecretInput } from '@/Components/Integrations/SecretInput';
import { Badge } from '@/Components/UI/Badge';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { Select } from '@/Components/UI/Select';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import { cn } from '@/lib/utils';
import type { IntegrationProviderOption, IntegrationSafePayload } from '@/types/sparc';

export interface IntegrationFormModalProps {
    isOpen: boolean;
    onClose: () => void;
    mode: 'create' | 'edit';
    integration?: IntegrationSafePayload | null;
    providers: IntegrationProviderOption[];
}

interface HeaderDraftRow {
    key: string;
    value: string;
}

const AUTH_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
    { value: 'none', label: 'Tanpa Autentikasi' },
    { value: 'bearer', label: 'Bearer Token (Authorization)' },
    { value: 'api_key', label: 'API Key Header Kustom' },
    { value: 'hmac', label: 'Webhook HMAC-SHA256 Secret' },
    { value: 'basic', label: 'HTTP Basic Credential' },
];

export const IntegrationFormModal: React.FC<IntegrationFormModalProps> = ({
    isOpen,
    onClose,
    mode,
    integration,
    providers = [],
}) => {
    const { error: toastError } = useToast();
    const [headerRows, setHeaderRows] = useState<HeaderDraftRow[]>([]);
    const [authTouched, setAuthTouched] = useState(false);

    const defaultProvider = providers[0]?.value ?? 'webhook';
    const defaultAuth = providers[0]?.defaultAuthType ?? 'hmac';

    const form = useForm({
        name: '',
        provider: defaultProvider,
        description: '',
        endpoint_url: '',
        auth_type: defaultAuth,
        api_key: '',
        webhook_secret: '',
        clear_api_key: false,
        clear_webhook_secret: false,
        clear_headers: false,
        api_key_header: 'X-API-Key',
        timeout_seconds: 10,
        is_active: true,
    });

    useEffect(() => {
        if (!isOpen) {
            return;
        }
        form.clearErrors();
        setAuthTouched(mode === 'edit');
        setHeaderRows([]);

        if (mode === 'edit' && integration) {
            const cfg = integration.config ?? {};
            const headerName =
                typeof cfg.api_key_header === 'string' && cfg.api_key_header.trim() !== ''
                    ? cfg.api_key_header
                    : 'X-API-Key';
            const timeoutVal =
                typeof cfg.timeout_seconds === 'number' && cfg.timeout_seconds > 0
                    ? cfg.timeout_seconds
                    : 10;

            form.setData({
                name: integration.name ?? '',
                provider: integration.provider ?? defaultProvider,
                description: integration.description ?? '',
                endpoint_url: integration.endpointUrl ?? '',
                auth_type: integration.authType ?? defaultAuth,
                api_key: '',
                webhook_secret: '',
                clear_api_key: false,
                clear_webhook_secret: false,
                clear_headers: false,
                api_key_header: headerName,
                timeout_seconds: timeoutVal,
                is_active: integration.isActive ?? true,
            });
        } else {
            form.setData({
                name: '',
                provider: defaultProvider,
                description: '',
                endpoint_url: '',
                auth_type: defaultAuth,
                api_key: '',
                webhook_secret: '',
                clear_api_key: false,
                clear_webhook_secret: false,
                clear_headers: false,
                api_key_header: 'X-API-Key',
                timeout_seconds: 10,
                is_active: true,
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, mode, integration?.id]);

    const handleProviderChange = (nextProvider: string) => {
        const providerMeta = providers.find((p) => p.value === nextProvider);
        form.setData((prev) => ({
            ...prev,
            provider: nextProvider,
            auth_type: !authTouched && providerMeta ? providerMeta.defaultAuthType : prev.auth_type,
        }));
    };

    const handleAddHeaderRow = () => {
        setHeaderRows((prev) => [...prev, { key: '', value: '' }]);
    };

    const handleUpdateHeaderRow = (index: number, field: 'key' | 'value', val: string) => {
        setHeaderRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: val } : row)));
    };

    const handleRemoveHeaderRow = (index: number) => {
        setHeaderRows((prev) => prev.filter((_, i) => i !== index));
    };

    const showApiKeyField =
        form.data.auth_type === 'bearer' ||
        form.data.auth_type === 'api_key' ||
        form.data.auth_type === 'basic' ||
        (mode === 'edit' && Boolean(integration?.hasApiKey));

    const showWebhookSecretField =
        form.data.auth_type === 'hmac' ||
        form.data.provider === 'webhook' ||
        (mode === 'edit' && Boolean(integration?.hasWebhookSecret));

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();

        const headersPayload: Record<string, string> = {};
        for (const row of headerRows) {
            const cleanKey = row.key.trim();
            if (cleanKey !== '' && row.value !== '') {
                headersPayload[cleanKey] = row.value;
            }
        }
        const hasNewHeaders = Object.keys(headersPayload).length > 0;

        form.transform((data) => {
            const configPayload: Record<string, unknown> = {
                timeout_seconds: Math.max(1, Math.min(60, Number(data.timeout_seconds) || 10)),
            };
            if (data.auth_type === 'api_key') {
                configPayload.api_key_header = data.api_key_header.trim() || 'X-API-Key';
            }

            return {
                name: data.name.trim(),
                provider: data.provider,
                description: data.description.trim() || null,
                endpoint_url: data.endpoint_url.trim() || null,
                auth_type: data.auth_type,
                ...(data.api_key !== '' ? { api_key: data.api_key } : {}),
                ...(data.webhook_secret !== '' ? { webhook_secret: data.webhook_secret } : {}),
                ...(hasNewHeaders ? { headers: headersPayload } : {}),
                ...(mode === 'edit'
                    ? {
                          clear_api_key: Boolean(data.clear_api_key),
                          clear_webhook_secret: Boolean(data.clear_webhook_secret),
                          clear_headers: Boolean(data.clear_headers),
                      }
                    : {}),
                config: configPayload,
                is_active: Boolean(data.is_active),
            };
        });

        if (mode === 'edit' && integration) {
            form.patch(`/integrations/${integration.id}`, {
                preserveScroll: true,
                onSuccess: () => onClose(),
                onError: () => {
                    toastError('Gagal Memperbarui Integrasi', 'Periksa nama konektor, URL endpoint, atau format kredensial.');
                },
            });
            return;
        }

        form.post('/integrations', {
            preserveScroll: true,
            onSuccess: () => {
                form.reset();
                setHeaderRows([]);
                onClose();
            },
            onError: () => {
                toastError('Gagal Membuat Integrasi', 'Periksa nama integrasi, tipe provider, dan URL endpoint.');
            },
        });
    };

    const selectedProviderMeta = providers.find((p) => p.value === form.data.provider);

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => !form.processing && onClose()}
            maxWidth="xl"
            title={mode === 'edit' ? `Edit Integrasi: ${integration?.name ?? ''}` : 'Tambah Integrasi Eksternal'}
            description={
                mode === 'edit'
                    ? 'Perbarui konfigurasi endpoint dan rotasi kredensial terenkripsi.'
                    : 'Daftarkan webhook, notifikasi Slack/Discord, atau konektor REST API eksternal.'
            }
        >
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <Input
                        label="Nama Konektor"
                        required
                        placeholder="Contoh: Webhook Notifikasi HUMAS"
                        value={form.data.name}
                        onChange={(e) => form.setData('name', e.target.value)}
                        error={form.errors.name}
                    />

                    <Select
                        label="Provider / Tipe"
                        required
                        value={form.data.provider}
                        onChange={(e) => handleProviderChange(e.target.value)}
                        error={form.errors.provider}
                        helperText={selectedProviderMeta?.description}
                    >
                        {providers.map((p) => (
                            <option key={p.value} value={p.value}>
                                {p.label}
                            </option>
                        ))}
                    </Select>
                </div>

                <Input
                    label="Endpoint URL"
                    type="url"
                    placeholder="https://api.instansi.go.id/webhooks/sparc"
                    value={form.data.endpoint_url}
                    onChange={(e) => form.setData('endpoint_url', e.target.value)}
                    error={form.errors.endpoint_url}
                    helperText="Gunakan URL HTTPS publik yang dapat diakses server; host lokal atau privat diblokir saat uji koneksi."
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div className={form.data.auth_type === 'api_key' ? 'sm:col-span-1' : 'sm:col-span-2'}>
                        <Select
                            label="Metode Autentikasi"
                            required
                            value={form.data.auth_type}
                            onChange={(e) => {
                                setAuthTouched(true);
                                form.setData('auth_type', e.target.value);
                            }}
                            error={form.errors.auth_type}
                        >
                            {AUTH_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </Select>
                    </div>

                    {form.data.auth_type === 'api_key' && (
                        <Input
                            label="Nama Header API Key"
                            placeholder="X-API-Key"
                            value={form.data.api_key_header}
                            onChange={(e) => form.setData('api_key_header', e.target.value)}
                            helperText="Header HTTP pengiriman key."
                        />
                    )}

                    <Input
                        label="Timeout (Detik)"
                        type="number"
                        min={1}
                        max={60}
                        value={form.data.timeout_seconds}
                        onChange={(e) => form.setData('timeout_seconds', Number(e.target.value) || 10)}
                        helperText="Rentang 1–60 detik."
                    />
                </div>

                {(showApiKeyField || showWebhookSecretField) && (
                    <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-3.5">
                        <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                            <span>Kredensial Terenkripsi</span>
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            {showApiKeyField && (
                                <SecretInput
                                    label={
                                        form.data.auth_type === 'basic'
                                            ? 'Basic Auth Credential (user:pass)'
                                            : form.data.auth_type === 'api_key'
                                              ? 'Nilai API Key'
                                              : 'Bearer Token / API Key'
                                    }
                                    value={form.data.api_key}
                                    onChange={(val) => form.setData('api_key', val)}
                                    hasStoredSecret={mode === 'edit' && Boolean(integration?.hasApiKey)}
                                    clearChecked={form.data.clear_api_key}
                                    onClearChange={(next) => form.setData('clear_api_key', next)}
                                    placeholder="Masukkan token atau kunci baru"
                                    error={form.errors.api_key}
                                />
                            )}

                            {showWebhookSecretField && (
                                <SecretInput
                                    label="Webhook HMAC Secret"
                                    value={form.data.webhook_secret}
                                    onChange={(val) => form.setData('webhook_secret', val)}
                                    hasStoredSecret={mode === 'edit' && Boolean(integration?.hasWebhookSecret)}
                                    clearChecked={form.data.clear_webhook_secret}
                                    onClearChange={(next) => form.setData('clear_webhook_secret', next)}
                                    placeholder="Masukkan secret penandatanganan HMAC"
                                    error={form.errors.webhook_secret}
                                />
                            )}
                        </div>
                    </div>
                )}

                {/* Custom HTTP Headers (hanya nama kunci ditampilkan untuk header tersimpan) */}
                <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                Header HTTP Kustom (Opsional)
                            </p>
                            <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                Nilai header tersimpan terenkripsi dan tidak pernah dikirim ulang ke browser.
                            </p>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
                            onClick={handleAddHeaderRow}
                        >
                            Tambah Header
                        </Button>
                    </div>

                    {mode === 'edit' && integration?.hasHeaders && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                    Header tersimpan:
                                </span>
                                {integration.headerKeys.map((hk) => (
                                    <Badge key={hk} variant="neutral">
                                        {hk}
                                    </Badge>
                                ))}
                            </div>
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--md-sys-color-error)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={form.data.clear_headers}
                                    onChange={(e) => form.setData('clear_headers', e.target.checked)}
                                    className="w-3.5 h-3.5 rounded accent-[var(--md-sys-color-error)]"
                                />
                                Hapus header tersimpan
                            </label>
                        </div>
                    )}

                    {headerRows.length > 0 && (
                        <div className="space-y-2">
                            {headerRows.map((row, index) => (
                                <div key={index} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-center">
                                    <Input
                                        aria-label={`Nama header ${index + 1}`}
                                        reserveHelperSpace={false}
                                        placeholder="Nama Header (mis. X-Tenant)"
                                        value={row.key}
                                        onChange={(e) => handleUpdateHeaderRow(index, 'key', e.target.value)}
                                    />
                                    <Input
                                        aria-label={`Nilai header ${index + 1}`}
                                        type="password"
                                        reserveHelperSpace={false}
                                        autoComplete="new-password"
                                        placeholder="Nilai Header"
                                        value={row.value}
                                        onChange={(e) => handleUpdateHeaderRow(index, 'value', e.target.value)}
                                    />
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label={`Hapus baris header ${index + 1}`}
                                        className="text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/50"
                                        onClick={() => handleRemoveHeaderRow(index)}
                                    >
                                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <Textarea
                    label="Catatan Integrasi (Opsional)"
                    rows={2}
                    placeholder="Kapan endpoint ini dipanggil atau siapa penanggung jawab penerima..."
                    value={form.data.description}
                    onChange={(e) => form.setData('description', e.target.value)}
                    error={form.errors.description}
                />

                <div className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)]">
                    <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                            Aktifkan Konektor
                        </p>
                        <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                            Integrasi nonaktif tidak akan menerima pengiriman event atau uji koneksi terjadwal.
                        </p>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={form.data.is_active}
                        aria-label="Aktifkan integrasi"
                        onClick={() => form.setData('is_active', !form.data.is_active)}
                        className={cn(
                            'relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2',
                            form.data.is_active
                                ? 'bg-[var(--md-sys-color-primary-filled)]'
                                : 'bg-[var(--md-sys-color-outline)]'
                        )}
                    >
                        <span
                            className={cn(
                                'pointer-events-none inline-block h-5 w-5 rounded-full bg-[var(--md-sys-color-on-primary)] shadow transition-transform duration-150',
                                form.data.is_active ? 'translate-x-5' : 'translate-x-0'
                            )}
                        />
                    </button>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={form.processing}
                        onClick={onClose}
                    >
                        Batal
                    </Button>
                    <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        isLoading={form.processing}
                        icon={
                            mode === 'edit' ? (
                                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                                <Plug className="w-3.5 h-3.5" aria-hidden="true" />
                            )
                        }
                    >
                        {mode === 'edit' ? 'Simpan Integrasi' : 'Simpan Konektor'}
                    </Button>
                </div>
            </form>
        </Modal>
    );
};
