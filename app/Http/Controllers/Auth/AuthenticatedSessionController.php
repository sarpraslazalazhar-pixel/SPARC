<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Http\Controllers\WorkspaceV3Controller;
use App\Models\User;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class AuthenticatedSessionController extends Controller
{
    /**
     * Display the login view.
     */
    public function create(Request $request): Response
    {
        return Inertia::render('Auth/Login', [
            'status' => session('status'),
            'canResetPassword' => false,
        ]);
    }

    /**
     * Handle an incoming authentication request.
     */
    public function store(Request $request): RedirectResponse
    {
        $hasUsernameField = $request->has('username');
        $errorKey = $hasUsernameField ? 'username' : 'email';

        if ($hasUsernameField) {
            $request->validate([
                'username' => ['required', 'string', 'max:150'],
                'password' => ['required', 'string'],
            ], [
                'username.required' => 'Username wajib diisi.',
                'password.required' => 'Kata sandi wajib diisi.',
            ]);
            $loginInput = trim((string) $request->input('username', ''));
        } else {
            $request->validate([
                'email' => ['required', 'string', 'max:150'],
                'password' => ['required', 'string'],
            ], [
                'email.required' => 'Username wajib diisi.',
                'password.required' => 'Kata sandi wajib diisi.',
            ]);
            $loginInput = trim((string) $request->input('email', ''));
        }

        $password = (string) $request->input('password', '');
        $remember = $request->boolean('remember');
        $normalizedLogin = strtolower($loginInput);

        $user = User::query()
            ->whereRaw('LOWER(username) = ?', [$normalizedLogin])
            ->first();

        if (! $user && str_contains($normalizedLogin, '@')) {
            $user = User::query()
                ->whereRaw('LOWER(email) = ?', [$normalizedLogin])
                ->first();
        }

        if (! $user && in_array($normalizedLogin, ['test', 'demo', 'admin'], true)) {
            $user = match ($normalizedLogin) {
                'test', 'demo' => User::query()
                    ->whereRaw('LOWER(email) IN (?, ?)', ['test@example.com', 'admin@sparc.go.id'])
                    ->orderByRaw("CASE WHEN LOWER(email) = 'test@example.com' THEN 0 ELSE 1 END")
                    ->first(),
                'admin' => User::query()
                    ->whereRaw('LOWER(email) IN (?, ?)', ['admin@sparc.go.id', 'test@example.com'])
                    ->orderByRaw("CASE WHEN LOWER(email) = 'admin@sparc.go.id' THEN 0 ELSE 1 END")
                    ->first(),
            };
        }

        if (! $user || ! Hash::check($password, (string) $user->password)) {
            throw ValidationException::withMessages([
                $errorKey => trans('auth.failed'),
            ]);
        }

        if ($user->is_active === false) {
            throw ValidationException::withMessages([
                $errorKey => 'Akun Anda sedang dinonaktifkan. Hubungi administrator untuk mengaktifkan kembali.',
            ]);
        }

        Auth::login($user, $remember);

        $request->session()->regenerate();

        $authenticatedUser = Auth::user();
        $activeRole = $authenticatedUser?->role ?: ($authenticatedUser instanceof User ? $authenticatedUser->primaryRoleSlug() : 'viewer');
        if ($authenticatedUser && $activeRole !== '') {
            $request->session()->put('sparc_v3.active_role', $activeRole);
        }

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Selamat Datang Kembali',
            sprintf('Masuk sebagai %s (%s).', $authenticatedUser?->name ?? 'Pengguna', strtoupper($activeRole))
        );

        return redirect()->route('dashboard');
    }

    /**
     * Destroy an authenticated session.
     */
    public function destroy(Request $request): RedirectResponse
    {
        Auth::guard('web')->logout();

        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('login');
    }
}
