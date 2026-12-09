import React, { useId, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, RotateCcw, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SecretInputProps {
    label: string;
    value: string;
    onChange: (value: string) => void;
    hasStoredSecret?: boolean;
    storedLabel?: string;
    clearChecked?: boolean;
    onClearChange?: (clear: boolean) => void;
    error?: string;
    helperText?: string;
    placeholder?: string;
    disabled?: boolean;
    required?: boolean;
    id?: string;
    autoComplete?: string;
}

/**
 * Secret masking input for API keys, bearer tokens, and webhook secrets.
 * Never receives or populates stored secrets; supports preserve-if-blank, replace, and explicit clear flows.
 */
export const SecretInput: React.FC<SecretInputProps> = ({
    label,
    value,
    onChange,
    hasStoredSecret = false,
    storedLabel = 'Tersimpan terenkripsi',
    clearChecked = false,
    onClearChange,
    error,
    helperText,
    placeholder,
    disabled = false,
    required = false,
    id,
    autoComplete = 'new-password',
}) => {
    const generatedId = useId();
    const inputId = id || `secret-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${generatedId}`;
    const descId = `${inputId}-desc`;

    const [isReplacing, setIsReplacing] = useState(false);
    const [showTyped, setShowTyped] = useState(false);

    const showInput = !hasStoredSecret || isReplacing || value !== '' || Boolean(error);

    const resolvedHelper =
        error ??
        helperText ??
        (hasStoredSecret
            ? 'Kosongkan bila tidak ingin mengubah kredensial yang tersimpan.'
            : undefined);

    return (
        <div className="w-full space-y-1.5">
            <div className="flex items-center justify-between gap-2">
                <label
                    htmlFor={showInput ? inputId : undefined}
                    className={cn(
                        'block text-xs font-semibold transition-colors',
                        error ? 'text-[var(--md-sys-color-error)]' : 'text-[var(--md-sys-color-on-surface)]'
                    )}
                >
                    {label}
                    {required && !hasStoredSecret && (
                        <span className="text-[var(--md-sys-color-error)] ml-1 font-normal" aria-hidden="true">
                            *
                        </span>
                    )}
                </label>

                {hasStoredSecret && showInput && !clearChecked && (
                    <button
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                            onChange('');
                            setShowTyped(false);
                            setIsReplacing(false);
                        }}
                        className="text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] cursor-pointer rounded px-1 py-0.5 outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                        Batal ganti
                    </button>
                )}
            </div>

            {clearChecked ? (
                <div className="h-9 px-3 rounded-lg border border-[var(--md-sys-color-error)]/40 bg-[var(--md-sys-color-error-container)]/35 flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[var(--md-sys-color-on-error-container)] font-medium truncate">
                        <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Kunci akan dihapus saat disimpan</span>
                    </span>
                    {onClearChange && (
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => onClearChange(false)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--md-sys-color-primary)] hover:underline cursor-pointer rounded px-1.5 py-0.5 shrink-0 outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                        >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            <span>Pertahankan</span>
                        </button>
                    )}
                </div>
            ) : showInput ? (
                <div className="relative">
                    <input
                        id={inputId}
                        type={showTyped ? 'text' : 'password'}
                        value={value}
                        disabled={disabled}
                        required={required && !hasStoredSecret}
                        aria-required={(required && !hasStoredSecret) || undefined}
                        aria-invalid={Boolean(error) || undefined}
                        aria-describedby={resolvedHelper ? descId : undefined}
                        autoComplete={autoComplete}
                        placeholder={
                            placeholder ??
                            (hasStoredSecret
                                ? 'Masukkan kredensial baru untuk mengganti…'
                                : 'Tempelkan kredensial rahasia…')
                        }
                        onChange={(e) => onChange(e.target.value)}
                        className={cn(
                            'w-full h-9 rounded-lg border pl-3 pr-9 py-1.5 text-xs font-mono transition-[background-color,border-color,color] duration-150 focus-visible:transition-none',
                            'bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)]',
                            'text-[var(--md-sys-color-on-surface)] placeholder:font-sans placeholder:text-[var(--md-sys-color-on-surface-muted)]',
                            'outline-2 outline-transparent -outline-offset-2 focus-visible:outline-2 focus-visible:-outline-offset-2',
                            'disabled:opacity-55 disabled:cursor-not-allowed',
                            error
                                ? 'border-[var(--md-sys-color-error)] focus-visible:outline-[var(--md-sys-color-error)]'
                                : 'border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] focus-visible:outline-[var(--md-sys-color-primary)] focus-visible:border-[var(--md-sys-color-primary)]'
                        )}
                    />
                    <button
                        type="button"
                        disabled={disabled}
                        onClick={() => setShowTyped((prev) => !prev)}
                        aria-label={showTyped ? 'Sembunyikan input' : 'Tampilkan input'}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md flex items-center justify-center text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                        {showTyped ? (
                            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                    </button>
                </div>
            ) : (
                <div className="h-9 px-3 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                        <Lock className="w-3.5 h-3.5 text-[var(--md-sys-color-secondary)] shrink-0" aria-hidden="true" />
                        <span className="font-mono text-[var(--md-sys-color-on-surface-muted)] select-none" aria-hidden="true">
                            ********
                        </span>
                        <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] truncate">
                            {storedLabel}
                        </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => setIsReplacing(true)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/40 cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                        >
                            <KeyRound className="w-3 h-3" aria-hidden="true" />
                            <span>Ganti</span>
                        </button>
                        {onClearChange && (
                            <button
                                type="button"
                                disabled={disabled}
                                aria-label={`Hapus ${label}`}
                                onClick={() => {
                                    onChange('');
                                    onClearChange(true);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/50 cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--md-sys-color-primary)] disabled:opacity-55 disabled:cursor-not-allowed"
                            >
                                <Trash2 className="w-3 h-3" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>
            )}

            <div className="min-h-[1lh] leading-4">
                {error ? (
                    <p id={descId} role="alert" className="text-[11px] font-medium text-[var(--md-sys-color-error)]">
                        {error}
                    </p>
                ) : resolvedHelper ? (
                    <p id={descId} className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                        {resolvedHelper}
                    </p>
                ) : null}
            </div>
        </div>
    );
};
