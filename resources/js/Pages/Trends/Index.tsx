import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import {
    AlertCircle,
    ArrowRight,
    ArrowUpRight,
    AudioLines,
    Filter,
    Hash,
    Lightbulb,
    Newspaper,
    RefreshCw,
    Sparkles,
    TrendingDown,
    TrendingUp,
    Minus,
} from 'lucide-react';
import { AppLayout } from '@/Layouts/AppLayout';
import { PageHeader } from '@/Components/UI/PageHeader';
import { fetchTrends } from '@/lib/traceApu';
import { Button } from '@/Components/UI/Button';
import { TraceApuChat } from '@/Components/TraceApuChat';
import { useToast } from '@/Components/UI/Toast';
import type { TrendHook, TrendInsightItem } from '@/types/traceApu';

interface TrendsIndexProps {
    trends?: TrendInsightItem[];
    hooks?: TrendHook[];
    configured?: boolean;
    lastRefreshed?: string | null;
}

const CATEGORY_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
    format: { label: 'Format', icon: Sparkles },
    topic: { label: 'Topik', icon: Filter },
    hashtag: { label: 'Hashtag', icon: Hash },
    audio: { label: 'Audio', icon: AudioLines },
    news: { label: 'Berita', icon: Newspaper },
};

const MOMENTUM_META: Record<string, { label: string; className: string; icon: React.ComponentType<{ className?: string }> }> = {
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

function formatRefreshed(value?: string | null): string {
    if (!value) {
        return 'Belum pernah disegarkan';
    }
    const date = new Date(value);

    return Number.isNaN(date.getTime()) ? 'Belum pernah disegarkan' : `Terakhir ${date.toLocaleString('id-ID')}`;
}

export default function TrendsIndex({ trends = [], hooks = [], configured = false, lastRefreshed = null }: TrendsIndexProps) {
    const { success, error: toastError } = useToast();
    const [category, setCategory] = useState<string>('all');
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [liveTrends, setLiveTrends] = useState(trends);
    const [liveHooks, setLiveHooks] = useState(hooks);

    useEffect(() => {
        setLiveTrends(trends);
        setLiveHooks(hooks);
    }, [trends, hooks]);

    const filtered = useMemo(
        () => (category === 'all' ? liveTrends : liveTrends.filter((trend) => trend.category === category)),
        [category, liveTrends]
    );

    useEffect(() => {
        if (!isRefreshing) {
            return;
        }

        const poll = async () => {
            const feed = await fetchTrends();
            if (!feed) {
                return;
            }
            setLiveTrends(feed.trends);
            setLiveHooks(feed.hooks);
            if (feed.trends.length > 0) {
                setIsRefreshing(false);
            }
        };

        const timer = window.setInterval(() => void poll(), 4000);
        const stop = window.setTimeout(() => setIsRefreshing(false), 120_000);

        return () => {
            window.clearInterval(timer);
            window.clearTimeout(stop);
        };
    }, [isRefreshing]);

    const handleRefresh = useCallback(() => {
        setIsRefreshing(true);
        router.post(
            '/trends/refresh',
            {},
            {
                preserveScroll: true,
                onSuccess: () => success('Pencarian Tren Dikirim', 'TRACE APU sedang menggali tren terbaru. Hasil muncul otomatis.'),
                onError: () => {
                    setIsRefreshing(false);
                    toastError('Gagal Mencari Tren', 'Coba lagi beberapa saat.');
                },
            }
        );
    }, [success, toastError]);

    const handleApplyHook = useCallback(
        (hook: string) => {
            void navigator.clipboard.writeText(hook).then(
                () => success('Hook Disalin', hook),
                () => toastError('Gagal Menyalin', 'Salin manual dari kartu tren.')
            );
        },
        [success, toastError]
    );

    return (
        <AppLayout title="Tren Konten">
            <Head title="Tren Konten" />

            <PageHeader
                title="Tren Konten"
                subtitle="Tren media sosial Indonesia hasil Google Search grounding dengan sumber atribusi terbuka"
                meta={
                    <span className="text-xs text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                        {formatRefreshed(lastRefreshed)}
                    </span>
                }
                actions={
                    <Button
                        size="md"
                        variant="primary"
                        isLoading={isRefreshing}
                        disabled={!configured}
                        icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                        onClick={handleRefresh}
                    >
                        {isRefreshing ? 'Mencari tren…' : 'Cari tren sekarang'}
                    </Button>
                }
                toolbar={
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter kategori tren">
                        <button
                            type="button"
                            onClick={() => setCategory('all')}
                            className={`h-9 rounded-lg px-3 text-xs font-semibold border transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:scale-[0.98] disabled:opacity-50 ${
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
                                className={`h-9 rounded-lg px-3 text-xs font-semibold border transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:scale-[0.98] disabled:opacity-50 ${
                                    category === key
                                        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/40'
                                        : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                }`}
                            >
                                {meta.label}
                            </button>
                        ))}
                    </div>
                }
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-8">
                    {!configured && (
                        <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--md-sys-color-error)]/30 bg-[var(--md-sys-color-error-container)]/40 p-4 text-xs text-[var(--md-sys-color-on-surface)]">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--md-sys-color-error)]" aria-hidden="true" />
                            <span>
                                Tren belum aktif. Isi <code>GEMINI_API_KEY</code> dan <code>GEMINI_MODEL</code> di
                                environment server, lalu jalankan <code>php artisan trends:refresh</code>.
                            </span>
                        </div>
                    )}

                    {isRefreshing && filtered.length === 0 && (
                        <div className="space-y-3">
                            {[0, 1, 2].map((row) => (
                                <div
                                    key={row}
                                    className="h-28 rounded-2xl border border-[var(--md-sys-color-outline-variant)]/60 shimmer-placeholder"
                                />
                            ))}
                        </div>
                    )}

                    {filtered.length === 0 && !isRefreshing && (
                        <div className="rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-8 text-center">
                            <Sparkles className="mx-auto h-6 w-6 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                            <p className="mt-2 text-sm font-bold text-[var(--md-sys-color-on-surface)]">Belum ada tren tersimpan</p>
                            <p className="mt-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                Klik &ldquo;Cari tren sekarang&rdquo; atau tanya TRACE APU di panel sebelah.
                            </p>
                        </div>
                    )}

                    <div className="space-y-4">
                        {filtered.map((trend) => {
                            const momentum = MOMENTUM_META[trend.momentum] ?? MOMENTUM_META.steady;
                            const categoryMeta = CATEGORY_META[trend.category] ?? CATEGORY_META.topic;
                            const MomentumIcon = momentum.icon;
                            const CategoryIcon = categoryMeta.icon;

                            return (
                                <article
                                    key={trend.id}
                                    className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] p-5 shadow-[var(--md-elevation-1)]"
                                >
                                    <header className="flex flex-wrap items-center gap-2">
                                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--md-sys-color-surface-container)] px-2.5 py-0.5 text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                            <CategoryIcon className="h-3 w-3" aria-hidden="true" />
                                            {categoryMeta.label}
                                        </span>
                                        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${momentum.className}`}>
                                            <MomentumIcon className="h-3 w-3" aria-hidden="true" />
                                            {momentum.label}
                                        </span>
                                        <span className="ml-auto text-xs font-semibold tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                            Skor {trend.relevance_score}
                                        </span>
                                    </header>
                                    <h3 className="mt-2.5 text-sm font-bold text-[var(--md-sys-color-on-surface)]">{trend.title}</h3>
                                    <p className="mt-1 text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">{trend.summary}</p>

                                    {trend.hook_ideas.length > 0 && (
                                        <div className="mt-3.5 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-1.5">
                                            {trend.hook_ideas.map((idea, index) => (
                                                <button
                                                    key={`${trend.id}-hook-${index}`}
                                                    type="button"
                                                    onClick={() => handleApplyHook(idea.hook)}
                                                    className="block w-full rounded-lg bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] px-3 py-2 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:scale-[0.995] disabled:opacity-50 disabled:cursor-not-allowed"
                                                >
                                                    <span className="flex items-start gap-1.5 text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                                        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                                        <span>{idea.hook}</span>
                                                    </span>
                                                    {idea.rationale && (
                                                        <span className="mt-0.5 block text-[11px] text-[var(--md-sys-color-on-surface-variant)] pl-5">
                                                            {idea.rationale}
                                                        </span>
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                    )}

                                    {trend.sources.length > 0 && (
                                        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-[var(--md-sys-color-outline-variant)]/60 pt-2.5">
                                            {trend.sources.slice(0, 4).map((source) => (
                                                <a
                                                    key={source.url}
                                                    href={source.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--md-sys-color-primary)] hover:underline rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1"
                                                >
                                                    <span>{source.title}</span>
                                                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                                </a>
                                            ))}
                                        </div>
                                    )}
                                </article>
                            );
                        })}
                    </div>
                </div>

                <aside className="space-y-4 lg:col-span-4">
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
                                {liveHooks.slice(0, 6).map((hook) => (
                                    <li key={hook.id} className="py-1 first:pt-0 last:pb-0">
                                        <button
                                            type="button"
                                            onClick={() => handleApplyHook(hook.text)}
                                            className="w-full rounded-lg px-2.5 py-2 text-left text-xs text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none active:scale-[0.99]"
                                        >
                                            <span className="block font-medium">{hook.text}</span>
                                            <span className="mt-0.5 block text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                                {hook.category}
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <div className="rounded-2xl bg-[var(--md-sys-color-surface-container-low)] p-4 text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                        <p>
                            Sumber ditampilkan karena Google mensyaratkan atribusi untuk hasil Search grounding.
                            Tren disegarkan otomatis tiap pukul 05.00 dan disimpan 7 hari.
                        </p>
                        <Link
                            href="/studio"
                            className="mt-2.5 inline-flex items-center gap-1 font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1"
                        >
                            <span>Terapkan di Script Studio</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                    </div>
                </aside>
            </div>
        </AppLayout>
    );
}
