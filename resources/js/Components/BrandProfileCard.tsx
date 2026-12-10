import React, { useState } from 'react';
import { usePage } from '@inertiajs/react';
import { CheckCircle2, Save, ShieldAlert, Target } from 'lucide-react';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Textarea } from '@/Components/UI/Textarea';
import { useToast } from '@/Components/UI/Toast';
import type { SharedWorkspaceProps } from '@/Layouts/AppLayout';
import { saveBrandProfile } from '@/lib/traceApu';
import type { AccountThemeProfile } from '@/types/traceApu';

interface BrandProfileCardProps {
    accountTheme?: AccountThemeProfile;
    onSaved?: (profile: AccountThemeProfile) => void;
}

export function BrandProfileCard({ accountTheme: initialTheme, onSaved }: BrandProfileCardProps) {
    const { props } = usePage<SharedWorkspaceProps>();
    const canManage = Boolean(props.auth?.can?.manageSettings ?? props.auth?.can?.configureAi);
    const { success: toastSuccess, error: toastError } = useToast();

    const [theme, setTheme] = useState<AccountThemeProfile | undefined>(initialTheme);
    const [accountName, setAccountName] = useState(initialTheme?.account_name ?? '');
    const [niche, setNiche] = useState(initialTheme?.niche ?? '');
    const [targetAudience, setTargetAudience] = useState(initialTheme?.target_audience ?? '');
    const [toneOfVoice, setToneOfVoice] = useState(initialTheme?.tone_of_voice ?? '');
    const [focusTopics, setFocusTopics] = useState(initialTheme?.focus_topics ?? '');
    const [avoidTopics, setAvoidTopics] = useState(initialTheme?.avoid_topics ?? '');
    const [isSaving, setIsSaving] = useState(false);

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!canManage) {
            return;
        }

        setIsSaving(true);
        const result = await saveBrandProfile({
            account_name: accountName,
            niche,
            target_audience: targetAudience,
            tone_of_voice: toneOfVoice,
            focus_topics: focusTopics,
            avoid_topics: avoidTopics,
        });
        setIsSaving(false);

        if (!result.ok || !result.accountTheme) {
            toastError('Gagal Menyimpan Profil Akun', result.message ?? 'Periksa kembali isian formulir.');
            return;
        }

        setTheme(result.accountTheme);
        onSaved?.(result.accountTheme);
        toastSuccess('Profil Tema Akun Disimpan', 'Riset Tren Konten dan TRACE APU kini memakai konteks akun ini.');
    };

    const resolved = theme ?? initialTheme;

    return (
        <div className="p-5 rounded-2xl bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-1)] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
                        <Target className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">
                            Profil &amp; Fokus Tema Akun (Tren &amp; AI)
                        </h3>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                            Menggabungkan profil IG terhubung, pilar aktif, dan identitas akun agar riset tren akurat
                        </p>
                    </div>
                </div>

                <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                        resolved?.has_custom_profile
                            ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                            : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border border-[var(--md-sys-color-outline-variant)]'
                    }`}
                >
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    {resolved?.has_custom_profile ? 'Profil Kustom Aktif' : 'Deteksi Otomatis'}
                </span>
            </div>

            {resolved && (
                <div className="rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/70 p-3 space-y-1 text-xs">
                    <p className="font-semibold text-[var(--md-sys-color-on-surface)]">
                        Ringkasan Konteks Aktif: {resolved.resolved_name}
                    </p>
                    <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                        {resolved.resolved_niche}
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                        <span>
                            IG: {resolved.ig_connected && resolved.ig_username ? `@${resolved.ig_username}` : 'Belum terhubung'}
                        </span>
                        <span>Pilar aktif: {resolved.pillars.length}</span>
                        <span>Sampel konten: {resolved.content_sample_count}</span>
                    </div>
                </div>
            )}

            {!canManage && (
                <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] flex items-center gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                    <ShieldAlert className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" aria-hidden="true" />
                    <span>Pengaturan profil tema akun memerlukan izin kelola pengaturan atau AI.</span>
                </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3" noValidate>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                        label="Nama Akun / Brand (Opsional)"
                        disabled={!canManage}
                        placeholder="Kosongkan untuk memakai nama akun IG"
                        value={accountName}
                        onChange={(event) => setAccountName(event.target.value)}
                    />
                    <Input
                        label="Gaya Bahasa / Tone (Opsional)"
                        disabled={!canManage}
                        placeholder="Misal: Hangat, edukatif, informatif"
                        value={toneOfVoice}
                        onChange={(event) => setToneOfVoice(event.target.value)}
                    />
                </div>

                <Textarea
                    label="Niche & Karakter Utama Akun (Opsional)"
                    rows={2}
                    disabled={!canManage}
                    placeholder="Kosongkan untuk membaca otomatis dari bio IG, pilar konten, dan histori postingan"
                    value={niche}
                    onChange={(event) => setNiche(event.target.value)}
                />

                <Input
                    label="Target Audiens Utama (Opsional)"
                    disabled={!canManage}
                    placeholder="Misal: Donatur muda, komunitas sosial, pelajar, masyarakat umum"
                    value={targetAudience}
                    onChange={(event) => setTargetAudience(event.target.value)}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                        label="Topik Prioritas (Pisahkan koma)"
                        disabled={!canManage}
                        placeholder="Misal: edukasi, beasiswa, program sosial, zakat"
                        value={focusTopics}
                        onChange={(event) => setFocusTopics(event.target.value)}
                    />
                    <Input
                        label="Topik yang Dihindari (Opsional)"
                        disabled={!canManage}
                        placeholder="Misal: politik praktis, hoaks, clickbait"
                        value={avoidTopics}
                        onChange={(event) => setAvoidTopics(event.target.value)}
                    />
                </div>

                <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)] flex justify-end">
                    <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        disabled={!canManage}
                        isLoading={isSaving}
                        icon={<Save className="w-3.5 h-3.5" aria-hidden="true" />}
                    >
                        Simpan Profil Akun
                    </Button>
                </div>
            </form>
        </div>
    );
}

export default BrandProfileCard;
