import React, { useMemo, useState } from 'react';
import { Link } from '@inertiajs/react';
import * as SelectPrimitive from '@radix-ui/react-select';
import {
    AlertCircle,
    Check,
    CheckCircle2,
    ChevronDown,
    ExternalLink,
    RefreshCw,
    Search,
    X,
} from 'lucide-react';
import { Button } from '@/Components/UI/Button';
import type {
    MetaAdCampaign,
    MetaAdsData,
    SparcSystemSettings,
} from '@/types/sparc';

export interface MetaAdsMonitoringPanelProps {
    igAccount?: SparcSystemSettings['instagram'];
    canManageSettings?: boolean;
    isSyncingAds: boolean;
    adsSyncError?: string | null;
    onDismissSyncError?: () => void;
    selectedAdAccountId: string;
    onSelectAdAccount: (accountId: string) => void;
    adsDatePreset: string;
    onChangeDatePreset: (preset: string) => void;
    adsPlacementScope: 'instagram' | 'all';
    onChangePlacementScope: (scope: 'instagram' | 'all') => void;
    onSyncAds: (overrideAccountId?: string, overridePreset?: string) => void;
}

const ZERO_DECIMAL_CURRENCIES = new Set([
    'CLP',
    'COP',
    'CRC',
    'HUF',
    'IDR',
    'ISK',
    'JPY',
    'KRW',
    'PYG',
    'TWD',
    'VND',
]);

const DATE_PRESET_LABELS: Record<string, string> = {
    today: 'Hari Ini',
    yesterday: 'Kemarin',
    last_7d: '7 Hari Terakhir',
    last_14d: '14 Hari Terakhir',
    last_28d: '28 Hari Terakhir (Sesuai IG)',
    last_30d: '30 Hari Terakhir',
    last_90d: '90 Hari Terakhir',
    this_month: 'Bulan Ini',
    last_month: 'Bulan Lalu',
    maximum: 'Sepanjang Waktu',
};

const PLATFORM_LABELS: Record<string, string> = {
    instagram: 'Instagram',
    facebook: 'Facebook',
    audience_network: 'Audience Network',
    messenger: 'Messenger',
    whatsapp: 'WhatsApp',
    threads: 'Threads',
    oculus: 'Meta Quest',
    unknown: 'Penempatan Lainnya',
};

const OBJECTIVE_LABELS: Record<string, string> = {
    OUTCOME_AWARENESS: 'Kesadaran',
    OUTCOME_TRAFFIC: 'Trafik',
    OUTCOME_ENGAGEMENT: 'Interaksi',
    OUTCOME_LEADS: 'Prospek',
    OUTCOME_APP_PROMOTION: 'Promosi Aplikasi',
    OUTCOME_SALES: 'Penjualan',
    BRAND_AWARENESS: 'Kesadaran Merek',
    REACH: 'Jangkauan',
    LINK_CLICKS: 'Klik Tautan',
    POST_ENGAGEMENT: 'Interaksi Post',
    VIDEO_VIEWS: 'Tayangan Video',
    LEAD_GENERATION: 'Prospek',
    MESSAGES: 'Pesan',
    CONVERSIONS: 'Konversi',
};

const STATUS_META: Record<string, { label: string; tone: 'active' | 'warning' | 'neutral' }> = {
    ACTIVE: { label: 'Aktif', tone: 'active' },
    PAUSED: { label: 'Dijeda', tone: 'neutral' },
    CAMPAIGN_PAUSED: { label: 'Kampanye Dijeda', tone: 'neutral' },
    ADSET_PAUSED: { label: 'Set Iklan Dijeda', tone: 'neutral' },
    ARCHIVED: { label: 'Diarsipkan', tone: 'neutral' },
    DELETED: { label: 'Dihapus', tone: 'neutral' },
    COMPLETED: { label: 'Selesai', tone: 'neutral' },
    PENDING_REVIEW: { label: 'Ditinjau Meta', tone: 'warning' },
    IN_PROCESS: { label: 'Diproses', tone: 'warning' },
    WITH_ISSUES: { label: 'Perlu Perhatian', tone: 'warning' },
    DISAPPROVED: { label: 'Ditolak', tone: 'warning' },
    PENDING_BILLING_INFO: { label: 'Menunggu Tagihan', tone: 'warning' },
};

function formatAdAccountId(raw?: string | null): string {
    if (!raw) {
        return '';
    }
    const clean = raw.replace(/^act_/, '').trim();
    return clean ? `act_${clean}` : '';
}

function formatPlatformName(raw: string): string {
    const key = raw.trim().toLowerCase();
    if (PLATFORM_LABELS[key]) {
        return PLATFORM_LABELS[key];
    }
    return key
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDecimalId(value: number, maxDecimals = 2): string {
    return value.toLocaleString('id-ID', {
        minimumFractionDigits: 0,
        maximumFractionDigits: maxDecimals,
    });
}

function resolveStatusInfo(raw?: string | null): { label: string; tone: 'active' | 'warning' | 'neutral' } {
    const upper = (raw || 'UNKNOWN').toUpperCase();
    if (STATUS_META[upper]) {
        return STATUS_META[upper];
    }
    return {
        label: upper.toLowerCase().replace(/_/g, ' '),
        tone: 'neutral',
    };
}

function resolveObjectiveLabel(raw?: string | null): string {
    if (!raw) {
        return 'Interaksi';
    }
    const upper = raw.toUpperCase();
    return OBJECTIVE_LABELS[upper] || raw.toLowerCase().replace(/_/g, ' ');
}

function statusBadgeClass(tone: 'active' | 'warning' | 'neutral'): string {
    if (tone === 'active') {
        return 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]';
    }
    if (tone === 'warning') {
        return 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]';
    }
    return 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]';
}

interface ToolbarSelectOption {
    value: string;
    label: string;
}

interface ToolbarSelectProps {
    ariaLabel: string;
    value: string;
    options: ToolbarSelectOption[];
    disabled?: boolean;
    onValueChange: (nextValue: string) => void;
    className?: string;
}

const ToolbarSelect: React.FC<ToolbarSelectProps> = ({
    ariaLabel,
    value,
    options,
    disabled = false,
    onValueChange,
    className = '',
}) => (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectPrimitive.Trigger
            aria-label={ariaLabel}
            className={`inline-flex items-center justify-between gap-2 h-11 sm:h-9 px-3 rounded-lg text-xs font-medium bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-[border-color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--md-sys-color-surface)] focus-visible:transition-none ${className}`}
        >
            <SelectPrimitive.Value className="truncate" />
            <SelectPrimitive.Icon asChild>
                <ChevronDown
                    className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)] shrink-0"
                    aria-hidden="true"
                />
            </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
            <SelectPrimitive.Content
                position="popper"
                sideOffset={4}
                align="end"
                className="z-50 min-w-[var(--radix-select-trigger-width)] max-w-[320px] overflow-hidden rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-2)] p-1 text-xs text-[var(--md-sys-color-on-surface)]"
            >
                <SelectPrimitive.Viewport>
                    {options.map((opt) => (
                        <SelectPrimitive.Item
                            key={opt.value}
                            value={opt.value}
                            className="relative flex items-center justify-between gap-3 rounded-md py-2 pl-2.5 pr-8 text-xs font-medium text-[var(--md-sys-color-on-surface)] outline-none cursor-pointer select-none data-[highlighted]:bg-[var(--md-sys-color-surface-container)] data-[state=checked]:text-[var(--md-sys-color-primary)] data-[state=checked]:font-semibold"
                        >
                            <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                            <SelectPrimitive.ItemIndicator className="absolute right-2 inline-flex items-center">
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            </SelectPrimitive.ItemIndicator>
                        </SelectPrimitive.Item>
                    ))}
                </SelectPrimitive.Viewport>
            </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
);

export const MetaAdsMonitoringPanel: React.FC<MetaAdsMonitoringPanelProps> = ({
    igAccount,
    canManageSettings = false,
    isSyncingAds,
    adsSyncError,
    onDismissSyncError,
    selectedAdAccountId,
    onSelectAdAccount,
    adsDatePreset,
    onChangeDatePreset,
    adsPlacementScope,
    onChangePlacementScope,
    onSyncAds,
}) => {
    const [campaignQuery, setCampaignQuery] = useState('');
    const [campaignStatusFilter, setCampaignStatusFilter] = useState<'all' | 'active' | 'other'>('all');

    const adsData: MetaAdsData | null | undefined = igAccount?.adsData;
    const summary = adsData?.summary;
    const activeAccount = adsData?.active_account ?? null;
    const accounts = adsData?.accounts ?? [];

    const currency = activeAccount?.currency || 'IDR';
    const currencyOffset =
        activeAccount?.currency_offset ??
        (ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 1 : 100);

    const hasIgBreakdown = Boolean(summary?.has_ig_breakdown);
    const useIgScope = hasIgBreakdown && adsPlacementScope === 'instagram';

    const formatMoney = (amount: number | null | undefined, allowSubunitDecimals = false): string => {
        if (amount === null || amount === undefined || Number.isNaN(amount)) {
            return '-';
        }
        const decimals =
            currencyOffset === 1
                ? allowSubunitDecimals && Math.abs(amount) > 0 && Math.abs(amount) < 1000 && !Number.isInteger(amount)
                    ? 2
                    : 0
                : 2;
        return `${currency} ${amount.toLocaleString('id-ID', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        })}`;
    };

    const activeSpend = useIgScope ? (summary?.ig_spend ?? 0) : (summary?.total_spend ?? 0);
    const activeImpressions = useIgScope ? (summary?.ig_impressions ?? 0) : (summary?.total_impressions ?? 0);
    const activeReach = useIgScope ? (summary?.ig_reach ?? 0) : (summary?.total_reach ?? 0);
    const activeClicks = useIgScope ? (summary?.ig_clicks ?? 0) : (summary?.total_clicks ?? 0);
    const activeLinkClicks = useIgScope
        ? (summary?.ig_inline_link_clicks ?? 0)
        : (summary?.total_inline_link_clicks ?? 0);
    const activeCtr = useIgScope ? (summary?.ig_ctr ?? 0) : (summary?.avg_ctr ?? 0);
    const activeCpc = useIgScope ? (summary?.ig_cpc ?? 0) : (summary?.avg_cpc ?? 0);
    const activeCpm = useIgScope ? (summary?.ig_cpm ?? 0) : (summary?.avg_cpm ?? 0);

    const activePresetKey = summary?.date_preset || adsDatePreset;
    const activePresetLabel = DATE_PRESET_LABELS[activePresetKey] || activePresetKey;

    const totalIgAccountReach = igAccount?.accountInsights?.reach_28d ?? 0;
    const paidIgReach = hasIgBreakdown ? (summary?.ig_reach ?? 0) : (summary?.total_reach ?? 0);
    const isPeriodMismatched = Boolean(summary?.date_preset && summary.date_preset !== 'last_28d');
    const canEstimateOrganicSplit =
        totalIgAccountReach > 0 && paidIgReach > 0 && !isPeriodMismatched;

    const estimatedOrganicReach = Math.max(0, totalIgAccountReach - paidIgReach);
    const reachDenominator = Math.max(1, estimatedOrganicReach + paidIgReach);
    const organicReachPct = Math.round((estimatedOrganicReach / reachDenominator) * 100);
    const paidReachPct = Math.max(0, 100 - organicReachPct);

    const igAdsList = adsData?.ig_ads ?? [];
    const igBoostMediaList = adsData?.ig_boost_media ?? [];
    const platformBreakdown = adsData?.platform_breakdown ?? [];
    const allCampaigns = adsData?.campaigns ?? [];

    const breakdownTotalSpend = useMemo(
        () => platformBreakdown.reduce((sum, item) => sum + (item.spend || 0), 0),
        [platformBreakdown]
    );

    const scopedCampaigns = useMemo(() => {
        if (!useIgScope) {
            return allCampaigns;
        }
        return allCampaigns.filter(
            (c) =>
                (c.ig_metrics !== null && c.ig_metrics !== undefined) ||
                Boolean(c.targets_instagram || (c.ads_count ?? 0) > 0)
        );
    }, [allCampaigns, useIgScope]);

    const filteredCampaigns = useMemo(() => {
        const query = campaignQuery.trim().toLowerCase();
        return [...scopedCampaigns]
            .filter((c) => {
                const eff = (c.effective_status || c.status || '').toUpperCase();
                if (campaignStatusFilter === 'active' && eff !== 'ACTIVE') {
                    return false;
                }
                if (campaignStatusFilter === 'other' && eff === 'ACTIVE') {
                    return false;
                }
                if (!query) {
                    return true;
                }
                return (
                    (c.name || '').toLowerCase().includes(query) ||
                    (c.id || '').toLowerCase().includes(query) ||
                    resolveObjectiveLabel(c.objective).toLowerCase().includes(query)
                );
            })
            .sort((a, b) => {
                const aSpend = (useIgScope ? a.ig_metrics?.spend : a.metrics?.spend) ?? 0;
                const bSpend = (useIgScope ? b.ig_metrics?.spend : b.metrics?.spend) ?? 0;
                return bSpend - aSpend;
            });
    }, [scopedCampaigns, campaignQuery, campaignStatusFilter, useIgScope]);

    const igInteractionMetrics = [
        { key: 'engagements', label: 'Interaksi Post', value: summary?.ig_engagements ?? 0, lead: true },
        { key: 'likes', label: 'Suka', value: summary?.ig_likes ?? 0, lead: false },
        { key: 'comments', label: 'Komentar', value: summary?.ig_comments ?? 0, lead: false },
        { key: 'saves', label: 'Simpan', value: summary?.ig_saves ?? 0, lead: false },
        { key: 'shares', label: 'Bagikan', value: summary?.ig_shares ?? 0, lead: false },
        { key: 'profile_visits', label: 'Kunjungan Profil', value: summary?.ig_profile_visits ?? 0, lead: false },
    ];

    const hasAnyIgInteraction =
        igInteractionMetrics.some((m) => m.value > 0) || (summary?.ig_messaging_started ?? 0) > 0;
    const showMidAnalyticsRow = hasIgBreakdown || platformBreakdown.length > 0 || hasAnyIgInteraction;

    const focusClass =
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--md-sys-color-surface)] focus-visible:transition-none';

    const accountSelectOptions = useMemo<ToolbarSelectOption[]>(
        () =>
            accounts.map((acc) => ({
                value: acc.account_id,
                label: `${acc.name} (${formatAdAccountId(acc.account_id || acc.id)})${acc.is_ig_linked ? ' [IG]' : ''}`,
            })),
        [accounts]
    );

    const datePresetOptions: ToolbarSelectOption[] = [
        { value: 'last_7d', label: '7 Hari Terakhir' },
        { value: 'last_28d', label: '28 Hari Terakhir (Sesuai IG)' },
        { value: 'last_30d', label: '30 Hari Terakhir' },
        { value: 'last_90d', label: '90 Hari Terakhir' },
        { value: 'this_month', label: 'Bulan Ini' },
        { value: 'maximum', label: 'Sepanjang Waktu' },
    ];

    return (
        <div className="space-y-5 min-w-0">
            {/* State: Meta Account Not Connected */}
            {!igAccount?.connected && (
                <div className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                        <AlertCircle className="w-5 h-5 text-[var(--md-sys-color-tertiary)] shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="space-y-1 min-w-0">
                            <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                Koneksi Meta Belum Terhubung
                            </h3>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                                Hubungkan akun Instagram Bisnis dan Meta Ads di halaman Pengaturan untuk memantau biaya iklan, distribusi penempatan, dan kampanye aktif.
                            </p>
                        </div>
                    </div>
                    {canManageSettings && (
                        <Link
                            href="/settings"
                            className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-0 sm:h-9 px-4 rounded-lg bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] hover:bg-[var(--md-sys-color-primary-hover)] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${focusClass}`}
                        >
                            Hubungkan di Pengaturan
                        </Link>
                    )}
                </div>
            )}

            {/* State: Connected Without ads_read Scope */}
            {igAccount?.connected && igAccount?.capabilities && !igAccount.capabilities.ads && (
                <div className="p-4 rounded-xl bg-[var(--md-sys-color-tertiary-container)]/60 border border-[var(--md-sys-color-tertiary)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-start gap-2.5 min-w-0">
                        <AlertCircle className="w-4 h-4 text-[var(--md-sys-color-on-tertiary-container)] shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0">
                            <p className="font-semibold text-[var(--md-sys-color-on-tertiary-container)]">
                                Izin Meta Marketing API (ads_read) Belum Aktif
                            </p>
                            <p className="text-xs text-[var(--md-sys-color-on-tertiary-container)]/90 mt-0.5 leading-relaxed">
                                Buka Pengaturan, aktifkan cakupan <strong>ads_read</strong> pada Smart Scopes, lalu perbarui otorisasi Meta agar performa iklan dapat ditarik.
                            </p>
                        </div>
                    </div>
                    {canManageSettings && (
                        <Link
                            href="/settings"
                            className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-0 sm:h-9 px-3.5 rounded-lg bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] hover:bg-[var(--md-sys-color-primary-hover)] font-semibold whitespace-nowrap self-start sm:self-center transition-colors ${focusClass}`}
                        >
                            Atur di Pengaturan
                        </Link>
                    )}
                </div>
            )}

            {/* State: Inline Sync Error */}
            {adsSyncError && (
                <div
                    role="alert"
                    className="p-4 rounded-xl bg-[var(--md-sys-color-error-container)] border border-[var(--md-sys-color-error)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                    <div className="flex items-start gap-2.5 min-w-0">
                        <AlertCircle className="w-4 h-4 text-[var(--md-sys-color-on-error-container)] shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0">
                            <p className="font-semibold text-[var(--md-sys-color-on-error-container)]">
                                Gagal Menyinkronkan Data Iklan Meta
                            </p>
                            <p className="text-[var(--md-sys-color-on-error-container)]/90 mt-0.5 break-words">
                                {adsSyncError}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onSyncAds()}
                            disabled={isSyncingAds}
                        >
                            Coba Lagi
                        </Button>
                        {onDismissSyncError && (
                            <button
                                type="button"
                                aria-label="Tutup pesan galat"
                                onClick={onDismissSyncError}
                                className={`inline-flex items-center justify-center h-8 w-8 rounded-lg text-[var(--md-sys-color-on-error-container)] hover:bg-[var(--md-sys-color-error)]/10 cursor-pointer ${focusClass}`}
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>
                </div>
            )}

            {/* Command Strip: Account Identity + Primary Sync Action + Aligned Filter Toolbar */}
            <section
                aria-label="Kontrol akun dan periode Meta Ads"
                className="rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
            >
                <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-semibold tracking-tight text-[var(--md-sys-color-on-surface)] break-words min-w-0">
                                {activeAccount ? activeAccount.name : 'Monitoring Iklan Meta'}
                            </h2>
                            {activeAccount?.is_ig_linked && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    Terhubung ke @{igAccount?.username || 'IG'}
                                </span>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            {activeAccount ? (
                                <span className="sparc-code-id">
                                    ID Akun: {formatAdAccountId(activeAccount.account_id || activeAccount.id)}
                                </span>
                            ) : adsData?.synced_at ? (
                                <span className="text-[var(--md-sys-color-tertiary)] font-medium">
                                    Belum ada Ad Account ditemukan di Meta Ads Manager
                                </span>
                            ) : (
                                <span>Belum ada data iklan yang disinkronkan</span>
                            )}
                            {adsData?.synced_at && (
                                <span>Terakhir disinkronkan {adsData.synced_at}</span>
                            )}
                        </div>
                    </div>

                    <div className="shrink-0">
                        <Button
                            type="button"
                            variant="primary"
                            size="md"
                            isLoading={isSyncingAds}
                            disabled={!igAccount?.connected}
                            icon={<RefreshCw className="w-4 h-4" />}
                            onClick={() => onSyncAds()}
                            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 sm:h-9"
                        >
                            {isSyncingAds ? 'Menyinkronkan…' : 'Tarik Data Iklan Meta'}
                        </Button>
                    </div>
                </div>

                {/* Integrated Filter Toolbar */}
                <div className="px-4 sm:px-5 py-3 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] dark:bg-[var(--md-sys-color-surface-container-high)]/35 rounded-b-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex items-center min-w-0">
                        {hasIgBreakdown ? (
                            <div
                                role="group"
                                aria-label="Cakupan penempatan iklan"
                                className="inline-flex w-full sm:w-auto rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-1 text-xs font-semibold"
                            >
                                <button
                                    type="button"
                                    aria-pressed={adsPlacementScope === 'instagram'}
                                    onClick={() => onChangePlacementScope('instagram')}
                                    className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 sm:h-7 px-3 rounded-md transition-colors cursor-pointer ${focusClass} ${
                                        adsPlacementScope === 'instagram'
                                            ? 'bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)]'
                                            : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                    }`}
                                >
                                    Instagram Saja
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={adsPlacementScope === 'all'}
                                    onClick={() => onChangePlacementScope('all')}
                                    className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 sm:h-7 px-3 rounded-md transition-colors cursor-pointer ${focusClass} ${
                                        adsPlacementScope === 'all'
                                            ? 'bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)]'
                                            : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                    }`}
                                >
                                    Semua Penempatan
                                </button>
                            </div>
                        ) : (
                            <span className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                Cakupan: Semua penempatan Meta Ads ({activePresetLabel})
                            </span>
                        )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 min-w-0">
                        {accounts.length > 1 && (
                            <ToolbarSelect
                                ariaLabel="Pilih Akun Iklan Meta"
                                value={selectedAdAccountId || activeAccount?.account_id || ''}
                                options={accountSelectOptions}
                                disabled={isSyncingAds}
                                onValueChange={(nextVal) => {
                                    onSelectAdAccount(nextVal);
                                    onSyncAds(nextVal, adsDatePreset);
                                }}
                                className="w-full sm:w-auto sm:max-w-[270px]"
                            />
                        )}

                        <ToolbarSelect
                            ariaLabel="Periode Data Iklan Meta"
                            value={adsDatePreset}
                            options={datePresetOptions}
                            disabled={isSyncingAds}
                            onValueChange={(nextPreset) => {
                                onChangeDatePreset(nextPreset);
                                onSyncAds(undefined, nextPreset);
                            }}
                            className="w-full sm:w-auto min-w-[168px]"
                        />
                    </div>
                </div>
            </section>

            {/* State: Active Syncing Feedback */}
            {isSyncingAds && (
                <div
                    role="status"
                    aria-live="polite"
                    className="px-4 py-3 rounded-xl bg-[var(--md-sys-color-primary-container)]/50 border border-[var(--md-sys-color-primary)]/25 flex items-center gap-2.5 text-xs text-[var(--md-sys-color-on-primary-container)]"
                >
                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                    <span>
                        Menarik ringkasan biaya, distribusi penempatan, dan kampanye terbaru dari Meta Ads Manager…
                    </span>
                </div>
            )}

            {/* Unified KPI Summary Ledger (Focal Spend Lead + 3 Supporting Columns, Hairline-Divided) */}
            <section
                aria-label="Ringkasan metrik iklan Meta"
                className={`rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden transition-opacity duration-150 ${
                    isSyncingAds ? 'opacity-65' : 'opacity-100'
                }`}
            >
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12">
                    {/* Focal Lead Metric: Total Spend */}
                    <div className="xl:col-span-4 p-4 sm:p-5 bg-[var(--md-sys-color-surface-container-low)]/75 dark:bg-[var(--md-sys-color-surface-container-high)]/30 space-y-1.5 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                            <span>Total biaya iklan</span>
                            <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                {useIgScope ? 'Instagram' : 'Semua penempatan'}
                            </span>
                        </div>
                        <div className="text-2xl sm:text-[1.75rem] font-bold tracking-tight sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] leading-tight break-words">
                            {formatMoney(activeSpend)}
                        </div>
                        <div className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                            Periode: {activePresetLabel}
                        </div>
                    </div>

                    {/* Impressions & Reach */}
                    <div className="xl:col-span-3 p-4 sm:p-5 border-t sm:border-t-0 sm:border-l border-[var(--md-sys-color-outline-variant)] space-y-1.5 min-w-0">
                        <div className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                            Impresi {useIgScope ? '(Instagram)' : ''}
                        </div>
                        <div className="text-xl sm:text-2xl font-bold tracking-tight sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] leading-tight">
                            {activeImpressions.toLocaleString('id-ID')}
                        </div>
                        <div className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            {activeReach > 0
                                ? `Jangkauan: ${activeReach.toLocaleString('id-ID')} akun`
                                : activeImpressions > 0
                                  ? 'Jangkauan tidak tersedia pada periode ini'
                                  : 'Jangkauan: 0 akun'}
                        </div>
                    </div>

                    {/* Clicks & CTR */}
                    <div className="xl:col-span-3 p-4 sm:p-5 border-t xl:border-t-0 xl:border-l border-[var(--md-sys-color-outline-variant)] space-y-1.5 min-w-0">
                        <div className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                            Total klik
                        </div>
                        <div className="text-xl sm:text-2xl font-bold tracking-tight sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] leading-tight">
                            {activeClicks.toLocaleString('id-ID')}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            <span>
                                CTR <strong className="font-semibold text-[var(--md-sys-color-on-surface)]">{formatDecimalId(activeCtr)}%</strong>
                            </span>
                            {activeLinkClicks > 0 && (
                                <span>Klik tautan: {activeLinkClicks.toLocaleString('id-ID')}</span>
                            )}
                        </div>
                    </div>

                    {/* Efficiency: CPC & CPM */}
                    <div className="xl:col-span-2 p-4 sm:p-5 border-t sm:border-l xl:border-t-0 border-[var(--md-sys-color-outline-variant)] space-y-1.5 min-w-0">
                        <div className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                            Rata-rata CPC
                        </div>
                        <div className="text-xl sm:text-2xl font-bold tracking-tight sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] leading-tight break-words">
                            {formatMoney(activeCpc, true)}
                        </div>
                        <div className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            CPM {formatMoney(activeCpm, true)}
                        </div>
                    </div>
                </div>
            </section>

            {/* Mid Analytics Row: Asymmetric 7:5 Split (Placement Spend Bars + Hairline IG Interaction Matrix) */}
            {showMidAnalyticsRow && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                    {/* Left: Publisher Platform Spend Breakdown */}
                    {platformBreakdown.length > 0 && (
                        <section
                            aria-label="Distribusi penempatan iklan"
                            className="lg:col-span-7 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] flex flex-col min-w-0"
                        >
                            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-baseline justify-between gap-2">
                                <div className="min-w-0">
                                    <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Distribusi Penempatan Iklan
                                    </h3>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                        Porsi pengeluaran, klik, dan tayangan di tiap platform Meta
                                    </p>
                                </div>
                                {breakdownTotalSpend > 0 && (
                                    <span className="text-xs font-semibold sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                        Total {formatMoney(breakdownTotalSpend)}
                                    </span>
                                )}
                            </div>

                            <div className="p-4 sm:p-5 space-y-3.5 flex-1">
                                {platformBreakdown.map((pb, idx) => {
                                    const sharePct =
                                        breakdownTotalSpend > 0
                                            ? (pb.spend / breakdownTotalSpend) * 100
                                            : 0;
                                    const barWidth =
                                        pb.spend > 0 ? Math.max(2, Math.min(100, sharePct)) : 0;
                                    const isInstagram = pb.platform.toLowerCase() === 'instagram';
                                    const isHighlighted = useIgScope ? isInstagram : idx === 0;

                                    return (
                                        <div key={pb.platform} className="space-y-1.5 min-w-0">
                                            <div className="flex items-baseline justify-between gap-3 text-xs min-w-0">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                        {formatPlatformName(pb.platform)}
                                                    </span>
                                                    {useIgScope && isInstagram && (
                                                        <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] shrink-0">
                                                            Cakupan aktif
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-baseline gap-2.5 shrink-0 sparc-code-id tabular-nums">
                                                    <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                        {formatMoney(pb.spend)}
                                                    </span>
                                                    {breakdownTotalSpend > 0 && (
                                                        <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] w-11 text-right">
                                                            {sharePct < 0.1 && pb.spend > 0
                                                                ? '<0,1%'
                                                                : `${formatDecimalId(sharePct, 1)}%`}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <div
                                                className="w-full h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden"
                                                aria-hidden="true"
                                            >
                                                <div
                                                    className={`h-full rounded-full ${
                                                        isHighlighted
                                                            ? 'bg-[var(--md-sys-color-primary-filled)]'
                                                            : 'bg-[var(--md-sys-color-outline)]'
                                                    }`}
                                                    style={{ width: `${barWidth}%` }}
                                                />
                                            </div>

                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11px] text-[var(--md-sys-color-on-surface-variant)] sparc-code-id tabular-nums">
                                                <span>{pb.clicks.toLocaleString('id-ID')} klik</span>
                                                {pb.reach > 0 ? (
                                                    <span>{pb.reach.toLocaleString('id-ID')} jangkauan</span>
                                                ) : pb.impressions > 0 ? (
                                                    <span>{pb.impressions.toLocaleString('id-ID')} impresi</span>
                                                ) : null}
                                                {pb.impressions > 0 && (
                                                    <span>CTR {formatDecimalId(pb.ctr)}%</span>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    {/* Right: Flat 3x2 Hairline Matrix for Instagram Ad Interactions (No Nested Cards, Zero Clipping) */}
                    <section
                        aria-label="Aksi dan interaksi iklan di Instagram"
                        className={`${
                            platformBreakdown.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12'
                        } rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] flex flex-col overflow-hidden min-w-0`}
                    >
                        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--md-sys-color-outline-variant)]">
                            <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                Aksi &amp; Interaksi Iklan Instagram
                            </h3>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                Respons audiens pada iklan berbayar di penempatan Instagram
                            </p>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-[var(--md-sys-color-outline-variant)] flex-1">
                            {igInteractionMetrics.map((metric) => (
                                <div
                                    key={metric.key}
                                    className={`p-4 flex flex-col justify-between gap-1.5 min-w-0 ${
                                        metric.lead
                                            ? 'bg-[var(--md-sys-color-surface-container-low)]/80 dark:bg-[var(--md-sys-color-surface-container-high)]/30'
                                            : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)]'
                                    }`}
                                >
                                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] leading-snug">
                                        {metric.label}
                                    </span>
                                    <span
                                        className={`sparc-code-id tabular-nums font-bold text-[var(--md-sys-color-on-surface)] break-words ${
                                            metric.lead ? 'text-xl sm:text-2xl' : 'text-lg sm:text-xl'
                                        }`}
                                    >
                                        {metric.value.toLocaleString('id-ID')}
                                    </span>
                                </div>
                            ))}
                        </div>

                        <div className="px-4 sm:px-5 py-3 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 dark:bg-[var(--md-sys-color-surface-container-high)]/20 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                            {(summary?.ig_messaging_started ?? 0) > 0 ? (
                                <span className="tabular-nums">
                                    Percakapan DM dimulai:{' '}
                                    <strong className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                        {(summary?.ig_messaging_started ?? 0).toLocaleString('id-ID')}
                                    </strong>
                                </span>
                            ) : (
                                <span>
                                    Kunjungan profil tercatat bila iklan memakai tujuan kunjungan profil IG.
                                </span>
                            )}
                            {(summary?.boosted_posts_count ?? 0) > 0 && (
                                <span className="tabular-nums font-medium text-[var(--md-sys-color-on-surface)]">
                                    {summary?.boosted_posts_count} postingan dipromosikan
                                </span>
                            )}
                        </div>
                    </section>
                </div>
            )}

            {/* Organic vs Paid Instagram Reach Comparison */}
            <section
                aria-label="Perbandingan jangkauan organik dan iklan berbayar Instagram"
                className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-3.5 min-w-0"
            >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 min-w-0">
                    <div className="min-w-0 space-y-0.5">
                        <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                            Perbandingan Jangkauan Instagram (Organik vs Iklan Berbayar)
                        </h3>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                            Jangkauan akun Instagram 28 hari terakhir sudah mencakup tayangan organik dan iklan berbayar.
                        </p>
                    </div>
                    <div className="text-xs text-[var(--md-sys-color-on-surface-variant)] sm:text-right shrink-0 tabular-nums">
                        Total akun IG (28 hari):{' '}
                        <strong className="font-semibold sparc-code-id text-[var(--md-sys-color-on-surface)]">
                            {totalIgAccountReach.toLocaleString('id-ID')}
                        </strong>
                    </div>
                </div>

                {/* Honest Period Mismatch Notice + 1-Click Align Action */}
                {isPeriodMismatched && (
                    <div className="px-3.5 py-2.5 rounded-lg bg-[var(--md-sys-color-tertiary-container)]/55 border border-[var(--md-sys-color-tertiary)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                        <span className="text-[var(--md-sys-color-on-tertiary-container)] leading-relaxed">
                            Periode data iklan saat ini ({activePresetLabel}) berbeda dengan jangkauan akun IG (28 Hari Terakhir). Samakan periode agar estimasi porsi organik lebih akurat.
                        </span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isSyncingAds || !igAccount?.connected}
                            onClick={() => {
                                onChangeDatePreset('last_28d');
                                onSyncAds(undefined, 'last_28d');
                            }}
                            className="shrink-0 self-start sm:self-center min-h-[44px] sm:min-h-0 sm:h-8"
                        >
                            Samakan ke 28 Hari
                        </Button>
                    </div>
                )}

                {totalIgAccountReach === 0 && paidIgReach === 0 ? (
                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                        Belum ada data jangkauan akun IG 28 hari maupun jangkauan iklan Instagram untuk dibandingkan.
                    </p>
                ) : paidIgReach === 0 && activeImpressions > 0 ? (
                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                        Meta tidak menyediakan angka jangkauan (reach) per penempatan Instagram pada periode{' '}
                        <strong className="font-medium text-[var(--md-sys-color-on-surface)]">{activePresetLabel}</strong>. Pilih periode 28 Hari Terakhir untuk melihat estimasi organik dibanding iklan.
                    </p>
                ) : (
                    <div className="space-y-2.5">
                        <div className="w-full h-2.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden flex">
                            <div
                                className="h-full bg-[var(--md-sys-color-secondary)]"
                                style={{ width: `${organicReachPct}%` }}
                                title={`Estimasi Organik IG: ${organicReachPct}%`}
                            />
                            <div
                                className="h-full bg-[var(--md-sys-color-primary-filled)]"
                                style={{ width: `${paidReachPct}%` }}
                                title={`Iklan Berbayar IG: ${paidReachPct}%`}
                            />
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs tabular-nums">
                            <div className="flex items-center gap-2 text-[var(--md-sys-color-on-surface)]">
                                <span
                                    className="w-2.5 h-2.5 rounded-xs bg-[var(--md-sys-color-secondary)] shrink-0"
                                    aria-hidden="true"
                                />
                                <span>
                                    Estimasi Organik IG:{' '}
                                    <strong className="sparc-code-id font-semibold">
                                        {estimatedOrganicReach.toLocaleString('id-ID')}
                                    </strong>{' '}
                                    <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                        ({organicReachPct}%)
                                    </span>
                                </span>
                            </div>

                            <div className="flex items-center gap-2 text-[var(--md-sys-color-on-surface)]">
                                <span
                                    className="w-2.5 h-2.5 rounded-xs bg-[var(--md-sys-color-primary-filled)] shrink-0"
                                    aria-hidden="true"
                                />
                                <span>
                                    Iklan Berbayar IG:{' '}
                                    <strong className="sparc-code-id font-semibold">
                                        {paidIgReach.toLocaleString('id-ID')}
                                    </strong>{' '}
                                    <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                        ({paidReachPct}%)
                                    </span>
                                </span>
                            </div>
                        </div>

                        {!canEstimateOrganicSplit && paidIgReach > totalIgAccountReach && totalIgAccountReach > 0 && (
                            <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                Jangkauan iklan ({activePresetLabel}) melampaui jangkauan akun 28 hari sehingga estimasi organik ditampilkan 0.
                            </p>
                        )}
                    </div>
                )}
            </section>

            {/* Boosted IG Posts & Instagram Ad Creatives */}
            {(igAdsList.length > 0 || igBoostMediaList.length > 0) && (
                <section
                    aria-label="Postingan Instagram yang dipromosikan"
                    className="rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden"
                >
                    <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                Postingan IG Dipromosikan &amp; Materi Iklan
                            </h3>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                Postingan organik yang di-boost dan kreatif iklan aktif di Instagram
                            </p>
                        </div>
                        <span className="text-xs sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                            {igAdsList.length > 0 ? igAdsList.length : igBoostMediaList.length} item
                        </span>
                    </div>

                    {igAdsList.length > 0 ? (
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[700px] text-left text-xs border-collapse">
                                <thead>
                                    <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                        <th className="py-3 px-4">Materi iklan / postingan</th>
                                        <th className="py-3 px-3">Status</th>
                                        <th className="py-3 px-3 text-right">Biaya</th>
                                        <th className="py-3 px-3 text-right">Jangkauan</th>
                                        <th className="py-3 px-3 text-right">Impresi</th>
                                        <th className="py-3 px-3 text-right">Klik &amp; CTR</th>
                                        <th className="py-3 px-4 text-right">Interaksi IG</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/70">
                                    {igAdsList.map((ad) => {
                                        const statusInfo = resolveStatusInfo(ad.effective_status || ad.status);
                                        return (
                                            <tr key={ad.id} className="notion-row">
                                                <td className="py-3 px-4">
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        {ad.thumbnail_url ? (
                                                            <img
                                                                src={ad.thumbnail_url}
                                                                alt={ad.content_title || ad.name}
                                                                className="w-10 h-10 rounded-lg object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0"
                                                            />
                                                        ) : (
                                                            <div
                                                                className="w-10 h-10 rounded-lg bg-[var(--md-sys-color-surface-container-high)] flex items-center justify-center shrink-0 text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)]"
                                                                aria-hidden="true"
                                                            >
                                                                IG
                                                            </div>
                                                        )}
                                                        <div className="min-w-0 space-y-1">
                                                            <div className="font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-1">
                                                                {ad.content_title || ad.name}
                                                            </div>
                                                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                                                {ad.is_boosted_post && (
                                                                    <span className="px-1.5 py-0.5 rounded bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] font-medium">
                                                                        Boosted Post
                                                                    </span>
                                                                )}
                                                                {ad.content_code && (
                                                                    <span className="sparc-code-id tabular-nums px-1.5 py-0.5 rounded bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium">
                                                                        {ad.content_code}
                                                                    </span>
                                                                )}
                                                                {ad.campaign_name && (
                                                                    <span className="truncate max-w-[200px]">
                                                                        {ad.campaign_name}
                                                                    </span>
                                                                )}
                                                                {ad.instagram_permalink_url && (
                                                                    <a
                                                                        href={ad.instagram_permalink_url}
                                                                        target="_blank"
                                                                        rel="noreferrer"
                                                                        className={`inline-flex items-center gap-1 text-[var(--md-sys-color-primary)] hover:underline font-medium rounded px-1 ${focusClass}`}
                                                                    >
                                                                        Buka IG
                                                                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                                                    </a>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <span
                                                        title={ad.effective_status || ad.status}
                                                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${statusBadgeClass(statusInfo.tone)}`}
                                                    >
                                                        {statusInfo.label}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-3 text-right sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)] whitespace-nowrap">
                                                    {formatMoney(ad.metrics.spend)}
                                                </td>
                                                <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] whitespace-nowrap">
                                                    {ad.metrics.reach.toLocaleString('id-ID')}
                                                </td>
                                                <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)] whitespace-nowrap">
                                                    {ad.metrics.impressions.toLocaleString('id-ID')}
                                                </td>
                                                <td className="py-3 px-3 text-right sparc-code-id tabular-nums whitespace-nowrap">
                                                    <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                        {ad.metrics.clicks.toLocaleString('id-ID')}
                                                    </div>
                                                    <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                                        {formatDecimalId(ad.metrics.ctr)}% CTR
                                                    </div>
                                                </td>
                                                <td className="py-3 px-4 text-right text-xs text-[var(--md-sys-color-on-surface-variant)] sparc-code-id tabular-nums whitespace-nowrap">
                                                    <div className="inline-flex items-center justify-end gap-2">
                                                        <span>
                                                            {(ad.metrics.post_engagement ?? 0) > 0
                                                                ? `${ad.metrics.post_engagement?.toLocaleString('id-ID')} interaksi`
                                                                : '-'}
                                                        </span>
                                                        {(ad.metrics.saves ?? 0) > 0 && (
                                                            <span>{ad.metrics.saves} simpan</span>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/70">
                            {igBoostMediaList.map((bm) => (
                                <div
                                    key={bm.media_id}
                                    className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-xs"
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        {bm.thumbnail_url && (
                                            <img
                                                src={bm.thumbnail_url}
                                                alt={bm.caption || `Media IG ${bm.media_id}`}
                                                className="w-11 h-11 rounded-lg object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0"
                                            />
                                        )}
                                        <div className="min-w-0 space-y-1">
                                            <div className="font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-1">
                                                {bm.caption || `Media IG #${bm.media_id}`}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                                <span className="px-2 py-0.5 rounded-md bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] font-semibold tabular-nums">
                                                    Aktif dipromosikan ({bm.boost_ads_list.length})
                                                </span>
                                                {bm.content_code && (
                                                    <span className="sparc-code-id tabular-nums font-medium">
                                                        {bm.content_code}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    {bm.permalink && (
                                        <a
                                            href={bm.permalink}
                                            target="_blank"
                                            rel="noreferrer"
                                            className={`inline-flex items-center gap-1 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline whitespace-nowrap shrink-0 rounded px-1.5 py-1 ${focusClass}`}
                                        >
                                            Buka IG
                                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                        </a>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            )}

            {/* Campaigns Table with Inline Search & Status Filter */}
            <section
                aria-label="Daftar kampanye iklan Meta"
                className="rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden"
            >
                <div className="px-4 sm:px-5 py-4 border-b border-[var(--md-sys-color-outline-variant)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                            <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                Daftar Kampanye Iklan
                            </h3>
                            <span className="text-xs sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                {filteredCampaigns.length} kampanye
                                {useIgScope && allCampaigns.length > scopedCampaigns.length
                                    ? ` dari ${allCampaigns.length} total`
                                    : ''}
                            </span>
                        </div>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                            Diurutkan dari pengeluaran tertinggi ({useIgScope ? 'penempatan Instagram' : 'semua penempatan'})
                        </p>
                    </div>

                    {allCampaigns.length > 0 && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
                            <div className="relative flex-1 sm:w-56">
                                <Search
                                    className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                                    aria-hidden="true"
                                />
                                <input
                                    type="search"
                                    value={campaignQuery}
                                    onChange={(e) => setCampaignQuery(e.target.value)}
                                    placeholder="Cari kampanye atau ID…"
                                    aria-label="Cari kampanye iklan Meta"
                                    className={`w-full min-h-[44px] sm:min-h-0 sm:h-8 pl-8 pr-3 rounded-lg text-xs bg-[var(--md-sys-color-surface-container-low)] dark:bg-[var(--md-sys-color-surface-container-high)]/40 border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-variant)] ${focusClass}`}
                                />
                            </div>

                            <div
                                role="group"
                                aria-label="Filter status kampanye"
                                className="inline-flex rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] dark:bg-[var(--md-sys-color-surface-container-high)]/40 p-0.5 text-xs font-medium shrink-0"
                            >
                                {(
                                    [
                                        { id: 'all', label: 'Semua' },
                                        { id: 'active', label: 'Aktif' },
                                        { id: 'other', label: 'Dijeda' },
                                    ] as const
                                ).map((opt) => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        aria-pressed={campaignStatusFilter === opt.id}
                                        onClick={() => setCampaignStatusFilter(opt.id)}
                                        className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 rounded-md transition-colors cursor-pointer ${focusClass} ${
                                            campaignStatusFilter === opt.id
                                                ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] font-semibold shadow-[var(--md-elevation-1)]'
                                                : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {filteredCampaigns.length === 0 ? (
                    <div className="py-10 px-4 sm:px-6 text-center">
                        <div className="max-w-md mx-auto space-y-3">
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                                {campaignQuery || campaignStatusFilter !== 'all'
                                    ? 'Tidak ada kampanye yang cocok dengan pencarian atau filter status saat ini.'
                                    : allCampaigns.length > 0 && useIgScope
                                      ? 'Tidak ada kampanye dengan penempatan Instagram pada periode ini.'
                                      : adsData?.synced_at
                                        ? `Belum ada kampanye pada akun ${activeAccount?.name || 'iklan ini'} untuk periode ${activePresetLabel}.`
                                        : 'Belum ada data kampanye. Klik "Tarik Data Iklan Meta" di atas untuk mengambil kampanye dari Ads Manager.'}
                            </p>
                            {(campaignQuery || campaignStatusFilter !== 'all') && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="min-h-[44px] sm:min-h-0 sm:h-8"
                                    onClick={() => {
                                        setCampaignQuery('');
                                        setCampaignStatusFilter('all');
                                    }}
                                >
                                    Reset Filter
                                </Button>
                            )}
                            {!campaignQuery &&
                                campaignStatusFilter === 'all' &&
                                allCampaigns.length > 0 &&
                                useIgScope && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="min-h-[44px] sm:min-h-0 sm:h-8"
                                        onClick={() => onChangePlacementScope('all')}
                                    >
                                        Tampilkan Semua Penempatan
                                    </Button>
                                )}
                        </div>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[760px] text-left text-xs border-collapse">
                            <thead>
                                <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                    <th className="py-3 px-4">Nama kampanye</th>
                                    <th className="py-3 px-3">Status</th>
                                    <th className="py-3 px-3">Tujuan</th>
                                    <th className="py-3 px-3 text-right">Anggaran</th>
                                    <th className="py-3 px-3 text-right">Biaya (Spend)</th>
                                    <th className="py-3 px-3 text-right">Jangkauan / impresi</th>
                                    <th className="py-3 px-4 text-right">Klik / CTR</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/70">
                                {filteredCampaigns.map((c: MetaAdCampaign) => {
                                    const statusInfo = resolveStatusInfo(c.effective_status || c.status);
                                    const cMetrics = useIgScope ? (c.ig_metrics ?? null) : (c.metrics ?? null);
                                    const dailyAmt =
                                        c.daily_budget_amount ??
                                        (c.daily_budget ? Number(c.daily_budget) / currencyOffset : null);
                                    const lifeAmt =
                                        c.lifetime_budget_amount ??
                                        (c.lifetime_budget ? Number(c.lifetime_budget) / currencyOffset : null);
                                    const remAmt =
                                        c.budget_remaining_amount ??
                                        (c.budget_remaining ? Number(c.budget_remaining) / currencyOffset : null);

                                    return (
                                        <tr key={c.id} className="notion-row">
                                            <td className="py-3 px-4 font-semibold text-[var(--md-sys-color-on-surface)] max-w-[280px]">
                                                <div className="line-clamp-1" title={c.name}>
                                                    {c.name}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--md-sys-color-on-surface-variant)] sparc-code-id tabular-nums font-normal mt-0.5">
                                                    <span>ID {c.id}</span>
                                                    {c.targets_instagram && (
                                                        <span className="px-1.5 py-0.5 rounded bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-sans font-medium">
                                                            IG
                                                        </span>
                                                    )}
                                                    {(c.ads_count ?? 0) > 0 && (
                                                        <span className="font-sans">{c.ads_count} iklan</span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="py-3 px-3 whitespace-nowrap">
                                                <span
                                                    title={c.effective_status || c.status}
                                                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${statusBadgeClass(statusInfo.tone)}`}
                                                >
                                                    {statusInfo.label}
                                                </span>
                                            </td>
                                            <td
                                                className="py-3 px-3 text-[var(--md-sys-color-on-surface-variant)] font-medium whitespace-nowrap"
                                                title={c.objective || 'OUTCOME_ENGAGEMENT'}
                                            >
                                                {resolveObjectiveLabel(c.objective)}
                                            </td>
                                            <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] whitespace-nowrap">
                                                <div className="font-semibold">
                                                    {dailyAmt !== null
                                                        ? `Harian ${formatMoney(dailyAmt)}`
                                                        : lifeAmt !== null
                                                          ? `Total ${formatMoney(lifeAmt)}`
                                                          : '-'}
                                                </div>
                                                {remAmt !== null && (
                                                    <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                                        Sisa {formatMoney(remAmt)}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-3 px-3 text-right sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)] whitespace-nowrap">
                                                {cMetrics ? formatMoney(cMetrics.spend) : '-'}
                                            </td>
                                            <td className="py-3 px-3 text-right sparc-code-id tabular-nums whitespace-nowrap">
                                                <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                    {cMetrics
                                                        ? cMetrics.reach > 0
                                                            ? cMetrics.reach.toLocaleString('id-ID')
                                                            : '-'
                                                        : '-'}
                                                </div>
                                                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                                    {cMetrics
                                                        ? `${cMetrics.impressions.toLocaleString('id-ID')} impresi`
                                                        : ''}
                                                </div>
                                            </td>
                                            <td className="py-3 px-4 text-right sparc-code-id tabular-nums whitespace-nowrap">
                                                <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                    {cMetrics ? cMetrics.clicks.toLocaleString('id-ID') : '-'}
                                                </div>
                                                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                                    {cMetrics ? `${formatDecimalId(cMetrics.ctr)}% CTR` : ''}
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
        </div>
    );
};
