import React, { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Button } from '@/Components/UI/Button';
import { Input } from '@/Components/UI/Input';
import { Modal } from '@/Components/UI/Modal';

export interface ConfirmDialogProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title: string;
    description: React.ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    variant?: 'danger' | 'primary';
    isLoading?: boolean;
    /** Optional exact string the user must type to unlock irreversible destructive actions. */
    confirmTextToType?: string;
    confirmTextLabel?: string;
    icon?: React.ReactNode;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
    isOpen,
    onClose,
    onConfirm,
    title,
    description,
    confirmLabel = 'Konfirmasi',
    cancelLabel = 'Batal',
    variant = 'danger',
    isLoading = false,
    confirmTextToType,
    confirmTextLabel,
    icon,
}) => {
    const [typedValue, setTypedValue] = useState('');

    useEffect(() => {
        if (!isOpen) {
            setTypedValue('');
        }
    }, [isOpen]);

    const requiresTypedMatch = Boolean(confirmTextToType && confirmTextToType.trim() !== '');
    const isMatch = !requiresTypedMatch || typedValue.trim() === confirmTextToType?.trim();

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!isMatch || isLoading) {
            return;
        }
        onConfirm();
    };

    const defaultIcon =
        variant === 'danger' ? (
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        ) : (
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
        );

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => {
                if (!isLoading) {
                    onClose();
                }
            }}
            title={title}
            description={description}
            maxWidth="sm"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                {requiresTypedMatch && confirmTextToType && (
                    <div className="p-3 rounded-xl bg-[var(--md-sys-color-error-container)]/45 border border-[var(--md-sys-color-error)]/30 space-y-2.5">
                        <p className="text-xs text-[var(--md-sys-color-on-surface)] leading-relaxed">
                            Tindakan ini tidak dapat dibatalkan. Ketik{' '}
                            <code className="px-1.5 py-0.5 rounded bg-[var(--md-sys-color-surface)] font-mono text-[11px] font-semibold text-[var(--md-sys-color-error)] border border-[var(--md-sys-color-outline-variant)]">
                                {confirmTextToType}
                            </code>{' '}
                            untuk melanjutkan.
                        </p>
                        <Input
                            label={confirmTextLabel || 'Konfirmasi nama target'}
                            required
                            autoFocus
                            placeholder={confirmTextToType}
                            value={typedValue}
                            onChange={(e) => setTypedValue(e.target.value)}
                            helperText={
                                typedValue !== '' && !isMatch
                                    ? 'Teks belum sama persis dengan nama di atas.'
                                    : undefined
                            }
                            reserveHelperSpace
                        />
                    </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--md-sys-color-outline-variant)]">
                    <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        disabled={isLoading}
                        onClick={onClose}
                    >
                        {cancelLabel}
                    </Button>
                    <Button
                        type="submit"
                        variant={variant === 'danger' ? 'danger' : 'primary'}
                        size="md"
                        icon={icon ?? defaultIcon}
                        isLoading={isLoading}
                        disabled={!isMatch || isLoading}
                    >
                        {confirmLabel}
                    </Button>
                </div>
            </form>
        </Modal>
    );
};
