import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Head, Link, usePage } from '@inertiajs/react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Tooltip from '@radix-ui/react-tooltip';
import { AnimatePresence, LayoutGroup, motion, PresenceContext } from 'framer-motion';
import {
    AlertCircle,
    AlertTriangle,
    ArrowLeftRight,
    Bell,
    Calendar,
    CheckCheck,
    CheckCircle2,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    FileText,
    Grid3x3,
    Image as ImageIcon,
    Images,
    Info,
    LayoutDashboard,
    LogOut,
    Menu,
    MessageCircle,
    RefreshCw,
    Send,
    Settings,
    Sparkles,
    TableProperties,
    Trash2,
    TrendingUp,
    User,
    Users,
    X,
} from 'lucide-react';
import { SparcLogo } from '@/Components/SparcLogo';
import { InertiaFlashListener } from '@/Components/InertiaFlashListener';
import { Button } from '@/Components/UI/Button';
import { Sheet } from '@/Components/UI/Sheet';
import { RoleBadge } from '@/Components/UI/Semantics';
import { ThemeSwitcher } from '@/Components/UI/ThemeSwitcher';
import { useToast } from '@/Components/UI/Toast';
import {
    backdropVariants,
    MD3_EASING,
    MD3_SPRING,
    pageTransitionVariants,
} from '@/lib/motion';
import { cn } from '@/lib/utils';

export interface WorkspaceUser {
    id: string;
    name: string;
    email: string;
    role: 'admin' | 'manager' | 'planner' | 'creator' | 'viewer';
    roleLabel: string;
    avatar: string;
}

export interface WorkspacePermissions {
    manageUsers: boolean;
    inviteTeam: boolean;
    approveContent: boolean;
    bulkEditContent: boolean;
    viewTeamWorkload: boolean;
    manageActivities: boolean;
    editContent: boolean;
    updateTasks: boolean;
    managePublishing: boolean;
    manageAssets: boolean;
    manageSettings: boolean;
}

export interface PersistentNotificationItem {
    id: string;
    type: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message: string;
    actionUrl?: string;
    createdAt: string;
    timeLabel?: string;
    readAt: string | null;
}

export interface SharedWorkspaceProps {
    auth?: {
        user: WorkspaceUser;
        can: WorkspacePermissions;
        personas: WorkspaceUser[];
    };
    workspaceNotifications?: {
        unreadCount: number;
        items: PersistentNotificationItem[];
        serverTime: string;
    };
    workspaceBadges?: {
        incoming: number;
        readyToPublish: number;
        reviewApproval: number;
        unrepliedComments?: number;
    };
    instagramStatus?: {
        connected: boolean;
        username: string;
        name?: string;
        biography?: string | null;
        website?: string | null;
        profilePictureUrl?: string | null;
        followersCount?: number | null;
        mediaCount?: number | null;
        lastSyncedAt: string | null;
        capabilities?: {
            basic: boolean;
            insights: boolean;
            publish: boolean;
            comments: boolean;
        };
        bestPostingHours?: string[];
        accountInsights?: {
            reach_28d?: number | null;
            views_28d?: number | null;
            accounts_engaged_28d?: number | null;
            total_interactions_28d?: number | null;
            profile_views_28d?: number | null;
            reach_non_followers?: number | null;
            reach_followers?: number | null;
            views_non_followers?: number | null;
            views_followers?: number | null;
            best_posting_hours?: string[];
            best_hours_source?: string;
        };
    };
    [key: string]: unknown;
}

interface LayoutSlotContextValue {
    insidePersistentShell: boolean;
    sidebarCollapsed: boolean;
    activePageTitle: string | null;
    setActivePageTitle: (title: string | null) => void;
}

const LayoutSlotContext = createContext<LayoutSlotContextValue>({
    insidePersistentShell: false,
    sidebarCollapsed: false,
    activePageTitle: null,
    setActivePageTitle: () => {},
});

export interface AppLayoutProps {
    children: React.ReactNode;
    title?: string;
}

interface NavItemConfig {
    href: string;
    matchHref: string[];
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: 'primary' | 'amber' | 'teal';
    visible?: boolean;
}

interface NavGroupConfig {
    id: string;
    label: string;
    items: NavItemConfig[];
}

const POLLED_TOAST_STORAGE_KEY = 'sparc_v3_polled_toast_ids';

function readSeenPollIds(): Set<string> {
    if (typeof window === 'undefined') {
        return new Set();
    }
    try {
        const raw = window.sessionStorage.getItem(POLLED_TOAST_STORAGE_KEY);
        if (!raw) {
            return new Set();
        }
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
    } catch {
        return new Set();
    }
}

function saveSeenPollIds(ids: Set<string>): void {
    if (typeof window === 'undefined') {
        return;
    }
    try {
        window.sessionStorage.setItem(
            POLLED_TOAST_STORAGE_KEY,
            JSON.stringify(Array.from(ids).slice(-80))
        );
    } catch {
        // ignore storage quota errors
    }
}

function getCsrfToken(): string {
    if (typeof document === 'undefined') {
        return '';
    }
    const match = document.cookie.match(/XSRF-TOKEN=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
}

function getUserInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
        return 'SP';
    }
    if (parts.length === 1) {
        return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

const UserAvatar: React.FC<{ user: WorkspaceUser; size?: 'sm' | 'md' }> = ({
    user,
    size = 'md',
}) => {
    const dims = size === 'sm' ? 'w-7 h-7 text-[11px]' : 'w-8 h-8 text-xs';

    return (
        <div
            className={cn(
                dims,
                'rounded-full overflow-hidden border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold flex items-center justify-center shrink-0 select-none'
            )}
        >
            {user.avatar ? (
                <img
                    src={user.avatar}
                    alt={user.name}
                    className="w-full h-full object-cover"
                />
            ) : (
                <span aria-hidden="true">{getUserInitials(user.name)}</span>
            )}
        </div>
    );
};

/**
 * Persistent App Shell mounted once across Inertia page navigations.
 * Implements SPARC v3 6-group role-aware IA, calm global breadcrumb + 3 shell controls,
 * persistent notification drawer + /poll/updates, and isolated MD3 page transitions.
 */
export const PersistentAppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const page = usePage<SharedWorkspaceProps>();
    const { url, props } = page;
    const { showToast, error: toastError, success: toastSuccess } = useToast();

    const currentUser: WorkspaceUser = props.auth?.user ?? {
        id: '0',
        name: 'Tim HUMAS',
        email: '',
        role: 'viewer',
        roleLabel: 'Pemantau Eksekutif',
        avatar: '',
    };

    const can: WorkspacePermissions = props.auth?.can ?? {
        manageUsers: true,
        inviteTeam: true,
        approveContent: true,
        bulkEditContent: true,
        viewTeamWorkload: true,
        manageActivities: true,
        editContent: true,
        updateTasks: true,
        managePublishing: true,
        manageAssets: true,
        manageSettings: true,
    };

    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
        if (typeof window === 'undefined') {
            return true;
        }
        try {
            const saved = window.localStorage.getItem('sparc_v3_sidebar_collapsed');
            return saved === null ? false : saved === 'true';
        } catch {
            return false;
        }
    });
    const [notifSheetOpen, setNotifSheetOpen] = useState(false);
    const [activePageTitle, setActivePageTitle] = useState<string | null>(null);

    const toggleSidebarCollapsed = useCallback(() => {
        setSidebarCollapsed((prev) => {
            const next = !prev;
            try {
                window.localStorage.setItem('sparc_v3_sidebar_collapsed', String(next));
            } catch {
                // ignore storage quota errors
            }
            return next;
        });
    }, []);

    // Persistent Notifications State (synchronized with Inertia shared props + /poll/updates)
    const [notifications, setNotifications] = useState<PersistentNotificationItem[]>(
        () => props.workspaceNotifications?.items ?? []
    );
    const [unreadCount, setUnreadCount] = useState<number>(
        () => props.workspaceNotifications?.unreadCount ?? 0
    );
    const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');
    const [isPolling, setIsPolling] = useState(false);
    const [pollError, setPollError] = useState<string | null>(null);
    const [markingReadId, setMarkingReadId] = useState<string | null>(null);
    const [markingAll, setMarkingAll] = useState(false);

    const lastSinceRef = useRef<string>(
        props.workspaceNotifications?.serverTime || new Date().toISOString()
    );
    const seenNotifIdsRef = useRef<Set<string>>(readSeenPollIds());

    // Seed initial notification IDs into seen set so existing notifications never toast on first poll
    useEffect(() => {
        const incomingItems = props.workspaceNotifications?.items ?? [];
        setNotifications(incomingItems);
        setUnreadCount(props.workspaceNotifications?.unreadCount ?? 0);
        if (props.workspaceNotifications?.serverTime) {
            lastSinceRef.current = props.workspaceNotifications.serverTime;
        }
        incomingItems.forEach((n) => seenNotifIdsRef.current.add(n.id));
        saveSeenPollIds(seenNotifIdsRef.current);
    }, [props.workspaceNotifications]);

    const runShortPoll = useCallback(
        async (manual = false) => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && !manual) {
                return;
            }
            if (manual) {
                setIsPolling(true);
            }
            setPollError(null);

            try {
                const res = await fetch(
                    `/poll/updates?since=${encodeURIComponent(lastSinceRef.current)}`,
                    {
                        headers: {
                            Accept: 'application/json',
                            'X-Requested-With': 'XMLHttpRequest',
                        },
                        credentials: 'same-origin',
                    }
                );

                if (!res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                }

                const data = (await res.json()) as {
                    server_time: string;
                    unread_notification_count: number;
                    notifications: PersistentNotificationItem[];
                    new_notifications: PersistentNotificationItem[];
                };

                if (data.server_time) {
                    lastSinceRef.current = data.server_time;
                }
                if (Array.isArray(data.notifications)) {
                    setNotifications(data.notifications);
                }
                if (typeof data.unread_notification_count === 'number') {
                    setUnreadCount(data.unread_notification_count);
                }

                if (Array.isArray(data.new_notifications)) {
                    for (const item of data.new_notifications) {
                        if (!seenNotifIdsRef.current.has(item.id)) {
                            seenNotifIdsRef.current.add(item.id);
                            showToast(
                                item.type || 'info',
                                item.title,
                                item.message,
                                4500,
                                `poll-${item.id}`
                            );
                        }
                    }
                    saveSeenPollIds(seenNotifIdsRef.current);
                }
            } catch {
                if (manual) {
                    setPollError('Gagal memuat pembaruan notifikasi. Periksa koneksi jaringan Anda.');
                }
            } finally {
                if (manual) {
                    setIsPolling(false);
                }
            }
        },
        [showToast]
    );

    // 30-second shared-hosting-friendly short polling
    useEffect(() => {
        const intervalId = window.setInterval(() => {
            void runShortPoll(false);
        }, 30000);

        return () => window.clearInterval(intervalId);
    }, [runShortPoll]);

    const handleMarkSingleRead = async (id: string) => {
        setMarkingReadId(id);
        try {
            const res = await fetch(`/notifications/${encodeURIComponent(id)}/read`, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-XSRF-TOKEN': getCsrfToken(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
                credentials: 'same-origin',
            });
            if (!res.ok) {
                throw new Error('Failed');
            }
            const data = (await res.json()) as {
                unread_notification_count: number;
                notifications: PersistentNotificationItem[];
            };
            setNotifications(data.notifications);
            setUnreadCount(data.unread_notification_count);
        } catch {
            toastError('Gagal Memperbarui Notifikasi', 'Status baca belum dapat disimpan ke server.');
        } finally {
            setMarkingReadId(null);
        }
    };

    const handleMarkAllRead = async () => {
        if (unreadCount === 0) {
            return;
        }
        setMarkingAll(true);
        try {
            const res = await fetch('/notifications/read-all', {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-XSRF-TOKEN': getCsrfToken(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
                credentials: 'same-origin',
            });
            if (!res.ok) {
                throw new Error('Failed');
            }
            const data = (await res.json()) as {
                unread_notification_count: number;
                notifications: PersistentNotificationItem[];
            };
            setNotifications(data.notifications);
            setUnreadCount(data.unread_notification_count);
            toastSuccess('Semua Notifikasi Dibaca', 'Daftar notifikasi telah diperbarui.');
        } catch {
            toastError('Gagal Memperbarui', 'Tidak dapat menandai semua notifikasi saat ini.');
        } finally {
            setMarkingAll(false);
        }
    };

    const pathname = url.split('?')[0] || '/';

    // Track seen incoming tickets count so badge clears once /incoming is viewed
    const [seenIncomingCount, setSeenIncomingCount] = useState<number>(() => {
        if (typeof window === 'undefined') {
            return 0;
        }
        const saved = window.sessionStorage.getItem('sparc_seen_incoming_count');
        return saved !== null ? parseInt(saved, 10) || 0 : 0;
    });

    useEffect(() => {
        if (pathname.startsWith('/incoming')) {
            const currentCount = props.workspaceBadges?.incoming ?? 0;
            setSeenIncomingCount(currentCount);
            try {
                window.sessionStorage.setItem('sparc_seen_incoming_count', String(currentCount));
            } catch {
                // ignore storage quota errors
            }
        }
    }, [pathname, props.workspaceBadges?.incoming]);

    const incomingBadgeCount = useMemo(() => {
        if (pathname.startsWith('/incoming')) {
            return undefined;
        }
        const total = props.workspaceBadges?.incoming ?? 0;
        const unread = Math.max(0, total - seenIncomingCount);
        return unread > 0 ? unread : undefined;
    }, [pathname, props.workspaceBadges?.incoming, seenIncomingCount]);

    const navGroups: NavGroupConfig[] = useMemo(
        () => [
            {
                id: 'overview',
                label: 'Overview',
                items: [
                    {
                        href: '/',
                        matchHref: ['/', '/dashboard'],
                        label: 'Dashboard',
                        icon: LayoutDashboard,
                    },
                    {
                        href: '/incoming',
                        matchHref: ['/incoming'],
                        label: 'Tiket HALO APU',
                        icon: ArrowLeftRight,
                        badge: incomingBadgeCount,
                        badgeTone: 'amber',
                    },
                ],
            },
            {
                id: 'workflow',
                label: 'Content Workflow',
                items: [
                    {
                        href: '/content',
                        matchHref: ['/content', '/planner'],
                        label: 'Content Planner',
                        icon: TableProperties,
                        badge: props.workspaceBadges?.reviewApproval || undefined,
                        badgeTone: 'primary',
                    },
                    {
                        href: '/calendar',
                        matchHref: ['/calendar'],
                        label: 'Calendar',
                        icon: Calendar,
                    },
                ],
            },
            {
                id: 'distribution',
                label: 'Distribution & Insights',
                items: [
                    {
                        href: '/publishing',
                        matchHref: ['/publishing'],
                        label: 'Publishing & Opt.',
                        icon: Send,
                        badge: props.workspaceBadges?.readyToPublish || undefined,
                        badgeTone: 'teal',
                    },
                    {
                        href: '/instagram/comments',
                        matchHref: ['/instagram/comments'],
                        label: 'IG Comments',
                        icon: MessageCircle,
                        badge: props.workspaceBadges?.unrepliedComments || undefined,
                        badgeTone: 'amber',
                    },
                    {
                        href: '/instagram/library',
                        matchHref: ['/instagram/library'],
                        label: 'Konten Instagram',
                        icon: Images,
                    },
                    {
                        href: '/report',
                        matchHref: ['/report', '/analytics'],
                        label: 'Performance Report',
                        icon: TrendingUp,
                    },
                ],
            },
            {
                id: 'creative',
                label: 'Creative Resources',
                items: [
                    {
                        href: '/studio',
                        matchHref: ['/studio'],
                        label: 'Script Studio',
                        icon: FileText,
                    },
                    {
                        href: '/trends',
                        matchHref: ['/trends'],
                        label: 'Tren Konten',
                        icon: Sparkles,
                    },
                    {
                        href: '/grid',
                        matchHref: ['/grid'],
                        label: 'Grid Instagram',
                        icon: Grid3x3,
                    },
                    {
                        href: '/assets',
                        matchHref: ['/assets'],
                        label: 'Visual Assets',
                        icon: ImageIcon,
                    },
                ],
            },
            {
                id: 'collaboration',
                label: 'Collaboration',
                items: [
                    {
                        href: '/team',
                        matchHref: ['/team'],
                        label: 'Team & Integration',
                        icon: Users,
                    },
                ],
            },
            {
                id: 'administration',
                label: 'System',
                items: [
                    {
                        href: '/settings',
                        matchHref: ['/settings'],
                        label: 'Settings',
                        icon: Settings,
                        visible: can.manageSettings,
                    },
                    {
                        href: '/trash',
                        matchHref: ['/trash'],
                        label: 'Trash',
                        icon: Trash2,
                    },
                ],
            },
        ],
        [can.manageSettings, props.workspaceBadges, incomingBadgeCount]
    );

    const isCurrentActive = useCallback(
        (matches: string[]) => {
            if ((pathname === '/' || pathname === '/dashboard') && matches.includes('/')) {
                return true;
            }
            return matches.some((path) => path !== '/' && pathname.startsWith(path));
        },
        [pathname]
    );

    const activeBreadcrumb = useMemo(() => {
        if (pathname.startsWith('/profile')) {
            return {
                groupLabel: 'Akun',
                moduleLabel: activePageTitle || 'Profil & Pengaturan Akun',
            };
        }
        for (const group of navGroups) {
            const matched = group.items.find((item) => isCurrentActive(item.matchHref));
            if (matched) {
                return {
                    groupLabel: group.label,
                    moduleLabel: activePageTitle || matched.label,
                };
            }
        }
        return {
            groupLabel: 'Workspace',
            moduleLabel: activePageTitle || 'SPARC',
        };
    }, [navGroups, isCurrentActive, pathname, activePageTitle]);

    const filteredNotifications = useMemo(() => {
        if (notifFilter === 'unread') {
            return notifications.filter((n) => !n.readAt);
        }
        return notifications;
    }, [notifications, notifFilter]);

    const tooltipContentClass =
        'z-[80] px-2.5 py-1.5 rounded-lg bg-[var(--md-sys-color-inverse-surface)] text-[var(--md-sys-color-inverse-on-surface)] text-xs font-medium shadow-[var(--md-elevation-2)] select-none';
    const tooltipArrowClass = 'fill-[var(--md-sys-color-inverse-surface)]';

    const renderSidebarContent = (pillPrefix: string, isMobile = false, isCollapsed = false) => (
        <Tooltip.Provider delayDuration={120}>
            {/* Compact Operational Brand Header */}
            <div
                className={cn(
                    'h-14 border-b border-[var(--md-sys-color-outline-variant)]/70 flex items-center shrink-0 transition-colors duration-200',
                    isCollapsed ? 'px-2.5 justify-between gap-1' : 'px-4 justify-between gap-2'
                )}
            >
                <Link
                    href="/"
                    onClick={() => isMobile && setMobileMenuOpen(false)}
                    aria-label="SPARC Dashboard"
                    className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] min-w-0 flex items-center shrink-0"
                >
                    {isCollapsed ? <SparcLogo size="sm" iconOnly /> : <SparcLogo size="sm" />}
                </Link>
                <div className="flex items-center gap-1.5 shrink-0">
                    {!isMobile && (
                        <Tooltip.Root>
                            <Tooltip.Trigger asChild>
                                <button
                                    type="button"
                                    onClick={toggleSidebarCollapsed}
                                    aria-label={isCollapsed ? 'Perluas menu sidebar' : 'Ciutkan sidebar ke mode ringkas'}
                                    title={isCollapsed ? 'Perluas Sidebar' : 'Ciutkan Sidebar'}
                                    className="p-1.5 rounded-lg text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/60 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-colors focus-visible:transition-none shrink-0"
                                >
                                    {isCollapsed ? (
                                        <ChevronRight className="w-4 h-4" />
                                    ) : (
                                        <ChevronLeft className="w-4 h-4" />
                                    )}
                                </button>
                            </Tooltip.Trigger>
                            <Tooltip.Portal>
                                <Tooltip.Content side="right" sideOffset={10} className={tooltipContentClass}>
                                    {isCollapsed ? 'Perluas Sidebar' : 'Ciutkan Sidebar'}
                                    <Tooltip.Arrow className={tooltipArrowClass} />
                                </Tooltip.Content>
                            </Tooltip.Portal>
                        </Tooltip.Root>
                    )}
                    {isMobile && (
                        <button
                            type="button"
                            onClick={() => setMobileMenuOpen(false)}
                            aria-label="Tutup menu navigasi"
                            className="p-1.5 rounded-lg text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-colors focus-visible:transition-none"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}
                </div>
            </div>

            {/* Operational Navigation */}
            <nav
                aria-label="Menu Utama"
                className={cn(
                    'flex-1 overflow-y-auto',
                    isCollapsed ? 'py-2 px-2 space-y-1 flex flex-col items-center' : 'py-2 px-3 space-y-1'
                )}
            >
                {navGroups.map((group, groupIdx) => {
                    const visibleItems = group.items.filter((i) => i.visible !== false);
                    if (visibleItems.length === 0) {
                        return null;
                    }

                    return (
                        <div key={group.id} className="w-full space-y-0.5">
                            {groupIdx > 0 && (
                                <div
                                    aria-hidden="true"
                                    className={cn(
                                        'h-px bg-[var(--md-sys-color-outline-variant)]/60 my-1.5 shrink-0',
                                        isCollapsed ? 'w-6 mx-auto' : 'w-full'
                                    )}
                                />
                            )}
                            {!isCollapsed && (
                                <div className="px-3 py-0.5 text-xs leading-4 font-medium text-[var(--md-sys-color-on-surface-variant)] select-none">
                                    {group.label}
                                </div>
                            )}

                            {visibleItems.map((item) => {
                                const Icon = item.icon;
                                const active = isCurrentActive(item.matchHref);

                                if (isCollapsed) {
                                    return (
                                        <Tooltip.Root key={item.href}>
                                            <Tooltip.Trigger asChild>
                                                <Link
                                                    href={item.href}
                                                    aria-label={item.label}
                                                    aria-current={active ? 'page' : undefined}
                                                    className={cn(
                                                        'relative w-9 h-9 mx-auto rounded-lg flex items-center justify-center transition-colors focus-visible:transition-none select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] shrink-0 group',
                                                        active
                                                            ? 'text-[var(--md-sys-color-on-primary-container)] font-semibold'
                                                            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] hover:text-[var(--md-sys-color-on-surface)]'
                                                    )}
                                                >
                                                    {active && (
                                                        <motion.span
                                                            layoutId={`${pillPrefix}-active-nav`}
                                                            transition={MD3_SPRING.indicator}
                                                            className="absolute inset-0 rounded-lg bg-[var(--md-sys-color-primary-container)]"
                                                        />
                                                    )}
                                                    <Icon
                                                        className={cn(
                                                            'relative z-10 w-4 h-4 shrink-0 transition-colors',
                                                            active
                                                                ? 'text-[var(--md-sys-color-primary)]'
                                                                : 'text-[var(--md-sys-color-on-surface-muted)] group-hover:text-[var(--md-sys-color-on-surface)]'
                                                        )}
                                                    />
                                                    {typeof item.badge === 'number' && item.badge > 0 && (
                                                        <span
                                                            className={cn(
                                                                'sparc-code-id absolute -top-1 -right-1 z-20 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center ring-2 ring-[var(--md-sys-color-surface)]',
                                                                item.badgeTone === 'amber'
                                                                    ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]'
                                                                    : item.badgeTone === 'teal'
                                                                      ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                                                                      : 'bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)]'
                                                            )}
                                                        >
                                                            {item.badge}
                                                        </span>
                                                    )}
                                                </Link>
                                            </Tooltip.Trigger>
                                            <Tooltip.Portal>
                                                <Tooltip.Content
                                                    side="right"
                                                    sideOffset={10}
                                                    className={cn(tooltipContentClass, 'flex items-center gap-2')}
                                                >
                                                    <span>{item.label}</span>
                                                    {typeof item.badge === 'number' && item.badge > 0 && (
                                                        <span className="sparc-code-id px-1.5 py-0.5 rounded-full bg-[var(--md-sys-color-surface)]/20 text-xs font-semibold">
                                                            {item.badge}
                                                        </span>
                                                    )}
                                                    <Tooltip.Arrow className={tooltipArrowClass} />
                                                </Tooltip.Content>
                                            </Tooltip.Portal>
                                        </Tooltip.Root>
                                    );
                                }

                                return (
                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        onClick={() => isMobile && setMobileMenuOpen(false)}
                                        aria-current={active ? 'page' : undefined}
                                        className={cn(
                                            'relative h-8 w-full px-3 py-1.5 rounded-lg flex items-center justify-between transition-colors focus-visible:transition-none select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] group',
                                            active
                                                ? 'text-[var(--md-sys-color-on-primary-container)] font-semibold'
                                                : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] hover:text-[var(--md-sys-color-on-surface)]'
                                        )}
                                    >
                                        {active && (
                                            <motion.span
                                                layoutId={`${pillPrefix}-active-nav`}
                                                transition={MD3_SPRING.indicator}
                                                className="absolute inset-0 rounded-lg bg-[var(--md-sys-color-primary-container)]"
                                            />
                                        )}
                                        <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                                            <div className="w-4 h-4 flex items-center justify-center shrink-0">
                                                <Icon
                                                    className={cn(
                                                        'w-4 h-4 shrink-0 transition-colors',
                                                        active
                                                            ? 'text-[var(--md-sys-color-primary)]'
                                                            : 'text-[var(--md-sys-color-on-surface-muted)] group-hover:text-[var(--md-sys-color-on-surface)]'
                                                    )}
                                                />
                                            </div>
                                            <span className="truncate text-[13px]">{item.label}</span>
                                        </div>
                                        {typeof item.badge === 'number' && item.badge > 0 && (
                                            <span
                                                className={cn(
                                                    'sparc-code-id relative z-10 px-1.5 py-0.5 rounded-full text-[11px] font-semibold min-w-[20px] text-center',
                                                    item.badgeTone === 'amber'
                                                        ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]'
                                                        : item.badgeTone === 'teal'
                                                          ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                                                          : 'bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)]'
                                                )}
                                            >
                                                {item.badge}
                                            </span>
                                        )}
                                    </Link>
                                );
                            })}
                        </div>
                    );
                })}
            </nav>

            {/* Footer Active Account Block */}
            <div
                className={cn(
                    'border-t border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)]/50 shrink-0',
                    isCollapsed
                        ? 'p-2.5 flex flex-col items-center'
                        : 'p-3 flex items-center justify-between gap-2'
                )}
            >
                {isCollapsed ? (
                    <Tooltip.Root>
                        <Tooltip.Trigger asChild>
                            <Link
                                href="/profile"
                                aria-label={`Profil ${currentUser.name}`}
                                className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-opacity hover:opacity-85"
                            >
                                <UserAvatar user={currentUser} size="md" />
                            </Link>
                        </Tooltip.Trigger>
                        <Tooltip.Portal>
                            <Tooltip.Content side="right" sideOffset={10} className={tooltipContentClass}>
                                <p className="font-semibold">{currentUser.name}</p>
                                <p className="text-[11px] opacity-80">{currentUser.roleLabel}</p>
                                <Tooltip.Arrow className={tooltipArrowClass} />
                            </Tooltip.Content>
                        </Tooltip.Portal>
                    </Tooltip.Root>
                ) : (
                    <>
                        <Link
                            href="/profile"
                            onClick={() => isMobile && setMobileMenuOpen(false)}
                            className="flex items-center gap-2.5 min-w-0 flex-1 p-1 -m-1 rounded-lg hover:bg-[var(--md-sys-color-surface-container)] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none"
                        >
                            <UserAvatar user={currentUser} size="md" />
                            <div className="min-w-0 truncate">
                                <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] truncate leading-tight">
                                    {currentUser.name}
                                </p>
                                <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] font-medium truncate">
                                    {currentUser.roleLabel}
                                </p>
                            </div>
                        </Link>
                        {isMobile && (
                            <DropdownMenu.Root>
                                <DropdownMenu.Trigger asChild>
                                    <button
                                        type="button"
                                        aria-label={`Menu Akun & Profil ${currentUser.name}`}
                                        title="Menu Profil & Keluar"
                                        className="md-btn-tactile p-2 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] rounded-lg cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] shrink-0"
                                    >
                                        <ChevronDown className="w-4 h-4" />
                                    </button>
                                </DropdownMenu.Trigger>

                                <DropdownMenu.Portal>
                                    <DropdownMenu.Content
                                        side="top"
                                        align="end"
                                        sideOffset={8}
                                        className="z-[90] w-64 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] p-2 shadow-[var(--md-elevation-3)] outline-none"
                                    >
                                        <div className="px-2.5 py-2 border-b border-[var(--md-sys-color-outline-variant)] mb-1">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                    {currentUser.name}
                                                </span>
                                                <RoleBadge role={currentUser.role} />
                                            </div>
                                            {currentUser.email && (
                                                <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] truncate mt-0.5">
                                                    {currentUser.email}
                                                </p>
                                            )}
                                        </div>

                                        <div className="space-y-0.5">
                                            <DropdownMenu.Item asChild>
                                                <Link
                                                    href="/profile"
                                                    onClick={() => setMobileMenuOpen(false)}
                                                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] focus:bg-[var(--md-sys-color-surface-container)] cursor-pointer select-none outline-none font-medium transition-colors"
                                                >
                                                    <User className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)]" />
                                                    <span>Profil &amp; Pengaturan Akun</span>
                                                </Link>
                                            </DropdownMenu.Item>
                                        </div>

                                        <div className="pt-1 mt-1 border-t border-[var(--md-sys-color-outline-variant)]">
                                            <DropdownMenu.Item asChild>
                                                <Link
                                                    method="post"
                                                    href="/logout"
                                                    as="button"
                                                    onClick={() => setMobileMenuOpen(false)}
                                                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/40 focus:bg-[var(--md-sys-color-error-container)]/40 cursor-pointer select-none outline-none font-semibold transition-colors"
                                                >
                                                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                                                    <span>Keluar dari Akun</span>
                                                </Link>
                                            </DropdownMenu.Item>
                                        </div>
                                    </DropdownMenu.Content>
                                </DropdownMenu.Portal>
                            </DropdownMenu.Root>
                        )}
                    </>
                )}
            </div>
        </Tooltip.Provider>
    );

    return (
        <LayoutSlotContext.Provider
            value={{
                insidePersistentShell: true,
                sidebarCollapsed,
                activePageTitle,
                setActivePageTitle,
            }}
        >
            <InertiaFlashListener />

            <div className="min-h-screen bg-[var(--md-sys-color-background)] text-[var(--md-sys-color-on-background)] font-sans antialiased flex flex-col md:flex-row">
                {/* Mobile Sticky Global Topbar */}
                <div className="md:hidden flex items-center justify-between px-4 h-14 bg-[var(--md-sys-color-surface)]/95 dark:bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-sm border-b border-[var(--md-sys-color-outline-variant)]/70 sticky top-0 z-30 shrink-0">
                    <Link
                        href="/"
                        aria-label="SPARC Dashboard"
                        className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                    >
                        <SparcLogo size="sm" />
                    </Link>
                    <div className="flex items-center gap-1.5">
                        <ThemeSwitcher compact />
                        <button
                            type="button"
                            onClick={() => setNotifSheetOpen(true)}
                            aria-label={`Pusat Notifikasi (${unreadCount} belum dibaca)`}
                            className="md-btn-tactile w-9 h-9 rounded-lg flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] relative cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                        >
                            <Bell className="w-4 h-4" />
                            {unreadCount > 0 && (
                                <span className="sparc-code-id absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--md-sys-color-error)] text-[var(--md-sys-color-on-error)] text-[10px] font-bold flex items-center justify-center">
                                    {unreadCount > 9 ? '9+' : unreadCount}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => setMobileMenuOpen((prev) => !prev)}
                            aria-label={mobileMenuOpen ? 'Tutup menu' : 'Buka menu'}
                            aria-expanded={mobileMenuOpen}
                            className="md-btn-tactile w-9 h-9 rounded-lg flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                        >
                            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                        </button>
                    </div>
                </div>

                {/* Desktop Sticky Sidebar (Collapsible Icon-Rail <-> Full 6-Group Sidebar) */}
                <aside
                    className={cn(
                        'hidden md:flex md:flex-col md:shrink-0 md:sticky md:top-0 md:h-dvh bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-low)] border-r border-[var(--md-sys-color-outline-variant)]/70 z-30',
                        sidebarCollapsed ? 'md:w-[72px]' : 'md:w-60 lg:w-64'
                    )}
                >
                    {renderSidebarContent('desktop', false, sidebarCollapsed)}
                </aside>

                {/* Animated Mobile Navigation Drawer */}
                <AnimatePresence>
                    {mobileMenuOpen && (
                        <>
                            <motion.div
                                key="mobile-backdrop"
                                variants={backdropVariants}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                className="fixed inset-0 bg-[var(--md-sys-color-scrim)] z-40 md:hidden backdrop-blur-[2px]"
                                onClick={() => setMobileMenuOpen(false)}
                            />
                            <motion.aside
                                key="mobile-drawer"
                                initial={{ x: '-100%' }}
                                animate={{ x: 0 }}
                                exit={{ x: '-100%' }}
                                transition={{ duration: 0.22, ease: MD3_EASING.decelerate }}
                                className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-low)] border-r border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-4)] flex flex-col md:hidden"
                            >
                                {renderSidebarContent('mobile', true)}
                            </motion.aside>
                        </>
                    )}
                </AnimatePresence>

                {/* Main Operational Column */}
                <div className="flex-1 flex flex-col min-w-0">
                    {/* Calm Global Desktop Topbar (Breadcrumb + 3 Global Shell Controls) */}
                    <header className="hidden md:flex items-center justify-between gap-4 h-14 px-6 lg:px-8 bg-[var(--md-sys-color-surface)]/95 dark:bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-sm border-b border-[var(--md-sys-color-outline-variant)]/70 sticky top-0 z-20 shrink-0">
                        <div className="min-w-0 flex-1 flex items-center gap-3">
                            {sidebarCollapsed && (
                                <>
                                    <Link
                                        href="/"
                                        aria-label="SPARC Dashboard"
                                        className="inline-flex items-center shrink-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                    >
                                        <SparcLogo size="sm" />
                                    </Link>
                                    <span
                                        aria-hidden="true"
                                        className="h-4 w-px bg-[var(--md-sys-color-outline-variant)] shrink-0"
                                    />
                                </>
                            )}
                            <nav
                                aria-label="Breadcrumb modul"
                                className="min-w-0 flex items-center gap-1.5 text-sm leading-none"
                            >
                                <span className="text-[var(--md-sys-color-on-surface-variant)] whitespace-nowrap shrink-0">
                                    {activeBreadcrumb.groupLabel}
                                </span>
                                <ChevronRight
                                    className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)] shrink-0"
                                    aria-hidden="true"
                                />
                                <span className="font-medium text-[var(--md-sys-color-on-surface)] truncate">
                                    {activeBreadcrumb.moduleLabel}
                                </span>
                            </nav>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            {/* 1. Notification Bell */}
                            <button
                                type="button"
                                onClick={() => setNotifSheetOpen(true)}
                                aria-label="Pusat Notifikasi"
                                title={`Pusat Notifikasi (${unreadCount} belum dibaca)`}
                                className="w-9 h-9 rounded-lg flex items-center justify-center border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] relative cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-[background-color,border-color,color,transform] duration-150 focus-visible:transition-none active:scale-95"
                            >
                                <Bell className="w-4 h-4" />
                                {unreadCount > 0 && (
                                    <span
                                        data-testid="unread-notification-badge"
                                        className="sparc-code-id absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--md-sys-color-error)] text-[var(--md-sys-color-on-error)] text-[10px] font-bold flex items-center justify-center ring-2 ring-[var(--md-sys-color-surface)]"
                                    >
                                        {unreadCount > 99 ? '99+' : unreadCount}
                                    </span>
                                )}
                            </button>

                            {/* 2. Theme Selector */}
                            <div className="inline-flex h-9 items-center justify-center">
                                <ThemeSwitcher compact />
                            </div>

                            {/* 3. User Profile Dropdown */}
                            <DropdownMenu.Root>
                                <DropdownMenu.Trigger asChild>
                                    <button
                                        type="button"
                                        aria-label={`Menu Pengguna ${currentUser.name} (${currentUser.roleLabel})`}
                                        className="md-btn-tactile inline-flex h-9 items-center gap-2 pl-1.5 pr-2.5 rounded-full hover:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] cursor-pointer"
                                    >
                                        <UserAvatar user={currentUser} size="sm" />
                                        <span className="hidden xl:block text-xs font-semibold text-[var(--md-sys-color-on-surface)] max-w-[130px] truncate">
                                            {currentUser.name}
                                        </span>
                                        <ChevronDown className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)] hidden xl:block shrink-0" />
                                    </button>
                                </DropdownMenu.Trigger>

                                <DropdownMenu.Portal>
                                    <DropdownMenu.Content align="end" sideOffset={8} asChild>
                                        <motion.div
                                            initial={{ opacity: 0, scale: 0.97, y: -4 }}
                                            animate={{ opacity: 1, scale: 1, y: 0 }}
                                            transition={{ duration: 0.15, ease: MD3_EASING.decelerate }}
                                            className="z-[70] w-64 rounded-xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] p-2 shadow-[var(--md-elevation-3)] outline-none"
                                        >
                                            <div className="px-2.5 py-2 border-b border-[var(--md-sys-color-outline-variant)] mb-1">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                        {currentUser.name}
                                                    </span>
                                                    <RoleBadge role={currentUser.role} />
                                                </div>
                                                {currentUser.email && (
                                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] truncate mt-0.5">
                                                        {currentUser.email}
                                                    </p>
                                                )}
                                            </div>

                                            <div className="space-y-0.5">
                                                <DropdownMenu.Item asChild>
                                                    <Link
                                                        href="/profile"
                                                        className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] focus:bg-[var(--md-sys-color-surface-container)] cursor-pointer select-none outline-none font-medium transition-colors"
                                                    >
                                                        <User className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-muted)]" />
                                                        <span>Profil &amp; Pengaturan Akun</span>
                                                    </Link>
                                                </DropdownMenu.Item>
                                            </div>

                                            <div className="pt-1 mt-1 border-t border-[var(--md-sys-color-outline-variant)]">
                                                <DropdownMenu.Item asChild>
                                                    <Link
                                                        method="post"
                                                        href="/logout"
                                                        as="button"
                                                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/40 focus:bg-[var(--md-sys-color-error-container)]/40 cursor-pointer select-none outline-none font-semibold transition-colors"
                                                    >
                                                        <LogOut className="w-3.5 h-3.5 shrink-0" />
                                                        <span>Keluar dari Akun</span>
                                                    </Link>
                                                </DropdownMenu.Item>
                                            </div>
                                        </motion.div>
                                    </DropdownMenu.Content>
                                </DropdownMenu.Portal>
                            </DropdownMenu.Root>
                        </div>
                    </header>

                    {/* Page Canvas with Isolated MD3 Exit + Enter Transitions */}
                    <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-7">
                        <AnimatePresence mode="wait" initial={false}>
                            <motion.div
                                key={pathname}
                                variants={pageTransitionVariants}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                className="w-full min-w-0 max-w-[1600px] mx-auto"
                            >
                                <PresenceContext.Provider value={null}>
                                    <LayoutGroup id={`page-${pathname}`}>
                                        {children}
                                    </LayoutGroup>
                                </PresenceContext.Provider>
                            </motion.div>
                        </AnimatePresence>
                    </main>
                </div>

                {/* Persistent Database-Style Notification Drawer */}
                <Sheet
                    isOpen={notifSheetOpen}
                    onClose={() => setNotifSheetOpen(false)}
                    title="Pusat Notifikasi"
                    description="Riwayat pemberitahuan alur persetujuan, tenggat produksi, dan sinkronisasi HALO APU"
                    width="md"
                >
                    <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
                            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]">
                                <button
                                    type="button"
                                    onClick={() => setNotifFilter('all')}
                                    className={cn(
                                        'px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]',
                                        notifFilter === 'all'
                                            ? 'bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)] shadow-2xs'
                                            : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                    )}
                                >
                                    Semua ({notifications.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setNotifFilter('unread')}
                                    className={cn(
                                        'px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]',
                                        notifFilter === 'unread'
                                            ? 'bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)] shadow-2xs'
                                            : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                    )}
                                >
                                    Belum Dibaca ({unreadCount})
                                </button>
                            </div>

                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => void runShortPoll(true)}
                                    disabled={isPolling}
                                    aria-label="Segarkan notifikasi"
                                    title="Periksa pembaruan sekarang"
                                    className="p-1.5 rounded-lg text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] transition-colors focus-visible:transition-none"
                                >
                                    <RefreshCw className={cn('w-3.5 h-3.5', isPolling && 'motion-safe:animate-spin')} />
                                </button>

                                <Button
                                    variant="ghost"
                                    size="sm"
                                    disabled={unreadCount === 0 || markingAll}
                                    isLoading={markingAll}
                                    icon={<CheckCheck className="w-3.5 h-3.5" />}
                                    onClick={() => void handleMarkAllRead()}
                                    className="text-xs px-2.5"
                                >
                                    Tandai Semua Dibaca
                                </Button>
                            </div>
                        </div>

                        {pollError && (
                            <div className="p-3 rounded-xl bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] text-xs flex items-center justify-between gap-2">
                                <span>{pollError}</span>
                                <Button size="sm" variant="secondary" onClick={() => void runShortPoll(true)}>
                                    Coba Lagi
                                </Button>
                            </div>
                        )}

                        {filteredNotifications.length === 0 ? (
                            <div className="py-12 text-center space-y-2 rounded-xl border border-dashed border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/50 px-4">
                                <Bell className="w-7 h-7 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                                <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                    {notifFilter === 'unread'
                                        ? 'Tidak ada notifikasi belum dibaca'
                                        : 'Belum ada riwayat notifikasi'}
                                </p>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                    Pemberitahuan persetujuan dan tenggat produksi akan muncul secara otomatis.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {filteredNotifications.map((n) => {
                                    const isUnread = !n.readAt;
                                    const Icon =
                                        n.type === 'error'
                                            ? AlertCircle
                                            : n.type === 'warning'
                                              ? AlertTriangle
                                              : n.type === 'success'
                                                ? CheckCircle2
                                                : Info;
                                    const iconTone =
                                        n.type === 'error'
                                            ? 'text-[var(--md-sys-color-error)]'
                                            : n.type === 'warning'
                                              ? 'text-[var(--md-sys-color-tertiary)]'
                                              : n.type === 'success'
                                                ? 'text-[var(--md-sys-color-secondary)]'
                                                : 'text-[var(--md-sys-color-primary)]';

                                    return (
                                        <div
                                            key={n.id}
                                            className={cn(
                                                'p-3.5 rounded-xl border transition-colors space-y-2',
                                                isUnread
                                                    ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-high)] border-[var(--md-sys-color-primary)]/35 shadow-[var(--md-elevation-1)]'
                                                    : 'bg-[var(--md-sys-color-surface-container-low)]/70 border-[var(--md-sys-color-outline-variant)] opacity-85'
                                            )}
                                        >
                                            <div className="flex items-start justify-between gap-2.5">
                                                <div className="flex items-start gap-2.5 min-w-0">
                                                    <Icon className={cn('w-4 h-4 shrink-0 mt-0.5', iconTone)} />
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5">
                                                            <h4 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] leading-snug">
                                                                {n.title}
                                                            </h4>
                                                            {isUnread && (
                                                                <span className="px-1.5 py-0.5 rounded bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] text-[10px] font-medium shrink-0">
                                                                    Baru
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed mt-0.5">
                                                            {n.message}
                                                        </p>
                                                    </div>
                                                </div>
                                                <span className="sparc-code-id text-[11px] text-[var(--md-sys-color-on-surface-muted)] whitespace-nowrap shrink-0">
                                                    {n.timeLabel || 'Baru'}
                                                </span>
                                            </div>

                                            <div className="flex items-center justify-end gap-2 pt-1">
                                                {n.actionUrl && (
                                                    <Link
                                                        href={n.actionUrl}
                                                        onClick={() => {
                                                            if (isUnread) {
                                                                void handleMarkSingleRead(n.id);
                                                            }
                                                            setNotifSheetOpen(false);
                                                        }}
                                                        className="text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                                    >
                                                        Buka Modul
                                                    </Link>
                                                )}
                                                {isUnread && (
                                                    <button
                                                        type="button"
                                                        disabled={markingReadId === n.id}
                                                        onClick={() => void handleMarkSingleRead(n.id)}
                                                        className="text-xs font-medium text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] cursor-pointer disabled:opacity-50 rounded px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                                    >
                                                        {markingReadId === n.id ? 'Menyimpan…' : 'Tandai dibaca'}
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </Sheet>
            </div>
        </LayoutSlotContext.Provider>
    );
};

/**
 * Page-level layout connector:
 * - Syncs page title into the persistent global shell breadcrumb and Inertia <Head>
 * - Keeps the global navbar strictly free of module actions (use <PageHeader /> inside each page)
 */
export const AppLayout: React.FC<AppLayoutProps> = ({ children, title }) => {
    const { insidePersistentShell, setActivePageTitle } = useContext(LayoutSlotContext);

    useEffect(() => {
        if (!insidePersistentShell) {
            return;
        }
        setActivePageTitle(title ?? null);
        return () => setActivePageTitle(null);
    }, [insidePersistentShell, title, setActivePageTitle]);

    if (!insidePersistentShell) {
        return (
            <PersistentAppShell>
                <AppLayout title={title}>{children}</AppLayout>
            </PersistentAppShell>
        );
    }

    return (
        <>
            <Head title={title ? `${title} — SPARC` : 'SPARC'} />
            {children}
        </>
    );
};
