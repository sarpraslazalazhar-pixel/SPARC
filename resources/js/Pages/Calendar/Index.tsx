import React, { useEffect, useMemo, useState } from 'react';
import { Link, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowLeft,
    Calendar as CalendarIcon,
    CalendarRange,
    ChevronLeft,
    ChevronRight,
    Clock,
    ExternalLink,
    Flag,
    LayoutGrid,
    List,
    Plus,
    RefreshCw,
    Send,
    Sparkles,
    Trash2,
    User,
    Wrench,
} from 'lucide-react';
import { InstagramIcon } from '@/Components/Icons';
import { AppLayout, type SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Select } from '@/Components/UI/Select';
import {
    ContentIdBadge,
    normalizeWorkflowStatus,
    PlatformChip,
    PriorityBadge,
    StatusChip,
} from '@/Components/UI/Semantics';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import { runChunkedInstagramSync, runQuickNewPostCheck } from '@/lib/instagramSync';
import {
    applyPendingKanbanPatches,
    subscribeKanbanQueue,
} from '@/lib/kanbanMutationQueue';
import { cn } from '@/lib/utils';
import type {
    InstitutionalActivity,
    InstagramScheduleItem,
    SparcContentItem,
    SparcPublication,
    SparcSystemSettings,
} from '@/types/sparc';
interface LegacySessionCalendarEvent {
    id: string;
    day: number;
    time: string;
    title: string;
    platform: string;
    format: string;
    status: string;
    picName: string;
    caption?: string;
    publishedUrl?: string;
}

interface CalendarPageProps {
    today?: string;
    contentItems?: SparcContentItem[];
    activities?: InstitutionalActivity[];
    publications?: SparcPublication[];
    igSchedules?: InstagramScheduleItem[];
    instagramSettings?: SparcSystemSettings['instagram'];
    sessionEvents?: LegacySessionCalendarEvent[];
}

type CalendarLayer = 'activity' | 'production' | 'publish';

interface UnifiedCalendarEntry {
    uid: string;
    entityId: string;
    layer: CalendarLayer;
    date: string; // YYYY-MM-DD
    time?: string;
    title: string;
    contentId?: string;
    platform?: string;
    status?: string;
    priority?: string;
    picName?: string;
    activityType?: string;
    description?: string;
    publishedUrl?: string;
    thumbnailUrl?: string;
    metricsSummary?: {
        reach?: number | null;
        views?: number;
        likes?: number;
        commentsCount?: number;
    };
    isIgAutoPublish?: boolean;
    igScheduleStatus?: string;
    isAtRisk: boolean;
    riskReason?: string;
    canReschedule: boolean;
}
const INDONESIAN_MONTHS = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
];

function pad2(n: number): string {
    return n < 10 ? `0${n}` : `${n}`;
}
function formatFullIndoDate(dateStr: string): string {
    const parts = dateStr.split('-');
    if (parts.length === 3) {
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10);
        const d = parseInt(parts[2], 10);
        const dt = new Date(y, m - 1, d);
        const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
        const dayName = days[dt.getDay()] || '';
        return `${dayName}, ${d} ${INDONESIAN_MONTHS[m - 1]} ${y}`;
    }
    return dateStr;
}

export default function CalendarIndex({
    today = '2026-10-27',
    contentItems = [],
    activities = [],
    publications = [],
    igSchedules = [],
    instagramSettings,
    sessionEvents = [],
}: CalendarPageProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const can = props.auth?.can;
    const { success: toastSuccess, error: toastError } = useToast();
    const [isSyncingIg, setIsSyncingIg] = useState(false);
    const [syncProgressCount, setSyncProgressCount] = useState(0);

    const igAccount = instagramSettings ?? props.instagramStatus;
    const bestPostingHours = igAccount?.bestPostingHours ?? [];

    useEffect(() => {
        if (!(can?.editContent || can?.managePublishing)) {
            return;
        }
        let cancelled = false;
        void runQuickNewPostCheck().then((res) => {
            if (!cancelled && res.importedCount > 0) {
                toastSuccess(
                    'Postingan Instagram Baru Ditemukan',
                    `${res.importedCount.toLocaleString('id-ID')} postingan baru otomatis ditambahkan ke Kalender.`
                );
                router.reload({ only: ['contentItems', 'publications', 'igSchedules'] });
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleSyncInstagram = async () => {
        setIsSyncingIg(true);
        setSyncProgressCount(0);
        const res = await runChunkedInstagramSync({
            mode: 'smart',
            onProgress: (p) => setSyncProgressCount(p.fetchedCount),
        });
        setIsSyncingIg(false);
        if (!res.success) {
            toastError('Sinkronisasi IG Gagal', res.error || 'Gagal menarik postingan Instagram.');

            return;
        }
        toastSuccess(
            'Kalender Instagram Diperbarui',
            `${res.syncedCount.toLocaleString('id-ID')} postingan IG disinkronkan (${res.importedCount.toLocaleString('id-ID')} baru).`
        );
        router.reload();
    };
    const initialDate = useMemo(() => {
        const parts = today.split('-');
        if (parts.length === 3) {
            return {
                year: parseInt(parts[0], 10),
                month: parseInt(parts[1], 10),
            };
        }
        const now = new Date();
        return {
            year: now.getFullYear(),
            month: now.getMonth() + 1,
        };
    }, [today]);

    const [activeYear, setActiveYear] = useState(initialDate.year);
    const [activeMonthNum, setActiveMonthNum] = useState(initialDate.month);
    const [viewMode, setViewMode] = useState<'month' | 'week' | 'agenda'>('month');
    const [layerFilter, setLayerFilter] = useState<'all' | CalendarLayer | 'risk'>('all');
    const [platformFilter, setPlatformFilter] = useState('all');

    const [selectedDayDate, setSelectedDayDate] = useState<string | null>(null);
    const [selectedEntry, setSelectedEntry] = useState<UnifiedCalendarEntry | null>(null);
    const [detailReturnDayDate, setDetailReturnDayDate] = useState<string | null>(null);
    const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
    const [targetRescheduleDate, setTargetRescheduleDate] = useState(today);
    const [isRescheduling, setIsRescheduling] = useState(false);

    const [selectedCellDate, setSelectedCellDate] = useState<string>(today);
    const [quickCreateModalOpen, setQuickCreateModalOpen] = useState(false);
    const [quickCreateReturnDayDate, setQuickCreateReturnDayDate] = useState<string | null>(null);
    const [quickCreateTab, setQuickCreateTab] = useState<'activity' | 'schedule'>('activity');
    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [isDeletingEntry, setIsDeletingEntry] = useState(false);

    const canCreateActivity = Boolean(can?.manageActivities);
    const canCreateSchedule = Boolean(can?.editContent || can?.manageActivities);
    const canAddOnCalendar = canCreateActivity || canCreateSchedule;

    const activeMonth = useMemo(() => {
        const d = new Date(activeYear, activeMonthNum - 1, 1);
        const days = new Date(activeYear, activeMonthNum, 0).getDate();
        const leadingOffset = d.getDay(); // 0 is Minggu
        return {
            key: `${activeYear}-${pad2(activeMonthNum)}`,
            year: activeYear,
            month: activeMonthNum,
            label: `${INDONESIAN_MONTHS[activeMonthNum - 1]} ${activeYear}`,
            days,
            leadingOffset,
        };
    }, [activeYear, activeMonthNum]);

    const handlePrevMonth = () => {
        if (activeMonthNum === 1) {
            setActiveMonthNum(12);
            setActiveYear((y) => y - 1);
        } else {
            setActiveMonthNum((m) => m - 1);
        }
    };

    const handleNextMonth = () => {
        if (activeMonthNum === 12) {
            setActiveMonthNum(1);
            setActiveYear((y) => y + 1);
        } else {
            setActiveMonthNum((m) => m + 1);
        }
    };

    const handleResetToday = () => {
        setActiveYear(initialDate.year);
        setActiveMonthNum(initialDate.month);
    };

    const todayLabel = useMemo(() => {
        const parts = today.split('-');
        if (parts.length === 3) {
            const d = parseInt(parts[2], 10);
            const m = parseInt(parts[1], 10);
            return `${d} ${INDONESIAN_MONTHS[m - 1].slice(0, 3)}`;
        }
        return 'Hari Ini';
    }, [today]);

    const [queueRevision, setQueueRevision] = useState(0);
    useEffect(() => {
        return subscribeKanbanQueue((event) => {
            if (event.type === 'error' || event.type === 'success' || event.type === 'drained') {
                setQueueRevision((n) => n + 1);
            }
        });
    }, []);

    const effectiveContentItems = useMemo(
        () => applyPendingKanbanPatches(contentItems),
        [contentItems, queueRevision]
    );

    // Build unified multi-layer operational calendar entries
    const allEntries = useMemo<UnifiedCalendarEntry[]>(() => {
        const list: UnifiedCalendarEntry[] = [];

        // Layer 1: Institutional Activities (`activities`)
        activities.forEach((act) => {
            list.push({
                uid: `act-${act.id}`,
                entityId: act.id,
                layer: 'activity',
                date: act.activityDate.slice(0, 10),
                time: '08:00',
                title: act.title,
                activityType: act.type,
                description: act.description,
                isAtRisk: false,
                canReschedule: true,
            });
        });

        // Layer 2 & 3: Production Deadlines & Publication Schedules from `contentItems`
        effectiveContentItems.forEach((item) => {
            const canonical = normalizeWorkflowStatus(item.status);
            const isPublished = canonical === 'published';
            const prodDate = item.productionDeadline?.slice(0, 10);
            const pubDate = item.publishDate?.slice(0, 10);
            const scheduleConflict = Boolean(prodDate && pubDate && prodDate > pubDate);

            if (prodDate) {
                const overdueProd = !isPublished && prodDate < today;
                list.push({
                    uid: `prod-${item.id}`,
                    entityId: item.id,
                    layer: 'production',
                    date: prodDate,
                    time: '16:00',
                    title: item.title,
                    contentId: item.contentId,
                    platform: item.platform,
                    status: canonical,
                    priority: item.priority,
                    picName: item.picName,
                    description: item.brief,
                    publishedUrl: item.publishedUrl,
                    isAtRisk: overdueProd || scheduleConflict,
                    riskReason: overdueProd
                        ? `Tenggat produksi terlewat (${prodDate}) sementara status masih ${canonical}.`
                        : scheduleConflict
                          ? 'Tenggat produksi melampaui tanggal rencana tayang.'
                          : undefined,
                    canReschedule: !isPublished,
                });
            }

            if (pubDate) {
                const overduePub = !isPublished && pubDate < today;
                const notReadyNearPub =
                    !isPublished &&
                    canonical !== 'ready_to_publish' &&
                    pubDate >= today &&
                    Date.parse(`${pubDate}T00:00:00`) - Date.parse(`${today}T00:00:00`) <= 86400000;

                list.push({
                    uid: `pub-${item.id}`,
                    entityId: item.id,
                    layer: 'publish',
                    date: pubDate,
                    time: item.publishTime || '10:00',
                    title: item.title,
                    contentId: item.contentId,
                    platform: item.platform,
                    status: canonical,
                    priority: item.priority,
                    picName: item.picName,
                    description: item.caption || item.brief,
                    publishedUrl: item.publishedUrl,
                    thumbnailUrl: item.igThumbnailUrl || item.igMediaUrl || undefined,
                    metricsSummary:
                        item.platform === 'instagram' &&
                        (item.reach !== undefined || (item.views ?? 0) > 0 || (item.likes ?? 0) > 0)
                            ? {
                                  reach: item.reach,
                                  views: item.views,
                                  likes: item.likes,
                                  commentsCount: item.commentsCount,
                              }
                            : undefined,
                    isAtRisk: overduePub || notReadyNearPub || scheduleConflict,
                    riskReason: overduePub
                        ? `Jadwal tayang (${pubDate}) terlewat dan konten belum dipublikasikan.`
                        : notReadyNearPub
                          ? 'Jadwal tayang H-1/Hari ini namun konten belum berstatus Siap Tayang.'
                          : scheduleConflict
                            ? 'Tanggal tayang lebih awal daripada tenggat produksi.'
                            : undefined,
                    canReschedule: !isPublished,
                });
            }
        });

        // Include standalone publication slots if not already represented on the same date
        publications.forEach((pub) => {
            const pubDate = pub.scheduledAt.slice(0, 10);
            const pubTime = pub.scheduledAt.slice(11, 16) || '10:00';
            const exists = list.some(
                (e) =>
                    e.layer === 'publish' &&
                    e.contentId === pub.contentId &&
                    e.date === pubDate &&
                    e.platform === pub.platform
            );
            if (!exists) {
                const isLive = Boolean(pub.publishedActualAt);
                list.push({
                    uid: `slot-${pub.id}`,
                    entityId: pub.contentItemId,
                    layer: 'publish',
                    date: pubDate,
                    time: pubTime,
                    title: pub.title,
                    contentId: pub.contentId,
                    platform: pub.platform,
                    status: isLive ? 'published' : 'ready_to_publish',
                    picName: pub.picName,
                    publishedUrl: pub.publishedUrl ?? undefined,
                    isAtRisk: !isLive && pubDate < today,
                    riskReason:
                        !isLive && pubDate < today
                            ? 'Slot publikasi kanal telah melewati jam jadwal tayang.'
                            : undefined,
                    canReschedule: false,
                });
            }
        });

        // Instagram Graph API Auto-Publish Schedules (`instagram_schedules`)
        igSchedules.forEach((sched) => {
            const rawSched = sched.scheduledAt || sched.publishedAt || '';
            if (!rawSched || sched.status === 'cancelled') {
                return;
            }
            const schedDate = rawSched.slice(0, 10);
            const schedTime = rawSched.slice(11, 16) || '19:00';
            const existingIdx = list.findIndex(
                (e) =>
                    e.layer === 'publish' &&
                    sched.contentItemId &&
                    e.entityId === sched.contentItemId
            );
            if (existingIdx >= 0) {
                list[existingIdx] = {
                    ...list[existingIdx],
                    isIgAutoPublish: true,
                    igScheduleStatus: sched.status,
                    publishedUrl: list[existingIdx].publishedUrl || sched.permalink || undefined,
                };

                return;
            }
            list.push({
                uid: `igsched-${sched.id}`,
                entityId: sched.contentItemId || sched.id,
                layer: 'publish',
                date: schedDate,
                time: schedTime,
                title: sched.contentTitle || `Auto-Publish IG (${sched.mediaType})`,
                contentId: sched.contentCode ?? undefined,
                platform: 'instagram',
                status: sched.status === 'published' ? 'published' : 'ready_to_publish',
                picName: 'Auto-Publish IG',
                description: sched.errorMessage || `Publikasi otomatis Instagram (${sched.mediaType})`,
                publishedUrl: sched.permalink ?? undefined,
                isIgAutoPublish: true,
                igScheduleStatus: sched.status,
                isAtRisk: sched.status === 'failed',
                riskReason: sched.errorMessage ?? undefined,
                canReschedule: false,
            });
        });

        // Legacy quick-schedule events (`POST /calendar/events`) mapped to active viewed month
        sessionEvents.forEach((ev) => {
            const safeDay = Math.max(1, Math.min(31, Number(ev.day) || 1));
            list.push({
                uid: `legacy-${ev.id}`,
                entityId: ev.id,
                layer: 'publish',
                date: `${activeMonth.key}-${pad2(safeDay)}`,
                time: ev.time || '10:00',
                title: ev.title,
                platform: ev.platform,
                status: ev.status === 'published' ? 'published' : 'ready_to_publish',
                picName: ev.picName,
                description: ev.caption,
                publishedUrl: ev.publishedUrl,
                isAtRisk: false,
                canReschedule: false,
            });
        });

        return list.sort((a, b) =>
            a.date !== b.date ? a.date.localeCompare(b.date) : (a.time ?? '').localeCompare(b.time ?? '')
        );
    }, [activities, effectiveContentItems, publications, igSchedules, sessionEvents, today, activeMonth.key]);
    const filteredEntries = useMemo(() => {
        return allEntries.filter((entry) => {
            if (layerFilter === 'risk' && !entry.isAtRisk) {
                return false;
            }
            if (
                layerFilter !== 'all' &&
                layerFilter !== 'risk' &&
                entry.layer !== layerFilter
            ) {
                return false;
            }
            if (platformFilter !== 'all') {
                if (entry.layer === 'activity') {
                    return false;
                }
                if (entry.platform !== platformFilter) {
                    return false;
                }
            }
            return true;
        });
    }, [allEntries, layerFilter, platformFilter]);

    const monthEntries = useMemo(
        () => filteredEntries.filter((e) => e.date.startsWith(activeMonth.key)),
        [filteredEntries, activeMonth.key]
    );

    const riskCount = useMemo(
        () => allEntries.filter((e) => e.isAtRisk).length,
        [allEntries]
    );

    const selectedDayFilteredEntries = useMemo(
        () => (selectedDayDate ? filteredEntries.filter((e) => e.date === selectedDayDate) : []),
        [filteredEntries, selectedDayDate]
    );

    const selectedDayAllEntries = useMemo(
        () => (selectedDayDate ? allEntries.filter((e) => e.date === selectedDayDate) : []),
        [allEntries, selectedDayDate]
    );

    const selectedDaySummaryText = useMemo(() => {
        if (!selectedDayDate) {
            return '';
        }
        if (selectedDayFilteredEntries.length === 0) {
            return 'Belum ada agenda atau jadwal pada tanggal ini';
        }
        const activityCount = selectedDayFilteredEntries.filter((e) => e.layer === 'activity').length;
        const productionCount = selectedDayFilteredEntries.filter((e) => e.layer === 'production').length;
        const publishCount = selectedDayFilteredEntries.filter((e) => e.layer === 'publish').length;
        const riskInDay = selectedDayFilteredEntries.filter((e) => e.isAtRisk).length;
        const parts: string[] = [];
        if (activityCount > 0) parts.push(`${activityCount} agenda`);
        if (productionCount > 0) parts.push(`${productionCount} tenggat produksi`);
        if (publishCount > 0) parts.push(`${publishCount} jadwal publikasi`);
        if (riskInDay > 0) parts.push(`${riskInDay} berisiko`);
        return parts.join(' • ');
    }, [selectedDayDate, selectedDayFilteredEntries]);

    // Operational Week Dates (Oct 25 - Oct 31, 2026 when on October, else days 1-7 of active month)
    const weekDates = useMemo(() => {
        let anchor = new Date(`${activeMonth.key}-01T00:00:00`);
        if (today.startsWith(activeMonth.key)) {
            anchor = new Date(`${today}T00:00:00`);
        }
        const dayOfWeek = anchor.getDay();
        const sunday = new Date(anchor);
        sunday.setDate(anchor.getDate() - dayOfWeek);

        const days = [];
        const weekdays = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
        for (let i = 0; i < 7; i++) {
            const current = new Date(sunday);
            current.setDate(sunday.getDate() + i);
            const y = current.getFullYear();
            const m = pad2(current.getMonth() + 1);
            const d = pad2(current.getDate());
            days.push({
                day: current.getDate(),
                dateStr: `${y}-${m}-${d}`,
                weekday: weekdays[i],
            });
        }
        return days;
    }, [activeMonth, today]);

    // Forms
    const activityForm = useForm({
        title: '',
        activity_date: today,
        type: 'agenda' as 'agenda' | 'event' | 'hari_besar' | 'kampanye' | 'momentum',
        description: '',
    });

    const scheduleForm = useForm({
        title: '',
        platform: 'instagram',
        format: 'reels',
        day: 8,
        time: '10:00',
        caption: '',
    });

    const handleCreateActivity = (e: React.FormEvent) => {
        e.preventDefault();
        activityForm.post('/calendar/activities', {
            preserveScroll: true,
            onSuccess: () => {
                const returnDate = quickCreateReturnDayDate;
                setQuickCreateModalOpen(false);
                setQuickCreateReturnDayDate(null);
                activityForm.reset();
                if (returnDate) {
                    setSelectedDayDate(returnDate);
                }
            },
            onError: () => {
                toastError('Validasi Agenda Gagal', 'Nama dan tanggal kegiatan lembaga wajib diisi.');
            },
        });
    };

    const handleCreateSchedule = (e: React.FormEvent) => {
        e.preventDefault();
        scheduleForm.post('/calendar/events', {
            preserveScroll: true,
            onSuccess: () => {
                const returnDate = quickCreateReturnDayDate;
                setQuickCreateModalOpen(false);
                setQuickCreateReturnDayDate(null);
                scheduleForm.reset();
                if (returnDate) {
                    setSelectedDayDate(returnDate);
                }
            },
            onError: () => {
                toastError('Validasi Jadwal Gagal', 'Periksa kembali judul dan jam tayang.');
            },
        });
    };

    const openDayPopup = (dateStr: string) => {
        setSelectedEntry(null);
        setDetailReturnDayDate(null);
        setSelectedDayDate(dateStr);
    };

    const openEntryDetailModal = (
        entry: UnifiedCalendarEntry,
        returnToDate: string | null = null
    ) => {
        setSelectedDayDate(null);
        setDetailReturnDayDate(returnToDate);
        setSelectedEntry(entry);
    };

    const closeEntryDetail = () => {
        setSelectedEntry(null);
        setDetailReturnDayDate(null);
    };

    const returnFromDetailToDay = () => {
        const targetDate = detailReturnDayDate;
        setSelectedEntry(null);
        setDetailReturnDayDate(null);
        if (targetDate) {
            setSelectedDayDate(targetDate);
        }
    };

    const openQuickCreateForDate = (
        dateStr: string,
        dayNum: number,
        returnToDate: string | null = null
    ) => {
        if (!canAddOnCalendar) {
            return;
        }
        setSelectedDayDate(null);
        setQuickCreateReturnDayDate(returnToDate);
        setSelectedCellDate(dateStr);
        activityForm.setData('activity_date', dateStr);
        activityForm.clearErrors();
        scheduleForm.setData('day', dayNum);
        scheduleForm.clearErrors();
        setQuickCreateTab(canCreateActivity ? 'activity' : 'schedule');
        setQuickCreateModalOpen(true);
    };

    const closeQuickCreateModal = () => {
        const returnDate = quickCreateReturnDayDate;
        setQuickCreateModalOpen(false);
        setQuickCreateReturnDayDate(null);
        if (returnDate) {
            setSelectedDayDate(returnDate);
        }
    };

    const openRescheduleDialog = (entry: UnifiedCalendarEntry) => {
        setTargetRescheduleDate(entry.date);
        setRescheduleModalOpen(true);
    };

    const handleConfirmReschedule = () => {
        if (!selectedEntry) {
            return;
        }
        setIsRescheduling(true);
        router.patch(
            '/calendar/reschedule',
            {
                entity_type: selectedEntry.layer,
                entity_id: selectedEntry.entityId,
                date: targetRescheduleDate,
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setIsRescheduling(false);
                    setRescheduleModalOpen(false);
                    setSelectedEntry(null);
                    setDetailReturnDayDate(null);
                },
                onError: (errors) => {
                    setIsRescheduling(false);
                    toastError(
                        'Penjadwalan Ulang Ditolak',
                        errors.date || 'Peran Anda tidak diizinkan mengubah jadwal operasional.'
                    );
                },
            }
        );
    };
    const handleConfirmDeleteEntry = () => {
        if (!selectedEntry) return;
        setIsDeletingEntry(true);
        router.post('/calendar/items/delete', {
            uid: selectedEntry.uid,
            entity_type: selectedEntry.layer,
            entity_id: String(selectedEntry.entityId),
        }, {
            preserveScroll: true,
            onSuccess: () => {
                setIsDeletingEntry(false);
                setDeleteModalOpen(false);
                setSelectedEntry(null);
                setDetailReturnDayDate(null);
            },
            onError: () => {
                setIsDeletingEntry(false);
                toastError('Gagal Menghapus', 'Terjadi kesalahan saat menghapus jadwal dari kalender.');
            },
        });
    };

    const renderEntryPill = (entry: UnifiedCalendarEntry) => {
        if (entry.isAtRisk) {
            return (
                <button
                    type="button"
                    key={entry.uid}
                    onClick={(e) => {
                        e.stopPropagation();
                        openEntryDetailModal(entry);
                    }}
                    className="w-full text-left px-2 py-1 rounded-lg border border-[var(--md-sys-color-error)]/40 bg-[var(--md-sys-color-error-container)]/75 text-[var(--md-sys-color-on-error-container)] text-[11px] font-semibold flex items-center gap-1.5 truncate hover:brightness-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 cursor-pointer"
                >
                    <AlertTriangle className="w-3 h-3 shrink-0 text-[var(--md-sys-color-error)]" />
                    <span className="truncate">{entry.title}</span>
                </button>
            );
        }

        if (entry.layer === 'activity') {
            return (
                <button
                    type="button"
                    key={entry.uid}
                    onClick={(e) => {
                        e.stopPropagation();
                        openEntryDetailModal(entry);
                    }}
                    className="w-full text-left px-2 py-1 rounded-lg border-l-3 border border-[var(--md-sys-color-tertiary)]/35 border-l-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)]/55 text-[var(--md-sys-color-on-tertiary-container)] text-[11px] font-semibold flex items-center gap-1.5 truncate hover:brightness-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 cursor-pointer"
                >
                    <Flag className="w-3 h-3 shrink-0" />
                    <span className="truncate">{entry.title}</span>
                </button>
            );
        }

        if (entry.layer === 'production') {
            return (
                <button
                    type="button"
                    key={entry.uid}
                    onClick={(e) => {
                        e.stopPropagation();
                        openEntryDetailModal(entry);
                    }}
                    className="w-full text-left px-2 py-1 rounded-lg border border-dashed border-[var(--md-sys-color-outline)] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] text-[11px] font-medium flex items-center gap-1.5 truncate hover:border-[var(--md-sys-color-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 cursor-pointer"
                >
                    <Wrench className="w-3 h-3 shrink-0 text-[var(--md-sys-color-on-surface-muted)]" />
                    <span className="truncate">{entry.title}</span>
                </button>
            );
        }

        return (
            <button
                type="button"
                key={entry.uid}
                onClick={(e) => {
                    e.stopPropagation();
                    setSelectedEntry(entry);
                }}
                className="w-full text-left px-2 py-1 rounded-lg border border-[var(--md-sys-color-primary)]/30 bg-[var(--md-sys-color-primary-container)]/55 text-[var(--md-sys-color-on-primary-container)] text-[11px] font-semibold flex items-center gap-1.5 truncate hover:brightness-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 cursor-pointer"
            >
                <Send className="w-3 h-3 shrink-0 text-[var(--md-sys-color-primary)]" />
                <span className="sparc-code-id text-[10px] opacity-80 shrink-0 tabular-nums">{entry.time}</span>
                <span className="truncate">{entry.title}</span>
            </button>
        );
    };

    const layerPills: Array<{
        id: 'all' | CalendarLayer | 'risk';
        label: string;
        icon?: React.ComponentType<{ className?: string }>;
        badge?: number;
    }> = [
        { id: 'all', label: 'Semua Layer' },
        { id: 'activity', label: 'Kegiatan Lembaga', icon: Flag },
        { id: 'production', label: 'Tenggat Produksi', icon: Wrench },
        { id: 'publish', label: 'Jadwal Publikasi', icon: Send },
        { id: 'risk', label: 'Risiko / Terlambat', icon: AlertTriangle, badge: riskCount },
    ];

    return (
        <AppLayout title="Operational Calendar">
            <div className="space-y-5">
                <PageHeader
                    title="Operational Calendar"
                    subtitle="Kalender 4-lapis HUMAS: agenda kelembagaan, tenggat produksi, jadwal tayang, dan risiko"
                    meta={
                        igAccount?.connected ? (
                            <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-outline-variant)]">
                                <InstagramIcon className="w-3.5 h-3.5 shrink-0" />
                                <span>@{igAccount.username || 'instagram'}</span>
                            </span>
                        ) : can?.manageSettings ? (
                            <Link
                                href="/settings"
                                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] border border-[var(--md-sys-color-outline-variant)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1"
                            >
                                <InstagramIcon className="w-3.5 h-3.5 shrink-0" />
                                <span>Hubungkan IG</span>
                            </Link>
                        ) : undefined
                    }
                    actions={
                        (can?.editContent || can?.managePublishing) ? (
                            <Button
                                type="button"
                                variant="outline"
                                size="md"
                                isLoading={isSyncingIg}
                                icon={<RefreshCw className={cn('w-4 h-4', isSyncingIg && 'motion-safe:animate-spin')} />}
                                onClick={handleSyncInstagram}
                            >
                                {isSyncingIg && syncProgressCount > 0 ? `Sync IG (${syncProgressCount})…` : 'Sync IG'}
                            </Button>
                        ) : undefined
                    }
                    toolbar={
                        <div className="w-full space-y-2.5">
                            <div className="w-full flex flex-wrap items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <div
                                        role="group"
                                        aria-label="Mode tampilan kalender"
                                        className="h-9 p-0.5 rounded-lg inline-flex items-center bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                                    >
                                        {(
                                            [
                                                { id: 'month', label: 'Bulan', icon: LayoutGrid },
                                                { id: 'week', label: 'Minggu', icon: CalendarRange },
                                                { id: 'agenda', label: 'Agenda', icon: List },
                                            ] as const
                                        ).map((m) => {
                                            const Icon = m.icon;
                                            const active = viewMode === m.id;
                                            return (
                                                <button
                                                    key={m.id}
                                                    type="button"
                                                    onClick={() => setViewMode(m.id)}
                                                    className={cn(
                                                        'h-8 px-3 rounded-md text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 disabled:opacity-50',
                                                        active
                                                            ? 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] font-semibold shadow-2xs'
                                                            : 'text-[var(--md-sys-color-on-surface-variant)] font-medium hover:text-[var(--md-sys-color-on-surface)]'
                                                    )}
                                                >
                                                    <Icon className="w-3.5 h-3.5 shrink-0" />
                                                    <span>{m.label}</span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            aria-label="Bulan sebelumnya"
                                            onClick={handlePrevMonth}
                                            className="h-9 w-9 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] inline-flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 disabled:opacity-50"
                                        >
                                            <ChevronLeft className="w-4 h-4" />
                                        </button>
                                        <span className="font-semibold text-sm text-[var(--md-sys-color-on-surface)] px-2 min-w-[8.5rem] text-center select-none tabular-nums">
                                            {activeMonth.label}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label="Bulan berikutnya"
                                            onClick={handleNextMonth}
                                            className="h-9 w-9 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] inline-flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 disabled:opacity-50"
                                        >
                                            <ChevronRight className="w-4 h-4" />
                                        </button>

                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="md"
                                            onClick={handleResetToday}
                                        >
                                            Hari Ini ({todayLabel})
                                        </Button>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2.5 ml-auto">
                                    <span className="text-xs text-[var(--md-sys-color-on-surface-muted)] hidden md:inline tabular-nums">
                                        <strong className="font-semibold text-[var(--md-sys-color-on-surface)] tabular-nums">
                                            {monthEntries.length}
                                        </strong>{' '}
                                        jadwal aktif
                                    </span>
                                    <select
                                        aria-label="Filter kanal pada kalender"
                                        value={platformFilter}
                                        onChange={(e) => setPlatformFilter(e.target.value)}
                                        className="h-9 text-xs bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] rounded-lg px-3 text-[var(--md-sys-color-on-surface)] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 disabled:opacity-50 cursor-pointer"
                                    >
                                        <option value="all">Kanal: Semua</option>
                                        <option value="instagram">Instagram</option>
                                        <option value="tiktok">TikTok</option>
                                        <option value="youtube">YouTube</option>
                                        <option value="website">Website</option>
                                        <option value="whatsapp">WhatsApp</option>
                                        <option value="facebook">Facebook</option>
                                    </select>
                                </div>
                            </div>

                            {/* Non-color-only Layer Filter Pills */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[var(--md-sys-color-outline-variant)]/60">
                                {layerPills.map((pill) => {
                                    const Icon = pill.icon;
                                    const active = layerFilter === pill.id;
                                    return (
                                        <button
                                            key={pill.id}
                                            type="button"
                                            onClick={() => setLayerFilter(pill.id)}
                                            className={cn(
                                                'h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 disabled:opacity-50',
                                                active
                                                    ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/40'
                                                    : 'bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                                            )}
                                        >
                                            {Icon && <Icon className="w-3 h-3 shrink-0" />}
                                            <span>{pill.label}</span>
                                            {typeof pill.badge === 'number' && pill.badge > 0 && (
                                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]">
                                                    {pill.badge}
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    }
                />

                {/* VIEW 1: MONTH GRID */}
                {viewMode === 'month' && (
                    <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                        <div className="overflow-x-auto">
                            <div className="min-w-[840px]">
                                <div className="grid grid-cols-7 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-center py-2.5 text-xs font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                    <span>Min</span>
                                    <span>Sen</span>
                                    <span>Sel</span>
                                    <span>Rab</span>
                                    <span>Kam</span>
                                    <span>Jum</span>
                                    <span>Sab</span>
                                </div>

                                <div className="grid grid-cols-7 divide-x divide-y divide-[var(--md-sys-color-outline-variant)]/60 text-xs">
                                    {Array.from({ length: activeMonth.leadingOffset }, (_, idx) => (
                                        <div
                                            key={`blank-${idx}`}
                                            className="p-2 min-h-[124px] bg-[var(--md-sys-color-surface-container-low)]/35"
                                        />
                                    ))}

                                    {Array.from({ length: activeMonth.days }, (_, idx) => {
                                        const day = idx + 1;
                                        const dateStr = `${activeMonth.key}-${pad2(day)}`;
                                        const dayItems = monthEntries.filter((e) => e.date === dateStr);
                                        const isToday = dateStr === today;
                                        return (
                                            <div
                                                key={dateStr}
                                                role="button"
                                                tabIndex={0}
                                                aria-label={`Lihat agenda dan jadwal ${formatFullIndoDate(dateStr)}${dayItems.length > 0 ? ` (${dayItems.length} item)` : ''}`}
                                                onClick={() => openDayPopup(dateStr)}
                                                onKeyDown={(e) => {
                                                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                                                        e.preventDefault();
                                                        openDayPopup(dateStr);
                                                    }
                                                }}
                                                className={cn(
                                                    'group p-2 min-h-[124px] flex flex-col justify-between transition-colors cursor-pointer relative outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--md-sys-color-primary)]',
                                                    isToday
                                                        ? 'bg-[var(--md-sys-color-primary-container)]/20 hover:bg-[var(--md-sys-color-primary-container)]/30'
                                                        : 'hover:bg-[var(--md-sys-color-surface-container-low)]/80 hover:shadow-xs'
                                                )}
                                            >
                                                <div className="flex items-center justify-between gap-1">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <span
                                                            className={cn(
                                                                'w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums shrink-0 transition-colors',
                                                                isToday
                                                                    ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-xs'
                                                                    : 'text-[var(--md-sys-color-on-surface)]'
                                                            )}
                                                        >
                                                            {day}
                                                        </span>
                                                        {dayItems.length > 0 && (
                                                            <span className="text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                                                                {dayItems.length}
                                                            </span>
                                                        )}
                                                    </div>

                                                    {canAddOnCalendar && (
                                                        <button
                                                            type="button"
                                                            aria-label={`Tambah pada ${day} ${activeMonth.label}`}
                                                            title="Tambah agenda atau jadwal pada tanggal ini"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                openQuickCreateForDate(dateStr, day);
                                                            }}
                                                            className="h-6 px-1.5 rounded-md inline-flex items-center gap-0.5 text-[10px] font-medium text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] active:opacity-90 cursor-pointer shrink-0"
                                                        >
                                                            <Plus className="w-3 h-3 shrink-0" aria-hidden="true" />
                                                            <span>Tambah</span>
                                                        </button>
                                                    )}
                                                </div>

                                                <div className="space-y-1 mt-1.5 flex-1">
                                                    {dayItems.slice(0, 3).map((entry) =>
                                                        renderEntryPill(entry)
                                                    )}
                                                    {dayItems.length > 3 && (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                openDayPopup(dateStr);
                                                            }}
                                                            className="text-[11px] font-semibold tabular-nums text-[var(--md-sys-color-primary)] hover:underline px-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 cursor-pointer"
                                                        >
                                                            +{dayItems.length - 3} lainnya
                                                        </button>
                                                    )}
                                                    {dayItems.length === 0 && (
                                                        <div className="opacity-0 group-hover:opacity-75 text-[10px] text-[var(--md-sys-color-on-surface-muted)] mt-auto pt-2 transition-opacity">
                                                            Klik untuk lihat tanggal
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* VIEW 2: RESPONSIVE WEEK BOARD */}
                {viewMode === 'week' && (
                    <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
                        {weekDates.map((wd) => {
                            const dayItems = monthEntries.filter((e) => e.date === wd.dateStr);
                            const isToday = wd.dateStr === today;

                            return (
                                <div
                                    key={wd.dateStr}
                                    role="button"
                                    tabIndex={0}
                                    aria-label={`Lihat agenda dan jadwal ${formatFullIndoDate(wd.dateStr)}`}
                                    onClick={() => openDayPopup(wd.dateStr)}
                                    onKeyDown={(e) => {
                                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                                            e.preventDefault();
                                            openDayPopup(wd.dateStr);
                                        }
                                    }}
                                    className={cn(
                                        'group rounded-2xl border p-3 space-y-2.5 min-h-[240px] cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]',
                                        isToday
                                            ? 'bg-[var(--md-sys-color-primary-container)]/20 border-[var(--md-sys-color-primary)]/50 hover:bg-[var(--md-sys-color-primary-container)]/30'
                                            : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/50 hover:shadow-xs'
                                    )}
                                >
                                    <div className="flex items-center justify-between gap-1.5 pb-2 border-b border-[var(--md-sys-color-outline-variant)]/70">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <div>
                                                <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                                                    {wd.weekday}
                                                </span>
                                                <span className="text-base font-semibold tabular-nums text-[var(--md-sys-color-on-surface)]">
                                                    {wd.day}
                                                </span>
                                            </div>
                                            {isToday && (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]">
                                                    Hari Ini
                                                </span>
                                            )}
                                        </div>
                                        {canAddOnCalendar && (
                                            <button
                                                type="button"
                                                aria-label={`Tambah pada ${wd.weekday}, ${wd.day}`}
                                                title="Tambah agenda atau jadwal pada tanggal ini"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    openQuickCreateForDate(wd.dateStr, wd.day);
                                                }}
                                                className="h-7 px-2 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] active:opacity-90 cursor-pointer shrink-0"
                                            >
                                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                                <span>Tambah</span>
                                            </button>
                                        )}
                                    </div>

                                    {dayItems.length === 0 ? (
                                        <div className="pt-2 text-[11px] text-[var(--md-sys-color-on-surface-muted)] flex flex-col items-center justify-center min-h-[140px] text-center">
                                            <CalendarIcon className="w-6 h-6 opacity-30 mb-1" />
                                            <span className="opacity-70">Belum ada agenda</span>
                                            <span className="opacity-0 group-hover:opacity-100 text-[10px] text-[var(--md-sys-color-primary)] font-semibold mt-1.5 transition-opacity">
                                                Klik untuk lihat tanggal
                                            </span>
                                        </div>
                                    ) : (
                                        <div className="space-y-1.5">
                                            {dayItems.map((entry) => renderEntryPill(entry))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* VIEW 3: EDITORIAL AGENDA LIST */}
                {viewMode === 'agenda' && (
                    <div className="bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] divide-y divide-[var(--md-sys-color-outline-variant)]/60 overflow-hidden">
                        {monthEntries.length === 0 ? (
                            <div className="p-12 text-center space-y-2">
                                <CalendarIcon className="w-8 h-8 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                                <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Belum ada jadwal pada bulan {activeMonth.label}
                                </p>
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                    Ubah filter layer atau navigasikan ke bulan lainnya.
                                </p>
                            </div>
                        ) : (
                            monthEntries.map((entry) => (
                                <div
                                    key={entry.uid}
                                    onClick={() => openEntryDetailModal(entry)}
                                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 notion-row cursor-pointer"
                                >
                                    <div className="flex items-start gap-3.5 min-w-0">
                                        <div className="w-14 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-center shrink-0 tabular-nums">
                                            <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)] block">
                                                {activeMonth.label.slice(0, 3)}
                                            </span>
                                            <span className="text-sm font-semibold tabular-nums text-[var(--md-sys-color-on-surface)]">
                                                {entry.date.slice(8, 10)}
                                            </span>
                                        </div>

                                        <div className="space-y-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {entry.layer === 'activity' && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
                                                        <Flag className="w-3 h-3" /> Kegiatan Lembaga
                                                    </span>
                                                )}
                                                {entry.layer === 'production' && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)]">
                                                        <Wrench className="w-3 h-3" /> Tenggat Produksi
                                                    </span>
                                                )}
                                                {entry.layer === 'publish' && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                                                        <Send className="w-3 h-3" /> Jadwal Publikasi ({entry.time} WIB)
                                                    </span>
                                                )}
                                                {entry.contentId && (
                                                    <ContentIdBadge contentId={entry.contentId} />
                                                )}
                                                {entry.platform && (
                                                    <PlatformChip platform={entry.platform} compact />
                                                )}
                                                {entry.isAtRisk && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]">
                                                        <AlertTriangle className="w-3 h-3" /> Berisiko
                                                    </span>
                                                )}
                                            </div>

                                            <h4 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                                {entry.title}
                                            </h4>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                        {entry.status && <StatusChip status={entry.status} compact />}
                                        {entry.picName && (
                                            <span className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                                {entry.picName}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                )}
            </div>

            {/* Day Overview Pop-up Modal (Click any date cell or +N lainnya) */}
            <Modal
                isOpen={Boolean(selectedDayDate)}
                onClose={() => setSelectedDayDate(null)}
                eyebrow={
                    selectedDayDate ? (
                        <>
                            {selectedDayDate === today && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]">
                                    Hari Ini
                                </span>
                            )}
                            <span className="text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                                {selectedDayFilteredEntries.length} item terjadwal
                            </span>
                        </>
                    ) : undefined
                }
                title={selectedDayDate ? formatFullIndoDate(selectedDayDate) : 'Jadwal Tanggal'}
                description={selectedDaySummaryText}
                headerExtra={
                    selectedDayDate && canAddOnCalendar ? (
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            icon={<Plus className="w-3.5 h-3.5" />}
                            onClick={() =>
                                openQuickCreateForDate(
                                    selectedDayDate,
                                    parseInt(selectedDayDate.slice(8, 10), 10) || 1,
                                    selectedDayDate
                                )
                            }
                        >
                            Tambah
                        </Button>
                    ) : undefined
                }
                maxWidth="2xl"
            >
                {selectedDayDate && (
                    <div className="space-y-3">
                        {selectedDayAllEntries.length > selectedDayFilteredEntries.length && (
                            <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 text-xs">
                                <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                    Sebagian item tersembunyi oleh filter aktif ({selectedDayFilteredEntries.length} dari {selectedDayAllEntries.length}).
                                </span>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setLayerFilter('all');
                                        setPlatformFilter('all');
                                    }}
                                >
                                    Tampilkan Semua
                                </Button>
                            </div>
                        )}

                        {selectedDayFilteredEntries.length === 0 ? (
                            <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/50 space-y-3">
                                <CalendarIcon className="w-8 h-8 text-[var(--md-sys-color-on-surface-muted)] mx-auto" />
                                <div className="space-y-1">
                                    <p className="text-sm font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Belum ada agenda atau jadwal pada tanggal ini
                                    </p>
                                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                                        {canAddOnCalendar
                                            ? 'Klik tombol Tambah untuk menjadwalkan agenda lembaga atau konten media sosial.'
                                            : 'Tidak ada jadwal produksi, agenda lembaga, atau publikasi yang tercatat.'}
                                    </p>
                                </div>
                                {canAddOnCalendar && (
                                    <Button
                                        type="button"
                                        variant="primary"
                                        size="sm"
                                        icon={<Plus className="w-3.5 h-3.5" />}
                                        onClick={() =>
                                            openQuickCreateForDate(
                                                selectedDayDate,
                                                parseInt(selectedDayDate.slice(8, 10), 10) || 1,
                                                selectedDayDate
                                            )
                                        }
                                    >
                                        Tambah di Tanggal Ini
                                    </Button>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {selectedDayFilteredEntries.map((entry) => (
                                    <div
                                        key={entry.uid}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => openEntryDetailModal(entry, selectedDayDate)}
                                        onKeyDown={(e) => {
                                            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                                                e.preventDefault();
                                                openEntryDetailModal(entry, selectedDayDate);
                                            }
                                        }}
                                        className={cn(
                                            'w-full text-left p-3.5 rounded-2xl border transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]',
                                            entry.isAtRisk
                                                ? 'border-[var(--md-sys-color-error)]/40 bg-[var(--md-sys-color-error-container)]/20 hover:bg-[var(--md-sys-color-error-container)]/35'
                                                : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:border-[var(--md-sys-color-primary)]/50 hover:bg-[var(--md-sys-color-surface-container)]'
                                        )}
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex items-start gap-3 min-w-0 flex-1">
                                                {entry.thumbnailUrl && (
                                                    <img
                                                        src={entry.thumbnailUrl}
                                                        alt={entry.title}
                                                        className="w-12 h-12 rounded-xl object-cover border border-[var(--md-sys-color-outline-variant)] shrink-0"
                                                    />
                                                )}
                                                <div className="space-y-1.5 min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        {entry.layer === 'activity' && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
                                                                <Flag className="w-3 h-3" /> Kegiatan Lembaga
                                                            </span>
                                                        )}
                                                        {entry.layer === 'production' && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)]">
                                                                <Wrench className="w-3 h-3" /> Tenggat Produksi
                                                            </span>
                                                        )}
                                                        {entry.layer === 'publish' && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                                                                <Send className="w-3 h-3" /> Jadwal Publikasi
                                                            </span>
                                                        )}
                                                        {entry.time && (
                                                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                                                                <Clock className="w-3 h-3" />
                                                                {entry.time} WIB
                                                            </span>
                                                        )}
                                                        {entry.contentId && <ContentIdBadge contentId={entry.contentId} />}
                                                        {entry.platform && <PlatformChip platform={entry.platform} compact />}
                                                        {entry.isIgAutoPublish && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--md-sys-color-primary-container)]/70 text-[var(--md-sys-color-on-primary-container)]">
                                                                <Sparkles className="w-3 h-3" /> Auto-Publish IG
                                                            </span>
                                                        )}
                                                        {entry.isAtRisk && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]">
                                                                <AlertTriangle className="w-3 h-3" /> Berisiko
                                                            </span>
                                                        )}
                                                    </div>

                                                    <h4 className="text-sm font-semibold text-[var(--md-sys-color-on-surface)] leading-snug">
                                                        {entry.title}
                                                    </h4>

                                                    {entry.description && (
                                                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] line-clamp-2 leading-relaxed">
                                                            {entry.description}
                                                        </p>
                                                    )}

                                                    {entry.isAtRisk && entry.riskReason && (
                                                        <p className="text-[11px] font-medium text-[var(--md-sys-color-error)] flex items-center gap-1">
                                                            <AlertTriangle className="w-3 h-3 shrink-0" />
                                                            <span>{entry.riskReason}</span>
                                                        </p>
                                                    )}

                                                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                                        {entry.status && <StatusChip status={entry.status} compact />}
                                                        {entry.priority && <PriorityBadge priority={entry.priority} compact />}
                                                        {entry.picName && (
                                                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                                                                <User className="w-3 h-3 shrink-0" />
                                                                {entry.picName}
                                                            </span>
                                                        )}
                                                        {entry.publishedUrl && (
                                                            <a
                                                                href={entry.publishedUrl}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                onClick={(e) => e.stopPropagation()}
                                                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--md-sys-color-primary)] hover:underline rounded"
                                                            >
                                                                <span>Bukti Tayang</span>
                                                                <ExternalLink className="w-3 h-3" />
                                                            </a>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end">
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => setSelectedDayDate(null)}
                            >
                                Tutup
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Event Detail Pop-up Modal */}
            <Modal
                isOpen={Boolean(selectedEntry)}
                onClose={closeEntryDetail}
                eyebrow={
                    selectedEntry ? (
                        <>
                            <span className="text-[11px] font-semibold text-[var(--md-sys-color-primary)]">
                                {selectedEntry.layer === 'activity'
                                    ? 'Kegiatan Lembaga'
                                    : selectedEntry.layer === 'production'
                                      ? 'Tenggat Produksi'
                                      : 'Jadwal Publikasi'}
                            </span>
                            {selectedEntry.time && (
                                <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                                    • {selectedEntry.time} WIB
                                </span>
                            )}
                        </>
                    ) : undefined
                }
                title={selectedEntry?.title || 'Detail Jadwal'}
                description={
                    selectedEntry
                        ? `${formatFullIndoDate(selectedEntry.date)}${selectedEntry.time ? `, ${selectedEntry.time} WIB` : ''}`
                        : ''
                }
                maxWidth="lg"
            >
                {selectedEntry && (
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
                            {selectedEntry.contentId && (
                                <ContentIdBadge contentId={selectedEntry.contentId} />
                            )}
                            {selectedEntry.status && <StatusChip status={selectedEntry.status} />}
                            {selectedEntry.priority && (
                                <PriorityBadge priority={selectedEntry.priority} />
                            )}
                            {selectedEntry.platform && (
                                <PlatformChip platform={selectedEntry.platform} />
                            )}
                        </div>

                        {selectedEntry.isAtRisk && selectedEntry.riskReason && (
                            <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-error-container)]/75 border border-[var(--md-sys-color-error)]/40 flex items-start gap-2.5 text-xs text-[var(--md-sys-color-on-error-container)]">
                                <AlertTriangle className="w-4 h-4 text-[var(--md-sys-color-error)] shrink-0 mt-0.5" />
                                <div>
                                    <p className="font-semibold">Peringatan Jadwal Operasional</p>
                                    <p className="mt-0.5">{selectedEntry.riskReason}</p>
                                </div>
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-3 text-xs">
                            <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                                <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1">
                                    <Clock className="w-3 h-3" /> Tanggal & Jam
                                </span>
                                <p className="font-semibold tabular-nums text-[var(--md-sys-color-on-surface)] mt-1">
                                    {selectedEntry.date} {selectedEntry.time ? `(${selectedEntry.time})` : ''}
                                </p>
                            </div>
                            <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                                <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] block">
                                    Jenis Layer
                                </span>
                                <p className="font-semibold text-[var(--md-sys-color-on-surface)] mt-1">
                                    {selectedEntry.layer === 'activity'
                                        ? 'Kegiatan Lembaga'
                                        : selectedEntry.layer === 'production'
                                          ? 'Tenggat Produksi'
                                          : 'Jadwal Publikasi'}
                                </p>
                            </div>
                        </div>

                        {selectedEntry.thumbnailUrl && (
                            <div className="rounded-xl overflow-hidden border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]">
                                <img
                                    src={selectedEntry.thumbnailUrl}
                                    alt={selectedEntry.title}
                                    className="w-full max-h-52 object-cover"
                                />
                            </div>
                        )}

                        {selectedEntry.isIgAutoPublish && (
                            <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-primary-container)] border border-[var(--md-sys-color-outline-variant)] text-xs text-[var(--md-sys-color-on-primary-container)] flex items-center justify-between gap-2">
                                <span className="font-semibold flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5" /> Auto-Publish Instagram
                                </span>
                                <span className="capitalize text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface)]/80 text-[var(--md-sys-color-on-surface)]">
                                    {selectedEntry.igScheduleStatus || 'queued'}
                                </span>
                            </div>
                        )}

                        {selectedEntry.metricsSummary && (
                            <div className="grid grid-cols-4 gap-2 text-center text-xs">
                                <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] block">Reach</span>
                                    <strong className="font-semibold tabular-nums text-[var(--md-sys-color-on-surface)]">
                                        {selectedEntry.metricsSummary.reach !== null && selectedEntry.metricsSummary.reach !== undefined
                                            ? selectedEntry.metricsSummary.reach.toLocaleString('id-ID')
                                            : '-'}
                                    </strong>
                                </div>
                                <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] block">Views</span>
                                    <strong className="font-semibold tabular-nums text-[var(--md-sys-color-on-surface)]">
                                        {(selectedEntry.metricsSummary.views ?? 0).toLocaleString('id-ID')}
                                    </strong>
                                </div>
                                <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] block">Likes</span>
                                    <strong className="font-semibold tabular-nums text-[var(--md-sys-color-on-surface)]">
                                        {(selectedEntry.metricsSummary.likes ?? 0).toLocaleString('id-ID')}
                                    </strong>
                                </div>
                                <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] block">Komentar</span>
                                    <strong className="font-semibold tabular-nums text-[var(--md-sys-color-on-surface)]">
                                        {(selectedEntry.metricsSummary.commentsCount ?? 0).toLocaleString('id-ID')}
                                    </strong>
                                </div>
                            </div>
                        )}

                        {selectedEntry.description && (
                            <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-xs text-[var(--md-sys-color-on-surface)] leading-relaxed">
                                {selectedEntry.description}
                            </div>
                        )}

                        {selectedEntry.publishedUrl && (
                            <a
                                href={selectedEntry.publishedUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 rounded"
                            >
                                <span>Buka Bukti Publikasi</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                        )}
                        <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                                {detailReturnDayDate && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        icon={<ArrowLeft className="w-3.5 h-3.5" />}
                                        onClick={returnFromDetailToDay}
                                    >
                                        Kembali ke Tanggal
                                    </Button>
                                )}
                                {selectedEntry.canReschedule && can?.editContent && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        icon={<CalendarRange className="w-3.5 h-3.5" />}
                                        onClick={() => openRescheduleDialog(selectedEntry)}
                                    >
                                        Jadwal Ulang…
                                    </Button>
                                )}
                                {can?.editContent && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        icon={<Trash2 className="w-3.5 h-3.5" />}
                                        className="text-[var(--md-sys-color-error)] hover:text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/50"
                                        onClick={() => setDeleteModalOpen(true)}
                                    >
                                        Hapus
                                    </Button>
                                )}
                            </div>
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={closeEntryDetail}
                            >
                                Tutup
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Reschedule Confirmation Modal */}
            <Modal
                isOpen={rescheduleModalOpen}
                onClose={() => setRescheduleModalOpen(false)}
                title="Konfirmasi Penjadwalan Ulang"
                description={
                    selectedEntry
                        ? `Pindahkan tanggal "${selectedEntry.title}" dan perbarui kalender tim.`
                        : ''
                }
                maxWidth="sm"
            >
                <div className="space-y-4">
                    <Input
                        type="date"
                        label="Tanggal Baru"
                        value={targetRescheduleDate}
                        onChange={(e) => setTargetRescheduleDate(e.target.value)}
                    />
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--md-sys-color-outline-variant)]">
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={isRescheduling}
                            onClick={() => setRescheduleModalOpen(false)}
                        >
                            Batal
                        </Button>
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            isLoading={isRescheduling}
                            onClick={handleConfirmReschedule}
                        >
                            Konfirmasi Jadwal Baru
                        </Button>
                    </div>
                </div>
            </Modal>
            {/* Delete Confirmation Modal */}
            <Modal
                isOpen={deleteModalOpen}
                onClose={() => setDeleteModalOpen(false)}
                title="Hapus Jadwal dari Kalender?"
                description={`Apakah Anda yakin ingin menghapus "${selectedEntry?.title}" dari kalender?`}
                maxWidth="sm"
            >
                <div className="space-y-4">
                    <p className="text-xs text-[var(--md-sys-color-on-surface-muted)] leading-relaxed">
                        {selectedEntry?.layer === 'activity'
                            ? 'Agenda kelembagaan ini akan dihapus permanen dari kalender operasional.'
                            : 'Jadwal konten ini akan dihapus dari kalender dan dipindahkan ke menu Trash jika diperlukan untuk pemulihan.'}
                    </p>
                    <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={isDeletingEntry}
                            onClick={() => setDeleteModalOpen(false)}
                        >
                            Batal
                        </Button>
                        <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            icon={<Trash2 className="w-3.5 h-3.5" />}
                            isLoading={isDeletingEntry}
                            onClick={handleConfirmDeleteEntry}
                        >
                            Ya, Hapus Jadwal
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* Unified Quick Create Modal on Clicked Date */}
            <Modal
                isOpen={quickCreateModalOpen}
                onClose={closeQuickCreateModal}
                title={`Tambah ke Kalender: ${formatFullIndoDate(selectedCellDate)}`}
                description="Jadwalkan agenda kelembagaan atau konten media sosial pada tanggal ini"
                maxWidth="md"
            >
                <div className="space-y-4">
                    {/* Segmented Switcher */}
                    {canCreateActivity && canCreateSchedule && (
                        <div className="flex h-9 p-0.5 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]">
                            <button
                                type="button"
                                onClick={() => setQuickCreateTab('activity')}
                                className={cn(
                                    'flex-1 h-8 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 disabled:opacity-50',
                                    quickCreateTab === 'activity'
                                        ? 'bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)] shadow-xs'
                                        : 'text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)]'
                                )}
                            >
                                <Flag className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />
                                <span>Agenda / Acara Lembaga</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setQuickCreateTab('schedule')}
                                className={cn(
                                    'flex-1 h-8 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 disabled:opacity-50',
                                    quickCreateTab === 'schedule'
                                        ? 'bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)] shadow-xs'
                                        : 'text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)]'
                                )}
                            >
                                <Send className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                                <span>Jadwal Konten Medsos</span>
                            </button>
                        </div>
                    )}

                    {(quickCreateTab === 'activity' && canCreateActivity) || !canCreateSchedule ? (
                        <form onSubmit={handleCreateActivity} className="space-y-4" noValidate>
                            <Input
                                label="Nama Kegiatan / Momentum"
                                required
                                placeholder="Contoh: Rapat Koordinasi Nasional Keterbukaan Informasi"
                                value={activityForm.data.title}
                                onChange={(e) => activityForm.setData('title', e.target.value)}
                                error={activityForm.errors.title}
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <Input
                                    type="date"
                                    label="Tanggal Pelaksanaan"
                                    required
                                    value={activityForm.data.activity_date}
                                    onChange={(e) => activityForm.setData('activity_date', e.target.value)}
                                    error={activityForm.errors.activity_date}
                                />
                                <Select
                                    label="Kategori Agenda"
                                    value={activityForm.data.type}
                                    onChange={(e) =>
                                        activityForm.setData(
                                            'type',
                                            e.target.value as typeof activityForm.data.type
                                        )
                                    }
                                >
                                    <option value="agenda">Agenda Resmi</option>
                                    <option value="event">Event Publik</option>
                                    <option value="hari_besar">Hari Besar Nasional</option>
                                    <option value="kampanye">Kampanye Tematik</option>
                                    <option value="momentum">Momentum Khusus</option>
                                </Select>
                            </div>
                            <Textarea
                                label="Catatan Liputan / Kebutuhan Konten"
                                rows={3}
                                placeholder="Kebutuhan dokumentasi foto, siaran pers, atau reels liputan…"
                                value={activityForm.data.description}
                                onChange={(e) => activityForm.setData('description', e.target.value)}
                            />
                            <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="md"
                                    disabled={activityForm.processing}
                                    onClick={closeQuickCreateModal}
                                >
                                    Batal
                                </Button>
                                <Button
                                    type="submit"
                                    variant="primary"
                                    size="md"
                                    isLoading={activityForm.processing}
                                >
                                    Simpan Agenda
                                </Button>
                            </div>
                        </form>
                    ) : (
                        <form onSubmit={handleCreateSchedule} className="space-y-4" noValidate>
                            <Input
                                label="Judul Konten"
                                required
                                placeholder="Contoh: Pengumuman Layanan Terpadu Akhir Pekan"
                                value={scheduleForm.data.title}
                                onChange={(e) => scheduleForm.setData('title', e.target.value)}
                                error={scheduleForm.errors.title}
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <Select
                                    label="Platform"
                                    value={scheduleForm.data.platform}
                                    onChange={(e) => scheduleForm.setData('platform', e.target.value)}
                                >
                                    <option value="instagram">Instagram</option>
                                    <option value="youtube">YouTube</option>
                                    <option value="tiktok">TikTok</option>
                                    <option value="facebook">Facebook</option>
                                </Select>
                                <Select
                                    label="Format"
                                    value={scheduleForm.data.format}
                                    onChange={(e) => scheduleForm.setData('format', e.target.value)}
                                >
                                    <option value="reels">Reels / Shorts</option>
                                    <option value="carousel">Carousel</option>
                                    <option value="single">Single Image</option>
                                    <option value="video">Video Panjang</option>
                                </Select>
                                <Input
                                    type="time"
                                    label="Jam Tayang (WIB)"
                                    required
                                    value={scheduleForm.data.time}
                                    onChange={(e) => scheduleForm.setData('time', e.target.value)}
                                    error={scheduleForm.errors.time}
                                />
                            </div>
                            {scheduleForm.data.platform === 'instagram' && bestPostingHours.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)] font-semibold inline-flex items-center gap-1">
                                        <Clock className="w-3 h-3 text-[var(--md-sys-color-primary)]" /> Jam Aktif IG (WIB):
                                    </span>
                                    {bestPostingHours.map((bh) => (
                                        <button
                                            key={bh}
                                            type="button"
                                            onClick={() => scheduleForm.setData('time', bh.slice(0, 5))}
                                            className="h-7 px-2.5 rounded-lg bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold tabular-nums hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 active:opacity-90 cursor-pointer"
                                        >
                                            {bh}
                                        </button>
                                    ))}
                                </div>
                            )}
                            <Input
                                type="number"
                                min={1}
                                max={31}
                                label={`Tanggal (${activeMonth.label})`}
                                required
                                value={scheduleForm.data.day}
                                onChange={(e) => scheduleForm.setData('day', Number(e.target.value))}
                                error={scheduleForm.errors.day}
                            />
                            <Textarea
                                label="Catatan / Draft Caption"
                                rows={2}
                                placeholder="Catatan konsep atau caption…"
                                value={scheduleForm.data.caption}
                                onChange={(e) => scheduleForm.setData('caption', e.target.value)}
                            />
                            <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-2">
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="md"
                                    disabled={scheduleForm.processing}
                                    onClick={closeQuickCreateModal}
                                >
                                    Batal
                                </Button>
                                <Button
                                    type="submit"
                                    variant="primary"
                                    size="md"
                                    isLoading={scheduleForm.processing}
                                >
                                    Simpan Jadwal
                                </Button>
                            </div>
                        </form>
                    )}
                </div>
            </Modal>
        </AppLayout>
    );
}
