import React, { useEffect } from 'react';
import { useForm } from '@inertiajs/react';
import { Lock, RefreshCw, Save, Shield, UserPlus, Users } from 'lucide-react';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';
import { RoleBadge } from '@/Components/UI/Semantics';
import { useToast } from '@/Components/UI/Toast';
import { cn } from '@/lib/utils';
import type { AssignableRoleOption, SparcTeamMember, TeamSummary } from '@/types/sparc';

export interface MemberFormModalProps {
    isOpen: boolean;
    onClose: () => void;
    mode: 'create' | 'edit';
    member?: SparcTeamMember | null;
    roles: AssignableRoleOption[];
    teams: TeamSummary[];
    currentUserId?: string;
}

function generateSecurePassword(length = 14): string {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    const symbols = '!@#$%&*';
    const all = upper + lower + digits + symbols;
    const cryptoObj = window.crypto;
    const values = new Uint32Array(length);
    cryptoObj.getRandomValues(values);

    const chars = [
        upper[values[0] % upper.length],
        lower[values[1] % lower.length],
        digits[values[2] % digits.length],
        symbols[values[3] % symbols.length],
    ];
    for (let i = 4; i < length; i++) {
        chars.push(all[values[i] % all.length]);
    }
    for (let i = chars.length - 1; i > 0; i--) {
        const j = values[i] % (i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
}

export const MemberFormModal: React.FC<MemberFormModalProps> = ({
    isOpen,
    onClose,
    mode,
    member,
    roles = [],
    teams = [],
    currentUserId,
}) => {
    const { error: toastError } = useToast();
    const isSelf = Boolean(currentUserId && member && String(currentUserId) === String(member.id));
    const canAssignRoles = mode === 'create' || (member?.can?.assignRole ?? true);

    const defaultRoleSlug =
        roles.find((r) => r.slug === 'creator' && r.assignable !== false)?.slug ??
        roles.find((r) => r.assignable !== false)?.slug ??
        roles[0]?.slug ??
        'creator';

    const form = useForm({
        name: '',
        username: '',
        email: '',
        no_wa: '',
        capacity_hours: 40,
        is_active: true,
        roles: [] as string[],
        team_ids: [] as number[],
        password: '',
    });

    useEffect(() => {
        if (!isOpen) {
            return;
        }
        form.clearErrors();
        if (mode === 'edit' && member) {
            const memberRoleSlugs =
                member.roles && member.roles.length > 0
                    ? [String(member.roles[0])]
                    : [String(member.primaryRole || defaultRoleSlug)];
            const memberTeamIds = (member.teamIds ?? []).map((id) => Number(id)).filter((n) => !Number.isNaN(n));
            form.setData({
                name: member.name ?? '',
                username: member.username ?? '',
                email: member.email ?? '',
                no_wa: member.noWa ?? '',
                capacity_hours: member.capacityHours ?? 40,
                is_active: member.isActive ?? true,
                roles: memberRoleSlugs,
                team_ids: memberTeamIds,
                password: '',
            });
        } else {
            form.setData({
                name: '',
                username: '',
                email: '',
                no_wa: '',
                capacity_hours: 40,
                is_active: true,
                roles: [],
                team_ids: [],
                password: '',
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, mode, member?.id]);

    const selectRole = (slug: string) => {
        if (!canAssignRoles) {
            return;
        }
        form.setData('roles', [slug]);
    };

    const toggleTeam = (teamId: number) => {
        const exists = form.data.team_ids.includes(teamId);
        const next = exists
            ? form.data.team_ids.filter((id) => id !== teamId)
            : [...form.data.team_ids, teamId];
        form.setData('team_ids', next);
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (form.data.roles.length === 0) {
            toastError('Peran Belum Dipilih', 'Pilih satu peran akses untuk anggota ini.');
            return;
        }
        if (mode === 'create' && form.data.password.trim().length < 8) {
            toastError('Kata Sandi Belum Valid', 'Isi kata sandi awal minimal 8 karakter.');
            return;
        }
        if (mode === 'edit' && member) {
            form.transform((data) => ({
                name: data.name.trim(),
                username: data.username.trim().toLowerCase(),
                email: data.email.trim(),
                no_wa: data.no_wa.trim() || null,
                capacity_hours: Number(data.capacity_hours) || 40,
                is_active: Boolean(data.is_active),
                ...(canAssignRoles ? { roles: data.roles } : {}),
                team_ids: data.team_ids,
            }));
            form.patch(`/team/${member.id}`, {
                preserveScroll: true,
                onSuccess: () => onClose(),
                onError: () => {
                    toastError('Gagal Menyimpan Anggota', 'Periksa kembali username, email, peran, atau kapasitas jam kerja.');
                },
            });
            return;
        }

        form.transform((data) => ({
            name: data.name.trim(),
            username: data.username.trim().toLowerCase(),
            email: data.email.trim(),
            no_wa: data.no_wa.trim() || null,
            capacity_hours: Number(data.capacity_hours) || 40,
            is_active: Boolean(data.is_active),
            roles: data.roles,
            team_ids: data.team_ids,
            password: data.password.trim(),
        }));
        form.post('/team/invite', {
            preserveScroll: true,
            onSuccess: () => {
                form.reset();
                onClose();
            },
            onError: () => {
                toastError('Gagal Menambahkan Anggota', 'Periksa nama, username, alamat email, dan peran yang dipilih.');
            },
        });
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => !form.processing && onClose()}
            maxWidth="xl"
            title={mode === 'edit' ? `Edit Anggota: ${member?.name ?? ''}` : 'Tambah Anggota Tim'}
            description={
                mode === 'edit'
                    ? 'Perbarui profil kerja, peran RBAC, status aktif, dan unit tim.'
                    : 'Undang anggota baru untuk berkolaborasi dalam produksi konten SPARC.'
            }
        >
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <Input
                        label="Nama Lengkap"
                        required
                        placeholder="Contoh: Nadia Prameswari"
                        value={form.data.name}
                        onChange={(e) => form.setData('name', e.target.value)}
                        error={form.errors.name}
                    />
                    <Input
                        label="Username"
                        required
                        placeholder="mis. Asep"
                        value={form.data.username}
                        onChange={(e) =>
                            form.setData('username', e.target.value.toLowerCase().replace(/\s+/g, ''))
                        }
                        error={form.errors.username}
                        helperText="Wajib diisi; dipakai untuk masuk SPARC (huruf kecil, angka, titik, -, _)."
                        autoComplete="off"
                    />
                </div>

                <Input
                    label="Alamat Email"
                    type="email"
                    required
                    placeholder="nama@pu.go.id"
                    value={form.data.email}
                    onChange={(e) => form.setData('email', e.target.value)}
                    error={form.errors.email}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <Input
                        label="Nomor WhatsApp"
                        placeholder="081234567890"
                        value={form.data.no_wa}
                        onChange={(e) => form.setData('no_wa', e.target.value)}
                        error={form.errors.no_wa}
                        helperText="Opsional, dipakai untuk notifikasi koordinasi."
                    />
                    <Input
                        label="Kapasitas Mingguan (Jam)"
                        type="number"
                        min={1}
                        max={80}
                        required
                        value={form.data.capacity_hours}
                        onChange={(e) => form.setData('capacity_hours', Number(e.target.value) || 40)}
                        error={form.errors.capacity_hours}
                        helperText="Standar kerja efektif: 40 jam/minggu."
                    />
                </div>

                {mode === 'create' && (
                    <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                        <div className="flex-1 min-w-0">
                            <Input
                                label="Kata Sandi Awal"
                                required
                                type="text"
                                autoComplete="new-password"
                                placeholder="Minimal 8 karakter"
                                value={form.data.password}
                                onChange={(e) => form.setData('password', e.target.value)}
                                error={form.errors.password}
                                helperText="Wajib diisi, minimal 8 karakter."
                            />
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="sm:mb-[calc(1lh+0.375rem)] shrink-0"
                            icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                            onClick={() => form.setData('password', generateSecurePassword())}
                        >
                            Buat Sandi Acak
                        </Button>
                    </div>
                )}

                {/* Peran RBAC */}
                <fieldset className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <legend className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                            <Shield className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                            <span>Peran Akses</span>
                        </legend>
                        {!canAssignRoles && (
                            <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-muted)] flex items-center gap-1">
                                <Lock className="w-3 h-3" aria-hidden="true" />
                                Peran tidak dapat diubah pada tingkat akses Anda
                            </span>
                        )}
                    </div>

                    <div className="rounded-xl bg-[var(--md-sys-color-surface-container-low)] divide-y divide-[var(--md-sys-color-outline-variant)]/55 overflow-hidden">
                        {roles.map((roleOpt) => {
                            const checked = form.data.roles[0] === roleOpt.slug;
                            const isLocked = !canAssignRoles || roleOpt.assignable === false;

                            return (
                                <label
                                    key={roleOpt.slug}
                                    className={cn(
                                        'flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[44px] transition-colors',
                                        isLocked
                                            ? 'opacity-65 cursor-not-allowed'
                                            : 'cursor-pointer hover:bg-[var(--md-sys-color-surface-container)]/70'
                                    )}
                                >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <input
                                            type="radio"
                                            name="member-role"
                                            checked={checked}
                                            disabled={isLocked}
                                            onChange={() => selectRole(roleOpt.slug)}
                                            className="w-4 h-4 accent-[var(--md-sys-color-primary)] cursor-pointer disabled:cursor-not-allowed shrink-0"
                                        />
                                        <div className="min-w-0 flex flex-wrap items-center gap-2">
                                            <RoleBadge
                                                role={roleOpt.slug}
                                                label={roleOpt.name}
                                                isSystem={roleOpt.isSystem}
                                                isSuperAdmin={roleOpt.isSuperAdmin}
                                            />
                                            <span className="sparc-code-id text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums">
                                                Level {roleOpt.level}
                                            </span>
                                        </div>
                                    </div>
                                    {roleOpt.assignable === false && (
                                        <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] flex items-center gap-1 shrink-0">
                                            <Lock className="w-3 h-3" aria-hidden="true" />
                                            Terkunci
                                        </span>
                                    )}
                                </label>
                            );
                        })}
                    </div>
                    {form.errors.roles && (
                        <p className="text-[11px] font-medium text-[var(--md-sys-color-error)]" role="alert">
                            {form.errors.roles}
                        </p>
                    )}
                </fieldset>

                {/* Tim Afiliasi */}
                {teams.length > 0 && (
                    <fieldset className="space-y-2">
                        <legend className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                            <span>Tim Kerja (Opsional)</span>
                        </legend>
                        <div className="rounded-xl bg-[var(--md-sys-color-surface-container-low)] divide-y divide-[var(--md-sys-color-outline-variant)]/55 max-h-40 overflow-y-auto">
                            {teams.map((teamItem) => {
                                const teamId = Number(teamItem.id);
                                const checked = form.data.team_ids.includes(teamId);
                                return (
                                    <label
                                        key={teamItem.id}
                                        className="flex items-center justify-between gap-3 px-3.5 py-2 min-h-[44px] cursor-pointer hover:bg-[var(--md-sys-color-surface-container)]/70 transition-colors"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => toggleTeam(teamId)}
                                                className="w-4 h-4 rounded accent-[var(--md-sys-color-primary)] cursor-pointer shrink-0"
                                            />
                                            <span className="text-xs font-medium text-[var(--md-sys-color-on-surface)] truncate">
                                                {teamItem.name}
                                            </span>
                                            {teamItem.code && (
                                                <span className="sparc-code-id px-1.5 py-0.5 rounded bg-[var(--md-sys-color-surface-container)] text-[10px] font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                                    {teamItem.code}
                                                </span>
                                            )}
                                        </div>
                                        <span className="text-[11px] text-[var(--md-sys-color-on-surface-muted)] tabular-nums shrink-0">
                                            {teamItem.membersCount} anggota
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>
                )}

                {/* Status Akun */}
                <div className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-[var(--md-sys-color-surface-container-low)]">
                    <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                            Status Akun Aktif
                        </p>
                        <p className="text-[11px] text-[var(--md-sys-color-on-surface-muted)]">
                            {isSelf
                                ? 'Akun yang sedang Anda gunakan tidak dapat dinonaktifkan.'
                                : 'Anggota nonaktif tetap tercatat pada riwayat konten tetapi tidak dapat masuk.'}
                        </p>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={form.data.is_active}
                        aria-label="Aktifkan akun anggota"
                        disabled={isSelf && form.data.is_active}
                        onClick={() => form.setData('is_active', !form.data.is_active)}
                        className={cn(
                            'relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:transition-none motion-reduce:transition-none active:opacity-90 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed',
                            form.data.is_active
                                ? 'bg-[var(--md-sys-color-primary-filled)]'
                                : 'bg-[var(--md-sys-color-outline)]'
                        )}
                    >
                        <span
                            className={cn(
                                'pointer-events-none inline-block h-5 w-5 rounded-full bg-[var(--md-sys-color-on-primary)] shadow transition-transform duration-150 motion-reduce:transition-none',
                                form.data.is_active ? 'translate-x-5' : 'translate-x-0'
                            )}
                        />
                    </button>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={form.processing}
                        onClick={onClose}
                    >
                        Batal
                    </Button>
                    <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        isLoading={form.processing}
                        icon={
                            mode === 'edit' ? (
                                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                            )
                        }
                    >
                        {mode === 'edit' ? 'Simpan Perubahan' : 'Tambahkan Anggota'}
                    </Button>
                </div>
            </form>
        </Modal>
    );
};
