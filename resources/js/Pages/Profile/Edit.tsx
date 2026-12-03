import React, { useRef, useState } from 'react';
import { Head, router, useForm } from '@inertiajs/react';
import { motion } from 'framer-motion';
import {
    Camera,
    CheckCircle2,
    Eye,
    EyeOff,
    KeyRound,
    Loader2,
    Lock,
    Phone,
    RotateCcw,
    Shield,
    User,
} from 'lucide-react';
import { AppLayout } from '@/Layouts/AppLayout';
import { PageHeader } from '@/Components/UI/PageHeader';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { RoleBadge, type UserRoleKey } from '@/Components/UI/Semantics';
import { useToast } from '@/Components/UI/Toast';
import { cn } from '@/lib/utils';

interface ProfileEditProps {
    user: {
        id: string;
        name: string;
        email: string;
        no_wa?: string;
        role: string;
        roleLabel: string;
        avatar: string | null;
        defaultAvatar: string;
        createdAt: string;
        notify_browser?: boolean;
        notify_inapp?: boolean;
        notify_sound?: boolean;
    };
}

export default function ProfileEdit({ user }: ProfileEditProps) {
    const { success: toastSuccess, error: toastError } = useToast();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const { data, setData, patch, processing, errors, isDirty } = useForm({
        name: user?.name || '',
        email: user?.email || '',
        no_wa: user?.no_wa || '',
        password: '',
        password_confirmation: '',
    });

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        patch('/profile', {
            preserveScroll: true,
            onSuccess: () => {
                setData('password', '');
                setData('password_confirmation', '');
            },
            onError: () => {
                toastError('Pembaruan Gagal', 'Mohon periksa kembali kolom isian.');
            },
        });
    };

    const handleAvatarSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (file.size > 5 * 1024 * 1024) {
            toastError('Ukuran Terlalu Besar', 'Maksimal ukuran foto adalah 5 MB.');
            if (fileInputRef.current) fileInputRef.current.value = '';
            return;
        }

        setUploadingAvatar(true);
        router.post(
            '/profile/avatar',
            {
                avatar_file: file,
                action: 'upload',
            },
            {
                forceFormData: true,
                preserveScroll: true,
                onSuccess: () => {
                    if (fileInputRef.current) fileInputRef.current.value = '';
                },
                onError: () => {
                    toastError('Unggah Gagal', 'Format foto harus berupa JPG, PNG, atau WebP.');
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

    const avatarUrl = user.avatar || user.defaultAvatar;

    return (
        <AppLayout title="Profil & Pengaturan Akun">
            <Head title="Profil & Keamanan Akun - SPARC" />

            <PageHeader
                title="Profil & Pengaturan Akun"
                subtitle="Kelola informasi akun, foto profil, dan keamanan kata sandi Anda."
            />

            <div className="max-w-2xl">
                <div className="p-6 sm:p-8 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-6">
                    {/* Circular Avatar with Camera Button Overlay */}
                    <div className="flex flex-col items-center gap-2.5 py-2">
                        <div className="relative group">
                            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full border-2 border-[var(--md-sys-color-primary)]/20 overflow-hidden bg-[var(--md-sys-color-surface-container-high)] flex items-center justify-center shadow-[var(--md-elevation-1)]">
                                {avatarUrl ? (
                                    <img
                                        src={avatarUrl}
                                        alt={user.name}
                                        className="w-full h-full object-cover"
                                    />
                                ) : (
                                    <User className="h-12 w-12 text-[var(--md-sys-color-on-surface-muted)]" aria-hidden="true" />
                                )}
                            </div>

                            <motion.button
                                type="button"
                                whileHover={{ scale: 1.08 }}
                                whileTap={{ scale: 0.94 }}
                                transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                                onClick={() => fileInputRef.current?.click()}
                                className="absolute bottom-0 right-0 p-2 sm:p-2.5 rounded-full bg-[var(--md-sys-color-primary-filled)] text-[var(--md-sys-color-on-primary)] shadow-[var(--md-elevation-2)] hover:bg-[var(--md-sys-color-primary-hover)] transition-[background-color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 focus-visible:transition-none active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                                disabled={uploadingAvatar}
                                title="Ganti Foto Profil"
                                aria-label="Ganti Foto Profil"
                            >
                                {uploadingAvatar ? (
                                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                ) : (
                                    <Camera className="h-4 w-4" aria-hidden="true" />
                                )}
                            </motion.button>

                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/png,image/jpg,image/jpeg,image/webp"
                                className="hidden"
                                onChange={handleAvatarSelect}
                            />
                        </div>

                        <div className="flex flex-wrap items-center justify-center gap-3 text-center">
                            <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                Klik ikon kamera untuk ganti foto
                            </p>
                            {user.avatar && (
                                <button
                                    type="button"
                                    onClick={handleResetAvatar}
                                    disabled={uploadingAvatar}
                                    className="text-xs text-[var(--md-sys-color-error)] hover:underline cursor-pointer font-medium rounded px-1.5 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    Reset Foto
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Main Unified Form */}
                    <form onSubmit={handleSubmit} className="space-y-5" autoComplete="off">
                        {/* Section: Identitas */}
                        <div className="space-y-4">
                            <Input
                                label="Nama Lengkap"
                                required
                                value={data.name}
                                onChange={(e) => setData('name', e.target.value)}
                                error={errors.name}
                                placeholder="Contoh: Nama Lengkap"
                            />

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <Input
                                    type="email"
                                    label="Email Kedinasan"
                                    required
                                    value={data.email}
                                    onChange={(e) => setData('email', e.target.value)}
                                    error={errors.email}
                                    placeholder="nama@alazharpeduli.or.id"
                                />

                                <Input
                                    label="Nomor WhatsApp"
                                    value={data.no_wa}
                                    onChange={(e) => setData('no_wa', e.target.value)}
                                    error={errors.no_wa}
                                    placeholder="08123456789"
                                    helperText="Untuk koordinasi penugasan darurat"
                                />
                            </div>

                            {/* Peran Sistem Tonal Well */}
                            <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between text-xs">
                                <div className="space-y-0.5">
                                    <span className="text-[var(--md-sys-color-on-surface-muted)] font-medium block">
                                        Peran Akses Sistem:
                                    </span>
                                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                                        Terdaftar sejak {user.createdAt || 'November 2026'}
                                    </span>
                                </div>
                                <RoleBadge role={(user.role as UserRoleKey) || 'creator'} />
                            </div>
                        </div>

                        {/* Section: Ubah Password (Opsional) */}
                        <div className="border-t border-[var(--md-sys-color-outline-variant)] pt-4 space-y-3.5">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                                    <KeyRound className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                    Ubah Kata Sandi <span className="text-xs text-[var(--md-sys-color-on-surface-muted)] font-normal">(opsional)</span>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="text-xs text-[var(--md-sys-color-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer font-medium rounded px-1.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-1 focus-visible:transition-none active:opacity-80"
                                >
                                    {showPassword ? <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                                    {showPassword ? 'Sembunyikan' : 'Tampilkan'}
                                </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <Input
                                    label="Password Baru"
                                    type={showPassword ? 'text' : 'password'}
                                    value={data.password}
                                    onChange={(e) => setData('password', e.target.value)}
                                    error={errors.password}
                                    placeholder="Kosongkan jika tidak diubah"
                                    autoComplete="new-password"
                                />
                                <Input
                                    label="Konfirmasi Password"
                                    type={showPassword ? 'text' : 'password'}
                                    value={data.password_confirmation}
                                    onChange={(e) => setData('password_confirmation', e.target.value)}
                                    error={errors.password_confirmation}
                                    placeholder="Ulangi password baru"
                                    autoComplete="new-password"
                                />
                            </div>
                        </div>

                        {/* Submit Actions */}
                        <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-end gap-3">
                            <Button
                                type="submit"
                                variant="primary"
                                size="md"
                                isLoading={processing}
                                disabled={!isDirty && !data.password}
                            >
                                Simpan Perubahan
                            </Button>
                        </div>
                    </form>
                </div>
            </div>
        </AppLayout>
    );
}
