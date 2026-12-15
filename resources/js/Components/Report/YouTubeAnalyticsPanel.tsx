import React from 'react';
import { Clock, Eye, RefreshCw, TrendingUp, Users } from 'lucide-react';
import { YoutubeIcon } from '@/Components/Icons';
import { Button } from '@/Components/UI/Button';
import type { YouTubeConnectionSettings } from '@/types/sparc';

interface YouTubeAnalyticsPanelProps {
    ytAccount: YouTubeConnectionSettings;
    canSync: boolean;
    isSyncing: boolean;
    onSyncProfile: () => void;
    onSyncDemographics?: () => void;
    isSyncingDemographics?: boolean;
}

export const YouTubeAnalyticsPanel: React.FC<YouTubeAnalyticsPanelProps> = ({
    ytAccount,
    canSync,
    isSyncing,
    onSyncProfile,
    onSyncDemographics,
    isSyncingDemographics = false,
}) => {
    const insights = ytAccount.channelInsights;
    const trafficSources = ytAccount.trafficSourcesData?.sources ?? [];
    const demographics = ytAccount.demographicsData;
    const topCountries = demographics?.top_countries ? Object.entries(demographics.top_countries).slice(0, 5) : [];

    return (
        <div className="p-4 sm:p-5 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--md-sys-color-outline-variant)]/70">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] flex items-center justify-center shrink-0">
                        <YoutubeIcon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)] truncate">
                                Analitik Kanal YouTube (28 Hari)
                            </h3>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                                {ytAccount.channelTitle || ytAccount.customUrl || 'Channel YouTube'}
                            </span>
                        </div>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] mt-0.5 tabular-nums">
                            Subscriber: {(ytAccount.subscriberCount ?? 0).toLocaleString('id-ID')} • Total Video:{' '}
                            {(ytAccount.videoCount ?? 0).toLocaleString('id-ID')}
                            {ytAccount.lastSyncedAt ? ` • Sync: ${ytAccount.lastSyncedAt}` : ''}
                        </p>
                    </div>
                </div>

                {canSync && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {onSyncDemographics && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                isLoading={isSyncingDemographics}
                                onClick={onSyncDemographics}
                            >
                                Sync Demografi &amp; Trafik
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            isLoading={isSyncing}
                            icon={<RefreshCw className="w-3.5 h-3.5" />}
                            onClick={onSyncProfile}
                        >
                            Sync Analytics YT
                        </Button>
                    </div>
                )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-1">
                    <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" /> Views 28 Hari
                    </span>
                    <p className="sparc-code-id tabular-nums text-lg font-bold text-[var(--md-sys-color-on-surface)]">
                        {insights?.views_28d !== null && insights?.views_28d !== undefined
                            ? insights.views_28d.toLocaleString('id-ID')
                            : '—'}
                    </p>
                </div>

                <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-1">
                    <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-[var(--md-sys-color-secondary)]" /> Watch Time 28 Hari
                    </span>
                    <p className="sparc-code-id tabular-nums text-lg font-bold text-[var(--md-sys-color-on-surface)]">
                        {insights?.watch_time_hours_28d !== null && insights?.watch_time_hours_28d !== undefined
                            ? `${insights.watch_time_hours_28d.toLocaleString('id-ID')} jam`
                            : '—'}
                    </p>
                </div>

                <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-1">
                    <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
                        <TrendingUp className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" /> Rata-rata Durasi Tonton
                    </span>
                    <p className="sparc-code-id tabular-nums text-lg font-bold text-[var(--md-sys-color-on-surface)]">
                        {insights?.avg_view_duration_seconds !== null &&
                        insights?.avg_view_duration_seconds !== undefined
                            ? `${insights.avg_view_duration_seconds} dtk`
                            : '—'}
                    </p>
                </div>

                <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-1">
                    <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" /> Net Subscriber (28H)
                    </span>
                    <p className="sparc-code-id tabular-nums text-lg font-bold text-[var(--md-sys-color-on-surface)]">
                        {insights?.net_subscribers_28d !== null && insights?.net_subscribers_28d !== undefined
                            ? `${insights.net_subscribers_28d >= 0 ? '+' : ''}${insights.net_subscribers_28d.toLocaleString('id-ID')}`
                            : '—'}
                    </p>
                </div>
            </div>

            {(trafficSources.length > 0 || topCountries.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
                    {trafficSources.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2">
                            <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                Sumber Trafik Utama (90 Hari)
                            </h4>
                            <div className="space-y-2">
                                {trafficSources.slice(0, 5).map((src) => {
                                    const total = ytAccount.trafficSourcesData?.total_views || 1;
                                    const pct = Math.round((src.views / total) * 100);
                                    return (
                                        <div key={src.source} className="space-y-1 text-xs">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-[var(--md-sys-color-on-surface)] truncate">
                                                    {src.label}
                                                </span>
                                                <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                                                    {src.views.toLocaleString('id-ID')} ({pct}%)
                                                </span>
                                            </div>
                                            <div className="h-1.5 rounded-full bg-[var(--md-sys-color-surface-container)] overflow-hidden">
                                                <div
                                                    className="h-full rounded-full bg-[var(--md-sys-color-primary)]"
                                                    style={{ width: `${Math.max(4, pct)}%` }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {topCountries.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] space-y-2">
                            <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                Sebaran Negara &amp; Gender Penonton (90 Hari)
                            </h4>
                            {demographics?.gender_distribution && (
                                <div className="flex flex-wrap items-center gap-3 text-[11px] pb-1">
                                    <span className="px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] font-semibold tabular-nums">
                                        Laki-laki: {demographics.gender_distribution.male}%
                                    </span>
                                    <span className="px-2 py-0.5 rounded-md bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] font-semibold tabular-nums">
                                        Perempuan: {demographics.gender_distribution.female}%
                                    </span>
                                </div>
                            )}
                            <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/50 text-xs">
                                {topCountries.map(([country, views]) => (
                                    <div key={country} className="py-1.5 flex items-center justify-between">
                                        <span className="font-medium text-[var(--md-sys-color-on-surface)]">{country}</span>
                                        <span className="sparc-code-id tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                            {views.toLocaleString('id-ID')} views
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
