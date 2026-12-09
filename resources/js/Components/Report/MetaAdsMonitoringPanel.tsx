import React, { useEffect, useMemo, useState } from 'react';
import { Link } from '@inertiajs/react';
import * as SelectPrimitive from '@radix-ui/react-select';
import {
    AlertCircle,
    Calendar,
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
    MetaAdMetrics,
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
    adsDateFrom?: string;
    adsDateTo?: string;
    onChangeDatePreset: (preset: string) => void;
    onChangeDateRange?: (dateFrom: string, dateTo: string) => void;
    adsPlacementScope: string;
    onChangePlacementScope: (scope: string) => void;
    onSyncAds: (
        overrideAccountId?: string,
        overridePreset?: string,
        overrideRange?: { dateFrom: string; dateTo: string }
    ) => void;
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

const PLATFORM_SHORT_LABELS: Record<string, string> = {
    instagram: 'IG',
    facebook: 'FB',
    audience_network: 'AN',
    messenger: 'MSG',
    whatsapp: 'WA',
    threads: 'Threads',
    oculus: 'Quest',
    unknown: 'Lainnya',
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

function formatPlatformShortLabel(raw: string): string {
    const key = raw.trim().toLowerCase();
    return PLATFORM_SHORT_LABELS[key] || formatPlatformName(key);
}

function resolveCampaignPlatforms(campaign: MetaAdCampaign): string[] {
    const seen = new Set<string>();
    const platforms: string[] = [];
    const pushPlatform = (raw: string) => {
        const key = raw.trim().toLowerCase();
        if (key && !seen.has(key)) {
            seen.add(key);
            platforms.push(key);
        }
    };

    campaign.target_platforms?.forEach(pushPlatform);
    if (campaign.platform_metrics) {
        Object.keys(campaign.platform_metrics).forEach(pushPlatform);
    }
    if (campaign.targets_instagram) {
        pushPlatform('instagram');
    }
    return platforms;
}

function resolveCampaignMetrics(campaign: MetaAdCampaign, platformScope: string): MetaAdMetrics | null {
    if (platformScope === 'all') {
        return campaign.metrics ?? null;
    }
    const normalized = platformScope.toLowerCase();
    const mapped = campaign.platform_metrics?.[normalized] ?? null;
    if (mapped) {
        return mapped;
    }
    if (normalized === 'instagram') {
        return campaign.ig_metrics ?? null;
    }
    return null;
}

function campaignMatchesPlatform(campaign: MetaAdCampaign, platformScope: string): boolean {
    if (platformScope === 'all') {
        return true;
    }
    const normalized = platformScope.toLowerCase();
    if (campaign.platform_metrics && campaign.platform_metrics[normalized]) {
        return true;
    }
    if (campaign.target_platforms?.some((p) => p.trim().toLowerCase() === normalized)) {
        return true;
    }
    if (normalized === 'instagram') {
        return (
            (campaign.ig_metrics !== null && campaign.ig_metrics !== undefined) ||
            Boolean(campaign.targets_instagram || (campaign.ads_count ?? 0) > 0)
        );
    }
    return false;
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

const MONTH_OPTIONS: Array<{ value: string; label: string; shortLabel: string }> = [
    { value: '01', label: 'Januari', shortLabel: 'Jan' },
    { value: '02', label: 'Februari', shortLabel: 'Feb' },
    { value: '03', label: 'Maret', shortLabel: 'Mar' },
    { value: '04', label: 'April', shortLabel: 'Apr' },
    { value: '05', label: 'Mei', shortLabel: 'Mei' },
    { value: '06', label: 'Juni', shortLabel: 'Jun' },
    { value: '07', label: 'Juli', shortLabel: 'Jul' },
    { value: '08', label: 'Agustus', shortLabel: 'Agu' },
    { value: '09', label: 'September', shortLabel: 'Sep' },
    { value: '10', label: 'Oktober', shortLabel: 'Okt' },
    { value: '11', label: 'November', shortLabel: 'Nov' },
    { value: '12', label: 'Desember', shortLabel: 'Des' },
];

function toIsoDate(year: number, monthOneBased: number, day: number): string {
    return `${year}-${String(monthOneBased).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function daysInMonth(year: number, monthOneBased: number): number {
    return new Date(year, monthOneBased, 0).getDate();
}

function computeMetaDateBounds(): {
    todayIso: string;
    earliestIso: string;
    currentYear: number;
    currentMonth: string;
    years: string[];
} {
    const now = new Date();
    const curY = now.getFullYear();
    const curM = now.getMonth() + 1;
    const curD = now.getDate();
    const todayIso = toIsoDate(curY, curM, curD);

    const totalMonths = curY * 12 + (curM - 1) - 37;
    const minY = Math.floor(totalMonths / 12);
    const minM = (totalMonths % 12) + 1;
    const minD = Math.min(curD, daysInMonth(minY, minM));
    const earliestIso = toIsoDate(minY, minM, minD);

    const years: string[] = [];
    for (let y = curY; y >= minY; y -= 1) {
        years.push(String(y));
    }

    return {
        todayIso,
        earliestIso,
        currentYear: curY,
        currentMonth: String(curM).padStart(2, '0'),
        years,
    };
}

function formatIndonesianDateShort(isoDate?: string | null): string {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
        return isoDate || '';
    }
    const [y, m, d] = isoDate.split('-');
    const monthMeta = MONTH_OPTIONS[Number(m) - 1];
    return `${d} ${monthMeta?.shortLabel ?? m} ${y}`;
}

function formatCustomRangeDisplay(from?: string | null, to?: string | null): string {
    if (!from || !to) {
        return 'Rentang Tanggal Kustom';
    }
    if (from === to) {
        return formatIndonesianDateShort(from);
    }
    return `${formatIndonesianDateShort(from)} s/d ${formatIndonesianDateShort(to)}`;
}

function formatCustomTriggerSuffix(from?: string | null, to?: string | null): string {
    if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return 'Pilih Tanggal, Bulan & Tahun…';
    }
    const [y1, m1, d1] = from.split('-');
    const [y2, m2, d2] = to.split('-');
    const mName1 = MONTH_OPTIONS[Number(m1) - 1]?.shortLabel ?? m1;
    const mName2 = MONTH_OPTIONS[Number(m2) - 1]?.shortLabel ?? m2;
    if (from === to) {
        return `Kustom (${d1} ${mName1} ${y1})`;
    }
    if (y1 === y2 && m1 === m2) {
        return `Kustom (${d1} - ${d2} ${mName1} ${y1})`;
    }
    if (y1 === y2) {
        return `Kustom (${d1} ${mName1} - ${d2} ${mName2} ${y1})`;
    }
    return `Kustom (${d1} ${mName1} ${y1} - ${d2} ${mName2} ${y2})`;
}

function inferMonthYearFromRange(
    from: string,
    to: string,
    todayIso: string,
    earliestIso: string,
    fallbackYear: string
): { month: string; year: string } {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return { month: 'manual', year: fallbackYear };
    }
    const [y1, m1, d1] = from.split('-');
    const [y2, m2, d2] = to.split('-');
    if (y1 !== y2) {
        return { month: 'manual', year: y1 };
    }
    const lastDayOfM2 = String(daysInMonth(Number(y1), Number(m2))).padStart(2, '0');
    const isFullYearStart = (m1 === '01' && d1 === '01') || from === earliestIso;
    const isFullYearEnd = (m2 === '12' && d2 === '31') || to === todayIso;
    if (isFullYearStart && isFullYearEnd && m1 !== m2) {
        return { month: 'full_year', year: y1 };
    }
    if (m1 === m2 && (d1 === '01' || from === earliestIso) && (d2 === lastDayOfM2 || to === todayIso)) {
        return { month: m1, year: y1 };
    }
    return { month: 'manual', year: y1 };
}

function buildRangeForMonthYear(
    month: string,
    year: string,
    todayIso: string,
    earliestIso: string
): { from: string; to: string } {
    const numericYear = Number(year);
    let from = `${year}-01-01`;
    let to = `${year}-12-31`;

    if (month !== 'full_year' && /^\d{2}$/.test(month)) {
        const numericMonth = Number(month);
        const lastDay = daysInMonth(numericYear, numericMonth);
        from = toIsoDate(numericYear, numericMonth, 1);
        to = toIsoDate(numericYear, numericMonth, lastDay);
    }

    if (to > todayIso) {
        to = todayIso;
    }
    if (from < earliestIso && to >= earliestIso) {
        from = earliestIso;
    }
    if (from > to) {
        from = to;
    }

    return { from, to };
}

interface ToolbarSelectOption {
    value: string;
    label: string;
    separatorBefore?: boolean;
}

interface ToolbarSelectProps {
    ariaLabel: string;
    value: string;
    options: ToolbarSelectOption[];
    disabled?: boolean;
    align?: 'start' | 'end';
    onValueChange: (nextValue: string) => void;
    className?: string;
}

const ToolbarSelect: React.FC<ToolbarSelectProps> = ({
    ariaLabel,
    value,
    options,
    disabled = false,
    align = 'end',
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
                align={align}
                className="z-50 min-w-[var(--radix-select-trigger-width)] max-w-[320px] max-h-[320px] overflow-y-auto rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-2)] p-1 text-xs text-[var(--md-sys-color-on-surface)]"
            >
                <SelectPrimitive.Viewport>
                    {options.map((opt) => (
                        <React.Fragment key={opt.value}>
                            {opt.separatorBefore && (
                                <SelectPrimitive.Separator className="h-px my-1 bg-[var(--md-sys-color-outline-variant)]" />
                            )}
                            <SelectPrimitive.Item
                                value={opt.value}
                                className="relative flex items-center justify-between gap-3 rounded-md py-2 pl-2.5 pr-8 text-xs font-medium text-[var(--md-sys-color-on-surface)] outline-none cursor-pointer select-none data-[highlighted]:bg-[var(--md-sys-color-surface-container)] data-[state=checked]:text-[var(--md-sys-color-primary)] data-[state=checked]:font-semibold"
                            >
                                <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                                <SelectPrimitive.ItemIndicator className="absolute right-2 inline-flex items-center">
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                </SelectPrimitive.ItemIndicator>
                            </SelectPrimitive.Item>
                        </React.Fragment>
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
    adsDateFrom = '',
    adsDateTo = '',
    onChangeDatePreset,
    onChangeDateRange,
    adsPlacementScope,
    onChangePlacementScope,
    onSyncAds,
}) => {
    const dateBounds = useMemo(() => computeMetaDateBounds(), []);
    const [campaignQuery, setCampaignQuery] = useState('');
    const [campaignStatusFilter, setCampaignStatusFilter] = useState<'all' | 'active' | 'other'>('all');
    const [isCustomEditorOpen, setIsCustomEditorOpen] = useState(
        () => adsDatePreset === 'custom' && (!adsDateFrom || !adsDateTo)
    );
    const [draftFrom, setDraftFrom] = useState(() =>
        adsDateFrom || toIsoDate(dateBounds.currentYear, Number(dateBounds.currentMonth), 1)
    );
    const [draftTo, setDraftTo] = useState(() => adsDateTo || dateBounds.todayIso);
    const [customRangeError, setCustomRangeError] = useState<string | null>(null);

    useEffect(() => {
        if (adsDateFrom && adsDateTo) {
            setDraftFrom(adsDateFrom);
            setDraftTo(adsDateTo);
        }
    }, [adsDateFrom, adsDateTo]);

    const { month: draftMonth, year: draftYear } = useMemo(
        () =>
            inferMonthYearFromRange(
                draftFrom,
                draftTo,
                dateBounds.todayIso,
                dateBounds.earliestIso,
                String(dateBounds.currentYear)
            ),
        [draftFrom, draftTo, dateBounds.todayIso, dateBounds.earliestIso, dateBounds.currentYear]
    );

    const adsData: MetaAdsData | null | undefined = igAccount?.adsData;
    const summary = adsData?.summary;
    const activeAccount = adsData?.active_account ?? null;
    const accounts = adsData?.accounts ?? [];

    const currency = activeAccount?.currency || 'IDR';
    const currencyOffset =
        activeAccount?.currency_offset ??
        (ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 1 : 100);

    const igAdsList = adsData?.ig_ads ?? [];
    const igBoostMediaList = adsData?.ig_boost_media ?? [];
    const platformBreakdown = adsData?.platform_breakdown ?? [];
    const allCampaigns = adsData?.campaigns ?? [];
    const hasIgBreakdown = Boolean(summary?.has_ig_breakdown);

    const platformBreakdownByKey = useMemo(() => {
        const map = new Map<string, (typeof platformBreakdown)[number]>();
        platformBreakdown.forEach((item) => {
            const key = item.platform.trim().toLowerCase();
            if (key && !map.has(key)) {
                map.set(key, item);
            }
        });
        return map;
    }, [platformBreakdown]);

    const placementOptions = useMemo<ToolbarSelectOption[]>(() => {
        const seen = new Set<string>();
        const platforms: string[] = [];

        platformBreakdown.forEach((item) => {
            const key = item.platform.trim().toLowerCase();
            if (key && !seen.has(key)) {
                seen.add(key);
                platforms.push(key);
            }
        });

        const extraPlatforms: string[] = [];
        allCampaigns.forEach((c) => {
            resolveCampaignPlatforms(c).forEach((key) => {
                if (!seen.has(key)) {
                    seen.add(key);
                    extraPlatforms.push(key);
                }
            });
        });
        extraPlatforms.sort();

        if (hasIgBreakdown && !seen.has('instagram')) {
            seen.add('instagram');
            platforms.push('instagram');
        }

        const orderedPlatforms = [...platforms, ...extraPlatforms];
        return [
            { value: 'all', label: 'Semua Penempatan' },
            ...orderedPlatforms.map((key, idx) => ({
                value: key,
                label: formatPlatformName(key),
                separatorBefore: idx === 0,
            })),
        ];
    }, [platformBreakdown, allCampaigns, hasIgBreakdown]);

    const requestedPlatformKey = (adsPlacementScope || 'all').trim().toLowerCase() || 'all';
    const isRequestedPlatformAvailable =
        requestedPlatformKey === 'all' ||
        placementOptions.some((opt) => opt.value === requestedPlatformKey);
    const effectivePlatformScope = isRequestedPlatformAvailable ? requestedPlatformKey : 'all';
    const isPlatformFiltered = effectivePlatformScope !== 'all';
    const selectedPlatformEntry = isPlatformFiltered
        ? platformBreakdownByKey.get(effectivePlatformScope) ?? null
        : null;
    const activeScopeLabel = isPlatformFiltered
        ? formatPlatformName(effectivePlatformScope)
        : 'Semua penempatan';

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

    const activeMetricsSnapshot = useMemo(() => {
        if (!isPlatformFiltered) {
            return {
                spend: summary?.total_spend ?? 0,
                impressions: summary?.total_impressions ?? 0,
                reach: summary?.total_reach ?? 0,
                clicks: summary?.total_clicks ?? 0,
                inlineLinkClicks: summary?.total_inline_link_clicks ?? 0,
                ctr: summary?.avg_ctr ?? 0,
                cpc: summary?.avg_cpc ?? 0,
                cpm: summary?.avg_cpm ?? 0,
            };
        }
        if (selectedPlatformEntry) {
            return {
                spend: selectedPlatformEntry.spend ?? 0,
                impressions: selectedPlatformEntry.impressions ?? 0,
                reach: selectedPlatformEntry.reach ?? 0,
                clicks: selectedPlatformEntry.clicks ?? 0,
                inlineLinkClicks: selectedPlatformEntry.inline_link_clicks ?? 0,
                ctr: selectedPlatformEntry.ctr ?? 0,
                cpc: selectedPlatformEntry.cpc ?? 0,
                cpm: selectedPlatformEntry.cpm ?? 0,
            };
        }
        if (effectivePlatformScope === 'instagram' && hasIgBreakdown) {
            return {
                spend: summary?.ig_spend ?? 0,
                impressions: summary?.ig_impressions ?? 0,
                reach: summary?.ig_reach ?? 0,
                clicks: summary?.ig_clicks ?? 0,
                inlineLinkClicks: summary?.ig_inline_link_clicks ?? 0,
                ctr: summary?.ig_ctr ?? 0,
                cpc: summary?.ig_cpc ?? 0,
                cpm: summary?.ig_cpm ?? 0,
            };
        }
        return {
            spend: 0,
            impressions: 0,
            reach: 0,
            clicks: 0,
            inlineLinkClicks: 0,
            ctr: 0,
            cpc: 0,
            cpm: 0,
        };
    }, [isPlatformFiltered, selectedPlatformEntry, effectivePlatformScope, hasIgBreakdown, summary]);

    const activePresetKey = summary?.date_preset || adsDatePreset;
    const activePresetLabel =
        activePresetKey === 'custom'
            ? formatCustomRangeDisplay(summary?.date_from || adsDateFrom, summary?.date_to || adsDateTo)
            : DATE_PRESET_LABELS[activePresetKey] || activePresetKey;

    const totalIgAccountReach = igAccount?.accountInsights?.reach_28d ?? 0;
    const paidIgReach = hasIgBreakdown ? (summary?.ig_reach ?? 0) : (summary?.total_reach ?? 0);
    const paidIgImpressions = hasIgBreakdown ? (summary?.ig_impressions ?? 0) : (summary?.total_impressions ?? 0);
    const isPeriodMismatched = Boolean(summary?.date_preset && summary.date_preset !== 'last_28d');
    const canEstimateOrganicSplit =
        totalIgAccountReach > 0 && paidIgReach > 0 && !isPeriodMismatched;

    const estimatedOrganicReach = Math.max(0, totalIgAccountReach - paidIgReach);
    const reachDenominator = Math.max(1, estimatedOrganicReach + paidIgReach);
    const organicReachPct = Math.round((estimatedOrganicReach / reachDenominator) * 100);
    const paidReachPct = Math.max(0, 100 - organicReachPct);

    const breakdownTotalSpend = useMemo(
        () => platformBreakdown.reduce((sum, item) => sum + (item.spend || 0), 0),
        [platformBreakdown]
    );

    const hasCampaignPlatformBreakdown = useMemo(
        () => allCampaigns.some((c) => c.platform_metrics !== undefined || c.target_platforms !== undefined),
        [allCampaigns]
    );

    const needsCampaignResyncForPlatform =
        isPlatformFiltered &&
        effectivePlatformScope !== 'instagram' &&
        allCampaigns.length > 0 &&
        !hasCampaignPlatformBreakdown;

    const scopedCampaigns = useMemo(() => {
        if (!isPlatformFiltered) {
            return allCampaigns;
        }
        if (needsCampaignResyncForPlatform) {
            return [];
        }
        return allCampaigns.filter((c) => campaignMatchesPlatform(c, effectivePlatformScope));
    }, [allCampaigns, isPlatformFiltered, effectivePlatformScope, needsCampaignResyncForPlatform]);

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
                const aSpend = resolveCampaignMetrics(a, effectivePlatformScope)?.spend ?? 0;
                const bSpend = resolveCampaignMetrics(b, effectivePlatformScope)?.spend ?? 0;
                return bSpend - aSpend;
            });
    }, [scopedCampaigns, campaignQuery, campaignStatusFilter, effectivePlatformScope]);

    const scopedActionStats = useMemo(() => {
        if (!isPlatformFiltered) {
            if (platformBreakdown.length > 0) {
                return platformBreakdown.reduce(
                    (acc, item) => ({
                        engagements: acc.engagements + (item.post_engagement ?? 0),
                        likes: acc.likes + (item.likes ?? 0),
                        comments: acc.comments + (item.comments ?? 0),
                        saves: acc.saves + (item.saves ?? 0),
                        shares: acc.shares + (item.shares ?? 0),
                        videoViews: acc.videoViews + (item.video_views ?? 0),
                        profileVisits: acc.profileVisits + (item.profile_visits ?? 0),
                        messagingStarted: acc.messagingStarted + (item.messaging_started ?? 0),
                    }),
                    {
                        engagements: 0,
                        likes: 0,
                        comments: 0,
                        saves: 0,
                        shares: 0,
                        videoViews: 0,
                        profileVisits: 0,
                        messagingStarted: 0,
                    }
                );
            }
            return {
                engagements: summary?.ig_engagements ?? 0,
                likes: summary?.ig_likes ?? 0,
                comments: summary?.ig_comments ?? 0,
                saves: summary?.ig_saves ?? 0,
                shares: summary?.ig_shares ?? 0,
                videoViews: 0,
                profileVisits: summary?.ig_profile_visits ?? 0,
                messagingStarted: summary?.ig_messaging_started ?? 0,
            };
        }

        if (selectedPlatformEntry) {
            const isIg = effectivePlatformScope === 'instagram';
            return {
                engagements: selectedPlatformEntry.post_engagement ?? 0,
                likes: selectedPlatformEntry.likes ?? 0,
                comments: selectedPlatformEntry.comments ?? 0,
                saves: selectedPlatformEntry.saves ?? 0,
                shares: selectedPlatformEntry.shares ?? 0,
                videoViews: selectedPlatformEntry.video_views ?? 0,
                profileVisits:
                    selectedPlatformEntry.profile_visits ?? (isIg ? (summary?.ig_profile_visits ?? 0) : 0),
                messagingStarted: selectedPlatformEntry.messaging_started ?? 0,
            };
        }

        if (effectivePlatformScope === 'instagram' && hasIgBreakdown) {
            return {
                engagements: summary?.ig_engagements ?? 0,
                likes: summary?.ig_likes ?? 0,
                comments: summary?.ig_comments ?? 0,
                saves: summary?.ig_saves ?? 0,
                shares: summary?.ig_shares ?? 0,
                videoViews: 0,
                profileVisits: summary?.ig_profile_visits ?? 0,
                messagingStarted: summary?.ig_messaging_started ?? 0,
            };
        }

        return {
            engagements: 0,
            likes: 0,
            comments: 0,
            saves: 0,
            shares: 0,
            videoViews: 0,
            profileVisits: 0,
            messagingStarted: 0,
        };
    }, [isPlatformFiltered, platformBreakdown, selectedPlatformEntry, effectivePlatformScope, hasIgBreakdown, summary]);

    const showIgProfileSlot =
        effectivePlatformScope === 'instagram' || (!isPlatformFiltered && platformBreakdown.length === 0);

    const scopedInteractionMetrics = [
        { key: 'engagements', label: 'Interaksi Post', value: scopedActionStats.engagements, lead: true },
        { key: 'likes', label: 'Suka', value: scopedActionStats.likes, lead: false },
        { key: 'comments', label: 'Komentar', value: scopedActionStats.comments, lead: false },
        { key: 'saves', label: 'Simpan', value: scopedActionStats.saves, lead: false },
        { key: 'shares', label: 'Bagikan', value: scopedActionStats.shares, lead: false },
        showIgProfileSlot
            ? { key: 'profile_visits', label: 'Kunjungan Profil', value: scopedActionStats.profileVisits, lead: false }
            : { key: 'video_views', label: 'Tayangan Video', value: scopedActionStats.videoViews, lead: false },
    ];

    const hasAnyScopedInteraction =
        scopedInteractionMetrics.some((m) => m.value > 0) || scopedActionStats.messagingStarted > 0;
    const showMidAnalyticsRow = hasIgBreakdown || platformBreakdown.length > 0 || hasAnyScopedInteraction;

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

    const datePresetOptions: ToolbarSelectOption[] = useMemo(
        () => [
            { value: 'last_7d', label: '7 Hari Terakhir' },
            { value: 'last_28d', label: '28 Hari Terakhir (Sesuai IG)' },
            { value: 'last_30d', label: '30 Hari Terakhir' },
            { value: 'last_90d', label: '90 Hari Terakhir' },
            { value: 'this_month', label: 'Bulan Ini' },
            { value: 'last_month', label: 'Bulan Lalu' },
            { value: 'maximum', label: 'Sepanjang Waktu' },
            {
                value: 'custom',
                label:
                    adsDatePreset === 'custom'
                        ? formatCustomTriggerSuffix(
                              adsDateFrom || summary?.date_from,
                              adsDateTo || summary?.date_to
                          )
                        : 'Pilih Tanggal, Bulan & Tahun…',
                separatorBefore: true,
            },
        ],
        [adsDatePreset, adsDateFrom, adsDateTo, summary?.date_from, summary?.date_to]
    );

    const monthSelectOptions: ToolbarSelectOption[] = useMemo(
        () => [
            ...(draftMonth === 'manual' ? [{ value: 'manual', label: 'Rentang Tanggal Bebas' }] : []),
            { value: 'full_year', label: 'Setahun Penuh (Jan - Des)' },
            ...MONTH_OPTIONS.map((m) => ({
                value: m.value,
                label: m.label,
                separatorBefore: m.value === '01',
            })),
        ],
        [draftMonth]
    );

    const yearSelectOptions: ToolbarSelectOption[] = useMemo(
        () => dateBounds.years.map((y) => ({ value: y, label: y })),
        [dateBounds.years]
    );

    const validateCustomRange = (from: string, to: string): string | null => {
        if (!from || !to) {
            return 'Pilih tanggal mulai dan tanggal akhir terlebih dahulu.';
        }
        if (from > to) {
            return 'Tanggal akhir harus sama atau setelah tanggal mulai.';
        }
        if (from < dateBounds.earliestIso) {
            return `Tanggal mulai paling awal yang didukung Meta Ads adalah ${formatIndonesianDateShort(dateBounds.earliestIso)} (batas 37 bulan).`;
        }
        if (to > dateBounds.todayIso) {
            return `Tanggal akhir tidak boleh melebihi hari ini (${formatIndonesianDateShort(dateBounds.todayIso)}).`;
        }
        return null;
    };

    const handleOpenCustomEditor = () => {
        setCustomRangeError(null);
        const seedFrom =
            adsDateFrom ||
            summary?.date_from ||
            toIsoDate(dateBounds.currentYear, Number(dateBounds.currentMonth), 1);
        const seedTo = adsDateTo || summary?.date_to || dateBounds.todayIso;
        setDraftFrom(seedFrom);
        setDraftTo(seedTo);
        setIsCustomEditorOpen(true);
    };

    const handleCloseCustomEditor = () => {
        setCustomRangeError(null);
        setIsCustomEditorOpen(false);
        if (adsDatePreset === 'custom' && summary?.date_preset && summary.date_preset !== 'custom') {
            onChangeDatePreset(summary.date_preset);
        } else if (adsDatePreset === 'custom' && !adsDateFrom && !summary?.date_from) {
            onChangeDatePreset('last_28d');
        }
    };

    const handleApplyCustomRange = () => {
        const err = validateCustomRange(draftFrom, draftTo);
        if (err) {
            setCustomRangeError(err);
            return;
        }
        setCustomRangeError(null);
        onChangeDatePreset('custom');
        onChangeDateRange?.(draftFrom, draftTo);
        setIsCustomEditorOpen(false);
        onSyncAds(undefined, 'custom', { dateFrom: draftFrom, dateTo: draftTo });
    };

    const handleQuickSyncClick = () => {
        if (adsDatePreset === 'custom') {
            const err = validateCustomRange(draftFrom, draftTo);
            if (err) {
                setCustomRangeError(err);
                setIsCustomEditorOpen(true);
                return;
            }
            onSyncAds(undefined, 'custom', { dateFrom: draftFrom, dateTo: draftTo });
            return;
        }
        onSyncAds();
    };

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
                            onClick={handleQuickSyncClick}
                            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 sm:h-9"
                        >
                            {isSyncingAds ? 'Menyinkronkan…' : 'Tarik Data Iklan Meta'}
                        </Button>
                    </div>
                </div>

                {/* Integrated Filter Toolbar */}
                <div
                    className={`px-4 sm:px-5 py-3 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] dark:bg-[var(--md-sys-color-surface-container-high)]/35 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                        isCustomEditorOpen ? '' : 'rounded-b-xl'
                    }`}
                >
                    <div className="flex items-center min-w-0">
                        {placementOptions.length > 1 ? (
                            <ToolbarSelect
                                ariaLabel="Cakupan penempatan iklan"
                                align="start"
                                value={effectivePlatformScope}
                                options={placementOptions}
                                disabled={isSyncingAds}
                                onValueChange={onChangePlacementScope}
                                className="w-full sm:w-auto min-w-[188px]"
                            />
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
                                    if (adsDatePreset === 'custom' && adsDateFrom && adsDateTo) {
                                        onSyncAds(nextVal, 'custom', { dateFrom: adsDateFrom, dateTo: adsDateTo });
                                    } else {
                                        const safePreset = adsDatePreset === 'custom' ? 'last_30d' : adsDatePreset;
                                        onSyncAds(nextVal, safePreset);
                                    }
                                }}
                                className="w-full sm:w-auto sm:max-w-[260px]"
                            />
                        )}

                        <ToolbarSelect
                            ariaLabel="Periode Data Iklan Meta"
                            value={adsDatePreset}
                            options={datePresetOptions}
                            disabled={isSyncingAds}
                            onValueChange={(nextPreset) => {
                                if (nextPreset === 'custom') {
                                    onChangeDatePreset('custom');
                                    handleOpenCustomEditor();
                                    return;
                                }
                                setCustomRangeError(null);
                                setIsCustomEditorOpen(false);
                                onChangeDatePreset(nextPreset);
                                onSyncAds(undefined, nextPreset);
                            }}
                            className="w-full sm:w-auto min-w-[168px]"
                        />

                        <button
                            type="button"
                            aria-expanded={isCustomEditorOpen}
                            aria-controls="meta-ads-custom-period-bar"
                            disabled={isSyncingAds}
                            onClick={() => {
                                if (isCustomEditorOpen) {
                                    handleCloseCustomEditor();
                                } else {
                                    handleOpenCustomEditor();
                                }
                            }}
                            className={`inline-flex items-center justify-center gap-1.5 h-11 sm:h-9 px-3 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed transition-[border-color,background-color,color] duration-150 ${focusClass} ${
                                isCustomEditorOpen || adsDatePreset === 'custom'
                                    ? 'bg-[var(--md-sys-color-primary-container)]/60 border-[var(--md-sys-color-primary)]/50 text-[var(--md-sys-color-on-primary-container)]'
                                    : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)]'
                            }`}
                        >
                            <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Atur Tanggal</span>
                        </button>
                    </div>
                </div>

                {/* Custom Date, Month & Year Picker Bar */}
                {isCustomEditorOpen && (
                    <div
                        id="meta-ads-custom-period-bar"
                        className="px-4 sm:px-5 py-3.5 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-b-xl space-y-3"
                    >
                        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-end gap-3 min-w-0">
                                <div className="space-y-1 min-w-0">
                                    <span className="block text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                        Bulan
                                    </span>
                                    <ToolbarSelect
                                        ariaLabel="Pilih bulan iklan Meta"
                                        value={draftMonth}
                                        options={monthSelectOptions}
                                        align="start"
                                        disabled={isSyncingAds}
                                        onValueChange={(nextMonth) => {
                                            if (nextMonth === 'manual') {
                                                return;
                                            }
                                            const { from, to } = buildRangeForMonthYear(
                                                nextMonth,
                                                draftYear,
                                                dateBounds.todayIso,
                                                dateBounds.earliestIso
                                            );
                                            setDraftFrom(from);
                                            setDraftTo(to);
                                            setCustomRangeError(
                                                from < dateBounds.earliestIso
                                                    ? `Bulan yang dipilih berada sebelum batas 37 bulan Meta Ads (${formatIndonesianDateShort(dateBounds.earliestIso)}).`
                                                    : null
                                            );
                                        }}
                                        className="w-full sm:min-w-[165px]"
                                    />
                                </div>

                                <div className="space-y-1 min-w-0">
                                    <span className="block text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                        Tahun
                                    </span>
                                    <ToolbarSelect
                                        ariaLabel="Pilih tahun iklan Meta"
                                        value={draftYear}
                                        options={yearSelectOptions}
                                        align="start"
                                        disabled={isSyncingAds}
                                        onValueChange={(nextYear) => {
                                            if (draftMonth !== 'manual') {
                                                const { from, to } = buildRangeForMonthYear(
                                                    draftMonth,
                                                    nextYear,
                                                    dateBounds.todayIso,
                                                    dateBounds.earliestIso
                                                );
                                                setDraftFrom(from);
                                                setDraftTo(to);
                                                setCustomRangeError(
                                                    from < dateBounds.earliestIso
                                                        ? `Periode yang dipilih berada sebelum batas 37 bulan Meta Ads (${formatIndonesianDateShort(dateBounds.earliestIso)}).`
                                                        : null
                                                );
                                                return;
                                            }
                                            setCustomRangeError(null);
                                            const shiftYear = (iso: string, fallbackMonth: number, fallbackDay: number): string => {
                                                const m = Number(iso.slice(5, 7)) || fallbackMonth;
                                                const d = Number(iso.slice(8, 10)) || fallbackDay;
                                                return toIsoDate(Number(nextYear), m, Math.min(d, daysInMonth(Number(nextYear), m)));
                                            };
                                            const nextFrom = shiftYear(draftFrom, 1, 1);
                                            let nextTo = shiftYear(draftTo, 12, 31);
                                            if (nextTo > dateBounds.todayIso) {
                                                nextTo = dateBounds.todayIso;
                                            }
                                            setDraftFrom(nextFrom > nextTo ? nextTo : nextFrom);
                                            setDraftTo(nextTo);
                                        }}
                                        className="w-full sm:min-w-[96px]"
                                    />
                                </div>

                                <div className="sm:col-span-2 space-y-1 min-w-0">
                                    <span className="block text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                        Rentang tanggal bebas (tanggal, bulan, tahun)
                                    </span>
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                        <input
                                            type="date"
                                            aria-label="Tanggal mulai iklan Meta"
                                            value={draftFrom}
                                            min={dateBounds.earliestIso}
                                            max={draftTo || dateBounds.todayIso}
                                            disabled={isSyncingAds}
                                            onChange={(e) => {
                                                setCustomRangeError(null);
                                                setDraftFrom(e.target.value);
                                            }}
                                            className={`h-11 sm:h-9 px-3 rounded-lg text-xs tabular-nums bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)] cursor-pointer w-full sm:w-auto ${focusClass}`}
                                        />
                                        <span className="text-xs text-[var(--md-sys-color-on-surface-variant)] self-center hidden sm:inline">
                                            s/d
                                        </span>
                                        <input
                                            type="date"
                                            aria-label="Tanggal akhir iklan Meta"
                                            value={draftTo}
                                            min={draftFrom || dateBounds.earliestIso}
                                            max={dateBounds.todayIso}
                                            disabled={isSyncingAds}
                                            onChange={(e) => {
                                                setCustomRangeError(null);
                                                setDraftTo(e.target.value);
                                            }}
                                            className={`h-11 sm:h-9 px-3 rounded-lg text-xs tabular-nums bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)] cursor-pointer w-full sm:w-auto ${focusClass}`}
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={isSyncingAds}
                                    onClick={handleCloseCustomEditor}
                                    className="min-h-[44px] sm:min-h-0 sm:h-9 px-3"
                                >
                                    Tutup
                                </Button>
                                <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    isLoading={isSyncingAds}
                                    disabled={!igAccount?.connected}
                                    onClick={handleApplyCustomRange}
                                    className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 sm:h-9 px-4"
                                >
                                    Terapkan
                                </Button>
                            </div>
                        </div>

                        {customRangeError ? (
                            <p role="alert" className="text-xs font-medium text-[var(--md-sys-color-error)]">
                                {customRangeError}
                            </p>
                        ) : (
                            <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                Pilih bulan dan tahun untuk ringkasan bulanan atau tahunan, atau ubah tanggal mulai dan akhir secara bebas (riwayat Meta Ads tersedia mulai {formatIndonesianDateShort(dateBounds.earliestIso)}).
                            </p>
                        )}
                    </div>
                )}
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
                                {activeScopeLabel}
                            </span>
                        </div>
                        <div className="text-2xl sm:text-[1.75rem] font-bold tracking-tight sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] leading-tight break-words">
                            {formatMoney(activeMetricsSnapshot.spend)}
                        </div>
                        <div className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                            Periode: {activePresetLabel}
                        </div>
                    </div>

                    {/* Impressions & Reach */}
                    <div className="xl:col-span-3 p-4 sm:p-5 border-t sm:border-t-0 sm:border-l border-[var(--md-sys-color-outline-variant)] space-y-1.5 min-w-0">
                        <div className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                            Impresi {isPlatformFiltered ? `(${activeScopeLabel})` : ''}
                        </div>
                        <div className="text-xl sm:text-2xl font-bold tracking-tight sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] leading-tight">
                            {activeMetricsSnapshot.impressions.toLocaleString('id-ID')}
                        </div>
                        <div className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            {activeMetricsSnapshot.reach > 0
                                ? `Jangkauan: ${activeMetricsSnapshot.reach.toLocaleString('id-ID')} akun`
                                : activeMetricsSnapshot.impressions > 0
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
                            {activeMetricsSnapshot.clicks.toLocaleString('id-ID')}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            <span>
                                CTR <strong className="font-semibold text-[var(--md-sys-color-on-surface)]">{formatDecimalId(activeMetricsSnapshot.ctr)}%</strong>
                            </span>
                            {activeMetricsSnapshot.inlineLinkClicks > 0 && (
                                <span>Klik tautan: {activeMetricsSnapshot.inlineLinkClicks.toLocaleString('id-ID')}</span>
                            )}
                        </div>
                    </div>

                    {/* Efficiency: CPC & CPM */}
                    <div className="xl:col-span-2 p-4 sm:p-5 border-t sm:border-l xl:border-t-0 border-[var(--md-sys-color-outline-variant)] space-y-1.5 min-w-0">
                        <div className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                            Rata-rata CPC
                        </div>
                        <div className="text-xl sm:text-2xl font-bold tracking-tight sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] leading-tight break-words">
                            {formatMoney(activeMetricsSnapshot.cpc, true)}
                        </div>
                        <div className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                            CPM {formatMoney(activeMetricsSnapshot.cpm, true)}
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
                                    const platKey = pb.platform.trim().toLowerCase();
                                    const isSelectedPlatform =
                                        isPlatformFiltered && platKey === effectivePlatformScope;
                                    const isHighlighted = isPlatformFiltered ? isSelectedPlatform : idx === 0;

                                    return (
                                        <div key={pb.platform} className="space-y-1.5 min-w-0">
                                            <div className="flex items-baseline justify-between gap-3 text-xs min-w-0">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                        {formatPlatformName(pb.platform)}
                                                    </span>
                                                    {isSelectedPlatform && (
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

                    {/* Right: Flat 3x2 Hairline Matrix for Scoped Ad Interactions (No Nested Cards, Zero Clipping) */}
                    <section
                        aria-label={`Aksi dan interaksi iklan ${isPlatformFiltered ? activeScopeLabel : 'Meta'}`}
                        className={`${
                            platformBreakdown.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12'
                        } rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] flex flex-col overflow-hidden min-w-0`}
                    >
                        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--md-sys-color-outline-variant)]">
                            <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                {!isPlatformFiltered && platformBreakdown.length > 0
                                    ? 'Aksi & Interaksi Iklan'
                                    : `Aksi & Interaksi Iklan ${isPlatformFiltered ? activeScopeLabel : 'Instagram'}`}
                            </h3>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                {!isPlatformFiltered && platformBreakdown.length > 0
                                    ? 'Respons audiens lintas semua penempatan Meta Ads'
                                    : `Respons audiens pada iklan berbayar di penempatan ${isPlatformFiltered ? activeScopeLabel : 'Instagram'}`}
                            </p>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-[var(--md-sys-color-outline-variant)] flex-1">
                            {scopedInteractionMetrics.map((metric) => (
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
                            {scopedActionStats.messagingStarted > 0 ? (
                                <span className="tabular-nums">
                                    {effectivePlatformScope === 'instagram'
                                        ? 'Percakapan DM dimulai:'
                                        : 'Percakapan pesan dimulai:'}{' '}
                                    <strong className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                        {scopedActionStats.messagingStarted.toLocaleString('id-ID')}
                                    </strong>
                                </span>
                            ) : showIgProfileSlot ? (
                                <span>
                                    Kunjungan profil tercatat bila iklan memakai tujuan kunjungan profil IG.
                                </span>
                            ) : (
                                <span>
                                    Statistik interaksi untuk cakupan {activeScopeLabel}.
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
                                setCustomRangeError(null);
                                setIsCustomEditorOpen(false);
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
                ) : paidIgReach === 0 && paidIgImpressions > 0 ? (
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
                                {isPlatformFiltered && allCampaigns.length > scopedCampaigns.length
                                    ? ` dari ${allCampaigns.length} total`
                                    : ''}
                            </span>
                        </div>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                            Diurutkan dari pengeluaran tertinggi (
                            {isPlatformFiltered
                                ? `penempatan ${activeScopeLabel}`
                                : 'semua penempatan'}
                            )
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
                                    : needsCampaignResyncForPlatform
                                      ? `Rincian kampanye khusus penempatan ${activeScopeLabel} belum tersimpan di snapshot ini. Klik "Tarik Data Iklan Meta" untuk memperbarui rincian kampanye per platform.`
                                      : allCampaigns.length > 0 && isPlatformFiltered
                                        ? `Tidak ada kampanye dengan penempatan ${activeScopeLabel} pada periode ini.`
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
                                isPlatformFiltered && (
                                    <div className="flex flex-wrap items-center justify-center gap-2">
                                        {needsCampaignResyncForPlatform && igAccount?.connected && (
                                            <Button
                                                type="button"
                                                variant="primary"
                                                size="sm"
                                                isLoading={isSyncingAds}
                                                className="min-h-[44px] sm:min-h-0 sm:h-8"
                                                onClick={handleQuickSyncClick}
                                            >
                                                Perbarui Snapshot
                                            </Button>
                                        )}
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="min-h-[44px] sm:min-h-0 sm:h-8"
                                            onClick={() => onChangePlacementScope('all')}
                                        >
                                            Tampilkan Semua Penempatan
                                        </Button>
                                    </div>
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
                                    const cMetrics = resolveCampaignMetrics(c, effectivePlatformScope);
                                    const cPlatforms = resolveCampaignPlatforms(c);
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
                                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--md-sys-color-on-surface-variant)] sparc-code-id tabular-nums font-normal mt-0.5">
                                                    <span>ID {c.id}</span>
                                                    {cPlatforms.map((plat) => {
                                                        const isMatchedChip = isPlatformFiltered
                                                            ? plat === effectivePlatformScope
                                                            : plat === 'instagram';
                                                        return (
                                                            <span
                                                                key={plat}
                                                                title={formatPlatformName(plat)}
                                                                className={`px-1.5 py-0.5 rounded font-sans font-medium ${
                                                                    isMatchedChip
                                                                        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                                                                        : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]'
                                                                }`}
                                                            >
                                                                {formatPlatformShortLabel(plat)}
                                                            </span>
                                                        );
                                                    })}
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
