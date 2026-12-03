import React, { useEffect, useMemo, useState } from 'react';
import { Link, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertCircle,
    AtSign,
    BarChart3,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Copy,
    DollarSign,
    Download,
    ExternalLink,
    Eye,
    FileSpreadsheet,
    Globe,
    History,
    Layers,
    MapPin,
    Megaphone,
    MousePointerClick,
    PieChart,
    Plus,
    RefreshCw,
    RotateCcw,
    Sparkles,
    TrendingUp,
    Upload,
    Users,
    Video,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { ContentDetailSheet } from '@/Components/ContentDetailSheet';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Select } from '@/Components/UI/Select';
import {
    ContentIdBadge,
    FORMAT_GROUPS,
    normalizeWorkflowStatus,
    PillarTag,
    PlatformChip,
    RoleBadge,
    StatusChip,
    WORKFLOW_STATUS_META,
    type CanonicalWorkflowStatus,
} from '@/Components/UI/Semantics';
import { Tabs } from '@/Components/UI/Tabs';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import { copyToClipboard } from '@/lib/utils';
import {
    runChunkedInstagramSync,
    runMissingInsightsBackfill,
    runQuickNewPostCheck,
    type InstagramSyncMode,
} from '@/lib/instagramSync';
import type {
    SparcContentItem,
    SparcPublication,
    SparcSystemSettings,
    SparcTeamMember,
} from '@/types/sparc';

export interface ReportSummaryPayload {
    kpi: {
        totalSlots: number;
        measuredCount: number;
        unmeasuredCount: number;
        totalReach: number | null;
        totalViews: number | null;
        totalInteractions: number | null;
        avgEr: number | null;
    };
    channels: Array<{ platform: string; posts: number; reach: number }>;
    operational: {
        byStage: Record<string, number>;
        pillars: Record<string, number>;
        overdueCount: number;
        totalItems: number;
        onTimeRate: number;
    };
}

export interface ReportPageProps {
    today?: string;
    contentItems?: SparcContentItem[];
    publications?: SparcPublication[];
    team?: SparcTeamMember[];
    pageTitle?: string;
    instagramSettings?: SparcSystemSettings['instagram'];
    archiveSyncState?: {
        savedCursor: string | null;
        dbIgCount: number;
        igMediaCount: number | null;
        missingInsightsCount: number;
    };
    reportSummary?: ReportSummaryPayload;
    filters?: {
        platform?: string;
        format?: string;
        date_from?: string;
        date_to?: string;
    };
    basePath?: string;
    hasExtraSessionMetrics?: boolean;
}
const CSV_TEMPLATE =
    'content_id,platform,reach,impressions,views,likes,comments,shares,saves,clicks\nSPARC-2026-0001,instagram,28400,36900,45200,2640,148,510,920,310';

function formatNullableMetric(value: number | null | undefined): string {
    if (value === null || value === undefined) {
        return '—';
    }
    return value.toLocaleString('id-ID');
}

function publicationDate(pub: SparcPublication): string {
    const raw = pub.publishedActualAt || pub.scheduledAt || '';
    return raw.length >= 10 ? raw.slice(0, 10) : '';
}

function computeEngagementRate(pub: SparcPublication): string {
    const m = pub.metrics;
    if (!m || m.reach === null || m.reach <= 0) {
        return '—';
    }
    const interactions =
        (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0);
    return `${((interactions / m.reach) * 100).toFixed(1)}%`;
}
export default function ReportIndex({
    today = '2026-10-27',
    contentItems = [],
    publications = [],
    team = [],
    pageTitle = 'Performance Report',
    instagramSettings,
    archiveSyncState,
    reportSummary,
    filters,
    basePath = '/report',
    hasExtraSessionMetrics = false,
}: ReportPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const { success: toastSuccess, error: toastError } = useToast();
    const [activeLayer, setActiveLayer] = useState<'content' | 'ads' | 'creator' | 'operational' | 'team'>('content');
    const [isSyncingAds, setIsSyncingAds] = useState(false);
    const [selectedAdAccountId, setSelectedAdAccountId] = useState('');
    const [adsDatePreset, setAdsDatePreset] = useState(
        () => (instagramSettings?.adsData?.summary?.date_preset || 'last_28d')
    );
    const [adsPlacementScope, setAdsPlacementScope] = useState<'instagram' | 'all'>('instagram');
    const [isSyncingDemographics, setIsSyncingDemographics] = useState(false);
    const [isSyncingStories, setIsSyncingStories] = useState(false);
    const [isSyncingMentions, setIsSyncingMentions] = useState(false);
    const [platformFilter, setPlatformFilter] = useState(filters?.platform || 'all');
    const [formatFilter, setFormatFilter] = useState<'all' | 'reels' | 'feed' | 'carousel'>(
        (filters?.format as 'all' | 'reels' | 'feed' | 'carousel') || 'all'
    );
    const [dateFrom, setDateFrom] = useState(filters?.date_from || '');
    const [dateTo, setDateTo] = useState(filters?.date_to || '');
    const [manualModalOpen, setManualModalOpen] = useState(false);
    const [csvModalOpen, setCsvModalOpen] = useState(false);
    const [pubPageSize, setPubPageSize] = useState<number>(25);
    const [pubPage, setPubPage] = useState<number>(1);
    const [activeDetailId, setActiveDetailId] = useState<string | null>(null);

    const [isSyncingIg, setIsSyncingIg] = useState(false);
    const [isSyncingArchive, setIsSyncingArchive] = useState(false);
    const [isBackfillingInsights, setIsBackfillingInsights] = useState(false);
    const [insightsProgress, setInsightsProgress] = useState<{ updated: number; remaining: number } | null>(null);
    const [syncProgressCount, setSyncProgressCount] = useState(0);
    const [isSyncingIgProfile, setIsSyncingIgProfile] = useState(false);

    const igAccount: SparcSystemSettings['instagram'] | undefined =
        instagramSettings ?? (props.instagramStatus as SparcSystemSettings['instagram'] | undefined);

    useEffect(() => {
        if (!(can?.managePublishing || can?.editContent)) {
            return;
        }
        let cancelled = false;
        void runQuickNewPostCheck().then((res) => {
            if (!cancelled && res.importedCount > 0) {
                toastSuccess(
                    'Konten Instagram Baru Ditemukan',
                    `${res.importedCount.toLocaleString('id-ID')} postingan baru otomatis disinkronkan ke Laporan.`
                );
                router.reload({
                    only: ['contentItems', 'publications', 'reportSummary', 'archiveSyncState'],
                });
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const visitWithFilters = (next: {
        platform?: string;
        format?: 'all' | 'reels' | 'feed' | 'carousel';
        dateFrom?: string;
        dateTo?: string;
    }) => {
        const nextPlatform = next.platform ?? platformFilter;
        const nextFormat = next.format ?? formatFilter;
        const nextFrom = next.dateFrom ?? dateFrom;
        const nextTo = next.dateTo ?? dateTo;
        setPubPage(1);
        setReelsPage(1);

        const params: Record<string, string> = {};
        if (nextPlatform !== 'all') {
            params.platform = nextPlatform;
        }
        if (nextFormat !== 'all') {
            params.format = nextFormat;
        }
        if (nextFrom) {
            params.date_from = nextFrom;
        }
        if (nextTo) {
            params.date_to = nextTo;
        }

        router.get(basePath, params, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    const handleSyncIgAccountInsights = () => {
        setIsSyncingIgProfile(true);
        router.post(
            '/settings/instagram/sync-profile',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsSyncingIgProfile(false),
            }
        );
    };

    const handleSyncInstagram = async (mode: InstagramSyncMode = 'smart', resetCursor = false) => {
        if (mode === 'archive') {
            setIsSyncingArchive(true);
        } else {
            setIsSyncingIg(true);
        }
        setSyncProgressCount(0);
        const res = await runChunkedInstagramSync({
            mode,
            resetCursor,
            onProgress: (p) => setSyncProgressCount(p.fetchedCount),
        });
        setIsSyncingIg(false);
        setIsSyncingArchive(false);
        if (!res.success) {
            toastError(
                res.rateLimited ? 'Jeda Sementara Rate-Limit Meta' : 'Sinkronisasi Gagal',
                res.error || 'Terjadi kesalahan saat menyinkronkan Instagram.'
            );
            router.reload();

            return;
        }
        toastSuccess(
            mode === 'archive' ? 'Penarikan Arsip Instagram Selesai' : 'Sinkronisasi Instagram Selesai',
            `${res.syncedCount.toLocaleString('id-ID')} konten diperbarui (${res.importedCount.toLocaleString('id-ID')} postingan baru diimpor).`
        );
        router.reload();
    };

    const handleBackfillInsights = async () => {
        setIsBackfillingInsights(true);
        setInsightsProgress({ updated: 0, remaining: archiveSyncState?.missingInsightsCount ?? 0 });
        const res = await runMissingInsightsBackfill({
            onProgress: (updated, remaining) => setInsightsProgress({ updated, remaining }),
        });
        setIsBackfillingInsights(false);
        if (!res.success) {
            toastError('Lengkapi Insights Terhenti', res.error || 'Terjadi kesalahan saat mengambil insights.');
        } else {
            toastSuccess(
                'Insights Arsip Diperbarui',
                `${res.updatedCount.toLocaleString('id-ID')} postingan berhasil dilengkapi metrik Reach/Views/Retensi.`
            );
        }
        router.reload();
    };
    const handleSyncAds = (overrideAccountId?: string, overridePreset?: string) => {
        setIsSyncingAds(true);
        const payload: Record<string, string> = {
            date_preset: overridePreset ?? adsDatePreset,
        };
        const targetAcc = overrideAccountId ?? (selectedAdAccountId || igAccount?.adsData?.active_account?.account_id || '');
        if (targetAcc) {
            payload.ad_account_id = targetAcc;
        }
        router.post(
            '/settings/instagram/sync-ads',
            payload,
            {
                preserveScroll: true,
                onFinish: () => setIsSyncingAds(false),
            }
        );
    };

    const handleSyncDemographics = () => {
        setIsSyncingDemographics(true);
        router.post(
            '/settings/instagram/sync-demographics',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsSyncingDemographics(false),
            }
        );
    };

    const handleSyncStories = () => {
        setIsSyncingStories(true);
        router.post(
            '/settings/instagram/sync-stories',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsSyncingStories(false),
            }
        );
    };

    const handleSyncMentions = () => {
        setIsSyncingMentions(true);
        router.post(
            '/settings/instagram/sync-mentions',
            {},
            {
                preserveScroll: true,
                onFinish: () => setIsSyncingMentions(false),
            }
        );
    };
    const filteredPubs = useMemo(
        () =>
            publications.filter((p) => {
                if (platformFilter !== 'all' && p.platform !== platformFilter) {
                    return false;
                }
                if (
                    formatFilter !== 'all' &&
                    !FORMAT_GROUPS[formatFilter].includes((p.format || '').toLowerCase())
                ) {
                    return false;
                }
                if (dateFrom || dateTo) {
                    const d = publicationDate(p);
                    if (!d) {
                        return false;
                    }
                    if (dateFrom && d < dateFrom) {
                        return false;
                    }
                    if (dateTo && d > dateTo) {
                        return false;
                    }
                }
                return true;
            }),
        [publications, platformFilter, formatFilter, dateFrom, dateTo]
    );

    const totalPubPages = pubPageSize === 0 ? 1 : Math.max(1, Math.ceil(filteredPubs.length / pubPageSize));
    const safePubPage = Math.min(pubPage, totalPubPages);
    const visiblePubs = useMemo(() => {
        if (pubPageSize === 0) {
            return filteredPubs;
        }
        const start = (safePubPage - 1) * pubPageSize;

        return filteredPubs.slice(start, start + pubPageSize);
    }, [filteredPubs, pubPageSize, safePubPage]);

    // Aggregate KPI metrics from full-DB SQL summary when available (never truncated by publishedLimit)
    const kpiSummary = useMemo(() => {
        if (reportSummary && !hasExtraSessionMetrics) {
            const k = reportSummary.kpi;

            return {
                measuredCount: k.measuredCount,
                unmeasuredCount: k.unmeasuredCount,
                totalReach: k.totalReach !== null ? k.totalReach.toLocaleString('id-ID') : '—',
                totalViews: k.totalViews !== null ? k.totalViews.toLocaleString('id-ID') : '—',
                totalInteractions: k.totalInteractions !== null ? k.totalInteractions.toLocaleString('id-ID') : '—',
                avgEr: k.avgEr !== null ? `${k.avgEr.toFixed(1)}%` : '—',
            };
        }
        const measured = filteredPubs.filter((p) => p.metrics !== null && p.metrics.reach !== null);
        const unmeasuredCount = filteredPubs.length - measured.length;

        const totalReach = measured.reduce((sum, p) => sum + (p.metrics?.reach ?? 0), 0);
        const totalViews = measured.reduce((sum, p) => sum + (p.metrics?.views ?? 0), 0);
        const totalInteractions = measured.reduce(
            (sum, p) =>
                sum +
                (p.metrics?.likes ?? 0) +
                (p.metrics?.comments ?? 0) +
                (p.metrics?.shares ?? 0) +
                (p.metrics?.saves ?? 0),
            0
        );
        const avgEr =
            totalReach > 0 ? `${((totalInteractions / totalReach) * 100).toFixed(1)}%` : '—';

        return {
            measuredCount: measured.length,
            unmeasuredCount,
            totalReach: measured.length > 0 ? totalReach.toLocaleString('id-ID') : '—',
            totalViews: measured.length > 0 ? totalViews.toLocaleString('id-ID') : '—',
            totalInteractions:
                measured.length > 0 ? totalInteractions.toLocaleString('id-ID') : '—',
            avgEr,
        };
    }, [reportSummary, hasExtraSessionMetrics, filteredPubs]);

    // Channel Reach Breakdown for readable bar visualization
    const channelStats = useMemo(() => {
        if (reportSummary && !hasExtraSessionMetrics) {
            const list = [...reportSummary.channels].sort((a, b) => b.reach - a.reach);
            const maxReach = Math.max(1, ...list.map((c) => c.reach));

            return list.map((c) => ({ ...c, pct: Math.round((c.reach / maxReach) * 100) }));
        }
        const map: Record<string, { platform: string; reach: number; posts: number }> = {};
        filteredPubs.forEach((p) => {
            if (!map[p.platform]) {
                map[p.platform] = { platform: p.platform, reach: 0, posts: 0 };
            }
            map[p.platform].posts += 1;
            if (p.metrics?.reach) {
                map[p.platform].reach += p.metrics.reach;
            }
        });
        const list = Object.values(map).sort((a, b) => b.reach - a.reach);
        const maxReach = Math.max(1, ...list.map((c) => c.reach));
        return list.map((c) => ({ ...c, pct: Math.round((c.reach / maxReach) * 100) }));
    }, [reportSummary, hasExtraSessionMetrics, filteredPubs]);

    // Operational stage & pillar counts
    const operationalSummary = useMemo(() => {
        const stages: CanonicalWorkflowStatus[] = [
            'inbox',
            'briefing',
            'in_progress',
            'review_approval',
            'ready_to_publish',
            'published',
        ];
        if (reportSummary) {
            const op = reportSummary.operational;
            const byStage = stages.map((st) => ({
                status: st,
                label: WORKFLOW_STATUS_META[st].label,
                count: op.byStage[st] ?? 0,
            }));

            return {
                byStage,
                pillars: Object.entries(op.pillars).sort((a, b) => b[1] - a[1]),
                overdueCount: op.overdueCount,
                totalItems: op.totalItems,
                onTimeRate: op.onTimeRate,
            };
        }
        const byStage = stages.map((st) => ({
            status: st,
            label: WORKFLOW_STATUS_META[st].label,
            count: contentItems.filter((i) => normalizeWorkflowStatus(i.status) === st).length,
        }));

        const pillarMap: Record<string, number> = {};
        contentItems.forEach((i) => {
            pillarMap[i.pillar] = (pillarMap[i.pillar] ?? 0) + 1;
        });

        const overdueCount = contentItems.filter(
            (i) =>
                normalizeWorkflowStatus(i.status) !== 'published' &&
                Boolean(i.productionDeadline) &&
                i.productionDeadline < today
        ).length;

        const onTimeRate =
            contentItems.length > 0
                ? Math.round(((contentItems.length - overdueCount) / contentItems.length) * 100)
                : 100;

        return {
            byStage,
            pillars: Object.entries(pillarMap).sort((a, b) => b[1] - a[1]),
            overdueCount,
            totalItems: contentItems.length,
            onTimeRate,
        };
    }, [reportSummary, contentItems, today]);

    const reelsItems = useMemo(
        () =>
            contentItems.filter((i) => {
                if (!FORMAT_GROUPS.reels.includes((i.format || '').toLowerCase())) {
                    return false;
                }
                if (dateFrom && (!i.publishDate || i.publishDate.slice(0, 10) < dateFrom)) {
                    return false;
                }
                if (dateTo && (!i.publishDate || i.publishDate.slice(0, 10) > dateTo)) {
                    return false;
                }

                return true;
            }),
        [contentItems, dateFrom, dateTo]
    );
    const [reelsPageSize, setReelsPageSize] = useState<number>(15);
    const [reelsPage, setReelsPage] = useState<number>(1);
    const totalReelsPages = reelsPageSize === 0 ? 1 : Math.max(1, Math.ceil(reelsItems.length / reelsPageSize));
    const safeReelsPage = Math.min(reelsPage, totalReelsPages);
    const visibleReelsItems = useMemo(() => {
        if (reelsPageSize === 0) {
            return reelsItems;
        }
        const start = (safeReelsPage - 1) * reelsPageSize;

        return reelsItems.slice(start, start + reelsPageSize);
    }, [reelsItems, reelsPageSize, safeReelsPage]);

    const activeDetailItem = useMemo(
        () => (activeDetailId ? contentItems.find((i) => i.id === activeDetailId) ?? null : null),
        [activeDetailId, contentItems]
    );
    // Manual Metric Form (`POST /report/metrics`)
    const metricForm = useForm({
        publication_id: publications[0]?.id ?? '',
        reach: '',
        impressions: '',
        views: '',
        likes: '',
        comments: '',
        shares: '',
        saves: '',
        clicks: '',
    });

    const openManualForPub = (pub?: SparcPublication) => {
        metricForm.clearErrors();
        const target = pub ?? publications[0];
        metricForm.setData({
            publication_id: target?.id ?? '',
            reach: target?.metrics?.reach !== null && target?.metrics?.reach !== undefined ? String(target.metrics.reach) : '',
            impressions:
                target?.metrics?.impressions !== null && target?.metrics?.impressions !== undefined
                    ? String(target.metrics.impressions)
                    : '',
            views: target?.metrics?.views !== null && target?.metrics?.views !== undefined ? String(target.metrics.views) : '',
            likes: target?.metrics?.likes !== null && target?.metrics?.likes !== undefined ? String(target.metrics.likes) : '',
            comments:
                target?.metrics?.comments !== null && target?.metrics?.comments !== undefined
                    ? String(target.metrics.comments)
                    : '',
            shares: target?.metrics?.shares !== null && target?.metrics?.shares !== undefined ? String(target.metrics.shares) : '',
            saves: target?.metrics?.saves !== null && target?.metrics?.saves !== undefined ? String(target.metrics.saves) : '',
            clicks: target?.metrics?.clicks !== null && target?.metrics?.clicks !== undefined ? String(target.metrics.clicks) : '',
        });
        setManualModalOpen(true);
    };

    const handleManualSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        metricForm.post('/report/metrics', {
            preserveScroll: true,
            onSuccess: () => {
                setManualModalOpen(false);
            },
            onError: () => {
                toastError('Validasi Metrik Gagal', 'Pastikan angka metrik bernilai positif atau kosongkan jika belum diukur.');
            },
        });
    };

    // Excel / Tabular Import Form (`POST /report/metrics/import-excel`)
    const [showPasteFallback, setShowPasteFallback] = useState(false);
    const excelForm = useForm<{
        excel_file: File | null;
        csv_text: string;
    }>({
        excel_file: null,
        csv_text: '',
    });

    const handleExcelSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        excelForm.post('/report/metrics/import-excel', {
            preserveScroll: true,
            forceFormData: true,
            onSuccess: () => {
                setCsvModalOpen(false);
                excelForm.reset();
            },
            onError: (errors) => {
                toastError(
                    'Impor Excel Belum Cocok',
                    errors.excel_file ||
                        errors.csv_text ||
                        'Periksa kecocokan Kode Konten dan nama Platform pada berkas Excel Anda.'
                );
            },
        });
    };

    const handleDownloadExcelReport = () => {
        const params = new URLSearchParams({
            platform: platformFilter,
            format: formatFilter,
            layer: activeLayer,
        });
        if (dateFrom) params.set('date_from', dateFrom);
        if (dateTo) params.set('date_to', dateTo);
        const downloadUrl = `/report/export-excel?${params.toString()}`;
        try {
            const a = document.createElement('a');
            a.href = downloadUrl;
            a.download = `Laporan-Performa-SPARC-${today}.xlsx`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        } catch {
            window.location.href = downloadUrl;
        }
        toastSuccess(
            'Laporan Excel (.xlsx) Diunduh',
            'Berkas Excel rapi berisi 5 lembar kerja (Performa, Wawasan, Iklan, Operasional & Tim) sedang diunduh.'
        );
    };

    const handleDownloadExcelTemplate = () => {
        const templateUrl = '/report/template-excel';
        try {
            const a = document.createElement('a');
            a.href = templateUrl;
            a.download = `Template-Impor-Metrik-SPARC-${today}.xlsx`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        } catch {
            window.location.href = templateUrl;
        }
        toastSuccess(
            'Template Excel (.xlsx) Diunduh',
            'Silakan isi angka capaian pada kolom hijau di Excel lalu unggah kembali.'
        );
    };

    const handleCopyTemplate = async () => {
        const ok = await copyToClipboard(CSV_TEMPLATE);
        if (ok) {
            toastSuccess('Contoh Baris Disalin', 'Format baris siap ditempelkan ke spreadsheet Anda.');
        }
    };

    return (
        <AppLayout title={pageTitle}>
            <PageHeader
                title={pageTitle}
                subtitle="Pelaporan 3-lapis HUMAS untuk performa distribusi lintas kanal, ketepatan produksi konten, dan beban kerja tim."
                actions={
                    <>
                        <Button
                            variant="outline"
                            size="md"
                            icon={<FileSpreadsheet className="w-4 h-4 text-[var(--md-sys-color-secondary)]" />}
                            onClick={handleDownloadExcelReport}
                            title="Unduh laporan lengkap dalam format Microsoft Excel (.xlsx) multi-sheet yang rapi"
                        >
                            Ekspor Excel
                        </Button>
                        {can?.managePublishing && (
                            <>
                                <Button
                                    variant="outline"
                                    size="md"
                                    icon={<RefreshCw className="w-4 h-4" />}
                                    disabled={isSyncingIg || isSyncingArchive || isBackfillingInsights}
                                    isLoading={isSyncingIg}
                                    onClick={() => handleSyncInstagram('smart')}
                                    title="Sinkronisasi postingan terbaru & metrik Instagram dari Meta Graph API"
                                >
                                    {isSyncingIg && syncProgressCount > 0
                                        ? `Menarik IG (${syncProgressCount})...`
                                        : 'Sync Metrik IG'}
                                </Button>
                                <Button
                                    variant="secondary"
                                    size="md"
                                    icon={<Upload className="w-4 h-4 text-[var(--md-sys-color-secondary)]" />}
                                    onClick={() => {
                                        excelForm.clearErrors();
                                        setCsvModalOpen(true);
                                    }}
                                >
                                    Impor Excel
                                </Button>
                                <Button
                                    variant="primary"
                                    size="md"
                                    icon={<Plus className="w-4 h-4" />}
                                    onClick={() => openManualForPub()}
                                >
                                    Input Metrik
                                </Button>
                            </>
                        )}
                    </>
                }
                className="pb-0"
                toolbar={
                    <Tabs
                        variant="underline"
                        ariaLabel="Lapisan laporan performa"
                        tabs={[
                            { id: 'content', label: 'Performa Konten' },
                            { id: 'ads', label: 'Monitoring Iklan (Meta Ads)' },
                            { id: 'creator', label: 'Wawasan Kreator & Demografi' },
                            { id: 'operational', label: 'Operasional Produksi' },
                            { id: 'team', label: 'Kinerja & Beban Tim' },
                        ]}
                        activeTab={activeLayer}
                        onChange={(id) => setActiveLayer(id as typeof activeLayer)}
                        className="w-full border-b-0 -mb-px"
                    />
                }
            />

            <div className="space-y-5">
                {/* Filter Strip for Content Performance Layer */}
                {activeLayer === 'content' && (
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            aria-label="Filter kanal pada laporan"
                            value={platformFilter}
                            onChange={(e) => {
                                const v = e.target.value;
                                setPlatformFilter(v);
                                visitWithFilters({ platform: v });
                            }}
                            className="h-9 text-xs bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] rounded-lg px-3 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none"
                        >
                            <option value="all">Kanal: Semua Platform</option>
                            <option value="instagram">Instagram</option>
                            <option value="tiktok">TikTok</option>
                            <option value="youtube">YouTube</option>
                            <option value="website">Website Resmi</option>
                            <option value="whatsapp">WhatsApp</option>
                        </select>

                        <select
                            aria-label="Filter format konten"
                            value={formatFilter}
                            onChange={(e) => {
                                const v = e.target.value as typeof formatFilter;
                                setFormatFilter(v);
                                visitWithFilters({ format: v });
                            }}
                            className="h-9 text-xs bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] rounded-lg px-3 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none"
                        >
                            <option value="all">Format: Semua</option>
                            <option value="reels">Reels / Video</option>
                            <option value="feed">Feed (Single)</option>
                            <option value="carousel">Carousel</option>
                        </select>

                        <div className="flex items-center gap-1.5 bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-2.5 h-9">
                            <input
                                type="date"
                                aria-label="Tanggal dari"
                                value={dateFrom}
                                max={dateTo || undefined}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    setDateFrom(v);
                                    visitWithFilters({ dateFrom: v });
                                }}
                                className={`bg-transparent text-xs text-[var(--md-sys-color-on-surface)] rounded px-1 py-0.5 cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                title="Tanggal Mulai"
                            />
                            <span className="text-xs text-[var(--md-sys-color-on-surface-muted)] font-medium select-none">
                                s/d
                            </span>
                            <input
                                type="date"
                                aria-label="Tanggal sampai"
                                value={dateTo}
                                min={dateFrom || undefined}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    setDateTo(v);
                                    visitWithFilters({ dateTo: v });
                                }}
                                className={`bg-transparent text-xs text-[var(--md-sys-color-on-surface)] rounded px-1 py-0.5 cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                title="Tanggal Selesai"
                            />
                        </div>

                        {(platformFilter !== 'all' || formatFilter !== 'all' || dateFrom || dateTo) && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="md"
                                icon={<RotateCcw className="w-3.5 h-3.5" />}
                                onClick={() => {
                                    setPlatformFilter('all');
                                    setFormatFilter('all');
                                    setDateFrom('');
                                    setDateTo('');
                                    visitWithFilters({ platform: 'all', format: 'all', dateFrom: '', dateTo: '' });
                                }}
                            >
                                Reset
                            </Button>
                        )}
                    </div>
                )}

                {/* =========================================================
                    LAYER 1: CONTENT PERFORMANCE REPORT (NULL !== 0)
                   ========================================================= */}
                {activeLayer === 'content' && (
                    <div className="space-y-5">
                        {/* Instagram Business 28-Day Insights & Best Posting Hours Banner */}
                        {!igAccount?.connected ? (
                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-tertiary-container)]/55 border border-[var(--md-sys-color-tertiary)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                                <div className="flex items-start gap-2.5">
                                    <AlertCircle className="w-4 h-4 text-[var(--md-sys-color-tertiary)] shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                            Akun Instagram Bisnis Belum Terhubung ke Laporan
                                        </p>
                                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                            Hubungkan akun Instagram Bisnis via Meta Graph API untuk menarik reach, views, saves, demografi, iklan, dan jam tayang terbaik secara otomatis.
                                        </p>
                                    </div>
                                </div>
                                {can?.manageSettings && (
                                    <Link
                                        href="/settings"
                                        className={`inline-flex items-center justify-center h-9 px-3.5 rounded-lg bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] font-semibold whitespace-nowrap self-start sm:self-center active:scale-[0.98] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                    >
                                        Hubungkan di Pengaturan
                                    </Link>
                                )}
                            </div>
                        ) : (
                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                <div className="space-y-2.5 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Sparkles className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
                                        <span className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                            Wawasan Akun Instagram @{igAccount.username || 'instansi'} (28 Hari Terakhir)
                                        </span>
                                        {igAccount.followersCount !== null && igAccount.followersCount !== undefined && (
                                            <span className="sparc-code-id tabular-nums px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)]">
                                                {igAccount.followersCount.toLocaleString('id-ID')} Pengikut
                                            </span>
                                        )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                        <span>
                                            Reach Akun:{' '}
                                            <strong className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                                {igAccount.accountInsights?.reach_28d !== undefined &&
                                                igAccount.accountInsights.reach_28d !== null
                                                    ? igAccount.accountInsights.reach_28d.toLocaleString('id-ID')
                                                    : '-'}
                                            </strong>
                                        </span>
                                        <span>
                                            Views Akun:{' '}
                                            <strong className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                                {igAccount.accountInsights?.views_28d !== undefined &&
                                                igAccount.accountInsights.views_28d !== null
                                                    ? igAccount.accountInsights.views_28d.toLocaleString('id-ID')
                                                    : '-'}
                                            </strong>
                                        </span>
                                        <span>
                                            Akun Berinteraksi:{' '}
                                            <strong className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                                {igAccount.accountInsights?.accounts_engaged_28d !== undefined &&
                                                igAccount.accountInsights.accounts_engaged_28d !== null
                                                    ? igAccount.accountInsights.accounts_engaged_28d.toLocaleString('id-ID')
                                                    : '-'}
                                            </strong>
                                        </span>
                                        {igAccount.accountInsights?.reach_non_followers !== undefined &&
                                            igAccount.accountInsights.reach_non_followers !== null && (
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold text-xs tabular-nums">
                                                    <Users className="w-3.5 h-3.5" />
                                                    Penonton Baru: {igAccount.accountInsights.reach_non_followers.toLocaleString('id-ID')} akun
                                                    {igAccount.accountInsights.views_non_followers !== null &&
                                                        igAccount.accountInsights.views_non_followers !== undefined &&
                                                        ` (${igAccount.accountInsights.views_non_followers.toLocaleString('id-ID')} views)`}
                                                </span>
                                            )}
                                        {igAccount.accountInsights?.profile_views_28d !== undefined &&
                                            igAccount.accountInsights.profile_views_28d !== null && (
                                                <span>
                                                    Kunjungan Profil:{' '}
                                                    <strong className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                                        {igAccount.accountInsights.profile_views_28d.toLocaleString('id-ID')}
                                                    </strong>
                                                </span>
                                            )}
                                    </div>

                                    {(igAccount.bestPostingHours?.length ?? 0) > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
                                            <span className="inline-flex items-center gap-1 font-medium text-[var(--md-sys-color-on-surface-muted)]">
                                                <Clock className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" /> Rekomendasi Jam Tayang Terbaik (WIB):
                                            </span>
                                            {igAccount.bestPostingHours?.map((bh) => (
                                                <span
                                                    key={bh}
                                                    className="px-2 py-0.5 rounded-lg bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)] font-semibold tabular-nums"
                                                >
                                                    {bh}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {(can?.managePublishing || can?.editContent || can?.manageSettings) && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="md"
                                        isLoading={isSyncingIgProfile}
                                        icon={<RefreshCw className="w-4 h-4" />}
                                        onClick={handleSyncIgAccountInsights}
                                        className="shrink-0 self-start lg:self-center"
                                    >
                                        Sync Profil &amp; Insights
                                    </Button>
                                )}
                            </div>
                        )}

                        {igAccount?.connected &&
                            archiveSyncState &&
                            (archiveSyncState.savedCursor ||
                                (archiveSyncState.igMediaCount !== null &&
                                    archiveSyncState.dbIgCount < archiveSyncState.igMediaCount) ||
                                archiveSyncState.missingInsightsCount > 0) && (
                                <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-3 text-xs">
                                    <div className="space-y-0.5">
                                        <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                            Sinkronisasi Arsip &amp; Insights IG:{' '}
                                            <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-primary)]">
                                                {archiveSyncState.dbIgCount.toLocaleString('id-ID')}
                                                {archiveSyncState.igMediaCount
                                                    ? ` / ${archiveSyncState.igMediaCount.toLocaleString('id-ID')}`
                                                    : ''}
                                            </span>{' '}
                                            postingan IG tersimpan
                                        </div>
                                        <div className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                            {archiveSyncState.missingInsightsCount > 0
                                                ? `${archiveSyncState.missingInsightsCount.toLocaleString('id-ID')} postingan arsip belum dilengkapi data Reach/Views/Retensi.`
                                                : 'Ada arsip postingan lama yang dapat ditarik ke Laporan.'}
                                        </div>
                                    </div>
                                    {can?.managePublishing && (
                                        <div className="flex flex-wrap items-center gap-2">
                                            {(archiveSyncState.savedCursor ||
                                                (archiveSyncState.igMediaCount !== null &&
                                                    archiveSyncState.dbIgCount < archiveSyncState.igMediaCount)) && (
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={isSyncingIg || isSyncingArchive || isBackfillingInsights}
                                                    isLoading={isSyncingArchive}
                                                    onClick={() => handleSyncInstagram('archive')}
                                                >
                                                    {isSyncingArchive
                                                        ? `Menarik Arsip (${syncProgressCount})...`
                                                        : archiveSyncState.savedCursor
                                                          ? 'Lanjutkan Arsip IG'
                                                          : 'Tarik Semua Arsip'}
                                                </Button>
                                            )}
                                            {archiveSyncState.missingInsightsCount > 0 && (
                                                <Button
                                                    type="button"
                                                    variant="secondary"
                                                    size="sm"
                                                    disabled={isSyncingIg || isSyncingArchive || isBackfillingInsights}
                                                    isLoading={isBackfillingInsights}
                                                    onClick={handleBackfillInsights}
                                                >
                                                    {isBackfillingInsights && insightsProgress
                                                        ? `Insights +${insightsProgress.updated} (sisa ${insightsProgress.remaining})...`
                                                        : `Lengkapi Reach/Views (${archiveSyncState.missingInsightsCount.toLocaleString('id-ID')})`}
                                                </Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                        {/* KPI Cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                        Total jangkauan (Reach)
                                    </span>
                                    <TrendingUp className="w-4 h-4 text-[var(--md-sys-color-secondary)]" />
                                </div>
                                <p className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1.5">
                                    {kpiSummary.totalReach}
                                </p>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-1 tabular-nums">
                                    Dari {kpiSummary.measuredCount} slot terukur ({kpiSummary.unmeasuredCount} belum diukur)
                                </p>
                            </div>

                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                        Total tayangan (Views)
                                    </span>
                                    <Eye className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                                </div>
                                <p className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1.5">
                                    {kpiSummary.totalViews}
                                </p>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-1">
                                    Akumulasi video &amp; halaman rilis
                                </p>
                            </div>

                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                        Rata-rata engagement
                                    </span>
                                    <BarChart3 className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" />
                                </div>
                                <p className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1.5">
                                    {kpiSummary.avgEr}
                                </p>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-1">
                                    (Likes + Komentar + Share + Save) / Reach
                                </p>
                            </div>

                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)]">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                        Total interaksi publik
                                    </span>
                                    <CheckCircle2 className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                                </div>
                                <p className="sparc-code-id tabular-nums text-2xl font-bold text-[var(--md-sys-color-on-surface)] mt-1.5">
                                    {kpiSummary.totalInteractions}
                                </p>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-1">
                                    Nilai belum diukur ditampilkan sebagai tanda kosong
                                </p>
                            </div>
                        </div>

                        {/* Readable Channel Reach Comparison Chart */}
                        <div className="p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-3.5">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Distribusi Jangkauan (Reach) per Kanal
                                    </h3>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        Perbandingan kontribusi akun unik berdasarkan data terverifikasi
                                    </p>
                                </div>
                            </div>

                            <div className="space-y-3">
                                {channelStats.map((ch) => (
                                    <div key={ch.platform} className="space-y-1">
                                        <div className="flex items-center justify-between text-xs">
                                            <div className="flex items-center gap-2">
                                                <PlatformChip platform={ch.platform} compact />
                                                <span className="text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                                    {ch.posts} slot publikasi
                                                </span>
                                            </div>
                                            <span className="sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                                {ch.reach > 0
                                                    ? `${ch.reach.toLocaleString('id-ID')} akun`
                                                    : 'Belum diukur'}
                                            </span>
                                        </div>
                                        <div className="h-2 rounded-full bg-[var(--md-sys-color-surface-container-high)] overflow-hidden">
                                            <div
                                                className="h-full rounded-full bg-[var(--md-sys-color-primary)]"
                                                style={{ width: `${ch.reach > 0 ? Math.max(4, ch.pct) : 0}%` }}
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Publication Metrics Table (`NULL !== 0` enforced) */}
                        <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                            <div className="p-4 border-b border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <h3 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Rincian Capaian per Publikasi
                                    </h3>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        Tanda kosong menandakan metrik H+3 belum dicatat (bukan angka nol)
                                    </p>
                                </div>
                                {filteredPubs.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-xs sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface-variant)] px-2.5 py-1.5 rounded-lg bg-[var(--md-sys-color-surface-container-high)]">
                                            {pubPageSize === 0 || filteredPubs.length <= pubPageSize
                                                ? `${filteredPubs.length.toLocaleString('id-ID')} publikasi`
                                                : `${((safePubPage - 1) * pubPageSize + 1).toLocaleString('id-ID')} - ${Math.min(safePubPage * pubPageSize, filteredPubs.length).toLocaleString('id-ID')} dari ${filteredPubs.length.toLocaleString('id-ID')}`}
                                        </span>
                                        <select
                                            aria-label="Jumlah baris tabel capaian publikasi"
                                            value={pubPageSize}
                                            onChange={(e) => {
                                                setPubPageSize(Number(e.target.value));
                                                setPubPage(1);
                                            }}
                                            className={`h-9 text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] rounded-lg px-2.5 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                        >
                                            <option value={25}>25 / halaman</option>
                                            <option value={50}>50 / halaman</option>
                                            <option value={100}>100 / halaman</option>
                                            <option value={0}>Semua ({filteredPubs.length})</option>
                                        </select>
                                    </div>
                                )}
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                            <th className="py-3 px-4">Kode &amp; Konten</th>
                                            <th className="py-3 px-3">Kanal &amp; Format</th>
                                            <th className="py-3 px-3">Tanggal</th>
                                            <th className="py-3 px-3 text-right">Reach</th>
                                            <th className="py-3 px-3 text-right">Views</th>
                                            <th className="py-3 px-3 text-right">Likes</th>
                                            <th className="py-3 px-3 text-right">Komentar</th>
                                            <th className="py-3 px-3 text-right">Shares</th>
                                            <th className="py-3 px-3 text-right">Saves</th>
                                            <th className="py-3 px-3 text-right">ER (%)</th>
                                            <th className="py-3 px-4 text-right">Aksi</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                        {visiblePubs.length === 0 ? (
                                            <tr>
                                                <td
                                                    colSpan={11}
                                                    className="py-8 text-center text-xs text-[var(--md-sys-color-on-surface-muted)]"
                                                >
                                                    Tidak ada publikasi pada rentang tanggal / format ini.
                                                </td>
                                            </tr>
                                        ) : (
                                            visiblePubs.map((pub, idx) => {
                                                const m = pub.metrics;
                                                const er = computeEngagementRate(pub);
                                                const hasDetail = Boolean(
                                                    pub.contentItemId &&
                                                        contentItems.some((ci) => ci.id === pub.contentItemId)
                                                );
                                                return (
                                                    <tr
                                                        key={pub.id}
                                                        onClick={() => {
                                                            if (hasDetail && pub.contentItemId) {
                                                                setActiveDetailId(pub.contentItemId);
                                                            }
                                                        }}
                                                        className={`notion-row ${hasDetail ? 'cursor-pointer' : ''}`}
                                                    >
                                                        <td className="py-3 px-4 min-w-[230px]">
                                                            <div className="flex items-center gap-2.5">
                                                                {pub.mediaPreviewUrl && (
                                                                    <img
                                                                        src={pub.mediaPreviewUrl}
                                                                        alt={pub.title}
                                                                        loading={idx < 3 ? 'eager' : 'lazy'}
                                                                        className="w-9 h-9 rounded-lg object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0"
                                                                    />
                                                                )}
                                                                <div className="min-w-0">
                                                                    <div className="flex items-center gap-1.5 mb-0.5">
                                                                        <ContentIdBadge contentId={pub.contentId} />
                                                                        {m?.source && (
                                                                            <span className="px-1.5 py-0.5 rounded bg-[var(--md-sys-color-surface-container)] text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                                                                {m.source}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-1">
                                                                        {pub.title}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-3 whitespace-nowrap">
                                                            <PlatformChip platform={pub.platform} format={pub.format} />
                                                        </td>
                                                        <td className="py-3 px-3 whitespace-nowrap sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {publicationDate(pub) || '-'}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                                            {formatNullableMetric(m?.reach)}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {formatNullableMetric(m?.views)}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {formatNullableMetric(m?.likes)}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {formatNullableMetric(m?.comments)}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {formatNullableMetric(m?.shares)}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {formatNullableMetric(m?.saves)}
                                                        </td>
                                                        <td
                                                            className={`py-3 px-3 text-right sparc-code-id tabular-nums font-semibold ${
                                                                er === '—'
                                                                    ? 'text-[var(--md-sys-color-on-surface-muted)]'
                                                                    : 'text-[var(--md-sys-color-secondary)]'
                                                            }`}
                                                        >
                                                            {er}
                                                        </td>
                                                        <td
                                                            className="py-3 px-4 text-right whitespace-nowrap"
                                                            onClick={(e) => e.stopPropagation()}
                                                        >
                                                            <div className="inline-flex items-center justify-end gap-1.5">
                                                                {pub.publishedUrl && (
                                                                    <a
                                                                        href={pub.publishedUrl}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        aria-label={`Buka postingan ${pub.title}`}
                                                                        className={`inline-flex items-center justify-center p-1.5 rounded-lg text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/40 transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                                    >
                                                                        <ExternalLink className="w-3.5 h-3.5" />
                                                                    </a>
                                                                )}
                                                                {can?.managePublishing && (
                                                                    <Button
                                                                        type="button"
                                                                        variant="ghost"
                                                                        size="sm"
                                                                        onClick={() => openManualForPub(pub)}
                                                                    >
                                                                        {m ? 'Perbarui' : 'Input H+3'}
                                                                    </Button>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            {filteredPubs.length > 0 && pubPageSize > 0 && totalPubPages > 1 && (
                                <div className="px-4 py-3 border-t border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)]">
                                        Halaman <strong className="sparc-code-id text-[var(--md-sys-color-on-surface)]">{safePubPage}</strong> dari{' '}
                                        <strong className="sparc-code-id text-[var(--md-sys-color-on-surface)]">{totalPubPages}</strong>
                                    </span>
                                    <div className="inline-flex items-center gap-1.5">
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            disabled={safePubPage <= 1}
                                            icon={<ChevronLeft className="w-3.5 h-3.5" />}
                                            onClick={() => setPubPage((p) => Math.max(1, p - 1))}
                                        >
                                            Sebelumnya
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            disabled={safePubPage >= totalPubPages}
                                            onClick={() => setPubPage((p) => Math.min(totalPubPages, p + 1))}
                                        >
                                            Berikutnya
                                            <ChevronRight className="w-3.5 h-3.5" />
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* =========================================================
                    LAYER 2: OPERATIONAL PRODUCTION REPORT
                   ========================================================= */}
                {activeLayer === 'operational' && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="p-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                        Sebaran Tahap Alur Kerja (Pipeline)
                                    </h3>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        Ketepatan jadwal produksi saat ini: {operationalSummary.onTimeRate}%
                                    </p>
                                </div>
                                <Layers className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                            </div>

                            <div className="space-y-2.5">
                                {operationalSummary.byStage.map((row) => (
                                    <div
                                        key={row.status}
                                        className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/70"
                                    >
                                        <StatusChip status={row.status} />
                                        <span className="sparc-code-id text-sm font-black text-[var(--md-sys-color-on-surface)]">
                                            {row.count} konten
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="p-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
                            <div>
                                <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                    Proporsi Pilar Komunikasi Publik
                                </h3>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Keseimbangan topik edukasi, kelembagaan, dan program strategis
                                </p>
                            </div>

                            <div className="space-y-3">
                                {operationalSummary.pillars.map(([pillar, count]) => {
                                    const pct = Math.round(
                                        (count / Math.max(1, operationalSummary.totalItems)) * 100
                                    );
                                    return (
                                        <div key={pillar} className="space-y-1">
                                            <div className="flex items-center justify-between text-xs">
                                                <PillarTag pillar={pillar} />
                                                <span className="sparc-code-id font-bold text-[var(--md-sys-color-on-surface)]">
                                                    {count} konten ({pct}%)
                                                </span>
                                            </div>
                                            <div className="h-2 rounded-full bg-[var(--md-sys-color-surface-container-high)] overflow-hidden">
                                                <div
                                                    className="h-full rounded-full bg-[var(--md-sys-color-secondary)]"
                                                    style={{ width: `${pct}%` }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}

                {/* =========================================================
                    LAYER 3: TEAM PERFORMANCE & WORKLOAD REPORT
                   ========================================================= */}
                {activeLayer === 'team' && (
                    <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                        <div className="p-4 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                    Rekap Beban Kerja & Ketepatan Tim HUMAS
                                </h3>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Alokasi tugas aktif dibanding kapasitas jam kerja mingguan
                                </p>
                            </div>
                            <Users className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                        <th className="py-3 px-4">Anggota Tim</th>
                                        <th className="py-3 px-3">Peran Utama</th>
                                        <th className="py-3 px-3 text-right">Tugas Aktif</th>
                                        <th className="py-3 px-3 text-right">Tenggat Minggu Ini</th>
                                        <th className="py-3 px-3 text-right">Terlambat</th>
                                        <th className="py-3 px-4">Utilisasi Kapasitas</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                    {team.map((member) => {
                                        const ratio = Math.min(
                                            100,
                                            Math.round(
                                                (member.effortHours / Math.max(1, member.capacityHours)) * 100
                                            )
                                        );
                                        return (
                                            <tr key={member.id} className="notion-row">
                                                <td className="py-3 px-4">
                                                    <div className="flex items-center gap-2.5">
                                                        <img
                                                            src={member.avatar}
                                                            alt={member.name}
                                                            className="w-7 h-7 rounded-full object-cover border border-[var(--md-sys-color-outline-variant)]"
                                                        />
                                                        <div>
                                                            <div className="font-bold text-[var(--md-sys-color-on-surface)]">
                                                                {member.name}
                                                            </div>
                                                            <div className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                {member.email}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <RoleBadge role={member.primaryRole} />
                                                </td>
                                                <td className="py-3 px-3 text-right sparc-code-id font-bold text-[var(--md-sys-color-on-surface)]">
                                                    {member.activeTasks}
                                                </td>
                                                <td className="py-3 px-3 text-right sparc-code-id text-[var(--md-sys-color-on-surface-variant)]">
                                                    {member.dueThisWeek}
                                                </td>
                                                <td
                                                    className={`py-3 px-3 text-right sparc-code-id font-bold ${
                                                        member.overdueTasks > 0
                                                            ? 'text-[var(--md-sys-color-error)]'
                                                            : 'text-[var(--md-sys-color-on-surface-muted)]'
                                                    }`}
                                                >
                                                    {member.overdueTasks}
                                                </td>
                                                <td className="py-3 px-4 min-w-[180px]">
                                                    <div className="flex items-center justify-between text-[11px] mb-1">
                                                        <span className="sparc-code-id text-[var(--md-sys-color-on-surface-variant)]">
                                                            {member.effortHours}j / {member.capacityHours}j
                                                        </span>
                                                        <span className="sparc-code-id font-bold text-[var(--md-sys-color-on-surface)]">
                                                            {ratio}%
                                                        </span>
                                                    </div>
                                                    <div className="h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] overflow-hidden">
                                                        <div
                                                            className={`h-full rounded-full ${
                                                                ratio >= 90
                                                                    ? 'bg-[var(--md-sys-color-error)]'
                                                                    : ratio >= 75
                                                                      ? 'bg-[var(--md-sys-color-tertiary)]'
                                                                      : 'bg-[var(--md-sys-color-primary)]'
                                                            }`}
                                                            style={{ width: `${ratio}%` }}
                                                        />
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* =========================================================
                    LAYER 4: META MARKETING API & ADS MONITORING
                   ========================================================= */}
                {activeLayer === 'ads' && (() => {
                    const adsData = igAccount?.adsData;
                    const summary = adsData?.summary;
                    const currency = adsData?.active_account?.currency || 'IDR';
                    const currencyOffset = adsData?.active_account?.currency_offset ?? (['IDR', 'JPY', 'KRW', 'VND', 'TWD'].includes(currency) ? 1 : 100);
                    const hasIgBreakdown = Boolean(summary?.has_ig_breakdown);
                    const useIgScope = hasIgBreakdown && adsPlacementScope === 'instagram';

                    const formatMoney = (amount: number | null | undefined): string => {
                        if (amount === null || amount === undefined) {
                            return '—';
                        }
                        const decimals = currencyOffset === 1 ? 0 : 2;
                        return `${currency} ${amount.toLocaleString('id-ID', {
                            minimumFractionDigits: decimals,
                            maximumFractionDigits: decimals,
                        })}`;
                    };

                    const activeSpend = useIgScope ? (summary?.ig_spend ?? 0) : (summary?.total_spend ?? 0);
                    const activeImpressions = useIgScope ? (summary?.ig_impressions ?? 0) : (summary?.total_impressions ?? 0);
                    const activeReach = useIgScope ? (summary?.ig_reach ?? 0) : (summary?.total_reach ?? 0);
                    const activeClicks = useIgScope ? (summary?.ig_clicks ?? 0) : (summary?.total_clicks ?? 0);
                    const activeLinkClicks = useIgScope ? (summary?.ig_inline_link_clicks ?? 0) : (summary?.total_inline_link_clicks ?? 0);
                    const activeCtr = useIgScope ? (summary?.ig_ctr ?? 0) : (summary?.avg_ctr ?? 0);
                    const activeCpc = useIgScope ? (summary?.ig_cpc ?? 0) : (summary?.avg_cpc ?? 0);
                    const activeCpm = useIgScope ? (summary?.ig_cpm ?? 0) : (summary?.avg_cpm ?? 0);

                    // Per Meta IG Graph API spec, /{ig-user-id}/insights `reach` already includes boosted/ad reach
                    const totalIgAccountReach = igAccount?.accountInsights?.reach_28d ?? 0;
                    const paidIgReach = hasIgBreakdown ? (summary?.ig_reach ?? 0) : (summary?.total_reach ?? 0);
                    const estimatedOrganicReach = Math.max(0, totalIgAccountReach - paidIgReach);
                    const reachDenominator = Math.max(1, estimatedOrganicReach + paidIgReach);
                    const organicReachPct = Math.round((estimatedOrganicReach / reachDenominator) * 100);
                    const paidReachPct = Math.max(0, 100 - organicReachPct);

                    const datePresetLabels: Record<string, string> = {
                        last_7d: '7 Hari Terakhir',
                        last_28d: '28 Hari Terakhir (Sesuai IG)',
                        last_30d: '30 Hari Terakhir',
                        last_90d: '90 Hari Terakhir',
                        this_month: 'Bulan Ini',
                        maximum: 'Sepanjang Waktu',
                    };

                    const igAdsList = adsData?.ig_ads ?? [];
                    const igBoostMediaList = adsData?.ig_boost_media ?? [];
                    const platformBreakdown = adsData?.platform_breakdown ?? [];
                    const allCampaigns = adsData?.campaigns ?? [];
                    const displayedCampaigns = useIgScope
                        ? allCampaigns.filter((c) => (c.ig_metrics !== null && c.ig_metrics !== undefined) || Boolean(c.targets_instagram || (c.ads_count ?? 0) > 0))
                        : allCampaigns;

                    return (
                    <div className="space-y-5">
                        {/* Permission Notice if connected without ads_read */}
                        {igAccount?.connected && igAccount?.capabilities && !igAccount.capabilities.ads && (
                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-tertiary-container)]/55 border border-[var(--md-sys-color-tertiary)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                                <div className="flex items-start gap-2.5">
                                    <AlertCircle className="w-4 h-4 text-[var(--md-sys-color-tertiary)] shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                            Izin Meta Marketing API (ads_read) Belum Aktif
                                        </p>
                                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                            Buka Pengaturan, centang <strong>Meta Marketing API (ads_read)</strong> pada Smart Scopes, lalu klik <strong>Perbarui Otorisasi Meta</strong> agar data iklan dan postingan yang dipromosikan dari IG bisa ditarik.
                                        </p>
                                    </div>
                                </div>
                                {can?.manageSettings && (
                                    <Link
                                        href="/settings"
                                        className={`inline-flex items-center justify-center h-9 px-3.5 rounded-lg bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] font-semibold whitespace-nowrap self-start sm:self-center active:scale-[0.98] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                    >
                                        Atur di Pengaturan
                                    </Link>
                                )}
                            </div>
                        )}

                        {/* Ads Header Card */}
                        <div className="p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Megaphone className="w-5 h-5 text-[var(--md-sys-color-primary)]" />
                                    <h3 className="font-semibold text-sm sm:text-base text-[var(--md-sys-color-on-surface)]">
                                        Meta Marketing API: Monitoring Iklan &amp; Promosi Instagram
                                    </h3>
                                    {adsData?.active_account?.is_ig_linked && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                            <CheckCircle2 className="w-3 h-3" /> Terhubung ke @{igAccount?.username || 'IG'}
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                    <span>
                                        Akun Iklan Terhubung:{' '}
                                        {adsData?.active_account ? (
                                            <strong className="text-[var(--md-sys-color-on-surface)] tabular-nums">
                                                {adsData.active_account.name} (ID: act_{adsData.active_account.account_id})
                                            </strong>
                                        ) : adsData?.synced_at ? (
                                            <strong className="text-[var(--md-sys-color-tertiary)]">
                                                Belum ada Ad Account ditemukan di Meta Ads Manager
                                            </strong>
                                        ) : (
                                            <strong className="text-[var(--md-sys-color-on-surface)]">
                                                Belum disinkronkan
                                            </strong>
                                        )}
                                    </span>
                                    {adsData?.synced_at && (
                                        <span className="text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                            Terakhir disinkronkan: {adsData.synced_at}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                {hasIgBreakdown && (
                                    <div className="inline-flex rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-1 text-xs font-semibold">
                                        <button
                                            type="button"
                                            onClick={() => setAdsPlacementScope('instagram')}
                                            className={`h-7 px-2.5 rounded-md transition-colors cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none ${
                                                adsPlacementScope === 'instagram'
                                                    ? 'bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)]'
                                                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                            }`}
                                        >
                                            Instagram Saja
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setAdsPlacementScope('all')}
                                            className={`h-7 px-2.5 rounded-md transition-colors cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none ${
                                                adsPlacementScope === 'all'
                                                    ? 'bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)]'
                                                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                            }`}
                                        >
                                            Semua Penempatan
                                        </button>
                                    </div>
                                )}
                                {(adsData?.accounts?.length ?? 0) > 1 && (
                                    <select
                                        aria-label="Pilih Akun Iklan Meta"
                                        value={selectedAdAccountId || adsData?.active_account?.account_id || ''}
                                        onChange={(e) => {
                                            setSelectedAdAccountId(e.target.value);
                                            handleSyncAds(e.target.value, adsDatePreset);
                                        }}
                                        className={`h-9 text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] rounded-lg px-2.5 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                    >
                                        {adsData?.accounts?.map((acc) => (
                                            <option key={acc.id} value={acc.account_id}>
                                                {acc.name} (act_{acc.account_id}){acc.is_ig_linked ? ' (IG)' : ''}
                                            </option>
                                        ))}
                                    </select>
                                )}
                                <select
                                    aria-label="Periode Data Iklan Meta"
                                    value={adsDatePreset}
                                    onChange={(e) => {
                                        setAdsDatePreset(e.target.value);
                                        handleSyncAds(undefined, e.target.value);
                                    }}
                                    className={`h-9 text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] rounded-lg px-2.5 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                >
                                    <option value="last_7d">7 Hari Terakhir</option>
                                    <option value="last_28d">28 Hari Terakhir (Sesuai IG)</option>
                                    <option value="last_30d">30 Hari Terakhir</option>
                                    <option value="last_90d">90 Hari Terakhir</option>
                                    <option value="this_month">Bulan Ini</option>
                                    <option value="maximum">Sepanjang Waktu</option>
                                </select>
                                <Button
                                    type="button"
                                    variant="primary"
                                    size="md"
                                    isLoading={isSyncingAds}
                                    icon={<RefreshCw className="w-4 h-4" />}
                                    onClick={() => handleSyncAds()}
                                >
                                    Tarik Data Iklan Meta
                                </Button>
                            </div>
                        </div>

                        {/* Ads KPI Summary Cards */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-1">
                                <div className="flex items-center justify-between text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                    <span>Total biaya {useIgScope ? '(IG)' : '(Spend)'}</span>
                                    <DollarSign className="w-4 h-4 text-[var(--md-sys-color-secondary)]" />
                                </div>
                                <div className="text-xl sm:text-2xl font-bold sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                    {formatMoney(activeSpend)}
                                </div>
                                <div className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                    Periode: {datePresetLabels[summary?.date_preset || adsDatePreset] || summary?.date_preset || '30 Hari Terakhir'}
                                </div>
                            </div>

                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-1">
                                <div className="flex items-center justify-between text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                    <span>Impresi &amp; jangkauan {useIgScope ? '(IG)' : ''}</span>
                                    <Eye className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                                </div>
                                <div className="text-xl sm:text-2xl font-bold sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                    {activeImpressions.toLocaleString('id-ID')}
                                </div>
                                <div className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                                    Jangkauan: {activeReach.toLocaleString('id-ID')} akun
                                </div>
                            </div>

                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-1">
                                <div className="flex items-center justify-between text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                    <span>Total klik &amp; CTR</span>
                                    <MousePointerClick className="w-4 h-4 text-[var(--md-sys-color-info)]" />
                                </div>
                                <div className="text-xl sm:text-2xl font-bold sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                    {activeClicks.toLocaleString('id-ID')}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--md-sys-color-primary)] tabular-nums">
                                    <span>CTR: {activeCtr}%</span>
                                    {activeLinkClicks > 0 && (
                                        <span>Link Clicks: {activeLinkClicks.toLocaleString('id-ID')}</span>
                                    )}
                                </div>
                            </div>

                            <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-1">
                                <div className="flex items-center justify-between text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                    <span>Efisiensi CPC &amp; CPM</span>
                                    <TrendingUp className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" />
                                </div>
                                <div className="text-xl sm:text-2xl font-bold sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                    CPC {activeCpc.toLocaleString('id-ID')}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                                    <span>CPM: {activeCpm.toLocaleString('id-ID')}</span>
                                    {(summary?.ig_profile_visits ?? 0) > 0 && (
                                        <span>Kunj. Profil: {summary?.ig_profile_visits?.toLocaleString('id-ID')}</span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Instagram Ads Engagement & Platform Breakdown */}
                        {(hasIgBreakdown || (summary?.ig_engagements ?? 0) > 0) && (
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                {platformBreakdown.length > 0 && (
                                    <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-2.5">
                                        <h4 className="font-semibold text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                            Distribusi Penempatan Iklan (Publisher Platform)
                                        </h4>
                                        <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                            {platformBreakdown.map((pb) => (
                                                <div key={pb.platform} className="flex items-center justify-between text-xs py-2 first:pt-0 last:pb-0">
                                                    <span className="font-semibold capitalize text-[var(--md-sys-color-on-surface)]">
                                                        {pb.platform.replace('_', ' ')}
                                                    </span>
                                                    <div className="flex items-center gap-3 sparc-code-id tabular-nums text-xs">
                                                        <span className="text-[var(--md-sys-color-on-surface-variant)]">{pb.reach.toLocaleString('id-ID')} reach</span>
                                                        <span className="text-[var(--md-sys-color-on-surface-variant)]">{pb.clicks.toLocaleString('id-ID')} klik</span>
                                                        <span className="font-semibold text-[var(--md-sys-color-on-surface)]">{formatMoney(pb.spend)}</span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-2.5">
                                    <h4 className="font-semibold text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                        Aksi &amp; Interaksi Iklan di Instagram
                                    </h4>
                                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                                        {[
                                            { label: 'Interaksi', val: summary?.ig_engagements ?? 0 },
                                            { label: 'Suka', val: summary?.ig_likes ?? 0 },
                                            { label: 'Komentar', val: summary?.ig_comments ?? 0 },
                                            { label: 'Simpan', val: summary?.ig_saves ?? 0 },
                                            { label: 'Bagikan', val: summary?.ig_shares ?? 0 },
                                            { label: 'Kunj. Profil', val: summary?.ig_profile_visits ?? 0 },
                                        ].map((metric) => (
                                            <div key={metric.label} className="p-2 rounded-lg bg-[var(--md-sys-color-surface-container-low)]">
                                                <div className="text-sm font-bold sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                                    {metric.val.toLocaleString('id-ID')}
                                                </div>
                                                <div className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">{metric.label}</div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Organic vs Paid Comparison (Accurate per Meta IG Graph API definition: reach_28d includes ads) */}
                        <div className="p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="font-semibold text-xs text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-2">
                                    <PieChart className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                                    Perbandingan Jangkauan Instagram (Estimasi Organik vs Iklan Berbayar)
                                </h4>
                                <span className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Total Akun IG 28h (Organik + Iklan): <strong className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">{totalIgAccountReach.toLocaleString('id-ID')}</strong>
                                    {(summary?.date_preset && summary.date_preset !== 'last_28d') && (
                                        <span className="ml-1.5 text-[var(--md-sys-color-tertiary)]">
                                            (Ads: {datePresetLabels[summary.date_preset] || summary.date_preset})
                                        </span>
                                    )}
                                </span>
                            </div>
                            <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold tabular-nums">
                                    <span className="flex items-center gap-2 text-[var(--md-sys-color-secondary)]">
                                        <span className="w-2.5 h-2.5 rounded-xs bg-[var(--md-sys-color-secondary)] shrink-0" />
                                        Estimasi Organik IG: {estimatedOrganicReach.toLocaleString('id-ID')} Reach ({organicReachPct}%)
                                    </span>
                                    <span className="flex items-center gap-2 text-[var(--md-sys-color-primary)]">
                                        <span className="w-2.5 h-2.5 rounded-xs bg-[var(--md-sys-color-primary)] shrink-0" />
                                        Iklan Berbayar IG (Meta Ads): {paidIgReach.toLocaleString('id-ID')} Reach ({paidReachPct}%)
                                    </span>
                                </div>
                                <div className="w-full h-3 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden flex">
                                    <div
                                        className="h-full bg-[var(--md-sys-color-secondary)]"
                                        style={{ width: `${organicReachPct}%` }}
                                        title="Porsi Organik IG"
                                    />
                                    <div
                                        className="h-full bg-[var(--md-sys-color-primary)]"
                                        style={{ width: `${paidReachPct}%` }}
                                        title="Porsi Iklan Berbayar IG"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Boosted IG Posts & Instagram Ad Creatives */}
                        {(igAdsList.length > 0 || igBoostMediaList.length > 0) && (
                            <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                                <div className="p-4 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between">
                                    <div>
                                        <h4 className="font-semibold text-sm text-[var(--md-sys-color-on-surface)]">
                                            Postingan IG yang Dipromosikan &amp; Iklan Instagram
                                        </h4>
                                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                            Materi iklan &amp; boosted post dari Instagram (source_instagram_media_id / effective_instagram_media_id)
                                        </p>
                                    </div>
                                    <span className="text-xs sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                        {igAdsList.length > 0 ? igAdsList.length : igBoostMediaList.length} Iklan IG
                                    </span>
                                </div>

                                {igAdsList.length > 0 ? (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs border-collapse">
                                            <thead>
                                                <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                                    <th className="py-3 px-4">Materi Iklan / Postingan IG</th>
                                                    <th className="py-3 px-3">Status Efektif</th>
                                                    <th className="py-3 px-3 text-right">Biaya (Spend)</th>
                                                    <th className="py-3 px-3 text-right">Reach</th>
                                                    <th className="py-3 px-3 text-right">Impresi</th>
                                                    <th className="py-3 px-3 text-right">Klik / CTR</th>
                                                    <th className="py-3 px-3 text-right">Aksi IG</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                                {igAdsList.map((ad) => {
                                                    const adStatusRaw = ad.effective_status || ad.status;
                                                    return (
                                                        <tr key={ad.id} className="notion-row">
                                                            <td className="py-3 px-4">
                                                                <div className="flex items-center gap-3">
                                                                    {ad.thumbnail_url ? (
                                                                        <img
                                                                            src={ad.thumbnail_url}
                                                                            alt={ad.name}
                                                                            className="w-10 h-10 rounded-lg object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0"
                                                                        />
                                                                    ) : (
                                                                        <div className="w-10 h-10 rounded-lg bg-[var(--md-sys-color-surface-container-high)] flex items-center justify-center shrink-0">
                                                                            <Megaphone className="w-4 h-4 text-[var(--md-sys-color-on-surface-muted)]" />
                                                                        </div>
                                                                    )}
                                                                    <div className="min-w-0 space-y-0.5">
                                                                        <div className="font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-1">
                                                                            {ad.content_title || ad.name}
                                                                        </div>
                                                                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                            {ad.is_boosted_post && (
                                                                                <span className="px-1.5 py-0.5 rounded bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] font-semibold">
                                                                                    Boosted IG Post
                                                                                </span>
                                                                            )}
                                                                            {ad.content_code && (
                                                                                <span className="sparc-code-id tabular-nums px-1.5 py-0.5 rounded bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold">
                                                                                    {ad.content_code}
                                                                                </span>
                                                                            )}
                                                                            {ad.campaign_name && <span className="truncate max-w-[200px]">{ad.campaign_name}</span>}
                                                                            {ad.instagram_permalink_url && (
                                                                                <a
                                                                                    href={ad.instagram_permalink_url}
                                                                                    target="_blank"
                                                                                    rel="noreferrer"
                                                                                    className={`inline-flex items-center gap-0.5 text-[var(--md-sys-color-primary)] hover:underline font-semibold rounded px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                                                >
                                                                                    Lihat di IG <ExternalLink className="w-2.5 h-2.5" />
                                                                                </a>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </td>
                                                            <td className="py-3 px-3">
                                                                <span
                                                                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                                                                        adStatusRaw === 'ACTIVE'
                                                                            ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                                                                            : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]'
                                                                    }`}
                                                                >
                                                                    {adStatusRaw.toLowerCase().replace(/_/g, ' ')}
                                                                </span>
                                                            </td>
                                                            <td className="py-3 px-3 text-right sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                                                {formatMoney(ad.metrics.spend)}
                                                            </td>
                                                            <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                                                {ad.metrics.reach.toLocaleString('id-ID')}
                                                            </td>
                                                            <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                                {ad.metrics.impressions.toLocaleString('id-ID')}
                                                            </td>
                                                            <td className="py-3 px-3 text-right sparc-code-id tabular-nums">
                                                                <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                                    {ad.metrics.clicks.toLocaleString('id-ID')}
                                                                </div>
                                                                <div className="text-[11px] text-[var(--md-sys-color-primary)]">{ad.metrics.ctr}%</div>
                                                            </td>
                                                            <td className="py-3 px-3 text-right text-xs text-[var(--md-sys-color-on-surface-variant)] sparc-code-id tabular-nums">
                                                                <div className="inline-flex items-center justify-end gap-2">
                                                                    <span>
                                                                        {(ad.metrics.post_engagement ?? 0) > 0
                                                                            ? `${ad.metrics.post_engagement?.toLocaleString('id-ID')} inter.`
                                                                            : '-'}
                                                                    </span>
                                                                    {(ad.metrics.saves ?? 0) > 0 && (
                                                                        <span>{ad.metrics.saves} save</span>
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
                                    <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                                        {igBoostMediaList.map((bm) => (
                                            <div key={bm.media_id} className="p-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] flex items-center gap-3 text-xs">
                                                {bm.thumbnail_url && (
                                                    <img src={bm.thumbnail_url} alt={bm.media_id} className="w-12 h-12 rounded-lg object-cover shrink-0" />
                                                )}
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    <div className="font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-1">
                                                        {bm.caption || `Media IG #${bm.media_id}`}
                                                    </div>
                                                    <div className="flex items-center gap-2 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                        <span className="px-2 py-0.5 rounded bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] font-semibold tabular-nums">
                                                            Aktif Dipromosikan di IG ({bm.boost_ads_list.length})
                                                        </span>
                                                        {bm.permalink && (
                                                            <a
                                                                href={bm.permalink}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className={`text-[var(--md-sys-color-primary)] hover:underline inline-flex items-center gap-0.5 rounded px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                            >
                                                                Buka IG <ExternalLink className="w-2.5 h-2.5" />
                                                            </a>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Campaigns Table */}
                        <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                            <div className="p-4 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between">
                                <div>
                                    <h4 className="font-semibold text-sm text-[var(--md-sys-color-on-surface)]">
                                        Daftar Kampanye Iklan Meta
                                    </h4>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                        Data kampanye &amp; performa dari Meta Ads Manager ({useIgScope ? 'Penempatan Instagram' : 'Semua Penempatan'})
                                    </p>
                                </div>
                                <span className="text-xs sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                    {displayedCampaigns.length} Kampanye{useIgScope && allCampaigns.length > displayedCampaigns.length ? ` (dari ${allCampaigns.length} total)` : ' Terdata'}
                                </span>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                            <th className="py-3 px-4">Nama Kampanye</th>
                                            <th className="py-3 px-3">Status</th>
                                            <th className="py-3 px-3">Tujuan</th>
                                            <th className="py-3 px-3 text-right">Anggaran</th>
                                            <th className="py-3 px-3 text-right">Biaya (Spend)</th>
                                            <th className="py-3 px-3 text-right">Reach / Impresi</th>
                                            <th className="py-3 px-3 text-right">Klik / CTR</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                        {displayedCampaigns.length === 0 ? (
                                            <tr>
                                                <td colSpan={7} className="py-8 text-center text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                                    {allCampaigns.length > 0 && useIgScope
                                                        ? 'Tidak ada kampanye dengan penempatan Instagram pada periode ini. Pilih "Semua Penempatan" di atas untuk melihat kampanye kanal lain.'
                                                        : 'Belum ada data kampanye. Klik tombol "Tarik Data Iklan Meta" di atas untuk menyinkronkan kampanye aktif dari Ads Manager.'}
                                                </td>
                                            </tr>
                                        ) : (
                                            displayedCampaigns.map((c) => {
                                                const effStatus = c.effective_status || c.status;
                                                const cMetrics = useIgScope ? (c.ig_metrics ?? null) : c.metrics;
                                                const dailyAmt = c.daily_budget_amount ?? (c.daily_budget ? Number(c.daily_budget) / currencyOffset : null);
                                                const lifeAmt = c.lifetime_budget_amount ?? (c.lifetime_budget ? Number(c.lifetime_budget) / currencyOffset : null);
                                                const remAmt = c.budget_remaining_amount ?? (c.budget_remaining ? Number(c.budget_remaining) / currencyOffset : null);
                                                return (
                                                <tr key={c.id} className="notion-row">
                                                    <td className="py-3 px-4 font-semibold text-[var(--md-sys-color-on-surface)]">
                                                        <div className="line-clamp-1">{c.name}</div>
                                                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--md-sys-color-on-surface-muted)] sparc-code-id tabular-nums font-normal mt-0.5">
                                                            <span>ID: {c.id}</span>
                                                            {c.targets_instagram && (
                                                                <span className="px-1.5 py-0.5 rounded bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-sans font-semibold">
                                                                    IG
                                                                </span>
                                                            )}
                                                            {(c.ads_count ?? 0) > 0 && (
                                                                <span className="font-sans">{c.ads_count} iklan</span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3">
                                                        <span
                                                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                                                                effStatus === 'ACTIVE'
                                                                    ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                                                                    : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]'
                                                            }`}
                                                        >
                                                            {effStatus.toLowerCase().replace(/_/g, ' ')}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-3 text-[var(--md-sys-color-on-surface-variant)] font-medium">
                                                        {c.objective || 'OUTCOME_ENGAGEMENT'}
                                                    </td>
                                                    <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)]">
                                                        <div className="font-semibold">
                                                            {dailyAmt !== null
                                                                ? `Harian: ${formatMoney(dailyAmt)}`
                                                                : lifeAmt !== null
                                                                  ? `Total: ${formatMoney(lifeAmt)}`
                                                                  : '-'}
                                                        </div>
                                                        {remAmt !== null && (
                                                            <div className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                                Sisa: {formatMoney(remAmt)}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-3 text-right sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)]">
                                                        {cMetrics ? formatMoney(cMetrics.spend) : '-'}
                                                    </td>
                                                    <td className="py-3 px-3 text-right sparc-code-id tabular-nums">
                                                        <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                            {cMetrics ? cMetrics.reach.toLocaleString('id-ID') : '-'}
                                                        </div>
                                                        <div className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                            {cMetrics ? `${cMetrics.impressions.toLocaleString('id-ID')} imp.` : ''}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3 text-right sparc-code-id tabular-nums">
                                                        <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                            {cMetrics ? cMetrics.clicks.toLocaleString('id-ID') : '-'}
                                                        </div>
                                                        <div className="text-[11px] text-[var(--md-sys-color-primary)]">
                                                            {cMetrics ? `${cMetrics.ctr}%` : ''}
                                                        </div>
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
                    );
                })()}

                {/* =========================================================
                    LAYER 5: CREATOR & BUSINESS AUDIENCE DEMOGRAPHICS
                   ========================================================= */}
                {activeLayer === 'creator' && (
                    <div className="space-y-5">
                        {/* Creator Header Card */}
                        <div className="p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <Users className="w-5 h-5 text-[var(--md-sys-color-primary)]" />
                                    <h3 className="font-semibold text-sm sm:text-base text-[var(--md-sys-color-on-surface)]">
                                        Wawasan Kreator &amp; Demografi Audiens
                                    </h3>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                                    <span>
                                        Profil Resmi: <strong className="text-[var(--md-sys-color-on-surface)]">@{igAccount?.username || 'humas_instansi'}</strong>
                                    </span>
                                    <span className="text-[var(--md-sys-color-outline)]" aria-hidden="true">|</span>
                                    <span>{igAccount?.followersCount?.toLocaleString('id-ID') ?? 0} Pengikut</span>
                                    <span className="text-[var(--md-sys-color-outline)]" aria-hidden="true">|</span>
                                    <span>{igAccount?.mediaCount?.toLocaleString('id-ID') ?? 0} Postingan</span>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="md"
                                    isLoading={isSyncingStories}
                                    icon={<History className="w-4 h-4" />}
                                    onClick={handleSyncStories}
                                >
                                    Tarik Story 24 Jam
                                </Button>
                                <Button
                                    type="button"
                                    variant="primary"
                                    size="md"
                                    isLoading={isSyncingDemographics}
                                    icon={<RefreshCw className="w-4 h-4" />}
                                    onClick={handleSyncDemographics}
                                >
                                    Tarik Demografi
                                </Button>
                            </div>
                        </div>

                        {/* Demographics Overview Cards */}
                        {!igAccount?.demographicsData?.has_data ? (
                            <div className="p-8 text-center rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-2">
                                <Users className="w-8 h-8 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                                <h4 className="font-semibold text-sm text-[var(--md-sys-color-on-surface)]">
                                    {(igAccount?.followersCount ?? 0) >= 100
                                        ? igAccount?.demographicsData?.synced_at
                                            ? 'Data Demografi Belum Dikembalikan oleh Meta'
                                            : 'Data Demografi Pengikut Belum Ditarik'
                                        : 'Demografi Audiens Belum Terbuka dari Meta'}
                                </h4>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] max-w-lg mx-auto leading-relaxed">
                                    {(igAccount?.followersCount ?? 0) >= 100 ? (
                                        igAccount?.demographicsData?.synced_at ? (
                                            <>
                                                Akun memiliki <strong className="tabular-nums">{(igAccount?.followersCount ?? 0).toLocaleString('id-ID')} pengikut</strong> (sinkron terakhir: {igAccount.demographicsData.synced_at}), namun Meta Graph API belum mengembalikan sebaran pengikut. Pastikan izin <code>instagram_manage_insights</code> aktif di menu Pengaturan lalu klik <strong>Tarik Demografi</strong>.
                                            </>
                                        ) : (
                                            <>
                                                Akun Anda memiliki <strong className="tabular-nums">{(igAccount?.followersCount ?? 0).toLocaleString('id-ID')} pengikut</strong> dan sudah memenuhi syarat Meta. Klik tombol <strong>Tarik Demografi</strong> di kanan atas untuk memuat sebaran gender, rentang usia, kota, dan negara audiens.
                                            </>
                                        )
                                    ) : (
                                        <>
                                            Sesuai kebijakan privasi Meta Graph API, rincian sebaran gender, usia, kota, dan negara baru dapat diakses setelah akun mencapai minimal <strong>100 pengikut</strong> (saat ini akun memiliki <span className="tabular-nums">{igAccount?.followersCount ?? 0}</span> pengikut).
                                        </>
                                    )}
                                </p>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                {/* Gender & Age Distribution */}
                                <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-3">
                                    <div className="flex items-center justify-between">
                                        <h4 className="font-semibold text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                            Komposisi Gender &amp; Usia
                                        </h4>
                                        <Users className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                                    </div>
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="text-[var(--md-sys-color-primary)] font-semibold">Laki-laki</span>
                                            <span className="font-bold sparc-code-id tabular-nums">{igAccount?.demographicsData?.gender_distribution?.male ?? 0}%</span>
                                        </div>
                                        <div className="w-full h-2 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden">
                                            <div
                                                className="h-full bg-[var(--md-sys-color-primary)] rounded-full"
                                                style={{ width: `${igAccount?.demographicsData?.gender_distribution?.male ?? 0}%` }}
                                            />
                                        </div>
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="text-[var(--md-sys-color-secondary)] font-semibold">Perempuan</span>
                                            <span className="font-bold sparc-code-id tabular-nums">{igAccount?.demographicsData?.gender_distribution?.female ?? 0}%</span>
                                        </div>
                                        <div className="w-full h-2 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden">
                                            <div
                                                className="h-full bg-[var(--md-sys-color-secondary)] rounded-full"
                                                style={{ width: `${igAccount?.demographicsData?.gender_distribution?.female ?? 0}%` }}
                                            />
                                        </div>
                                        {Object.keys(igAccount?.demographicsData?.gender_age ?? {}).length > 0 && (() => {
                                            const ageTotals: Record<string, number> = {};
                                            Object.entries(igAccount?.demographicsData?.gender_age ?? {}).forEach(([k, v]) => {
                                                const bracket = k.includes('.') ? k.split('.').slice(1).join('.') : k;
                                                ageTotals[bracket] = (ageTotals[bracket] ?? 0) + Number(v || 0);
                                            });
                                            const ageEntries = Object.entries(ageTotals)
                                                .sort((a, b) => b[1] - a[1])
                                                .slice(0, 5);
                                            const maxAge = Math.max(1, ...ageEntries.map(([, cnt]) => cnt));
                                            return (
                                                <div className="pt-2.5 mt-2.5 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-1.5">
                                                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-muted)] block">
                                                        Rentang usia dominan
                                                    </span>
                                                    {ageEntries.map(([bracket, cnt]) => (
                                                        <div key={bracket} className="flex items-center gap-2 text-xs">
                                                            <span className="sparc-code-id tabular-nums w-12 text-[var(--md-sys-color-on-surface)] font-semibold shrink-0">
                                                                {bracket}
                                                            </span>
                                                            <div className="flex-1 h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden">
                                                                <div
                                                                    className="h-full bg-[var(--md-sys-color-primary)] rounded-full"
                                                                    style={{ width: `${Math.round((cnt / maxAge) * 100)}%` }}
                                                                />
                                                            </div>
                                                            <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-muted)] shrink-0">
                                                                {cnt.toLocaleString('id-ID')}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>

                                {/* Top Cities */}
                                <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-3">
                                    <div className="flex items-center justify-between">
                                        <h4 className="font-semibold text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                            Top Kota Audiens
                                        </h4>
                                        <MapPin className="w-4 h-4 text-[var(--md-sys-color-secondary)]" />
                                    </div>
                                    <div className="space-y-1.5 text-xs">
                                        {Object.entries(igAccount?.demographicsData?.top_cities ?? {}).length === 0 ? (
                                            <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] italic">Belum ada data kota</p>
                                        ) : (
                                            Object.entries(igAccount?.demographicsData?.top_cities ?? {}).map(([city, count]) => (
                                                <div key={city} className="flex items-center justify-between">
                                                    <span className="text-[var(--md-sys-color-on-surface)] font-medium">{city}</span>
                                                    <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-muted)]">{count.toLocaleString('id-ID')}</span>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>

                                {/* Top Countries */}
                                <div className="p-4 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-3">
                                    <div className="flex items-center justify-between">
                                        <h4 className="font-semibold text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                            Top Negara Audiens
                                        </h4>
                                        <Globe className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" />
                                    </div>
                                    <div className="space-y-1.5 text-xs">
                                        {Object.entries(igAccount?.demographicsData?.top_countries ?? {}).length === 0 ? (
                                            <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] italic">Belum ada data negara</p>
                                        ) : (
                                            Object.entries(igAccount?.demographicsData?.top_countries ?? {}).map(([country, count]) => (
                                                <div key={country} className="flex items-center justify-between">
                                                    <span className="text-[var(--md-sys-color-on-surface)] font-medium">{country}</span>
                                                    <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-muted)]">{count.toLocaleString('id-ID')}</span>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                        {/* Reels Performance & Retention */}
                        <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                            <div className="p-4 border-b border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <h4 className="font-semibold text-sm text-[var(--md-sys-color-on-surface)] flex items-center gap-2">
                                        <Video className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                                        Retensi Video Reels (Drop-Off &amp; Total Waktu Tonton)
                                    </h4>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                        Metrik video khusus: ig_reels_video_view_total_time &amp; ig_reels_avg_watch_time
                                    </p>
                                </div>
                                {reelsItems.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-xs sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface-variant)] px-2.5 py-1.5 rounded-lg bg-[var(--md-sys-color-surface-container-high)]">
                                            {reelsPageSize === 0 || reelsItems.length <= reelsPageSize
                                                ? `${reelsItems.length.toLocaleString('id-ID')} Reels`
                                                : `${((safeReelsPage - 1) * reelsPageSize + 1).toLocaleString('id-ID')} - ${Math.min(safeReelsPage * reelsPageSize, reelsItems.length).toLocaleString('id-ID')} dari ${reelsItems.length.toLocaleString('id-ID')} Reels`}
                                        </span>
                                        <select
                                            aria-label="Jumlah baris tabel Retensi Video Reels"
                                            value={reelsPageSize}
                                            onChange={(e) => {
                                                setReelsPageSize(Number(e.target.value));
                                                setReelsPage(1);
                                            }}
                                            className={`h-9 text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] rounded-lg px-2.5 text-[var(--md-sys-color-on-surface)] font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                        >
                                            <option value={15}>15 / halaman</option>
                                            <option value={30}>30 / halaman</option>
                                            <option value={50}>50 / halaman</option>
                                            <option value={0}>Semua ({reelsItems.length})</option>
                                        </select>
                                    </div>
                                )}
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                            <th className="py-3 px-4">Konten Reels</th>
                                            <th className="py-3 px-3 text-right">Tayangan (Views)</th>
                                            <th className="py-3 px-3 text-right">Waktu Tonton Total</th>
                                            <th className="py-3 px-3 text-right">Rata-rata Retensi</th>
                                            <th className="py-3 px-3 text-right">Shares</th>
                                            <th className="py-3 px-3 text-right">Saves</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                        {visibleReelsItems.length === 0 ? (
                                            <tr>
                                                <td colSpan={6} className="py-6 text-center text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                                    Belum ada konten Reels yang dipublikasikan.
                                                </td>
                                            </tr>
                                        ) : (
                                            visibleReelsItems.map((item) => (
                                                    <tr key={item.id} className="notion-row">
                                                        <td className="py-3 px-4 font-semibold text-[var(--md-sys-color-on-surface)]">
                                                            <div className="line-clamp-1">{item.title}</div>
                                                            <div className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] sparc-code-id tabular-nums font-normal">{item.contentId}</div>
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface)] font-semibold">
                                                            {(item.views ?? 0).toLocaleString('id-ID')}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {item.reelsWatchTime ? `${Math.round(item.reelsWatchTime / 60)} menit` : '-'}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-secondary)] font-semibold">
                                                            {item.reelsAvgWatchTime ? `${item.reelsAvgWatchTime.toFixed(1)} detik` : '-'}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {(item.shares ?? 0).toLocaleString('id-ID')}
                                                        </td>
                                                        <td className="py-3 px-3 text-right sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                            {(item.saves ?? 0).toLocaleString('id-ID')}
                                                        </td>
                                                    </tr>
                                                ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            {reelsItems.length > 0 && reelsPageSize > 0 && totalReelsPages > 1 && (
                                <div className="px-4 py-3 border-t border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                        Halaman <strong className="sparc-code-id text-[var(--md-sys-color-on-surface)]">{safeReelsPage}</strong> dari{' '}
                                        <strong className="sparc-code-id text-[var(--md-sys-color-on-surface)]">{totalReelsPages}</strong>
                                    </span>
                                    <div className="inline-flex items-center gap-1.5">
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            disabled={safeReelsPage <= 1}
                                            icon={<ChevronLeft className="w-3.5 h-3.5" />}
                                            onClick={() => setReelsPage((p) => Math.max(1, p - 1))}
                                        >
                                            Sebelumnya
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            disabled={safeReelsPage >= totalReelsPages}
                                            onClick={() => setReelsPage((p) => Math.min(totalReelsPages, p + 1))}
                                        >
                                            Berikutnya
                                            <ChevronRight className="w-3.5 h-3.5" />
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Active 24-Hour Stories */}
                        <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] p-4 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div>
                                    <h4 className="font-semibold text-sm text-[var(--md-sys-color-on-surface)] flex items-center gap-2">
                                        <History className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                                        Story Aktif (24 Jam Terakhir)
                                    </h4>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                        Metrik penonton, balasan, dan interaksi navigasi story Instagram
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        isLoading={isSyncingStories}
                                        icon={<RefreshCw className="w-3.5 h-3.5" />}
                                        onClick={handleSyncStories}
                                    >
                                        Tarik Metrik Story
                                    </Button>
                                    <span className="text-xs sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)] px-2.5 py-1 rounded-lg bg-[var(--md-sys-color-surface-container-high)]">
                                        {igAccount?.storiesData?.length ?? 0} Story Aktif
                                    </span>
                                </div>
                            </div>

                            {(igAccount?.storiesData?.length ?? 0) === 0 ? (
                                <div className="py-6 text-center text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Tidak ada story aktif yang terdeteksi dalam 24 jam terakhir. Klik &ldquo;Tarik Metrik Story&rdquo; untuk memperbarui data dari Instagram Graph API.
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                    {igAccount?.storiesData?.map((st) => {
                                        const reach = st.metrics?.reach ?? 0;
                                        const views = st.metrics?.views ?? st.metrics?.impressions ?? 0;
                                        const replies = st.metrics?.replies ?? 0;
                                        const navigation = st.metrics?.navigation ?? ((st.metrics?.taps_forward ?? 0) + (st.metrics?.taps_back ?? 0) + (st.metrics?.exits ?? 0));
                                        return (
                                            <div key={st.id} className="p-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] space-y-2.5 flex flex-col justify-between">
                                                <div className="flex items-start gap-2.5">
                                                    {st.thumbnail_url ? (
                                                        <img
                                                            src={st.thumbnail_url}
                                                            alt={st.caption || 'Instagram Story'}
                                                            className="w-11 h-14 object-cover rounded-lg border border-[var(--md-sys-color-outline-variant)] shrink-0 bg-[var(--md-sys-color-surface-container-high)]"
                                                        />
                                                    ) : (
                                                        <div className="w-11 h-14 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] flex items-center justify-center shrink-0 text-[var(--md-sys-color-primary)]">
                                                            <History className="w-5 h-5" />
                                                        </div>
                                                    )}
                                                    <div className="min-w-0 flex-1">
                                                        <div className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] line-clamp-2">
                                                            {st.caption || 'Instagram Story'}
                                                        </div>
                                                        {st.permalink && (
                                                            <a
                                                                href={st.permalink}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className={`inline-flex items-center gap-1 text-[11px] text-[var(--md-sys-color-primary)] font-semibold hover:underline mt-0.5 rounded px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                            >
                                                                Buka Story <ExternalLink className="w-2.5 h-2.5" />
                                                            </a>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-1.5 text-[11px] pt-2 border-t border-[var(--md-sys-color-outline-variant)]/60 tabular-nums">
                                                    <div className="text-[var(--md-sys-color-on-surface-muted)]">
                                                        Penonton: <strong className="text-[var(--md-sys-color-on-surface)] sparc-code-id">{reach.toLocaleString('id-ID')}</strong>
                                                    </div>
                                                    <div className="text-[var(--md-sys-color-on-surface-muted)]">
                                                        Tayangan: <strong className="text-[var(--md-sys-color-on-surface)] sparc-code-id">{views.toLocaleString('id-ID')}</strong>
                                                    </div>
                                                    <div className="text-[var(--md-sys-color-on-surface-muted)]">
                                                        Balasan: <strong className="text-[var(--md-sys-color-primary)] sparc-code-id">{replies.toLocaleString('id-ID')}</strong>
                                                    </div>
                                                    <div className="text-[var(--md-sys-color-on-surface-muted)]">
                                                        Navigasi: <strong className="text-[var(--md-sys-color-secondary)] sparc-code-id">{navigation.toLocaleString('id-ID')}</strong>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Tags & Mentions Publik Instagram */}
                        <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] p-4 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div>
                                    <h4 className="font-semibold text-sm text-[var(--md-sys-color-on-surface)] flex items-center gap-2">
                                        <AtSign className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                                        Tags &amp; Mentions Publik Instagram
                                    </h4>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                        Postingan masyarakat &amp; mitra yang menandai atau menyebut @{igAccount?.username || 'instansi'}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        isLoading={isSyncingMentions}
                                        icon={<RefreshCw className="w-3.5 h-3.5" />}
                                        onClick={handleSyncMentions}
                                    >
                                        Tarik Tags &amp; Mentions
                                    </Button>
                                    <span className="text-xs sparc-code-id tabular-nums font-semibold text-[var(--md-sys-color-on-surface)] px-2.5 py-1 rounded-lg bg-[var(--md-sys-color-surface-container-high)]">
                                        {(igAccount?.mentionsData?.total_tagged ?? 0) + (igAccount?.mentionsData?.total_mentioned ?? 0)} Terdata
                                    </span>
                                </div>
                            </div>

                            {!igAccount?.mentionsData ? (
                                <div className="py-6 text-center text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Belum ada data tags &amp; mentions yang ditarik. Klik &ldquo;Tarik Tags &amp; Mentions&rdquo; untuk mengambil daftar postingan yang menandai akun resmi.
                                </div>
                            ) : (igAccount.mentionsData.tagged_posts?.length ?? 0) === 0 && (igAccount.mentionsData.mentioned_posts?.length ?? 0) === 0 ? (
                                <div className="py-6 text-center text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Tidak ada postingan tags atau mentions terbaru ditemukan pada sinkronisasi terakhir ({igAccount.mentionsData.synced_at || '-'}).
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                    {[...(igAccount.mentionsData.tagged_posts ?? []), ...(igAccount.mentionsData.mentioned_posts ?? [])]
                                        .slice(0, 9)
                                        .map((mp) => (
                                            <div
                                                key={mp.id}
                                                className="p-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] space-y-2 flex flex-col justify-between"
                                            >
                                                <div className="space-y-1">
                                                    <div className="flex items-center justify-between gap-2 text-xs">
                                                        <span className="font-semibold text-[var(--md-sys-color-on-surface)]">
                                                            {'username' in mp && mp.username ? `@${mp.username}` : 'Mention Instagram'}
                                                        </span>
                                                        <span className="sparc-code-id tabular-nums text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                            {mp.timestamp ? mp.timestamp.slice(0, 10) : ''}
                                                        </span>
                                                    </div>
                                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] line-clamp-2">
                                                        {mp.caption || '(Tanpa caption)'}
                                                    </p>
                                                </div>
                                                <div className="flex items-center justify-between pt-2 border-t border-[var(--md-sys-color-outline-variant)]/60 text-xs">
                                                    <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-muted)]">
                                                        {'like_count' in mp && mp.like_count !== undefined
                                                            ? `${mp.like_count} suka`
                                                            : mp.media_type || 'IG'}
                                                    </span>
                                                    {mp.permalink && (
                                                        <a
                                                            href={mp.permalink}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className={`inline-flex items-center gap-1 font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                                                        >
                                                            Lihat di IG <ExternalLink className="w-3 h-3" />
                                                        </a>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Manual Metric Input Modal (`POST /report/metrics`) */}
            <Modal
                isOpen={manualModalOpen}
                onClose={() => setManualModalOpen(false)}
                title="Input Metrik Performa Publikasi"
                description="Biarkan kolom kosong apabila kanal tidak menyediakan metrik tersebut (tersimpan sebagai NULL)"
                maxWidth="md"
            >
                <form onSubmit={handleManualSubmit} className="space-y-4" noValidate>
                    <Select
                        label="Pilih Slot Publikasi"
                        value={metricForm.data.publication_id}
                        onChange={(e) => metricForm.setData('publication_id', e.target.value)}
                        error={metricForm.errors.publication_id}
                    >
                        {publications.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.contentId} ({p.platform}): {p.title}
                            </option>
                        ))}
                    </Select>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <Input
                            type="number"
                            min={0}
                            label="Reach"
                            placeholder="Kosong = NULL"
                            value={metricForm.data.reach}
                            onChange={(e) => metricForm.setData('reach', e.target.value)}
                            error={metricForm.errors.reach}
                        />
                        <Input
                            type="number"
                            min={0}
                            label="Impressions"
                            placeholder="Kosong = NULL"
                            value={metricForm.data.impressions}
                            onChange={(e) => metricForm.setData('impressions', e.target.value)}
                        />
                        <Input
                            type="number"
                            min={0}
                            label="Views"
                            placeholder="Kosong = NULL"
                            value={metricForm.data.views}
                            onChange={(e) => metricForm.setData('views', e.target.value)}
                        />
                        <Input
                            type="number"
                            min={0}
                            label="Clicks"
                            placeholder="Kosong = NULL"
                            value={metricForm.data.clicks}
                            onChange={(e) => metricForm.setData('clicks', e.target.value)}
                        />
                        <Input
                            type="number"
                            min={0}
                            label="Likes"
                            placeholder="Kosong = NULL"
                            value={metricForm.data.likes}
                            onChange={(e) => metricForm.setData('likes', e.target.value)}
                        />
                        <Input
                            type="number"
                            min={0}
                            label="Comments"
                            placeholder="Kosong = NULL"
                            value={metricForm.data.comments}
                            onChange={(e) => metricForm.setData('comments', e.target.value)}
                        />
                        <Input
                            type="number"
                            min={0}
                            label="Shares"
                            placeholder="Kosong = NULL"
                            value={metricForm.data.shares}
                            onChange={(e) => metricForm.setData('shares', e.target.value)}
                        />
                        <Input
                            type="number"
                            min={0}
                            label="Saves"
                            placeholder="Kosong = NULL"
                            value={metricForm.data.saves}
                            onChange={(e) => metricForm.setData('saves', e.target.value)}
                        />
                    </div>

                    <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            disabled={metricForm.processing}
                            onClick={() => setManualModalOpen(false)}
                        >
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            isLoading={metricForm.processing}
                            icon={<Download className="w-3.5 h-3.5" />}
                        >
                            Simpan Capaian
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Excel Batch Import Modal (`POST /report/metrics/import-excel`) */}
            <Modal
                isOpen={csvModalOpen}
                onClose={() => setCsvModalOpen(false)}
                title="Impor Excel Performa Publikasi"
                description="Perbarui metrik capaian secara massal menggunakan berkas Microsoft Excel (.xlsx) yang rapi dan mudah diisi"
                maxWidth="lg"
            >
                <form onSubmit={handleExcelSubmit} className="space-y-4" noValidate>
                    {/* Step 1: Download Pre-filled Excel Template */}
                    <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-secondary-container)]/50 border border-[var(--md-sys-color-secondary)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--md-sys-color-on-secondary-container)]">
                                <FileSpreadsheet className="w-4 h-4 text-[var(--md-sys-color-secondary)] shrink-0" />
                                1. Unduh Template Excel (.xlsx) Siap Isi
                            </div>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                                Template sudah terisi daftar <strong>Kode Konten</strong> &amp; <strong>Platform</strong> aktif Anda. Cukup isi angka capaian di Excel lalu simpan.
                            </p>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            icon={<Download className="w-3.5 h-3.5 text-[var(--md-sys-color-secondary)]" />}
                            onClick={handleDownloadExcelTemplate}
                            className="shrink-0"
                        >
                            Unduh Template (.xlsx)
                        </Button>
                    </div>

                    {/* Step 2: Upload Filled Excel File */}
                    <div className="space-y-2">
                        <label className="block text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                            2. Unggah Berkas Excel (.xlsx) yang Telah Diisi
                        </label>
                        <label
                            htmlFor="sparc-excel-upload"
                            className={`flex flex-col items-center justify-center p-5 rounded-xl border-2 border-dashed cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[var(--md-sys-color-primary)] ${
                                excelForm.data.excel_file
                                    ? 'border-[var(--md-sys-color-secondary)] bg-[var(--md-sys-color-secondary-container)]/25'
                                    : 'border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-surface-container-low)]'
                            }`}
                        >
                            <input
                                id="sparc-excel-upload"
                                type="file"
                                accept=".xlsx,.csv,.txt"
                                className="sr-only"
                                onChange={(e) => {
                                    const file = e.target.files?.[0] ?? null;
                                    excelForm.setData('excel_file', file);
                                    excelForm.clearErrors();
                                }}
                            />
                            {excelForm.data.excel_file ? (
                                <div className="text-center space-y-1">
                                    <CheckCircle2 className="w-7 h-7 text-[var(--md-sys-color-secondary)] mx-auto" />
                                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                        {excelForm.data.excel_file.name}
                                    </p>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                        {(excelForm.data.excel_file.size / 1024).toFixed(1)} KB, klik untuk mengganti berkas
                                    </p>
                                </div>
                            ) : (
                                <div className="text-center space-y-1">
                                    <Upload className="w-7 h-7 text-[var(--md-sys-color-primary)] mx-auto" />
                                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Klik untuk memilih berkas Excel (.xlsx)
                                    </p>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                        Mendukung berkas Template Excel (.xlsx), Laporan Ekspor SPARC (.xlsx), maupun CSV
                                    </p>
                                </div>
                            )}
                        </label>
                        {excelForm.errors.excel_file && (
                            <p className="text-xs text-[var(--md-sys-color-error)] font-medium">
                                {excelForm.errors.excel_file}
                            </p>
                        )}
                    </div>

                    {/* Optional Paste from Excel Table */}
                    <div className="pt-1">
                        <button
                            type="button"
                            onClick={() => setShowPasteFallback((prev) => !prev)}
                            className={`text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline cursor-pointer rounded px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none`}
                        >
                            {showPasteFallback
                                ? 'Sembunyikan opsi tempel teks manual'
                                : 'Atau tempel (Copy-Paste) baris langsung dari tabel Excel tanpa unggah file'}
                        </button>

                        {showPasteFallback && (
                            <div className="mt-2.5 space-y-2">
                                <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 text-xs">
                                    <code className="sparc-code-id text-[11px] text-[var(--md-sys-color-on-surface-variant)] overflow-x-auto">
                                        content_id,platform,reach,impressions,views,likes,comments,shares,saves,clicks
                                    </code>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        icon={<Copy className="w-3.5 h-3.5" />}
                                        onClick={handleCopyTemplate}
                                    >
                                        Salin Contoh
                                    </Button>
                                </div>
                                <Textarea
                                    label="Tempel Baris Excel (Copy-Paste Sel) atau CSV"
                                    rows={4}
                                    placeholder="Salin baris dari Excel lalu tempel (Ctrl+V) di sini..."
                                    value={excelForm.data.csv_text}
                                    onChange={(e) => excelForm.setData('csv_text', e.target.value)}
                                    error={excelForm.errors.csv_text}
                                />
                            </div>
                        )}
                    </div>

                    <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            disabled={excelForm.processing}
                            onClick={() => setCsvModalOpen(false)}
                        >
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            isLoading={excelForm.processing}
                            icon={<Upload className="w-3.5 h-3.5" />}
                        >
                            Proses Impor Excel
                        </Button>
                    </div>
                </form>
            </Modal>
            <ContentDetailSheet
                item={activeDetailItem}
                today={today}
                team={team}
                onClose={() => setActiveDetailId(null)}
            />
        </AppLayout>
    );
}
