<?php

namespace App\Http\Controllers;

use App\Models\ContentPillar;
use App\Models\TrendInsight;
use App\Models\User;
use App\Services\AccountThemeService;
use App\Services\TrendFinderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

class TrendsController extends Controller
{
    public function index(Request $request, TrendFinderService $service, AccountThemeService $theme): Response
    {
        $user = $request->user();
        if (! $user instanceof User || ! $user->hasAnyPermission(['content.view', 'ai.use'])) {
            abort(403, 'Akses halaman tren konten ditolak.');
        }

        return Inertia::render('Trends/Index', [
            'today' => now()->toDateString(),
            'trends' => $service->latest(),
            'hooks' => $service->hookIdeas(),
            'configured' => $service->isConfigured(),
            'lastRefreshed' => $service->lastRefreshed()?->toISOString(),
            'accountTheme' => $theme->profile(),
            'team' => $this->teamNames(),
        ]);
    }

    public function refresh(
        Request $request,
        TrendFinderService $service,
        AccountThemeService $theme
    ): JsonResponse|RedirectResponse {
        $user = $request->user();
        if (! $user instanceof User || ! $user->hasPermission('ai.use')) {
            if ($this->wantsPlainJson($request)) {
                return response()->json(['message' => 'Peran Anda tidak diizinkan menyegarkan riset tren AI.'], 403);
            }
            abort(403, 'Peran Anda tidak diizinkan menyegarkan riset tren AI.');
        }

        if (! $service->isConfigured()) {
            $message = 'Layanan AI belum dikonfigurasi. Lengkapi API key di Pengaturan › Konfigurasi TRACE APU.';
            if ($this->wantsPlainJson($request)) {
                return response()->json(['message' => $message], 503);
            }
            abort(503, $message);
        }

        $validated = $request->validate([
            'pillar' => ['nullable', 'string', 'max:60'],
            'topic' => ['nullable', 'string', 'max:120'],
        ]);

        $pillar = $this->resolveRequestedPillar($validated['pillar'] ?? null);
        $topic = trim((string) ($validated['topic'] ?? ''));

        if (function_exists('set_time_limit')) {
            @set_time_limit(180);
        }

        if ($request->hasSession()) {
            $request->session()->save();
        }

        try {
            $saved = $service->fetchAndStore($pillar, $topic !== '' ? $topic : null);
        } catch (Throwable $exception) {
            report($exception);
            $detail = $this->friendlyRefreshError($exception);
            $message = 'Gagal mencari tren terbaru: '.$detail;

            if ($this->wantsPlainJson($request)) {
                return response()->json(['message' => $message], 422);
            }

            return redirect()->back()->with('toast', [
                'id' => (string) Str::uuid(),
                'type' => 'error',
                'title' => 'Pencarian Tren Gagal',
                'message' => $detail,
            ]);
        }

        if ($this->wantsPlainJson($request)) {
            return response()->json([
                'saved' => $saved,
                'trends' => $service->latest()->values(),
                'hooks' => $service->hookIdeas(),
                'configured' => $service->isConfigured(),
                'lastRefreshed' => $service->lastRefreshed()?->toISOString(),
                'accountTheme' => $theme->profile(),
            ]);
        }

        return redirect()->back()->with('status', sprintf('Pencarian tren selesai: %d tren diperbarui.', $saved));
    }

    public function data(Request $request, TrendFinderService $service, AccountThemeService $theme): JsonResponse
    {
        $user = $request->user();
        if (! $user instanceof User || ! $user->hasAnyPermission(['content.view', 'ai.use'])) {
            return response()->json(['message' => 'Akses data tren ditolak.'], 403);
        }

        $category = $request->query('category');
        $pillar = $request->query('pillar');
        $cleanCategory = is_string($category) && $category !== '' && $category !== 'all' ? $category : null;
        $cleanPillar = is_string($pillar) && $pillar !== '' && $pillar !== 'all' ? $pillar : null;

        return response()->json([
            'trends' => $service->latest(TrendFinderService::MAX_TRENDS, $cleanPillar, $cleanCategory)->values(),
            'hooks' => $service->hookIdeas($cleanCategory),
            'configured' => $service->isConfigured(),
            'lastRefreshed' => $service->lastRefreshed()?->toISOString(),
            'accountTheme' => $theme->profile(),
        ]);
    }

    public function dismiss(Request $request, TrendInsight $trendInsight): JsonResponse|RedirectResponse
    {
        $user = $request->user();
        if (! $user instanceof User || ! $user->hasAnyPermission(['ai.use', 'content.edit'])) {
            if ($this->wantsPlainJson($request)) {
                return response()->json(['message' => 'Peran Anda tidak diizinkan menyembunyikan tren.'], 403);
            }
            abort(403, 'Peran Anda tidak diizinkan menyembunyikan tren.');
        }

        $trendInsight->update(['dismissed_at' => now()]);

        if ($this->wantsPlainJson($request)) {
            return response()->json([
                'dismissed' => true,
                'id' => $trendInsight->id,
            ]);
        }

        return redirect()->back();
    }

    private function resolveRequestedPillar(?string $pillar): ?string
    {
        $clean = trim((string) $pillar);
        if ($clean === '' || $clean === 'all') {
            return null;
        }

        if (Schema::hasTable('content_pillars')) {
            $activeKeys = array_column(ContentPillar::options(), 'key');
            if ($activeKeys !== [] && ! in_array($clean, $activeKeys, true)) {
                return null;
            }
        }

        return $clean;
    }

    private function wantsPlainJson(Request $request): bool
    {
        return $request->expectsJson() && ! $request->header('X-Inertia');
    }

    /**
     * @return list<array{id: string, name: string}>
     */
    private function teamNames(): array
    {
        if (! Schema::hasTable('users')) {
            return [];
        }

        return User::query()
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(static fn (User $member): array => [
                'id' => (string) $member->id,
                'name' => (string) $member->name,
            ])
            ->values()
            ->all();
    }

    private function friendlyRefreshError(Throwable $exception): string
    {
        $raw = trim($exception->getMessage());

        if (str_contains($raw, 'Structured object could not be decoded')) {
            return 'Format respons AI terpotong atau belum sesuai skema JSON. Silakan coba lagi atau persempit topik pencarian.';
        }

        if (
            str_contains($raw, '429')
            || stripos($raw, 'quota') !== false
            || stripos($raw, 'rate limit') !== false
            || stripos($raw, 'RESOURCE_EXHAUSTED') !== false
        ) {
            return 'Batas kuota (rate limit) API AI tercapai. Tunggu sebentar atau periksa kuota/model di Pengaturan AI.';
        }

        if (stripos($raw, 'overloaded') !== false || str_contains($raw, '503')) {
            return 'Server AI sedang padat (HTTP 503). Tunggu beberapa detik lalu klik Coba lagi.';
        }

        if (stripos($raw, 'Unknown column') !== false || stripos($raw, 'no such column') !== false) {
            return 'Skema database belum diperbarui. Jalankan "php artisan migrate" di server lalu coba lagi.';
        }

        if (stripos($raw, 'timed out') !== false || stripos($raw, 'timeout') !== false) {
            return 'Koneksi ke layanan AI melebihi batas waktu. Silakan coba lagi.';
        }

        if ($raw === '') {
            return 'Terjadi kendala saat menghubungi layanan AI.';
        }

        return Str::limit($raw, 220);
    }
}
