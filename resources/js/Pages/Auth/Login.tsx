import React, { useState } from 'react';
import { Head, router, useForm } from '@inertiajs/react';
import { SparcLogo } from '@/Components/SparcLogo';
import { ThemeToggle } from '@/Components/UI/ThemeToggle';
import {
    Mail,
    Lock,
    Eye,
    EyeOff,
    Sparkles,
    CheckCircle2,
} from 'lucide-react';

interface LoginProps {
    status?: string;
    canResetPassword?: boolean;
}

export default function Login({ status }: LoginProps) {
    const [showPassword, setShowPassword] = useState(false);
    const [isDemoSubmitting, setIsDemoSubmitting] = useState(false);

    const { data, setData, post, processing, errors, reset } = useForm({
        email: '',
        password: '',
        remember: true,
    });

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        post('/login', {
            onFinish: () => reset('password'),
        });
    };

    const handleFillDemo = (email = 'test@example.com', password = 'password') => {
        setData({
            email,
            password,
            remember: true,
        });
        setIsDemoSubmitting(true);
        router.post(
            '/login',
            {
                email,
                password,
                remember: true,
            },
            {
                onFinish: () => setIsDemoSubmitting(false),
            }
        );
    };

    const demoButtonLabel = isDemoSubmitting ? 'Memasuki Workspace…' : 'Gunakan Akun Uji Coba (Admin)';

    return (
        <div className="min-h-screen w-full bg-[var(--md-sys-color-surface-dim)] flex items-center justify-center p-3 sm:p-6 lg:p-10 font-sans transition-colors duration-200">
            <Head title="Masuk - SPARC Workspace" />

            {/* Main Outer Canvas Container */}
            <div className="w-full max-w-[1120px] rounded-[32px] sm:rounded-[40px] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-lowest)] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-4)] p-6 sm:p-10 lg:p-14 relative overflow-hidden flex flex-col justify-between min-h-[640px] lg:min-h-[740px]">

                {/* 1. TOP HEADER: Logo Left + Round Utility Buttons Right */}
                <header className="w-full flex items-center justify-between z-20">
                    <div className="flex items-center gap-3">
                        <SparcLogo size="sm" />
                    </div>

                    <div className="flex items-center gap-2.5">
                        {/* Theme Toggle Button */}
                        <ThemeToggle
                            size="sm"
                            className="w-10 h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] shadow-[var(--md-elevation-1)] focus-visible:ring-offset-2 focus-visible:transition-none active:scale-95"
                        />

                        {/* Instagram Link Button */}
                        <a
                            href="https://www.instagram.com/lazalazhar/"
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Instagram SPARC"
                            className="w-10 h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] flex items-center justify-center transition-colors shadow-[var(--md-elevation-1)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 focus-visible:transition-none active:scale-95"
                        >
                            <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
                            </svg>
                        </a>

                        {/* WhatsApp Direct Link Button */}
                        <a
                            href="https://wa.me/6285841980107"
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Hubungi WhatsApp Bantuan"
                            className="w-10 h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-inverse-surface)] text-[var(--md-sys-color-inverse-on-surface)] hover:opacity-90 flex items-center justify-center transition-opacity shadow-[var(--md-elevation-1)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 focus-visible:transition-none active:scale-95"
                        >
                            <svg className="w-4 h-4 fill-current rotate-45 -translate-y-0.5" viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                            </svg>
                        </a>
                    </div>
                </header>

                {/* 2. CENTER CONTENT WITH LEFT & RIGHT CREATOR ASSETS */}
                <div className="relative flex-1 flex items-center justify-center py-6 sm:py-8 lg:py-10 z-10">
                    {/* LEFT ASSET: Team Brainstorming moved to far left corner */}
                    <div className="hidden md:block absolute -left-2 sm:-left-4 lg:-left-6 xl:-left-8 bottom-0 z-10 pointer-events-none select-none">
                        {/* Light mode team asset */}
                        <img
                            src="/images/aset-team.png"
                            alt="Ilustrasi Tim Brainstorming SPARC"
                            className="w-40 sm:w-48 lg:w-52 xl:w-56 h-auto object-contain dark:hidden"
                        />
                        {/* Dark mode team asset */}
                        <img
                            src="/images/aset-team-dark.png"
                            alt="Ilustrasi Tim Brainstorming SPARC Dark"
                            className="w-40 sm:w-48 lg:w-52 xl:w-56 h-auto object-contain hidden dark:block"
                        />
                    </div>

                    {/* CENTRAL FLOATING CARD */}
                    <div className="w-full max-w-[390px] sm:max-w-[420px] bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container)] rounded-3xl border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-3)] p-7 sm:p-9 relative z-20">

                        {/* Heading & Subtitle */}
                        <div className="space-y-1.5 mb-6 text-left">
                            <h1 className="text-2xl sm:text-[28px] font-black text-[var(--md-sys-color-on-surface)] leading-[1.15] tracking-tight">
                                Let&apos;s<br />
                                Start Planning
                            </h1>
                            <p className="text-xs sm:text-[13px] text-[var(--md-sys-color-on-surface-variant)] font-medium">
                                Silakan masuk untuk mengakses workspace HUMAS
                            </p>
                        </div>

                        {/* Flash Status Notice if session flash present */}
                        {status && (
                            <div className="mb-4 p-3 rounded-xl bg-[var(--md-sys-color-primary-container)] border border-[var(--md-sys-color-primary)]/30 text-xs font-semibold text-[var(--md-sys-color-on-primary-container)] flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
                                <span>{status}</span>
                            </div>
                        )}

                        {/* Login Form */}
                        <form onSubmit={handleSubmit} className="space-y-3.5">
                            {/* Email Input */}
                            <div className="space-y-1">
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-[var(--md-sys-color-on-surface-muted)]">
                                        <Mail className="w-4 h-4" aria-hidden="true" />
                                    </div>
                                    <input
                                        id="email"
                                        type="text"
                                        name="email"
                                        value={data.email}
                                        autoComplete="username"
                                        autoFocus
                                        placeholder="Email atau username"
                                        onChange={(e) => setData('email', e.target.value)}
                                        className="w-full pl-11 pr-4 py-3 sm:py-3.5 rounded-xl text-xs sm:text-sm bg-[var(--md-sys-color-surface-container-low)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:border-[var(--md-sys-color-primary)] focus-visible:transition-none transition-[background-color,border-color,color] duration-150 disabled:opacity-50"
                                        required
                                    />
                                </div>
                                {errors.email && (
                                    <p className="text-[11px] font-medium text-[var(--md-sys-color-error)] pl-1">
                                        {errors.email}
                                    </p>
                                )}
                            </div>

                            {/* Password Input */}
                            <div className="space-y-1">
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-[var(--md-sys-color-on-surface-muted)]">
                                        <Lock className="w-4 h-4" aria-hidden="true" />
                                    </div>
                                    <input
                                        id="password"
                                        type={showPassword ? 'text' : 'password'}
                                        name="password"
                                        value={data.password}
                                        autoComplete="current-password"
                                        placeholder="Kata sandi"
                                        onChange={(e) => setData('password', e.target.value)}
                                        className="w-full pl-11 pr-11 py-3 sm:py-3.5 rounded-xl text-xs sm:text-sm bg-[var(--md-sys-color-surface-container-low)] dark:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-muted)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:border-[var(--md-sys-color-primary)] focus-visible:transition-none transition-[background-color,border-color,color] duration-150 disabled:opacity-50"
                                        required
                                    />
                                    <button
                                        type="button"
                                        aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                                        onClick={() => setShowPassword(!showPassword)}
                                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[var(--md-sys-color-on-surface-muted)] hover:text-[var(--md-sys-color-on-surface)] cursor-pointer transition-colors rounded-r-xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none active:opacity-80"
                                    >
                                        {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                                    </button>
                                </div>
                                {errors.password && (
                                    <p className="text-[11px] font-medium text-[var(--md-sys-color-error)] pl-1">
                                        {errors.password}
                                    </p>
                                )}
                            </div>

                            {/* Main Sign In Button */}
                            <button
                                type="submit"
                                disabled={processing || isDemoSubmitting}
                                className="w-full py-3.5 px-5 rounded-xl font-bold text-sm bg-[var(--md-sys-color-primary-filled)] hover:bg-[var(--md-sys-color-primary-hover)] text-[var(--md-sys-color-on-primary)] shadow-[var(--md-elevation-2)] hover:shadow-[var(--md-elevation-3)] active:scale-[0.99] transition-[background-color,box-shadow,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed mt-2 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 focus-visible:transition-none"
                            >
                                {processing ? (
                                    <>
                                        <span className="w-4 h-4 border-2 border-[var(--md-sys-color-on-primary)]/30 border-t-[var(--md-sys-color-on-primary)] rounded-full animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                        <span>Memproses…</span>
                                    </>
                                ) : (
                                    <span>Sign In</span>
                                )}
                            </button>

                            {/* Secondary Demo Quick-Access Button */}
                            <button
                                type="button"
                                disabled={processing || isDemoSubmitting}
                                onClick={() => handleFillDemo('test@example.com', 'password')}
                                className="w-full py-3 px-4 rounded-xl font-semibold text-xs sm:text-sm bg-[var(--md-sys-color-surface)] dark:bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container)] active:scale-[0.99] transition-[background-color,box-shadow,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none flex items-center justify-center gap-2 cursor-pointer shadow-[var(--md-elevation-1)] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 focus-visible:transition-none"
                            >
                                {isDemoSubmitting ? (
                                    <span className="w-4 h-4 border-2 border-[var(--md-sys-color-on-surface-muted)]/40 border-t-[var(--md-sys-color-on-surface)] rounded-full animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                ) : (
                                    <Sparkles className="w-4 h-4 text-[var(--sparc-brand-yellow)] shrink-0" aria-hidden="true" />
                                )}
                                <span>{demoButtonLabel}</span>
                            </button>

                            {/* Feature sync indicator */}
                            <div className="flex items-center justify-center gap-1.5 pt-1 text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                                <Sparkles className="w-3 h-3 text-[var(--md-sys-color-primary)] shrink-0" aria-hidden="true" />
                                <span>Sinkronisasi otomatis analitik &amp; postingan Instagram saat masuk</span>
                            </div>
                        </form>

                        {/* Bottom link */}
                        <div className="text-center pt-5 mt-2">
                            <span className="text-xs text-[var(--md-sys-color-on-surface-muted)]">
                                Mengalami kendala masuk?{' '}
                                <a
                                    href="https://wa.me/6285841980107"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-bold text-[var(--md-sys-color-on-surface)] hover:text-[var(--md-sys-color-primary)] transition-colors rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:transition-none"
                                >
                                    Bantuan
                                </a>
                            </span>
                        </div>
                    </div>

                    {/* RIGHT ASSET: Creator at laptop positioned at far right corner */}
                    <div className="hidden md:block absolute -right-2 sm:-right-4 lg:-right-6 xl:-right-8 bottom-0 z-10 pointer-events-none select-none">
                        {/* Light mode creator asset */}
                        <img
                            src="/images/aset-icon.png"
                            alt="Ilustrasi Kreator SPARC"
                            className="w-36 sm:w-44 lg:w-48 xl:w-52 h-auto object-contain dark:hidden"
                        />
                        {/* Dark mode creator asset */}
                        <img
                            src="/images/aset-icon-dark.png"
                            alt="Ilustrasi Kreator SPARC Dark"
                            className="w-36 sm:w-44 lg:w-48 xl:w-52 h-auto object-contain hidden dark:block"
                        />
                    </div>
                </div>

                {/* 3. BOTTOM FOOTER BAR */}
                <footer className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--md-sys-color-on-surface-muted)] pt-4 z-20 border-t border-[var(--md-sys-color-outline-variant)]/70">
                    <span>&copy; 2026 SPARC. Social Media Planner, Analytics &amp; Report Content.</span>
                    <span className="text-xs bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] px-2.5 py-0.5 rounded-md font-medium">
                        HUMAS Instansi
                    </span>
                </footer>
            </div>
        </div>
    );
}

// Standalone layout without PersistentAppShell (dashboard sidebar/header)
Login.layout = (page: React.ReactNode) => page;
