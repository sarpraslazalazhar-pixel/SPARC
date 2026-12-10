import React, { useCallback, useMemo, useState } from 'react';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertCircle,
    ArrowRight,
    ArrowUpRight,
    AudioLines,
    CalendarPlus,
    Copy,
    FileText,
    Filter,
    Hash,
    Lightbulb,
    Minus,
    Newspaper,
    RefreshCw,
    RotateCcw,
    Search,
    Settings,
    Sparkles,
    Target,
    TrendingDown,
    TrendingUp,
    X,
} from 'lucide-react';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Button } from '@/Components/UI/Button';
import { Badge } from '@/Components/UI/Badge';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { Select } from '@/Components/UI/Select';
import { PillarSelect } from '@/Components/UI/PillarSelect';
import { Textarea } from '@/Components/UI/Textarea';
import { PillarTag, pillarLabel, usePillars, type SocialPlatform } from '@/Components/UI/Semantics';
import { TraceApuChat } from '@/Components/TraceApuChat';
import { useToast } from '@/Components/UI/Toast';
import { dismissTrend, refreshTrends } from '@/lib/traceApu';
import { safeExternalHref } from '@/lib/urlSafety';
import { copyToClipboard } from '@/lib/utils';
import type { AccountThemeProfile, TrendHook, TrendInsightItem } from '@/types/traceApu';

interface TrendsIndexProps {
    today?: string;
    trends?: TrendInsightItem[];
    hooks?: TrendHook[];
    configured?: boolean;
    lastRefreshed?: string | null;
    accountTheme?: AccountThemeProfile;
    team?: Array<{ id: string; name: string }>;
}

const CATEGORY_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
    format: { label: 'Format', icon: Sparkles },
    topic: { label: 'Topik', icon: Filter },
    hashtag: { label: 'Hashtag', icon: Hash },
    audio: { label: 'Audio', icon: AudioLines },
    news: { label: 'Berita', icon: Newspaper },
};

const MOMENTUM_META: Record<
    string,
    { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
    rising: {
        label: 'Naik',
        className: 'text-[var(--md-sys-color-secondary)]',
        icon: TrendingUp,
    },
    steady: {
        label: 'Stabil',
        className: 'text-[var(--md-sys-color-on-surface-variant)]',
        icon: Minus,
    },
    declining: {
        label: 'Turun',
        className: 'text-[var(--md-sys-color-error)]',
        icon: TrendingDown,
    },
};

const FORMAT_LABELS: Record<string, string> = {
    reels_shorts: 'Reels / Video Pendek',
    carousel_feed: 'Carousel',
    single_feed: 'Single Feed',
};

const GROUNDING_LABELS: Record<string, { label: string; variant: 'info' | 'success' | 'default' }> = {
    gemini_search: { label: 'Google Search', variant: 'info' },
    hybrid_rss: { label: 'Feed Publik Indonesia', variant: 'success' },
    ai_curated: { label: 'Kurasi Profil Akun', variant: 'default' },
};

function formatRefreshed(value?: string | null): string {
    if (!value) {
        return 'Belum pernah disegarkan';
    }
    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? 'Belum pernah disegarkan'
        : `Terakhir diperbarui ${date.toLocaleString('id-ID')}`;
}

function addDaysIso(baseDate: string, days: number): string {
    const parsed = new Date(`${baseDate.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
        return baseDate;
    }
    parsed.setDate(parsed.getDate() + days);

    return parsed.toISOString().slice(0, 10);
}

function mapTrendFormatToPlanner(format?: string | null): string {
    if (format === 'carousel_feed') {
        return 'carousel';
    }
    if (format === 'single_feed') {
        return 'single_image';
    }

    return 'reels_shorts';
}

function mapTrendFormatToStudio(format?: string | null): 'reels_shorts' | 'carousel_feed' | 'single_feed' {
    if (format === 'carousel_feed' || format === 'single_feed') {
        return format;
    }

    return 'reels_shorts';
}

export default function TrendsIndex({
    today = '2026-12-10',
    trends = [],
    hooks = [],
    configured = false,
    lastRefreshed = null,
    accountTheme,
    team = [],
}: TrendsIndexProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const currentUser = props.auth?.user;
    const pillars = usePillars();
    const { success, error: toastError } = useToast();

    const canUseAi = Boolean(can?.useAi);
    const canCreateContent = Boolean(can?.createContent || can?.editContent);
    const canDismiss = Boolean(can?.useAi || can?.editContent);
    const canManageAccountTheme = Boolean(can?.manageSettings || can?.configureAi);

    const [liveTrends, setLiveTrends] = useState<TrendInsightItem[]>(trends);
    const [liveHooks, setLiveHooks] = useState<TrendHook[]>(hooks);
    const [liveLastRefreshed, setLiveLastRefreshed] = useState<string | null>(lastRefreshed);
    const [liveAccountTheme, setLiveAccountTheme] = useState<AccountThemeProfile | undefined>(accountTheme);

    React.useEffect(() => {
        setLiveTrends(trends);
        setLiveHooks(hooks);
        setLiveLastRefreshed(lastRefreshed);
        setLiveAccountTheme(accountTheme);
    }, [accountTheme, hooks, lastRefreshed, trends]);

    const [category, setCategory] = useState<string>('all');
    const [filterPillar, setFilterPillar] = useState<string>('all');
    const [searchQuery, setSearchQuery] = useState<string>('');

    const [refreshPillar, setRefreshPillar] = useState<string>('all');
    const [refreshTopic, setRefreshTopic] = useState<string>('');
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [refreshError, setRefreshError] = useState<string | null>(null);
    const [dismissingId, setDismissingId] = useState<number | null>(null);

    const [plannerModalTrend, setPlannerModalTrend] = useState<TrendInsightItem | null>(null);
    const [studioSubmittingId, setStudioSubmittingId] = useState<number | null>(null);

    const picOptions = useMemo(() => {
        const names = new Set<string>();
        if (currentUser?.name) {
            names.add(currentUser.name);
        }
        for (const member of team) {
            if (member.name) {
                names.add(member.name);
            }
        }
        if (names.size === 0) {
            names.add('Tim Konten');
        }

        return Array.from(names);
    }, [currentUser?.name, team]);

    const contentForm = useForm({
        title: '',
        platform: 'instagram' as SocialPlatform,
        format: 'reels_shorts',
        pillar: pillars[0]?.key ?? 'edukasi',
        pic_name: picOptions[0] ?? 'Tim Konten',
        priority: 'normal',
        production_deadline: addDaysIso(today, 2),
        publish_date: addDaysIso(today, 4),
        brief: '',
        caption: '',
        ref_design_url: '',
        status: 'briefing',
        redirect_to: 'stay',
    });

    const filtered = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();

        return liveTrends.filter((trend) => {
            if (category !== 'all' && trend.category !== category) {
                return false;
            }
            if (filterPillar !== 'all' && !(trend.recommended_pillars ?? []).includes(filterPillar)) {
                return false;
            }
            if (q !== '') {
                const inTitle = trend.title.toLowerCase().includes(q);
                const inSummary = trend.summary.toLowerCase().includes(q);
                const inIdeas = trend.content_ideas.some((idea) => idea.toLowerCase().includes(q));
                const inHooks = trend.hook_ideas.some((h) => h.hook.toLowerCase().includes(q));
                if (!inTitle && !inSummary && !inIdeas && !inHooks) {
                    return false;
                }
            }

            return true;
        });
    }, [category, filterPillar, liveTrends, searchQuery]);

    const hasActiveFilters = category !== 'all' || filterPillar !== 'all' || searchQuery.trim() !== '';

    const resetFilters = useCallback(() => {
        setCategory('all');
        setFilterPillar('all');
        setSearchQuery('');
    }, []);

    const handleRefresh = useCallback(async () => {
        if (!configured || !canUseAi || isRefreshing) {
            return;
        }

        setIsRefreshing(true);
        setRefreshError(null);

        const result = await refreshTrends({
            pillar: refreshPillar,
            topic: refreshTopic,
        });

        setIsRefreshing(false);

        if (!result.ok || !result.feed) {
            const message = result.message ?? 'Pencarian tren gagal dijalankan. Coba lagi beberapa saat.';
            setRefreshError(message);
            toastError('Pencarian Tren Gagal', message);
            return;
        }

        setLiveTrends(result.feed.trends);
        setLiveHooks(result.feed.hooks);
        setLiveLastRefreshed(result.feed.lastRefreshed);
        if (result.feed.accountTheme) {
            setLiveAccountTheme(result.feed.accountTheme);
        }

        const savedCount = result.feed.saved ?? result.feed.trends.length;
        success(
            'Tren Konten Diperbarui',
            savedCount > 0
                ? `${savedCount} tren relevan berhasil diselaraskan dengan tema akun.`
                : 'Pencarian selesai, belum ada tren baru yang ditambahkan.'
        );
    }, [canUseAi, configured, isRefreshing, refreshPillar, refreshTopic, success, toastError]);

    const handleDismiss = useCallback(
        async (trendId: number) => {
            setDismissingId(trendId);
            const ok = await dismissTrend(trendId);
            setDismissingId(null);

            if (!ok) {
                toastError('Gagal Menyembunyikan Tren', 'Coba lagi beberapa saat.');
                return;
            }

            setLiveTrends((prev) => prev.filter((item) => item.id !== trendId));
            setLiveHooks((prev) => prev.filter((hook) => hook.trend_id !== trendId));
            success('Tren Disembunyikan', 'Kartu tren dihapus dari daftar aktif.');
        },
        [success, toastError]
    );

    const handleApplyHook = useCallback(
        (hook: string) => {
            void copyToClipboard(hook).then((ok) => {
                if (ok) {
                    success('Hook Disalin', hook);
                } else {
                    toastError('Gagal Menyalin', 'Salin manual dari kartu tren.');
                }
            });
        },
        [success, toastError]
    );

    const openPlannerModal = useCallback(
        (trend: TrendInsightItem, preferredIdea?: string) => {
            const firstHook = trend.hook_ideas[0]?.hook ?? '';
            const chosenIdea = preferredIdea ?? trend.content_ideas[0] ?? trend.title;
            const firstSafeSource = trend.sources.map((s) => safeExternalHref(s.url)).find(Boolean) ?? '';
            const defaultPillar =
                trend.recommended_pillars?.[0] ?? pillars[0]?.key ?? 'edukasi';

            contentForm.clearErrors();
            contentForm.setData({
                title: chosenIdea.slice(0, 180),
                platform: 'instagram',
                format: mapTrendFormatToPlanner(trend.recommended_format),
                pillar: defaultPillar,
                pic_name: picOptions[0] ?? 'Tim Konten',
                priority: 'normal',
                production_deadline: addDaysIso(today, 2),
                publish_date: addDaysIso(today, 4),
                brief: [
                    `Diangkat dari tren: ${trend.title}`,
                    trend.summary,
                    preferredIdea ? `Ide konten: ${preferredIdea}` : '',
                    firstSafeSource ? `Sumber: ${firstSafeSource}` : '',
                ]
                    .filter(Boolean)
                    .join('\n\n'),
                caption: firstHook,
                ref_design_url: firstSafeSource,
                status: 'briefing',
                redirect_to: 'stay',
            });
            setPlannerModalTrend(trend);
        },
        [contentForm, picOptions, pillars, today]
    );

    const handleSubmitPlannerModal = (event: React.FormEvent) => {
        event.preventDefault();
        contentForm.post('/content', {
            preserveScroll: true,
            onSuccess: () => {
                setPlannerModalTrend(null);
                success('Masuk ke Content Planner', 'Rencana konten baru dari tren berhasil disimpan.');
            },
            onError: () => {
                toastError('Gagal Menyimpan Konten', 'Periksa judul, pilar, dan tanggal tayang.');
            },
        });
    };

    const handleSendToStudio = useCallback(
        (trend: TrendInsightItem, preferredIdea?: string) => {
            if (!canCreateContent || studioSubmittingId !== null) {
                return;
            }
            setStudioSubmittingId(trend.id);

            const firstSafeSource = trend.sources.map((s) => safeExternalHref(s.url)).find(Boolean) ?? '';
            const hookText = trend.hook_ideas[0]?.hook ?? '';
            const bodyBrief = [
                preferredIdea ?? trend.content_ideas[0] ?? '',
                trend.summary,
            ]
                .filter(Boolean)
                .join('\n\n');

            router.post(
                '/studio/projects',
                {
                    title: (preferredIdea ?? trend.title).slice(0, 160),
                    format: mapTrendFormatToStudio(trend.recommended_format),
                    pillar: trend.recommended_pillars?.[0] ?? pillars[0]?.key ?? 'edukasi',
                    pic_name: picOptions[0] ?? 'Tim Konten',
                    target_date: addDaysIso(today, 4),
                    hook_text: hookText,
                    body_brief: bodyBrief,
                    caption: hookText,
                    reference_url: firstSafeSource,
                    source_trend_title: trend.title,
                },
                {
                    onError: () => {
                        toastError('Gagal Membuka Script Studio', 'Pastikan Anda memiliki izin membuat konten.');
                    },
                    onFinish: () => setStudioSubmittingId(null),
                }
            );
        },
        [canCreateContent, picOptions, pillars, studioSubmittingId, today, toastError]
    );

    return (
        <AppLayout title="Tren Konten">
            <Head title="Tren Konten" />

            <PageHeader
                actions={
                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                        <div className="w-full sm:w-44">
                            <PillarSelect
                                aria-label="Fokus pilar pencarian tren"
                                includeAllOption
                                reserveHelperSpace={false}
                                value={refreshPillar}
                                onChange={(e) => setRefreshPillar(e.target.value)}
                            />
                        </div>
                        <input
                            type="text"
                            aria-label="Kata kunci fokus tren opsional"
                            placeholder="Fokus topik (opsional)…"
                            value={refreshTopic}
                            onChange={(e) => setRefreshTopic(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleRefresh();
                                }
                            }}
                            disabled={!configured || !canUseAi || isRefreshing}
                            className="h-9 w-full sm:w-48 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] px-3 text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-none hover:border-[var(--md-sys-color-outline)] focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] disabled:opacity-50"
                        />
                        <Button
                            size="md"
                            variant="primary"
                            isLoading={isRefreshing}
                            disabled={!configured || !canUseAi}
                            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                            onClick={() => void handleRefresh()}
                            className="w-full sm:w-auto"
                        >
                            {isRefreshing ? 'Mencari tren…' : 'Cari tren sekarang'}
                        </Button>
                    </div>
                }
                toolbar={
                    <div className="flex flex-col gap-3 w-full">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div
                                className="flex flex-wrap items-center gap-1.5"
                                role="group"
                                aria-label="Filter kategori tren"
                            >
                                <button
                                    type="button"
                                    onClick={() => setCategory('all')}
                                    className={`h-9 rounded-lg px-3 text-xs font-semibold border transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:scale-[0.98] ${
                                        category === 'all'
                                            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/40'
                                            : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                    }`}
                                >
                                    Semua
                                </button>
                                {Object.entries(CATEGORY_META).map(([key, meta]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => setCategory(key)}
                                        className={`h-9 rounded-lg px-3 text-xs font-semibold border transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:scale-[0.98] ${
                                            category === key
                                                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/40'
                                                : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                        }`}
                                    >
                                        {meta.label}
                                    </button>
                                ))}
                            </div>

                            <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                {formatRefreshed(liveLastRefreshed)}
                            </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
                                <Search
                                    className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--md-sys-color-on-surface-muted)] pointer-events-none"
                                    aria-hidden="true"
                                />
                                <input
                                    type="search"
                                    aria-label="Cari tren tersimpan"
                                    placeholder="Cari judul, ide konten, atau hook…"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="h-9 w-full rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] pl-8 pr-3 text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-none hover:border-[var(--md-sys-color-outline)] focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                />
                            </div>

                            <div className="w-full sm:w-44">
                                <PillarSelect
                                    aria-label="Filter hasil tren berdasarkan pilar"
                                    includeAllOption
                                    reserveHelperSpace={false}
                                    value={filterPillar}
                                    onChange={(e) => setFilterPillar(e.target.value)}
                                />
                            </div>

                            {hasActiveFilters && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="md"
                                    icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                                    onClick={resetFilters}
                                >
                                    Reset filter
                                </Button>
                            )}
                        </div>
                    </div>
                }
            />

            {/* Active Account Theme Summary Strip */}
            {liveAccountTheme && (
                <section
                    aria-label="Konteks tema akun aktif"
                    className="mb-5 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] px-4 py-3 shadow-[var(--md-elevation-1)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                    <div className="flex items-start gap-2.5 min-w-0">
                        <span className="mt-0.5 inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] shrink-0">
                            <Target className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold text-[var(--md-sys-color-on-surface)]">
                                    Tema Akun: {liveAccountTheme.resolved_name}
                                </span>
                                <Badge variant={liveAccountTheme.has_custom_profile ? 'success' : 'default'}>
                                    {liveAccountTheme.has_custom_profile ? 'Profil Kustom' : 'Otomatis dari Akun & Pilar'}
                                </Badge>
                            </div>
                            <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] line-clamp-2 [overflow-wrap:anywhere]">
                                {liveAccountTheme.resolved_niche}
                            </p>
                        </div>
                    </div>

                    {canManageAccountTheme && (
                        <Link
                            href="/settings"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] px-3 text-xs font-semibold text-[var(--md-sys-color-on-surface)] shrink-0 self-start sm:self-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                        >
                            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Atur Profil Akun</span>
                        </Link>
                    )}
                </section>
            )}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
                <div className="space-y-4 lg:col-span-8 min-w-0">
                    {!configured && (
                        <div
                            role="alert"
                            className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[var(--md-sys-color-error)]/30 bg-[var(--md-sys-color-error-container)]/40 p-4 text-xs text-[var(--md-sys-color-on-surface)]"
                        >
                            <div className="flex items-start gap-2.5 min-w-0">
                                <AlertCircle
                                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--md-sys-color-error)]"
                                    aria-hidden="true"
                                />
                                <span>
                                    Layanan AI belum memiliki API key aktif. Lengkapi kredensial pada Pengaturan
                                    Konfigurasi TRACE APU untuk mulai mencari tren.
                                </span>
                            </div>
                            {canManageAccountTheme && (
                                <Link
                                    href="/settings"
                                    className="font-semibold text-[var(--md-sys-color-primary)] hover:underline shrink-0"
                                >
                                    Buka Pengaturan
                                </Link>
                            )}
                        </div>
                    )}

                    {refreshError && (
                        <div
                            role="alert"
                            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--md-sys-color-error)]/35 bg-[var(--md-sys-color-error-container)]/50 p-4 text-xs text-[var(--md-sys-color-on-error-container)]"
                        >
                            <span className="flex items-start gap-2 min-w-0">
                                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                <span className="[overflow-wrap:anywhere]">{refreshError}</span>
                            </span>
                            {canUseAi && configured && (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => void handleRefresh()}
                                >
                                    Coba lagi
                                </Button>
                            )}
                        </div>
                    )}

                    {isRefreshing && (
                        <div
                            aria-live="polite"
                            className="rounded-2xl border border-[var(--md-sys-color-primary)]/30 bg-[var(--md-sys-color-primary-container)]/35 px-4 py-3 text-xs font-medium text-[var(--md-sys-color-on-surface)] flex items-center gap-2.5"
                        >
                            <RefreshCw className="h-4 w-4 animate-spin text-[var(--md-sys-color-primary)] shrink-0" aria-hidden="true" />
                            <span>
                                Sedang menggali tren terbaru dan menyelaraskannya dengan tema akun serta pilar aktif…
                            </span>
                        </div>
                    )}

                    {isRefreshing && filtered.length === 0 && (
                        <div className="space-y-3" aria-busy="true">
                            {[0, 1, 2].map((row) => (
                                <div
                                    key={row}
                                    className="h-32 rounded-2xl border border-[var(--md-sys-color-outline-variant)]/60 shimmer-placeholder"
                                />
                            ))}
                        </div>
                    )}

                    {filtered.length === 0 && !isRefreshing && (
                        <div className="rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-8 text-center space-y-3">
                            <TrendingUp className="mx-auto h-7 w-7 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                            {hasActiveFilters && liveTrends.length > 0 ? (
                                <>
                                    <p className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                        Tidak ada tren yang cocok dengan filter saat ini
                                    </p>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                        Ubah kata kunci pencarian, kategori, atau pilihan pilar konten.
                                    </p>
                                    <div className="pt-1">
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="secondary"
                                            onClick={resetFilters}
                                        >
                                            Reset semua filter
                                        </Button>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <p className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                                        Belum ada tren konten tersimpan
                                    </p>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                        Klik tombol pencarian di atas untuk mengumpulkan tren sesuai profil dan pilar akun
                                        Anda, atau diskusikan ide konten lewat panel TRACE APU.
                                    </p>
                                    {configured && canUseAi && (
                                        <div className="pt-1">
                                            <Button
                                                type="button"
                                                size="md"
                                                variant="primary"
                                                icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                                                onClick={() => void handleRefresh()}
                                            >
                                                Cari tren sekarang
                                            </Button>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    )}

                    <div className="space-y-4">
                        {filtered.map((trend) => {
                            const momentum = MOMENTUM_META[trend.momentum] ?? MOMENTUM_META.steady;
                            const categoryMeta = CATEGORY_META[trend.category] ?? CATEGORY_META.topic;
                            const MomentumIcon = momentum.icon;
                            const CategoryIcon = categoryMeta.icon;
                            const grounding =
                                GROUNDING_LABELS[trend.grounding_mode ?? 'gemini_search'] ??
                                GROUNDING_LABELS.gemini_search;
                            const formatLabel = trend.recommended_format
                                ? FORMAT_LABELS[trend.recommended_format] ?? trend.recommended_format
                                : null;

                            return (
                                <article
                                    key={trend.id}
                                    className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-5 shadow-[var(--md-elevation-1)] space-y-3.5 min-w-0"
                                >
                                    <header className="flex flex-wrap items-center gap-2">
                                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--md-sys-color-surface-container)] px-2.5 py-0.5 text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                            <CategoryIcon className="h-3 w-3" aria-hidden="true" />
                                            {categoryMeta.label}
                                        </span>
                                        <span
                                            className={`inline-flex items-center gap-1 text-xs font-semibold ${momentum.className}`}
                                        >
                                            <MomentumIcon className="h-3 w-3" aria-hidden="true" />
                                            {momentum.label}
                                        </span>
                                        {formatLabel && <Badge variant="default">{formatLabel}</Badge>}
                                        <Badge variant={grounding.variant}>{grounding.label}</Badge>

                                        <div className="ml-auto flex items-center gap-2">
                                            <span className="text-xs font-semibold tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                Skor {trend.relevance_score}
                                            </span>
                                            {canDismiss && (
                                                <button
                                                    type="button"
                                                    aria-label={`Sembunyikan tren ${trend.title}`}
                                                    title="Sembunyikan tren ini"
                                                    disabled={dismissingId === trend.id}
                                                    onClick={() => void handleDismiss(trend.id)}
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--md-sys-color-on-surface-muted)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] disabled:opacity-50"
                                                >
                                                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                                                </button>
                                            )}
                                        </div>
                                    </header>

                                    <div>
                                        <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)] [overflow-wrap:anywhere]">
                                            {trend.title}
                                        </h3>
                                        <p className="mt-1 text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)] [overflow-wrap:anywhere]">
                                            {trend.summary}
                                        </p>
                                    </div>

                                    {((trend.recommended_pillars?.length ?? 0) > 0 || trend.search_focus) && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {(trend.recommended_pillars ?? []).map((pillarKey) => (
                                                <PillarTag key={pillarKey} pillar={pillarKey} />
                                            ))}
                                            {trend.search_focus && (
                                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/70 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                    Fokus: {trend.search_focus}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {trend.hook_ideas.length > 0 && (
                                        <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-1.5">
                                            <p className="text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                                Hook pembuka (klik untuk salin)
                                            </p>
                                            {trend.hook_ideas.map((idea, index) => (
                                                <button
                                                    key={`${trend.id}-hook-${index}`}
                                                    type="button"
                                                    onClick={() => handleApplyHook(idea.hook)}
                                                    className="block w-full rounded-lg bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] px-3 py-2 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:scale-[0.995]"
                                                >
                                                    <span className="flex items-start justify-between gap-2 text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                                        <span className="flex items-start gap-1.5 min-w-0">
                                                            <Lightbulb
                                                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--md-sys-color-primary)]"
                                                                aria-hidden="true"
                                                            />
                                                            <span className="[overflow-wrap:anywhere]">{idea.hook}</span>
                                                        </span>
                                                        <Copy
                                                            className="mt-0.5 h-3 w-3 shrink-0 text-[var(--md-sys-color-on-surface-muted)]"
                                                            aria-hidden="true"
                                                        />
                                                    </span>
                                                    {idea.rationale && (
                                                        <span className="mt-0.5 block text-[11px] text-[var(--md-sys-color-on-surface-variant)] pl-5 [overflow-wrap:anywhere]">
                                                            {idea.rationale}
                                                        </span>
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                    )}

                                    {trend.content_ideas.length > 0 && (
                                        <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-1.5">
                                            <p className="text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                                Ide konten siap eksekusi
                                            </p>
                                            <ul className="space-y-1.5">
                                                {trend.content_ideas.map((idea, idx) => (
                                                    <li
                                                        key={`${trend.id}-idea-${idx}`}
                                                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)]/60 px-3 py-2 text-xs"
                                                    >
                                                        <span className="text-[var(--md-sys-color-on-surface)] [overflow-wrap:anywhere]">
                                                            {idea}
                                                        </span>
                                                        {canCreateContent && (
                                                            <button
                                                                type="button"
                                                                onClick={() => openPlannerModal(trend, idea)}
                                                                className="text-[11px] font-semibold text-[var(--md-sys-color-primary)] hover:underline shrink-0 self-start sm:self-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] rounded px-1"
                                                            >
                                                                Pakai ide ini
                                                            </button>
                                                        )}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}

                                    {trend.sources.length > 0 ? (
                                        <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-[var(--md-sys-color-outline-variant)]/60 pt-2.5">
                                            {trend.sources.slice(0, 4).map((source) => {
                                                const safeUrl = safeExternalHref(source.url);
                                                if (!safeUrl) {
                                                    return null;
                                                }
                                                return (
                                                    <a
                                                        key={source.url}
                                                        href={safeUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--md-sys-color-primary)] hover:underline rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 [overflow-wrap:anywhere]"
                                                    >
                                                        <span>{source.title}</span>
                                                        <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                                                    </a>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        trend.grounding_mode === 'ai_curated' && (
                                            <p className="border-t border-[var(--md-sys-color-outline-variant)]/60 pt-2.5 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                                                Disusun dari analisis profil akun dan pilar aktif (tanpa sumber web eksternal).
                                            </p>
                                        )
                                    )}

                                    {canCreateContent && (
                                        <footer className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 flex flex-wrap items-center justify-end gap-2">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="secondary"
                                                icon={<CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />}
                                                onClick={() => openPlannerModal(trend)}
                                            >
                                                Jadikan Rencana Konten
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="primary"
                                                isLoading={studioSubmittingId === trend.id}
                                                icon={<FileText className="h-3.5 w-3.5" aria-hidden="true" />}
                                                onClick={() => handleSendToStudio(trend)}
                                            >
                                                Buat Naskah Studio
                                            </Button>
                                        </footer>
                                    )}
                                </article>
                            );
                        })}
                    </div>
                </div>

                <aside className="space-y-4 lg:col-span-4 min-w-0">
                    <TraceApuChat scope="global" onApplyHook={handleApplyHook} />

                    <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-4 shadow-[var(--md-elevation-1)]">
                        <h3 className="flex items-center gap-1.5 text-xs font-bold text-[var(--md-sys-color-on-surface)]">
                            <Lightbulb className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                            Hook Bank aktif
                        </h3>
                        {liveHooks.length === 0 ? (
                            <p className="mt-2 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                Hook otomatis diambil dari tren aktif begitu pencarian selesai.
                            </p>
                        ) : (
                            <ul className="mt-3 divide-y divide-[var(--md-sys-color-outline-variant)]/60">
                                {liveHooks.slice(0, 8).map((hook) => (
                                    <li key={hook.id} className="py-1 first:pt-0 last:pb-0">
                                        <button
                                            type="button"
                                            onClick={() => handleApplyHook(hook.text)}
                                            className="w-full rounded-lg px-2.5 py-2 text-left text-xs text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none active:scale-[0.99]"
                                        >
                                            <span className="block font-medium [overflow-wrap:anywhere]">
                                                {hook.text}
                                            </span>
                                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                                <span>{hook.category}</span>
                                                {hook.recommended_pillars?.[0] && (
                                                    <span>
                                                        · {pillarLabel(hook.recommended_pillars[0], pillars)}
                                                    </span>
                                                )}
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)] p-4 text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)] space-y-2">
                        <p>
                            Tren disegarkan otomatis setiap hari pukul 05.00 WIB dan disimpan aktif selama 7 hari.
                            Sumber ditautkan saat tersedia dari pencarian langsung atau feed publik.
                        </p>
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                            <Link
                                href="/studio"
                                className="inline-flex items-center gap-1 font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1"
                            >
                                <span>Buka Script Studio</span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </Link>
                            <Link
                                href="/content"
                                className="inline-flex items-center gap-1 font-semibold text-[var(--md-sys-color-on-surface)] hover:underline rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1"
                            >
                                <span>Lihat Content Planner</span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </Link>
                        </div>
                    </div>
                </aside>
            </div>

            {/* Quick Convert Trend -> Content Planner Modal */}
            <Modal
                isOpen={Boolean(plannerModalTrend)}
                onClose={() => !contentForm.processing && setPlannerModalTrend(null)}
                title="Jadikan Rencana Konten"
                description={
                    plannerModalTrend
                        ? `Buat item Content Planner dari tren "${plannerModalTrend.title}"`
                        : undefined
                }
                maxWidth="lg"
            >
                <form onSubmit={handleSubmitPlannerModal} className="space-y-4" noValidate>
                    <Input
                        label="Judul Konten"
                        required
                        value={contentForm.data.title}
                        onChange={(e) => contentForm.setData('title', e.target.value)}
                        error={contentForm.errors.title}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Select
                            label="Kanal Distribusi"
                            value={contentForm.data.platform}
                            onChange={(e) => contentForm.setData('platform', e.target.value as SocialPlatform)}
                        >
                            <option value="instagram">Instagram</option>
                            <option value="tiktok">TikTok</option>
                            <option value="youtube">YouTube</option>
                            <option value="website">Website Resmi</option>
                            <option value="whatsapp">WhatsApp Broadcast</option>
                            <option value="facebook">Facebook</option>
                        </Select>

                        <Select
                            label="Format Visual"
                            value={contentForm.data.format}
                            onChange={(e) => contentForm.setData('format', e.target.value)}
                        >
                            <option value="reels_shorts">Reels / Short Video</option>
                            <option value="carousel">Carousel Multi-Slide</option>
                            <option value="single_image">Single Feed / Poster</option>
                            <option value="video_long">Video Liputan / Dokumenter</option>
                            <option value="artikel">Artikel / Rilis Pers</option>
                        </Select>

                        <PillarSelect
                            label="Pilar Konten"
                            value={contentForm.data.pillar}
                            onChange={(e) => contentForm.setData('pillar', e.target.value)}
                            error={contentForm.errors.pillar}
                        />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Select
                            label="Penanggung Jawab (PIC)"
                            value={contentForm.data.pic_name}
                            onChange={(e) => contentForm.setData('pic_name', e.target.value)}
                        >
                            {picOptions.map((pic) => (
                                <option key={pic} value={pic}>
                                    {pic}
                                </option>
                            ))}
                        </Select>

                        <Input
                            type="date"
                            label="Tenggat Produksi"
                            required
                            value={contentForm.data.production_deadline}
                            onChange={(e) => contentForm.setData('production_deadline', e.target.value)}
                            error={contentForm.errors.production_deadline}
                        />

                        <Input
                            type="date"
                            label="Rencana Tanggal Tayang"
                            required
                            value={contentForm.data.publish_date}
                            onChange={(e) => contentForm.setData('publish_date', e.target.value)}
                            error={contentForm.errors.publish_date}
                        />
                    </div>

                    <Textarea
                        label="Brief Kreatif"
                        rows={3}
                        value={contentForm.data.brief}
                        onChange={(e) => contentForm.setData('brief', e.target.value)}
                    />

                    <Textarea
                        label="Draft Awal Caption / Hook"
                        rows={2}
                        value={contentForm.data.caption}
                        onChange={(e) => contentForm.setData('caption', e.target.value)}
                    />

                    <Input
                        type="url"
                        label="Link Referensi (Opsional)"
                        placeholder="https://..."
                        value={contentForm.data.ref_design_url}
                        onChange={(e) => contentForm.setData('ref_design_url', e.target.value)}
                        error={contentForm.errors.ref_design_url}
                    />

                    <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            disabled={contentForm.processing}
                            onClick={() => setPlannerModalTrend(null)}
                        >
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            isLoading={contentForm.processing}
                        >
                            Simpan ke Content Planner
                        </Button>
                    </div>
                </form>
            </Modal>
        </AppLayout>
    );
}
