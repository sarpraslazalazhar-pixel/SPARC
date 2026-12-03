import React from 'react';
import { Globe, MessageCircle, Share2 } from 'lucide-react';
import { InstagramIcon, TikTokIcon, YoutubeIcon } from '@/Components/Icons';
import { cn } from '@/lib/utils';

export type DashboardPeriod = 'today' | 'week' | 'month';

export const DASHBOARD_FOCUS_RING =
    'outline-none focus-visible:outline-none focus-visible:transition-none focus-visible:ring-2 focus-visible:ring-[var(--sparc-brand-blue)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--md-sys-color-surface)]';

export const DASHBOARD_CARD_CLASS =
    'rounded-2xl bg-[var(--md-sys-color-surface)] border border-[var(--sparc-bento-border)] shadow-[var(--sparc-bento-shadow)] p-5 sm:p-6';

export const PLATFORM_LABELS: Record<string, string> = {
    all: 'Semua Kanal',
    instagram: 'Instagram',
    youtube: 'YouTube',
    tiktok: 'TikTok',
    website: 'Website',
    whatsapp: 'WhatsApp',
    facebook: 'Facebook',
    x: 'X (Twitter)',
};

const PLATFORM_SHORT_NAMES: Record<string, string> = {
    instagram: 'IG',
    youtube: 'YT',
    tiktok: 'TikTok',
    website: 'Web',
    whatsapp: 'WA',
    facebook: 'FB',
    x: 'X',
};

const SHORT_MONTHS_ID = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
] as const;

const SHORT_WEEKDAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

export function addDaysIso(isoDate: string, days: number): string {
    const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
    const dt = new Date(Date.UTC(y || 2026, (m || 10) - 1, (d || 27) + days));
    return dt.toISOString().slice(0, 10);
}

/**
 * Returns [mondayIso, sundayIso] for the week containing `isoDate`.
 */
export function getWeekBoundsIso(isoDate: string): { start: string; end: string } {
    const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
    const dt = new Date(Date.UTC(y || 2026, (m || 10) - 1, d || 27));
    const day = dt.getUTCDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const monday = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate() + diffToMon));
    const sunday = new Date(Date.UTC(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate() + 6));
    return {
        start: monday.toISOString().slice(0, 10),
        end: sunday.toISOString().slice(0, 10),
    };
}

export function formatShortIndoDate(isoDate?: string | null): string {
    if (!isoDate) {
        return '-';
    }
    const clean = isoDate.slice(0, 10);
    const [, m, d] = clean.split('-').map(Number);
    if (!m || !d) {
        return isoDate;
    }
    return `${d} ${SHORT_MONTHS_ID[(m - 1) % 12]}`;
}

export function formatDueLabel(isoDate: string, todayIso: string): { text: string; isOverdue: boolean } {
    if (!isoDate) {
        return { text: '-', isOverdue: false };
    }
    const clean = isoDate.slice(0, 10);
    if (clean < todayIso) {
        return { text: `Lewat (${formatShortIndoDate(clean)})`, isOverdue: true };
    }
    if (clean === todayIso) {
        return { text: 'Hari ini', isOverdue: false };
    }
    if (clean === addDaysIso(todayIso, 1)) {
        return { text: 'Besok', isOverdue: false };
    }
    return { text: formatShortIndoDate(clean), isOverdue: false };
}

export function formatWeekRangeLabel(startIso: string, endIso: string): string {
    const [sy, sm, sd] = startIso.split('-').map(Number);
    const [ey, em, ed] = endIso.split('-').map(Number);
    if (!sy || !sm || !sd || !ey || !em || !ed) {
        return 'Minggu ini';
    }
    const startMonth = SHORT_MONTHS_ID[(sm - 1) % 12];
    const endMonth = SHORT_MONTHS_ID[(em - 1) % 12];
    if (sy === ey && sm === em) {
        return `${sd} s.d. ${ed} ${endMonth} ${ey}`;
    }
    return `${sd} ${startMonth} s.d. ${ed} ${endMonth} ${ey}`;
}

export function getDayChipParts(isoDate: string): { dayLabel: string; dayNumber: string } {
    const clean = isoDate.slice(0, 10);
    const [y, m, d] = clean.split('-').map(Number);
    if (!y || !m || !d) {
        return { dayLabel: '-', dayNumber: '-' };
    }
    const dt = new Date(Date.UTC(y, m - 1, d));
    return {
        dayLabel: SHORT_WEEKDAYS_ID[dt.getUTCDay()] ?? '-',
        dayNumber: String(d),
    };
}

export function formatPlatformFormatLabel(platform: string, format?: string): string {
    const pLower = (platform || '').toLowerCase();
    const shortPlat = PLATFORM_SHORT_NAMES[pLower] ?? (PLATFORM_LABELS[pLower] || platform);
    const fLower = (format || '').toLowerCase();
    if (!fLower) {
        return PLATFORM_LABELS[pLower] ?? platform;
    }
    if (fLower.includes('reel') || fLower === 'video_short') {
        return pLower === 'instagram' ? 'Reels IG' : pLower === 'tiktok' ? 'Video TikTok' : `Short ${shortPlat}`;
    }
    if (fLower.includes('carousel')) {
        return `Carousel ${shortPlat}`;
    }
    if (fLower.includes('feed') || fLower.includes('single')) {
        return `Feed ${shortPlat}`;
    }
    if (fLower.includes('video')) {
        return `Video ${shortPlat}`;
    }
    if (fLower.includes('artikel')) {
        return `Artikel ${shortPlat}`;
    }
    return PLATFORM_LABELS[pLower] ?? platform;
}

export function getPlatformTint(platform: string): { bgVar: string; inkVar: string; accentVar: string } {
    switch ((platform || '').toLowerCase()) {
        case 'instagram':
            return {
                bgVar: 'var(--sparc-brand-magenta-soft)',
                inkVar: 'var(--sparc-brand-magenta-ink)',
                accentVar: 'var(--sparc-brand-magenta)',
            };
        case 'youtube':
            return {
                bgVar: 'var(--sparc-brand-amber-soft)',
                inkVar: 'var(--sparc-brand-amber-ink)',
                accentVar: 'var(--sparc-brand-amber)',
            };
        case 'whatsapp':
            return {
                bgVar: 'var(--sparc-brand-green-soft)',
                inkVar: 'var(--sparc-brand-green-ink)',
                accentVar: 'var(--sparc-brand-green)',
            };
        case 'tiktok':
            return {
                bgVar: 'var(--md-sys-color-surface-container)',
                inkVar: 'var(--md-sys-color-on-surface)',
                accentVar: 'var(--sparc-brand-navy)',
            };
        default:
            return {
                bgVar: 'var(--sparc-brand-blue-soft)',
                inkVar: 'var(--sparc-brand-blue-ink)',
                accentVar: 'var(--sparc-brand-blue)',
            };
    }
}

export const PlatformGlyph: React.FC<{ platform: string; className?: string }> = ({
    platform,
    className = 'w-4 h-4',
}) => {
    const p = (platform || '').toLowerCase();
    if (p === 'instagram') {
        return <InstagramIcon className={cn(className, 'shrink-0')} aria-hidden="true" />;
    }
    if (p === 'youtube') {
        return <YoutubeIcon className={cn(className, 'shrink-0')} aria-hidden="true" />;
    }
    if (p === 'tiktok') {
        return <TikTokIcon className={cn(className, 'shrink-0')} aria-hidden="true" />;
    }
    if (p === 'website') {
        return <Globe className={cn(className, 'shrink-0')} aria-hidden="true" />;
    }
    if (p === 'whatsapp') {
        return <MessageCircle className={cn(className, 'shrink-0')} aria-hidden="true" />;
    }
    return <Share2 className={cn(className, 'shrink-0')} aria-hidden="true" />;
};

export function getInitials(name?: string | null): string {
    const parts = (name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
        return 'SP';
    }
    if (parts.length === 1) {
        return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}
