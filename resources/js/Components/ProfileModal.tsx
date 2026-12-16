import React, { useEffect, useId, useRef, useState } from 'react';
import { router, useForm } from '@inertiajs/react';
import * as Dialog from '@radix-ui/react-dialog';
import {
    AnimatePresence,
    LayoutGroup,
    motion,
    PresenceContext,
    useReducedMotion,
} from 'framer-motion';
import {
    Bell,
    Camera,
    CheckCircle2,
    Circle,
    Eye,
    EyeOff,
    Globe,
    KeyRound,
    Loader2,
    RotateCcw,
    Save,
    ShieldCheck,
    SlidersHorizontal,
    User,
    Volume2,
    X,
} from 'lucide-react';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { AvatarCropper, MAX_AVATAR_SOURCE_BYTES } from '@/Components/Profile/AvatarCropper';
import { ROLE_META, RoleBadge, type SystemRoleKey, type UserRoleKey } from '@/Components/UI/Semantics';
import { ThemeSegmentedControl } from '@/Components/UI/ThemeSwitcher';
import { useToast } from '@/Components/UI/Toast';
import {
    MD3_EASING,
    MD3_SPRING,
    backdropVariants,
    popupItemVariants,
    popupStaggerVariants,
} from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { RoleRef } from '@/types/sparc';

export type ProfileTabKey = 'profile' | 'security' | 'preferences';

export interface ProfileModalUser {
    id: string | number;
    name: string;
    username?: string;
    email: string;
    role: string;
    roleLabel?: string;
    roles?: RoleRef[];
    isSuperAdmin?: boolean;
    no_wa?: string | null;
    avatar?: string | null;
    defaultAvatar?: string;
    hasCustomAvatar?: boolean;
    notify_browser?: boolean;
    notify_inapp?: boolean;
    notify_sound?: boolean;
    createdAt?: string;
}

interface ProfileAccountWorkspaceProps {
    user: ProfileModalUser;
    mode?: 'modal' | 'page';
    isOpen?: boolean;
    initialTab?: ProfileTabKey;
    onClose?: () => void;
}

interface ProfileModalProps {
    isOpen: boolean;
    onClose: () => void;
    user: ProfileModalUser;
    initialTab?: ProfileTabKey;
}

const PROFILE_TABS: Array<{
    id: ProfileTabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
}> = [
    { id: 'profile', label: 'Profil', icon: User },
    { id: 'security', label: 'Keamanan', icon: KeyRound },
    { id: 'preferences', label: 'Preferensi', icon: SlidersHorizontal },
];

const TAB_ORDER: Record<ProfileTabKey, number> = {
    profile: 0,
    security: 1,
    preferences: 2,
};

const NotificationToggleRow: React.FC<{
    icon: React.ComponentType<{ className?: string }>;
    title: string;
    description: string;
    checked: boolean;
    disabled?: boolean;
    onToggle: () => void;
    extra?: React.ReactNode;
}> = ({ icon: Icon, title, description, checked, disabled, onToggle, extra }) => {
    const shouldReduceMotion = useReducedMotion();

    return (
        <div className="flex items-start sm:items-center justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-[var(--md-sys-color-surface-container)]/45">
            <div className="flex items-start gap-3 min-w-0">
                <div
                    className={cn(
                        'mt-0.5 w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-colors',
                        checked
                            ? 'bg-[var(--md-sys-color-primary-container)]/75 border-[var(--md-sys-color-primary)]/25 text-[var(--md-sys-color-primary)]'
                            : 'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                    )}
                >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] leading-snug">
                        {title}
                    </p>
                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                        {description}
                    </p>
                    {extra}
                </div>
            </div>

            <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={title}
                disabled={disabled}
                onClick={onToggle}
                className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:transition-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--md-sys-color-surface)] active:scale-95 motion-reduce:transform-none disabled:opacity-50 disabled:cursor-not-allowed mt-0.5 sm:mt-0',
                    checked
                        ? 'bg-[var(--md-sys-color-primary-filled)]'
                        : 'bg-[var(--md-sys-color-outline)]'
                )}
            >
                <motion.span
                    initial={false}
                    animate={{ x: checked ? 20 : 0 }}
                    transition={shouldReduceMotion ? { duration: 0 } : MD3_SPRING.snappy}
                    className="pointer-events-none inline-block h-5 w-5 rounded-full bg-[var(--md-sys-color-on-primary)] shadow-[var(--md-elevation-1)]"
                />
            </button>
        </div>
    );
};

export const ProfileAccountWorkspace: React.FC<ProfileAccountWorkspaceProps> = ({
    user,
    mode = 'modal',
    isOpen = true,
    initialTab = 'profile',
    onClose,
}) => {
    const { error: toastError, info: toastInfo } = useToast();
    const shouldReduceMotion = useReducedMotion();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const prevOpenRef = useRef(false);
    const tabGroupId = useId();

    const [activeTab, setActiveTab] = useState<ProfileTabKey>(initialTab);
    const [tabDirection, setTabDirection] = useState<1 | -1>(1);
    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const [cropFile, setCropFile] = useState<File | null>(null);
    const [showPasswords, setShowPasswords] = useState(false);
    const [justSavedTab, setJustSavedTab] = useState<ProfileTabKey | null>(null);
    const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(() => {
        if (typeof window === 'undefined' || !('Notification' in window)) {
            return 'unsupported';
        }
        return window.Notification.permission;
    });

    const profileForm = useForm({
        name: user?.name || '',
        username: user?.username || '',
        email: user?.email || '',
        no_wa: (user?.no_wa as string) || '',
    });

    const passwordForm = useForm({
        current_password: '',
        password: '',
        password_confirmation: '',
    });

    const prefsForm = useForm({
        notify_inapp: user?.notify_inapp ?? true,
        notify_browser: user?.notify_browser ?? true,
        notify_sound: user?.notify_sound ?? true,
    });

    useEffect(() => {
        const justOpened = isOpen && !prevOpenRef.current;
        prevOpenRef.current = isOpen;

        if (!justOpened) {
            return;
        }

        setActiveTab(initialTab);
        setTabDirection(1);
        setCropFile(null);
        setShowPasswords(false);
        setJustSavedTab(null);

        profileForm.clearErrors();
        profileForm.setData({
            name: user?.name || '',
            username: user?.username || '',
            email: user?.email || '',
            no_wa: (user?.no_wa as string) || '',
        });

        passwordForm.resetAndClearErrors();

        prefsForm.clearErrors();
        prefsForm.setData({
            notify_inapp: user?.notify_inapp ?? true,
            notify_browser: user?.notify_browser ?? true,
            notify_sound: user?.notify_sound ?? true,
        });

        if (typeof window !== 'undefined' && 'Notification' in window) {
            setBrowserPermission(window.Notification.permission);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, initialTab]);

    const switchTab = (nextTab: ProfileTabKey) => {
        if (nextTab === activeTab) {
            return;
        }
        setTabDirection(TAB_ORDER[nextTab] >= TAB_ORDER[activeTab] ? 1 : -1);
        setActiveTab(nextTab);
    };

    const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') {
            return;
        }
        e.preventDefault();
        const currentIndex = PROFILE_TABS.findIndex((t) => t.id === activeTab);
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        const nextIndex = (currentIndex + delta + PROFILE_TABS.length) % PROFILE_TABS.length;
        switchTab(PROFILE_TABS[nextIndex].id);
    };

    const isProfileDirty =
        profileForm.data.name !== (user?.name || '') ||
        profileForm.data.username !== (user?.username || '') ||
        profileForm.data.email !== (user?.email || '') ||
        profileForm.data.no_wa !== ((user?.no_wa as string) || '');

    const isPasswordDirty =
        passwordForm.data.current_password !== '' ||
        passwordForm.data.password !== '' ||
        passwordForm.data.password_confirmation !== '';

    const isPrefsDirty =
        prefsForm.data.notify_inapp !== (user?.notify_inapp ?? true) ||
        prefsForm.data.notify_browser !== (user?.notify_browser ?? true) ||
        prefsForm.data.notify_sound !== (user?.notify_sound ?? true);

    const passwordMeetsLength = passwordForm.data.password.length >= 8;
    const passwordMatches =
        passwordForm.data.password.length > 0 &&
        passwordForm.data.password === passwordForm.data.password_confirmation;
    const canSubmitPassword =
        passwordForm.data.current_password.trim() !== '' &&
        passwordMeetsLength &&
        passwordMatches;

    const markSaved = (tab: ProfileTabKey) => {
        setJustSavedTab(tab);
        window.setTimeout(() => {
            setJustSavedTab((prev) => (prev === tab ? null : prev));
        }, 3200);
    };

    const handleSaveProfile = (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedName = profileForm.data.name.trim();
        const trimmedUsername = profileForm.data.username.trim().toLowerCase();
        const trimmedEmail = profileForm.data.email.trim();
        const trimmedWa = profileForm.data.no_wa.trim();

        profileForm.transform(() => ({
            name: trimmedName,
            username: trimmedUsername,
            email: trimmedEmail,
            no_wa: trimmedWa || null,
        }));
        profileForm.patch('/profile', {
            preserveScroll: true,
            onSuccess: () => {
                profileForm.setData({
                    name: trimmedName,
                    username: trimmedUsername,
                    email: trimmedEmail,
                    no_wa: trimmedWa,
                });
                markSaved('profile');
            },
            onError: () => {
                toastError('Pembaruan Gagal', 'Mohon periksa kembali kolom identitas akun.');
            },
        });
    };

    const handleSavePassword = (e: React.FormEvent) => {
        e.preventDefault();
        passwordForm.put('/profile/password', {
            preserveScroll: true,
            onSuccess: () => {
                passwordForm.resetAndClearErrors();
                setShowPasswords(false);
                markSaved('security');
            },
            onError: () => {
                toastError('Gagal Mengubah Kata Sandi', 'Pastikan kata sandi saat ini benar dan sandi baru valid.');
            },
        });
    };

    const handleSavePreferences = (e: React.FormEvent) => {
        e.preventDefault();
        prefsForm.transform((data) => ({
            name: user?.name || profileForm.data.name.trim(),
            email: user?.email || profileForm.data.email.trim(),
            no_wa: (user?.no_wa as string) || null,
            notify_inapp: Boolean(data.notify_inapp),
            notify_browser: Boolean(data.notify_browser),
            notify_sound: Boolean(data.notify_sound),
        }));
        prefsForm.patch('/profile', {
            preserveScroll: true,
            onSuccess: () => {
                markSaved('preferences');
            },
            onError: () => {
                toastError('Gagal Menyimpan Preferensi', 'Preferensi notifikasi belum dapat disimpan.');
            },
        });
    };

    const handleAvatarSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
        if (!file) {
            return;
        }

        if (!file.type.startsWith('image/')) {
            toastError('Format Tidak Didukung', 'Pilih file gambar JPG, PNG, WebP, atau GIF.');
            return;
        }

        if (file.size > MAX_AVATAR_SOURCE_BYTES) {
            toastError(
                'Ukuran File Terlalu Besar',
                'Pilih gambar maksimal 15 MB untuk diatur dan dipotong ke bingkai profil.'
            );
            return;
        }

        setCropFile(file);
    };

    const handleUploadCroppedAvatar = (croppedFile: File) => {
        setUploadingAvatar(true);
        router.post(
            '/profile/avatar',
            {
                avatar_file: croppedFile,
                action: 'upload',
            },
            {
                forceFormData: true,
                preserveScroll: true,
                onSuccess: () => {
                    setCropFile(null);
                },
                onError: (errors) => {
                    const serverMessage = errors?.avatar_file
                        ? String(errors.avatar_file)
                        : 'Format foto harus JPG, PNG, WebP, atau GIF (maks. 3 MB).';
                    toastError('Unggah Foto Gagal', serverMessage);
                },
                onFinish: () => setUploadingAvatar(false),
            }
        );
    };

    const handleResetAvatar = () => {
        setUploadingAvatar(true);
        router.post(
            '/profile/avatar',
            { action: 'remove' },
            {
                preserveScroll: true,
                onFinish: () => setUploadingAvatar(false),
            }
        );
    };

    const handleRequestBrowserPermission = async () => {
        if (typeof window === 'undefined' || !('Notification' in window)) {
            return;
        }
        try {
            const permission = await window.Notification.requestPermission();
            setBrowserPermission(permission);
            if (permission === 'granted') {
                toastInfo('Izin Browser Aktif', 'Browser Anda siap menerima pemberitahuan desktop.');
            }
        } catch {
            // ignore unsupported browser permission calls
        }
    };

    const avatarUrl =
        user?.avatar ||
        user?.defaultAvatar ||
        (user?.name
            ? `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&background=1546D8&color=fff&size=128&bold=true`
            : null);

    const hasCustomAvatar =
        typeof user?.hasCustomAvatar === 'boolean'
            ? user.hasCustomAvatar
            : Boolean(user?.avatar && !String(user.avatar).includes('ui-avatars.com'));

    const displayName = profileForm.data.name.trim() || user?.name || 'Pengguna SPARC';
    const roleDescription =
        user?.role && user.role in ROLE_META
            ? ROLE_META[user.role as SystemRoleKey].description
            : 'Hak akses operasional dikelola pada modul Peran & Akses.';

    const extraRoles = (user?.roles ?? []).filter((r) => r.slug !== user?.role);

    const TitleTag = mode === 'modal' ? Dialog.Title : 'h2';
    const DescTag = mode === 'modal' ? Dialog.Description : 'p';

    return (
        <div className="flex flex-col min-h-0 flex-1">
            <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpg,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={handleAvatarSelect}
            />

            {/* SPARC Brand Accent Strip */}
            <div
                aria-hidden="true"
                className="h-1 w-full shrink-0 bg-gradient-to-r from-[var(--sparc-brand-navy)] via-[var(--sparc-brand-blue)] to-[var(--sparc-brand-green)]"
            />

            {mode === 'modal' && cropFile ? (
                <>
                    <Dialog.Title className="sr-only">Atur Area Foto Profil</Dialog.Title>
                    <Dialog.Description className="sr-only">
                        Geser dan perbesar gambar agar pas di dalam bingkai lingkaran
                    </Dialog.Description>
                    <AvatarCropper
                        file={cropFile}
                        isUploading={uploadingAvatar}
                        onCancel={() => setCropFile(null)}
                        onPickAnother={() => fileInputRef.current?.click()}
                        onConfirm={handleUploadCroppedAvatar}
                        onError={toastError}
                    />
                </>
            ) : (
                <>

            {/* Top Account Identity Header */}
            <motion.div
                variants={mode === 'modal' && !shouldReduceMotion ? popupStaggerVariants : undefined}
                initial={mode === 'modal' && !shouldReduceMotion ? 'initial' : false}
                animate="animate"
                className="px-5 sm:px-6 pt-5 pb-4 bg-[var(--md-sys-color-surface-container-low)]/85 border-b border-[var(--md-sys-color-outline-variant)]/80 shrink-0"
            >
                <div className="flex items-start justify-between gap-3">
                    <motion.div
                        variants={mode === 'modal' && !shouldReduceMotion ? popupItemVariants : undefined}
                        className="flex items-center gap-4 min-w-0 flex-1"
                    >
                        {/* Interactive Avatar */}
                        <div className="relative shrink-0">
                            <div className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full overflow-hidden bg-[var(--md-sys-color-surface-container-high)] ring-2 ring-[var(--md-sys-color-primary)]/25 ring-offset-2 ring-offset-[var(--md-sys-color-surface-container-low)] flex items-center justify-center shadow-[var(--md-elevation-1)] relative">
                                <AnimatePresence mode="wait" initial={false}>
                                    {avatarUrl ? (
                                        <motion.img
                                            key={avatarUrl}
                                            src={avatarUrl}
                                            alt={displayName}
                                            initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.94 }}
                                            animate={{ opacity: 1, scale: 1 }}
                                            exit={shouldReduceMotion ? undefined : { opacity: 0 }}
                                            transition={{ duration: 0.18, ease: MD3_EASING.decelerate }}
                                            className="w-full h-full object-cover"
                                        />
                                    ) : (
                                        <User
                                            className="w-9 h-9 text-[var(--md-sys-color-on-surface-variant)]"
                                            aria-hidden="true"
                                        />
                                    )}
                                </AnimatePresence>

                                {uploadingAvatar && (
                                    <div
                                        aria-label="Mengunggah foto"
                                        className="absolute inset-0 bg-[var(--md-sys-color-scrim)] flex items-center justify-center"
                                    >
                                        <Loader2
                                            className="w-5 h-5 text-[var(--md-sys-color-on-primary)] animate-spin motion-reduce:animate-none"
                                            aria-hidden="true"
                                        />
                                    </div>
                                )}
                            </div>

                            <motion.button
                                type="button"
                                whileHover={shouldReduceMotion ? undefined : { scale: 1.09 }}
                                whileTap={shouldReduceMotion ? undefined : { scale: 0.92 }}
                                transition={
                                    shouldReduceMotion
                                        ? { duration: 0 }
                                        : { type: 'spring', stiffness: 420, damping: 22 }
                                }
                                onClick={() => fileInputRef.current?.click()}
                                disabled={uploadingAvatar}
                                title="Ganti Foto Profil"
                                aria-label="Ganti Foto Profil"
                                className="absolute -bottom-0.5 -right-0.5 w-8 h-8 rounded-full bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] shadow-[var(--md-elevation-2)] hover:bg-[var(--md-sys-color-primary-hover)] active:scale-95 motion-reduce:transform-none border-2 border-[var(--md-sys-color-surface)] flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 disabled:opacity-55 disabled:cursor-not-allowed before:content-[''] before:absolute before:-inset-1.5"
                            >
                                {uploadingAvatar ? (
                                    <Loader2
                                        className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none"
                                        aria-hidden="true"
                                    />
                                ) : (
                                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                            </motion.button>
                        </div>

                        {/* Identity Meta */}
                        <div className="min-w-0 flex-1 space-y-1.5">
                            <div>
                                <TitleTag className="text-base sm:text-lg font-bold text-[var(--md-sys-color-on-surface)] tracking-tight leading-snug truncate">
                                    {displayName}
                                </TitleTag>
                                <DescTag className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                    {user?.username && (
                                        <span className="sparc-code-id font-semibold text-[var(--md-sys-color-primary)]">
                                            @{user.username}
                                        </span>
                                    )}
                                    <span className="truncate max-w-full">{user?.email}</span>
                                </DescTag>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                                <RoleBadge
                                    role={(user?.role as UserRoleKey) || 'creator'}
                                    label={user?.roleLabel}
                                    isSuperAdmin={user?.isSuperAdmin}
                                />
                                {extraRoles.slice(0, 2).map((r) => (
                                    <RoleBadge
                                        key={r.id}
                                        role={r.slug}
                                        label={r.name}
                                        isSystem={r.isSystem}
                                        isSuperAdmin={r.isSuperAdmin}
                                    />
                                ))}
                                {extraRoles.length > 2 && (
                                    <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] px-1.5">
                                        +{extraRoles.length - 2} peran
                                    </span>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-3 pt-0.5">
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    disabled={uploadingAvatar}
                                    className="text-[11px] font-semibold text-[var(--md-sys-color-primary)] hover:underline active:opacity-75 cursor-pointer rounded px-1 py-0.5 -ml-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] disabled:opacity-50"
                                >
                                    Ganti Foto (Maks. 3 MB)
                                </button>
                                {hasCustomAvatar && (
                                    <button
                                        type="button"
                                        onClick={handleResetAvatar}
                                        disabled={uploadingAvatar}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--md-sys-color-error)] hover:underline active:opacity-75 cursor-pointer rounded px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] disabled:opacity-50"
                                    >
                                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                        <span>Reset ke Inisial</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    </motion.div>

                    {mode === 'modal' && onClose && (
                        <Dialog.Close asChild>
                            <button
                                type="button"
                                aria-label="Tutup jendela profil"
                                className="md-btn-tactile relative w-9 h-9 inline-flex items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] active:scale-95 motion-reduce:transform-none transition-colors cursor-pointer outline-none focus-visible:transition-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] before:content-[''] before:absolute before:-inset-1 shrink-0"
                            >
                                <X className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </Dialog.Close>
                    )}
                </div>
            </motion.div>

            {/* Animated Segmented Tab Bar */}
            <div className="px-5 sm:px-6 py-3 bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border-b border-[var(--md-sys-color-outline-variant)]/75 shrink-0">
                <div
                    role="tablist"
                    aria-label="Bagian Pengaturan Akun"
                    onKeyDown={handleTabKeyDown}
                    className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/80"
                >
                    {PROFILE_TABS.map((tab) => {
                        const Icon = tab.icon;
                        const isActive = activeTab === tab.id;
                        const hasUnsaved =
                            (tab.id === 'profile' && isProfileDirty) ||
                            (tab.id === 'security' && isPasswordDirty) ||
                            (tab.id === 'preferences' && isPrefsDirty);

                        return (
                            <button
                                key={tab.id}
                                id={`${tabGroupId}-tab-${tab.id}`}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                aria-controls={`${tabGroupId}-panel-${tab.id}`}
                                tabIndex={isActive ? 0 : -1}
                                onClick={() => switchTab(tab.id)}
                                className={cn(
                                    'relative min-h-[38px] px-1.5 sm:px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs flex items-center justify-center gap-1 sm:gap-1.5 transition-colors duration-150 focus-visible:transition-none cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] active:scale-[0.98] motion-reduce:transform-none',
                                    isActive
                                        ? 'text-[var(--md-sys-color-on-surface)] font-semibold'
                                        : 'text-[var(--md-sys-color-on-surface-variant)] font-medium hover:text-[var(--md-sys-color-on-surface)]'
                                )}
                            >
                                {isActive && (
                                    <motion.span
                                        layoutId={`profile-tab-pill-${tabGroupId}`}
                                        transition={shouldReduceMotion ? { duration: 0 } : MD3_SPRING.indicator}
                                        className="absolute inset-0 rounded-lg bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-highest)] shadow-[var(--md-elevation-1)] border border-[var(--md-sys-color-outline-variant)]/80"
                                    />
                                )}
                                <span className="relative z-10 flex items-center gap-1.5 truncate">
                                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span className="truncate">{tab.label}</span>
                                    {hasUnsaved && (
                                        <span
                                            aria-label="Ada perubahan belum disimpan"
                                            className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] shrink-0"
                                        />
                                    )}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Scrollable Animated Tab Content */}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 sm:px-6 py-5 text-[var(--md-sys-color-on-surface)]">
                <AnimatePresence mode="wait" initial={false} custom={tabDirection}>
                    {activeTab === 'profile' && (
                        <motion.form
                            key="tab-profile"
                            id={`${tabGroupId}-panel-profile`}
                            role="tabpanel"
                            aria-labelledby={`${tabGroupId}-tab-profile`}
                            custom={tabDirection}
                            initial={
                                shouldReduceMotion
                                    ? { opacity: 0 }
                                    : { opacity: 0, x: tabDirection * 14 }
                            }
                            animate={{ opacity: 1, x: 0 }}
                            exit={
                                shouldReduceMotion
                                    ? { opacity: 0 }
                                    : { opacity: 0, x: tabDirection * -14 }
                            }
                            transition={
                                shouldReduceMotion
                                    ? { duration: 0.08 }
                                    : { duration: 0.17, ease: MD3_EASING.decelerate }
                            }
                            onSubmit={handleSaveProfile}
                            className="space-y-4"
                            autoComplete="off"
                            noValidate
                        >
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <Input
                                    label="Nama Lengkap"
                                    required
                                    autoComplete="name"
                                    value={profileForm.data.name}
                                    onChange={(e) => profileForm.setData('name', e.target.value)}
                                    error={profileForm.errors.name}
                                    placeholder="Masukkan nama lengkap Anda"
                                />

                                <Input
                                    label="Username"
                                    required
                                    autoComplete="username"
                                    value={profileForm.data.username}
                                    onChange={(e) =>
                                        profileForm.setData(
                                            'username',
                                            e.target.value.toLowerCase().replace(/\s+/g, '')
                                        )
                                    }
                                    error={profileForm.errors.username}
                                    placeholder="mis. Asep"
                                    helperText="Wajib diisi; digunakan untuk login ke SPARC."
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <Input
                                    type="email"
                                    label="Email Kedinasan"
                                    required
                                    autoComplete="email"
                                    value={profileForm.data.email}
                                    onChange={(e) => profileForm.setData('email', e.target.value)}
                                    error={profileForm.errors.email}
                                    placeholder="nama@instansi.go.id"
                                />

                                <Input
                                    type="tel"
                                    label="Nomor WhatsApp"
                                    value={profileForm.data.no_wa}
                                    onChange={(e) => profileForm.setData('no_wa', e.target.value)}
                                    error={profileForm.errors.no_wa}
                                    placeholder="081234567890"
                                    helperText="Untuk koordinasi cepat penugasan konten."
                                />
                            </div>

                            <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/75 flex flex-wrap items-center justify-between gap-3">
                                <div className="min-w-0 space-y-0.5">
                                    <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] block">
                                        Peran &amp; Hak Akses Sistem
                                    </span>
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] block">
                                        {roleDescription}
                                        {user?.createdAt ? ` · Bergabung ${user.createdAt}` : ''}
                                    </span>
                                </div>
                                <RoleBadge
                                    role={(user?.role as UserRoleKey) || 'creator'}
                                    label={user?.roleLabel}
                                    isSuperAdmin={user?.isSuperAdmin}
                                />
                            </div>

                            <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/75 flex flex-wrap items-center justify-between gap-3">
                                <div className="min-h-[20px] flex items-center text-xs">
                                    {justSavedTab === 'profile' ? (
                                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--md-sys-color-secondary)]">
                                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                            <span>Perubahan profil tersimpan</span>
                                        </span>
                                    ) : isProfileDirty ? (
                                        <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                            Ada perubahan yang belum disimpan
                                        </span>
                                    ) : null}
                                </div>

                                <div className="flex items-center gap-2 ml-auto">
                                    {mode === 'modal' && onClose && (
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="md"
                                            onClick={onClose}
                                            disabled={profileForm.processing}
                                        >
                                            Tutup
                                        </Button>
                                    )}
                                    <Button
                                        type="submit"
                                        variant="primary"
                                        size="md"
                                        isLoading={profileForm.processing}
                                        disabled={!isProfileDirty || profileForm.processing}
                                        icon={<Save className="w-3.5 h-3.5" aria-hidden="true" />}
                                    >
                                        Simpan Profil
                                    </Button>
                                </div>
                            </div>
                        </motion.form>
                    )}

                    {activeTab === 'security' && (
                        <motion.form
                            key="tab-security"
                            id={`${tabGroupId}-panel-security`}
                            role="tabpanel"
                            aria-labelledby={`${tabGroupId}-tab-security`}
                            custom={tabDirection}
                            initial={
                                shouldReduceMotion
                                    ? { opacity: 0 }
                                    : { opacity: 0, x: tabDirection * 14 }
                            }
                            animate={{ opacity: 1, x: 0 }}
                            exit={
                                shouldReduceMotion
                                    ? { opacity: 0 }
                                    : { opacity: 0, x: tabDirection * -14 }
                            }
                            transition={
                                shouldReduceMotion
                                    ? { duration: 0.08 }
                                    : { duration: 0.17, ease: MD3_EASING.decelerate }
                            }
                            onSubmit={handleSavePassword}
                            className="space-y-4"
                            autoComplete="off"
                            noValidate
                        >
                            <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/75 flex items-start gap-2.5">
                                <ShieldCheck
                                    className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0 mt-0.5"
                                    aria-hidden="true"
                                />
                                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                                    Untuk keamanan akun, verifikasi kata sandi saat ini sebelum menetapkan kata sandi baru minimal 8 karakter.
                                </p>
                            </div>

                            <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                    Pembaruan Kata Sandi
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setShowPasswords((prev) => !prev)}
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--md-sys-color-primary)] hover:underline active:opacity-75 cursor-pointer rounded-lg px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                >
                                    {showPasswords ? (
                                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                    ) : (
                                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                    )}
                                    <span>{showPasswords ? 'Sembunyikan' : 'Tampilkan'}</span>
                                </button>
                            </div>

                            <Input
                                label="Kata Sandi Saat Ini"
                                type={showPasswords ? 'text' : 'password'}
                                required
                                autoComplete="current-password"
                                value={passwordForm.data.current_password}
                                onChange={(e) => passwordForm.setData('current_password', e.target.value)}
                                error={passwordForm.errors.current_password}
                                placeholder="Masukkan kata sandi saat ini"
                            />

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <Input
                                    label="Kata Sandi Baru"
                                    type={showPasswords ? 'text' : 'password'}
                                    required
                                    autoComplete="new-password"
                                    value={passwordForm.data.password}
                                    onChange={(e) => passwordForm.setData('password', e.target.value)}
                                    error={passwordForm.errors.password}
                                    placeholder="Minimal 8 karakter"
                                />
                                <Input
                                    label="Konfirmasi Kata Sandi"
                                    type={showPasswords ? 'text' : 'password'}
                                    required
                                    autoComplete="new-password"
                                    value={passwordForm.data.password_confirmation}
                                    onChange={(e) =>
                                        passwordForm.setData('password_confirmation', e.target.value)
                                    }
                                    error={passwordForm.errors.password_confirmation}
                                    placeholder="Ulangi kata sandi baru"
                                />
                            </div>

                            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px]">
                                <span
                                    className={cn(
                                        'inline-flex items-center gap-1.5 font-medium transition-colors',
                                        passwordMeetsLength
                                            ? 'text-[var(--md-sys-color-secondary)]'
                                            : 'text-[var(--md-sys-color-on-surface-variant)]'
                                    )}
                                >
                                    {passwordMeetsLength ? (
                                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    ) : (
                                        <Circle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    )}
                                    <span>Minimal 8 karakter</span>
                                </span>
                                <span
                                    className={cn(
                                        'inline-flex items-center gap-1.5 font-medium transition-colors',
                                        passwordMatches
                                            ? 'text-[var(--md-sys-color-secondary)]'
                                            : 'text-[var(--md-sys-color-on-surface-variant)]'
                                    )}
                                >
                                    {passwordMatches ? (
                                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    ) : (
                                        <Circle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    )}
                                    <span>Konfirmasi kata sandi cocok</span>
                                </span>
                            </div>

                            <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/75 flex flex-wrap items-center justify-between gap-3">
                                <div className="min-h-[20px] flex items-center text-xs">
                                    {justSavedTab === 'security' && (
                                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--md-sys-color-secondary)]">
                                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                            <span>Kata sandi diperbarui</span>
                                        </span>
                                    )}
                                </div>

                                <div className="flex items-center gap-2 ml-auto">
                                    {mode === 'modal' && onClose && (
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="md"
                                            onClick={onClose}
                                            disabled={passwordForm.processing}
                                        >
                                            Tutup
                                        </Button>
                                    )}
                                    <Button
                                        type="submit"
                                        variant="primary"
                                        size="md"
                                        isLoading={passwordForm.processing}
                                        disabled={!canSubmitPassword || passwordForm.processing}
                                        icon={<KeyRound className="w-3.5 h-3.5" aria-hidden="true" />}
                                    >
                                        Perbarui Kata Sandi
                                    </Button>
                                </div>
                            </div>
                        </motion.form>
                    )}

                    {activeTab === 'preferences' && (
                        <motion.form
                            key="tab-preferences"
                            id={`${tabGroupId}-panel-preferences`}
                            role="tabpanel"
                            aria-labelledby={`${tabGroupId}-tab-preferences`}
                            custom={tabDirection}
                            initial={
                                shouldReduceMotion
                                    ? { opacity: 0 }
                                    : { opacity: 0, x: tabDirection * 14 }
                            }
                            animate={{ opacity: 1, x: 0 }}
                            exit={
                                shouldReduceMotion
                                    ? { opacity: 0 }
                                    : { opacity: 0, x: tabDirection * -14 }
                            }
                            transition={
                                shouldReduceMotion
                                    ? { duration: 0.08 }
                                    : { duration: 0.17, ease: MD3_EASING.decelerate }
                            }
                            onSubmit={handleSavePreferences}
                            className="space-y-5"
                        >
                            {/* Theme Control */}
                            <div className="space-y-2.5">
                                <div>
                                    <h3 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Tema Tampilan Workspace
                                    </h3>
                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                        Perubahan tema diterapkan langsung di perangkat Anda.
                                    </p>
                                </div>
                                <ThemeSegmentedControl
                                    layoutId={mode === 'modal' ? 'profile-modal-theme-pill' : 'profile-page-theme-pill'}
                                />
                            </div>

                            {/* Notification Preferences */}
                            <div className="space-y-2.5">
                                <div>
                                    <h3 className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                                        Preferensi Notifikasi Akun
                                    </h3>
                                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                                        Atur bagaimana SPARC menyampaikan pembaruan tugas dan persetujuan konten.
                                    </p>
                                </div>

                                <div className="rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/80 divide-y divide-[var(--md-sys-color-outline-variant)]/60 overflow-hidden">
                                    <NotificationToggleRow
                                        icon={Bell}
                                        title="Notifikasi Dalam Aplikasi"
                                        description="Tampilkan toast pembaruan otomatis saat ada aktivitas baru di workspace."
                                        checked={prefsForm.data.notify_inapp}
                                        disabled={prefsForm.processing}
                                        onToggle={() =>
                                            prefsForm.setData('notify_inapp', !prefsForm.data.notify_inapp)
                                        }
                                    />

                                    <NotificationToggleRow
                                        icon={Globe}
                                        title="Notifikasi Browser"
                                        description="Tampilkan pemberitahuan tingkat browser ketika dukungan izin aktif."
                                        checked={prefsForm.data.notify_browser}
                                        disabled={prefsForm.processing}
                                        onToggle={() =>
                                            prefsForm.setData(
                                                'notify_browser',
                                                !prefsForm.data.notify_browser
                                            )
                                        }
                                        extra={
                                            browserPermission === 'denied' ? (
                                                <p className="text-[11px] font-medium text-[var(--md-sys-color-tertiary)] pt-0.5">
                                                    Izin notifikasi diblokir oleh pengaturan browser saat ini.
                                                </p>
                                            ) : browserPermission === 'default' && prefsForm.data.notify_browser ? (
                                                <button
                                                    type="button"
                                                    onClick={() => void handleRequestBrowserPermission()}
                                                    className="mt-1 inline-flex items-center text-[11px] font-semibold text-[var(--md-sys-color-primary)] hover:underline active:opacity-75 cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                                                >
                                                    Aktifkan izin notifikasi browser sekarang
                                                </button>
                                            ) : null
                                        }
                                    />

                                    <NotificationToggleRow
                                        icon={Volume2}
                                        title="Suara Notifikasi"
                                        description="Simpan preferensi isyarat suara lembut untuk pembaruan prioritas."
                                        checked={prefsForm.data.notify_sound}
                                        disabled={prefsForm.processing}
                                        onToggle={() =>
                                            prefsForm.setData('notify_sound', !prefsForm.data.notify_sound)
                                        }
                                    />
                                </div>
                            </div>

                            <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/75 flex flex-wrap items-center justify-between gap-3">
                                <div className="min-h-[20px] flex items-center text-xs">
                                    {justSavedTab === 'preferences' ? (
                                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--md-sys-color-secondary)]">
                                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                            <span>Preferensi notifikasi tersimpan</span>
                                        </span>
                                    ) : isPrefsDirty ? (
                                        <span className="text-[var(--md-sys-color-on-surface-variant)]">
                                            Ada perubahan preferensi belum disimpan
                                        </span>
                                    ) : null}
                                </div>

                                <div className="flex items-center gap-2 ml-auto">
                                    {mode === 'modal' && onClose && (
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="md"
                                            onClick={onClose}
                                            disabled={prefsForm.processing}
                                        >
                                            Tutup
                                        </Button>
                                    )}
                                    <Button
                                        type="submit"
                                        variant="primary"
                                        size="md"
                                        isLoading={prefsForm.processing}
                                        disabled={!isPrefsDirty || prefsForm.processing}
                                        icon={<Save className="w-3.5 h-3.5" aria-hidden="true" />}
                                    >
                                        Simpan Preferensi
                                    </Button>
                                </div>
                            </div>
                        </motion.form>
                    )}
                </AnimatePresence>
            </div>
                </>
            )}

            {mode === 'page' && (
                <Modal
                    isOpen={Boolean(cropFile)}
                    onClose={() => !uploadingAvatar && setCropFile(null)}
                    maxWidth="md"
                    bodyClassName="p-0 sm:p-0 flex flex-col"
                >
                    {cropFile && (
                        <AvatarCropper
                            file={cropFile}
                            isUploading={uploadingAvatar}
                            onCancel={() => setCropFile(null)}
                            onPickAnother={() => fileInputRef.current?.click()}
                            onConfirm={handleUploadCroppedAvatar}
                            onError={toastError}
                        />
                    )}
                </Modal>
            )}
        </div>
    );
};

export function ProfileModal({ isOpen, onClose, user, initialTab = 'profile' }: ProfileModalProps) {
    const shouldReduceMotion = useReducedMotion();

    return (
        <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <AnimatePresence>
                {isOpen && (
                    <Dialog.Portal forceMount>
                        <Dialog.Overlay asChild forceMount>
                            <motion.div
                                variants={shouldReduceMotion ? undefined : backdropVariants}
                                initial={shouldReduceMotion ? { opacity: 0 } : 'initial'}
                                animate={shouldReduceMotion ? { opacity: 1 } : 'animate'}
                                exit={shouldReduceMotion ? { opacity: 0 } : 'exit'}
                                transition={shouldReduceMotion ? { duration: 0 } : undefined}
                                className="fixed inset-0 z-50 bg-[var(--md-sys-color-scrim)] backdrop-blur-[3px]"
                            />
                        </Dialog.Overlay>

                        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 pointer-events-none">
                            <Dialog.Content
                                asChild
                                forceMount
                                onPointerDownOutside={(e) => {
                                    if (
                                        document.documentElement.dataset.themeTransitioning === 'true' ||
                                        e.target === document.documentElement
                                    ) {
                                        e.preventDefault();
                                    }
                                }}
                            >
                                <motion.div
                                    initial={
                                        shouldReduceMotion
                                            ? { opacity: 0 }
                                            : { opacity: 0, scale: 0.91, y: 20 }
                                    }
                                    animate={
                                        shouldReduceMotion
                                            ? { opacity: 1 }
                                            : {
                                                  opacity: 1,
                                                  scale: 1,
                                                  y: 0,
                                                  transition: {
                                                      type: 'spring',
                                                      stiffness: 380,
                                                      damping: 28,
                                                      mass: 0.84,
                                                  },
                                              }
                                    }
                                    exit={
                                        shouldReduceMotion
                                            ? { opacity: 0 }
                                            : {
                                                  opacity: 0,
                                                  scale: 0.96,
                                                  y: 10,
                                                  transition: {
                                                      duration: 0.15,
                                                      ease: MD3_EASING.accelerate,
                                                  },
                                              }
                                    }
                                    transition={shouldReduceMotion ? { duration: 0 } : undefined}
                                    className="pointer-events-auto relative w-full max-w-xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[88dvh] flex flex-col rounded-3xl overflow-hidden outline-none bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-4)]"
                                >
                                    <PresenceContext.Provider value={null}>
                                        <LayoutGroup id="profile-modal-shell">
                                            <ProfileAccountWorkspace
                                                user={user}
                                                mode="modal"
                                                isOpen={isOpen}
                                                initialTab={initialTab}
                                                onClose={onClose}
                                            />
                                        </LayoutGroup>
                                    </PresenceContext.Provider>
                                </motion.div>
                            </Dialog.Content>
                        </div>
                    </Dialog.Portal>
                )}
            </AnimatePresence>
        </Dialog.Root>
    );
}
