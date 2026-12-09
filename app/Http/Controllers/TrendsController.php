<?php

namespace App\Http\Controllers;

use App\Jobs\RefreshTrendsJob;
use App\Models\User;
use App\Services\TrendFinderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class TrendsController extends Controller
{
    public function index(Request $request, TrendFinderService $service): Response
    {
        $user = $request->user();
        if (! $user instanceof User || ! $user->hasAnyPermission(['content.view', 'ai.use'])) {
            abort(403, 'Akses halaman tren konten ditolak.');
        }

        return Inertia::render('Trends/Index', [
            'trends' => $service->latest(),
            'hooks' => $service->hookIdeas(),
            'configured' => $service->isConfigured(),
            'lastRefreshed' => $service->lastRefreshed()?->toISOString(),
        ]);
    }

    public function refresh(Request $request, TrendFinderService $service): RedirectResponse
    {
        $user = $request->user();
        if (! $user instanceof User || ! $user->hasPermission('ai.use')) {
            abort(403, 'Peran Anda tidak diizinkan menyegarkan riset tren AI.');
        }

        if (! $service->isConfigured()) {
            abort(503, 'Layanan AI belum dikonfigurasi. Isi GEMINI_API_KEY terlebih dahulu.');
        }

        // ponytail: grounded search takes ~30s; dispatch so the redirect returns instantly.
        RefreshTrendsJob::dispatch();

        return redirect()->back()->with('status', 'Pencarian tren dikirim ke antrean TRACE APU. Hasilnya muncul beberapa saat lagi.');
    }

    public function data(Request $request, TrendFinderService $service): JsonResponse
    {
        $user = $request->user();
        if (! $user instanceof User || ! $user->hasAnyPermission(['content.view', 'ai.use'])) {
            return response()->json(['message' => 'Akses data tren ditolak.'], 403);
        }

        return response()->json([
            'trends' => $service->latest()->values(),
            'configured' => $service->isConfigured(),
            'lastRefreshed' => $service->lastRefreshed()?->toISOString(),
        ]);
    }
}
