import React, { useEffect, useState } from 'react';
import { Link } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, ArrowUpRight, RefreshCw, Sparkles, TrendingUp } from 'lucide-react';
import {
    DASHBOARD_CARD_CLASS,
    DASHBOARD_FOCUS_RING,
} from '@/Components/Dashboard/dashboardHelpers';
import { fetchDigest } from '@/lib/aiAnalysis';
import { MD3_EASING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { AiDigestResult } from '@/types/aiAnalysis';

interface DashboardAiDigestWidgetProps {
    aiConfigured?: boolean;
}

/**
 * Dashboard card: the newest AI period digest. Renders only when AI is configured
 * or an existing digest is present, keeping unconfigured workspaces clean.
 */
export function DashboardAiDigestWidget({ aiConfigured = true }: DashboardAiDigestWidgetProps) {
    const shouldReduceMotion = Boolean(useReducedMotion());
    const [digest, setDigest] = useState<AiDigestResult | null>(null);
    const [configured, setConfigured] = useState(aiConfigured);
    const [initialLoading, setInitialLoading] = useState(aiConfigured);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!aiConfigured) {
            setConfigured(false);
            setInitialLoading(false);
            return;
        }
        let cancelled = false;

        void fetchDigest().then(({ analysis, configured: isConfigured, error: fetchError }) => {
            if (cancelled) {
                return;
            }
            setDigest((analysis?.result as AiDigestResult | null) ?? null);
            setConfigured(isConfigured);
            if (fetchError && isConfigured) {
                setError(fetchError);
            }
            setInitialLoading(false);
        });

        return () => {
            cancelled = true;
        };
    }, [aiConfigured]);

    const refresh = async () => {
        setLoading(true);
        setError(null);
        const { analysis, error: failure } = await fetchDigest(true);
        setLoading(false);

        if (failure) {
            setError(failure);
            return;
        }

        setDigest((analysis?.result as AiDigestResult | null) ?? null);
    };

    if (!digest && !configured) {
        return null;
    }

    return (
        <motion.section
            aria-labelledby="ai-digest-heading"
            whileHover={shouldReduceMotion ? undefined : { y: -1 }}
            transition={{ duration: 0.16, ease: MD3_EASING.standard }}
            className={cn(
                DASHBOARD_CARD_CLASS,
                'space-y-4 hover:shadow-[var(--md-elevation-2)] transition-shadow duration-150 min-w-0'
            )}
        >
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span
                        aria-hidden="true"
                        style={{
                            backgroundColor: 'var(--sparc-brand-blue-soft)',
                            color: 'var(--sparc-brand-blue)',
                        }}
                        className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                    >
                        <Sparkles className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                        <h2
                            id="ai-digest-heading"
                            className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] leading-snug [overflow-wrap:anywhere]"
                        >
                            {digest?.headline ?? 'Ringkasan strategi AI'}
                        </h2>
                        <p className="text-xs sm:text-sm text-[var(--md-sys-color-on-surface-muted)]">
                            {initialLoading
                                ? 'Memuat ringkasan strategi konten...'
                                : digest
                                  ? 'Rekomendasi strategi berdasarkan performa konten'
                                  : 'Belum ada ringkasan periode tersimpan'}
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={refresh}
                    disabled={loading || initialLoading}
                    className={cn(
                        'inline-flex h-9 items-center gap-1.5 text-xs sm:text-sm font-semibold px-3.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-low)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sparc-brand-blue)] focus-visible:transition-none',
                        DASHBOARD_FOCUS_RING
                    )}
                >
                    <RefreshCw
                        className={cn('w-3.5 h-3.5', (loading || initialLoading) && 'motion-safe:animate-spin')}
                        aria-hidden="true"
                    />
                    <span>{digest ? 'Segarkan' : 'Buat ringkasan'}</span>
                </button>
            </div>

            {initialLoading && !digest && (
                <div className="space-y-2.5" aria-busy="true" aria-label="Memuat ringkasan AI">
                    <div className="h-4 w-4/5 rounded-md shimmer-placeholder" />
                    <div className="h-4 w-3/5 rounded-md shimmer-placeholder" />
                </div>
            )}

            {error && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] px-3.5 py-2.5 text-xs sm:text-sm"
                >
                    <span className="flex items-center gap-2 min-w-0">
                        <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="[overflow-wrap:anywhere]">{error}</span>
                    </span>
                    <button
                        type="button"
                        onClick={refresh}
                        disabled={loading}
                        className={cn(
                            'text-xs font-semibold underline cursor-pointer disabled:opacity-50 active:opacity-80 rounded px-1',
                            DASHBOARD_FOCUS_RING
                        )}
                    >
                        Coba lagi
                    </button>
                </div>
            )}

            {digest && (
                <div className="space-y-3.5">
                    <p className="text-sm leading-relaxed text-[var(--md-sys-color-on-surface-variant)] [overflow-wrap:anywhere]">
                        {digest.summary}
                    </p>

                    {digest.winning_patterns.length > 0 && (
                        <div className="space-y-1.5">
                            <p className="text-xs sm:text-sm font-semibold text-[var(--sparc-brand-green-ink)] flex items-center gap-1.5">
                                <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>Pola berhasil</span>
                            </p>
                            <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                                {digest.winning_patterns.slice(0, 3).map((pattern) => (
                                    <li key={pattern} className="[overflow-wrap:anywhere]">
                                        {pattern}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {digest.pillar_recommendations.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {digest.pillar_recommendations.slice(0, 3).map((idea) => (
                                <span
                                    key={idea}
                                    className="text-xs font-medium px-3 py-1 rounded-full bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)]"
                                >
                                    {idea}
                                </span>
                            ))}
                        </div>
                    )}

                    <div>
                        <Link
                            href="/trends"
                            className={cn(
                                'inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[var(--sparc-brand-blue)] hover:underline rounded-md px-1 py-0.5 active:opacity-85',
                                DASHBOARD_FOCUS_RING
                            )}
                        >
                            <span>Lihat tren terkait</span>
                            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                        </Link>
                    </div>
                </div>
            )}
        </motion.section>
    );
}
