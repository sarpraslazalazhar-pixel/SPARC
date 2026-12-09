import React from 'react';
import { Head } from '@inertiajs/react';
import { AppLayout } from '@/Layouts/AppLayout';
import { PageHeader } from '@/Components/UI/PageHeader';
import { ProfileAccountWorkspace, type ProfileModalUser } from '@/Components/ProfileModal';

interface ProfileEditProps {
    user: ProfileModalUser;
}

export default function ProfileEdit({ user }: ProfileEditProps) {
    return (
        <AppLayout title="Profil & Pengaturan Akun">
            <Head title="Profil & Pengaturan Akun - SPARC" />

            <PageHeader
                title="Profil & Pengaturan Akun"
                subtitle="Kelola informasi akun, foto profil, keamanan kata sandi, dan preferensi notifikasi Anda."
            />

            <div className="max-w-2xl">
                <div className="rounded-3xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] overflow-hidden">
                    <ProfileAccountWorkspace user={user} mode="page" isOpen />
                </div>
            </div>
        </AppLayout>
    );
}
