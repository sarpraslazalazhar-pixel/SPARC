<?php

namespace App\Http\Controllers;

use App\Http\Requests\Integration\StoreIntegrationRequest;
use App\Http\Requests\Integration\UpdateIntegrationRequest;
use App\Models\Integration;
use App\Models\User;
use App\Policies\TeamPolicy;
use App\Services\UrlSafetyValidator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Http;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

class IntegrationController extends Controller
{
    /**
     * Display the Integrations registry (`GET /integrations`).
     */
    public function index(Request $request): Response
    {
        Gate::authorize('viewAny', Integration::class);

        /** @var User $actor */
        $actor = $request->user();
        $canManage = TeamPolicy::userHasPermission($actor, 'integrations.manage')
            || TeamPolicy::userHasPermission($actor, 'settings.manage');

        $search = trim((string) ($request->query('search', $request->query('q', ''))));
        $providerFilter = trim((string) $request->query('provider', 'all')) ?: 'all';
        $statusFilter = trim((string) $request->query('status', 'all')) ?: 'all';

        $query = Integration::query()->orderBy('name');

        if ($providerFilter !== 'all') {
            $query->where('provider', $providerFilter);
        }

        if ($statusFilter === 'active') {
            $query->where('is_active', true);
        } elseif ($statusFilter === 'inactive') {
            $query->where('is_active', false);
        } elseif (in_array($statusFilter, ['connected', 'error', 'untested'], true)) {
            $query->where('last_status', $statusFilter);
        }

        if ($search !== '') {
            $query->where(function ($q) use ($search): void {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('slug', 'like', "%{$search}%")
                    ->orWhere('description', 'like', "%{$search}%")
                    ->orWhere('endpoint_url', 'like', "%{$search}%");
            });
        }

        $abilities = [
            'update' => $canManage,
            'delete' => $canManage,
            'toggle' => $canManage,
            'test' => $canManage,
        ];

        $integrations = $query->get()
            ->map(static fn (Integration $integration): array => $integration->toSafePayload($abilities))
            ->values()
            ->all();

        $ai = WorkspaceV3Controller::resolveAiSettingsPayload();
        $haloApu = WorkspaceV3Controller::resolveHaloApuSettingsPayload();
        $ig = WorkspaceV3Controller::resolveInstagramSettingsPayload($request);
        $yt = WorkspaceV3Controller::resolveYouTubeSettingsPayload($request);

        return Inertia::render('Integrations/Index', [
            'integrations' => $integrations,
            'systemIntegrations' => [
                'ai' => [
                    'provider' => (string) ($ai['provider'] ?? 'gemini'),
                    'model' => (string) ($ai['model'] ?? ''),
                    'isConfigured' => (bool) ($ai['has_api_key'] ?? false),
                    'hasApiKey' => (bool) ($ai['has_api_key'] ?? false),
                    'baseUrl' => (string) ($ai['resolved_base_url'] ?? ''),
                ],
                'haloApu' => [
                    'isEnabled' => (bool) ($haloApu['isEnabled'] ?? false),
                    'baseUrl' => (string) ($haloApu['baseUrl'] ?? ''),
                    'hasApiToken' => (bool) ($haloApu['hasApiToken'] ?? false),
                    'hasWebhookSecret' => (bool) ($haloApu['hasWebhookSecret'] ?? false),
                    'lastSyncStatus' => (string) ($haloApu['lastStatus'] ?? 'disconnected'),
                    'lastSyncedAt' => (string) ($haloApu['lastSyncAt'] ?? 'Belum pernah'),
                ],
                'instagram' => [
                    'isConnected' => (bool) ($ig['connected'] ?? false),
                    'username' => (string) ($ig['username'] ?? ''),
                    'accountName' => (string) ($ig['name'] ?? ''),
                    'tokenStatus' => ($ig['connected'] ?? false)
                        ? (($ig['tokenDaysRemaining'] ?? null) !== null ? sprintf('%d hari tersisa', $ig['tokenDaysRemaining']) : 'Aktif')
                        : 'Belum terhubung',
                    'hasAccessToken' => (bool) ($ig['hasAccessToken'] ?? false),
                    'lastSyncedAt' => (string) ($ig['lastSyncedAt'] ?? ''),
                ],
                'youtube' => [
                    'isConnected' => (bool) ($yt['connected'] ?? false),
                    'channelTitle' => (string) ($yt['channelTitle'] ?? ''),
                    'customUrl' => (string) ($yt['customUrl'] ?? ''),
                    'subscriberCount' => $yt['subscriberCount'] ?? null,
                    'tokenStatus' => ($yt['connected'] ?? false)
                        ? (($yt['hasRefreshToken'] ?? false) ? 'OAuth Aktif (Auto-Refresh)' : 'Token Sementara')
                        : 'Belum terhubung',
                    'hasRefreshToken' => (bool) ($yt['hasRefreshToken'] ?? false),
                    'lastSyncedAt' => (string) ($yt['lastSyncedAt'] ?? ''),
                ],
            ],
            'providers' => Integration::providerOptions(),
            'filters' => [
                'search' => $search,
                'provider' => $providerFilter,
                'status' => $statusFilter,
            ],
        ]);
    }

    /**
     * Store a new encrypted integration (`POST /integrations`).
     */
    public function store(StoreIntegrationRequest $request): RedirectResponse
    {
        $validated = $request->validated();
        $apiKey = $this->cleanSecretInput($validated['api_key'] ?? null);
        $webhookSecret = $this->cleanSecretInput($validated['webhook_secret'] ?? null);
        $headers = Integration::sanitizeHeaders($validated['headers'] ?? []);

        $integration = Integration::create([
            'name' => $validated['name'],
            'slug' => Integration::generateUniqueSlug($validated['name']),
            'provider' => $validated['provider'],
            'description' => $validated['description'] ?? null,
            'endpoint_url' => $validated['endpoint_url'] ?? null,
            'auth_type' => $validated['auth_type'],
            'api_key' => $apiKey,
            'webhook_secret' => $webhookSecret,
            'headers' => $headers !== [] ? $headers : null,
            'config' => $validated['config'] ?? [],
            'is_active' => $request->has('is_active') ? $request->boolean('is_active') : true,
            'last_status' => 'untested',
            'created_by' => $request->user()?->id,
            'updated_by' => $request->user()?->id,
        ]);

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Integrasi Ditambahkan',
            sprintf('Konektor "%s" berhasil disimpan dengan kredensial terenkripsi.', $integration->name)
        );

        return back();
    }

    /**
     * Update an existing integration, preserving blank secrets unless explicitly cleared (`PATCH /integrations/{integration}`).
     */
    public function update(UpdateIntegrationRequest $request, Integration $integration): RedirectResponse
    {
        $validated = $request->validated();

        $updates = [
            'name' => $validated['name'],
            'slug' => Integration::generateUniqueSlug($validated['name'], $integration->id),
            'provider' => $validated['provider'],
            'description' => $validated['description'] ?? null,
            'endpoint_url' => $validated['endpoint_url'] ?? null,
            'auth_type' => $validated['auth_type'],
            'config' => $validated['config'] ?? ($integration->config ?? []),
            'is_active' => $request->has('is_active') ? $request->boolean('is_active') : $integration->is_active,
            'updated_by' => $request->user()?->id,
        ];

        if (($validated['endpoint_url'] ?? null) !== $integration->endpoint_url) {
            $updates['last_status'] = 'untested';
            $updates['last_error'] = null;
        }

        if ($request->boolean('clear_api_key')) {
            $updates['api_key'] = null;
        } elseif (($newApiKey = $this->cleanSecretInput($validated['api_key'] ?? null)) !== null) {
            $updates['api_key'] = $newApiKey;
        }

        if ($request->boolean('clear_webhook_secret')) {
            $updates['webhook_secret'] = null;
        } elseif (($newWebhookSecret = $this->cleanSecretInput($validated['webhook_secret'] ?? null)) !== null) {
            $updates['webhook_secret'] = $newWebhookSecret;
        }

        if ($request->boolean('clear_headers')) {
            $updates['headers'] = null;
        } elseif (array_key_exists('headers', $validated)) {
            $sanitizedHeaders = Integration::sanitizeHeaders($validated['headers']);
            if ($sanitizedHeaders !== []) {
                $updates['headers'] = $sanitizedHeaders;
            }
        }

        $integration->update($updates);

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Integrasi Diperbarui',
            sprintf('Konfigurasi "%s" telah diperbarui.', $integration->name)
        );

        return back();
    }

    /**
     * Toggle active status of an integration (`PATCH /integrations/{integration}/toggle`).
     */
    public function toggle(Request $request, Integration $integration): RedirectResponse
    {
        Gate::authorize('toggle', $integration);

        $nextActive = $request->has('is_active')
            ? $request->boolean('is_active')
            : ! $integration->is_active;

        $integration->update([
            'is_active' => $nextActive,
            'updated_by' => $request->user()?->id,
        ]);

        WorkspaceV3Controller::flashToast(
            $request,
            'info',
            $nextActive ? 'Integrasi Diaktifkan' : 'Integrasi Dinonaktifkan',
            sprintf('Konektor "%s" sekarang berstatus %s.', $integration->name, $nextActive ? 'Aktif' : 'Nonaktif')
        );

        return back();
    }

    /**
     * Test connectivity of an integration endpoint with SSRF & redirect protection (`POST /integrations/{integration}/test`).
     */
    public function test(Request $request, Integration $integration, UrlSafetyValidator $urlValidator): JsonResponse|RedirectResponse
    {
        Gate::authorize('test', $integration);

        $endpoint = trim((string) ($integration->endpoint_url ?? ''));
        if ($endpoint === '') {
            $message = 'Endpoint URL belum diisi pada integrasi ini.';
            $integration->update([
                'last_status' => 'error',
                'last_tested_at' => now(),
                'last_error' => $message,
            ]);

            if ($request->expectsJson()) {
                return response()->json(['success' => false, 'message' => $message], 422);
            }

            WorkspaceV3Controller::flashToast($request, 'error', 'Tes Koneksi Gagal', $message);

            return back();
        }

        try {
            $urlValidator->assertSafeOrFail($endpoint);
        } catch (Throwable $e) {
            $message = $e->getMessage();
            $integration->update([
                'last_status' => 'error',
                'last_tested_at' => now(),
                'last_error' => $message,
            ]);

            if ($request->expectsJson()) {
                return response()->json(['success' => false, 'message' => $message], 422);
            }

            WorkspaceV3Controller::flashToast($request, 'error', 'URL Diblokir', $message);

            return back();
        }

        $timeout = max(1, min(30, (int) ($integration->config['timeout_seconds'] ?? 5)));
        $payload = [
            'event' => 'sparc.integration.ping',
            'integration' => $integration->slug,
            'timestamp' => now()->toIso8601String(),
        ];

        $client = Http::timeout($timeout)
            ->connectTimeout(min(3, $timeout))
            ->withoutRedirecting()
            ->acceptJson();

        $customHeaders = is_array($integration->headers) ? Integration::sanitizeHeaders($integration->headers) : [];
        if ($customHeaders !== []) {
            $client = $client->withHeaders($customHeaders);
        }

        $apiKey = (string) ($integration->api_key ?? '');
        if ($integration->auth_type === 'bearer' && $apiKey !== '') {
            $client = $client->withToken($apiKey);
        } elseif ($integration->auth_type === 'api_key' && $apiKey !== '') {
            $headerName = (string) ($integration->config['api_key_header'] ?? 'X-API-Key');
            if (preg_match('/^[A-Za-z0-9-]+$/', $headerName) === 1) {
                $client = $client->withHeaders([$headerName => $apiKey]);
            }
        } elseif ($integration->auth_type === 'basic' && $apiKey !== '') {
            $client = $client->withHeaders(['Authorization' => 'Basic '.base64_encode($apiKey)]);
        }

        $webhookSecret = (string) ($integration->webhook_secret ?? '');
        if ($webhookSecret !== '') {
            $encoded = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?: '{}';
            $client = $client->withHeaders([
                'X-SPARC-Signature' => 'sha256='.hash_hmac('sha256', $encoded, $webhookSecret),
            ]);
        }

        $start = microtime(true);
        try {
            $method = in_array($integration->provider, ['webhook', 'slack', 'discord'], true) ? 'post' : 'get';
            $response = $method === 'post'
                ? $client->post($endpoint, $payload)
                : $client->get($endpoint);
            $latencyMs = (int) round((microtime(true) - $start) * 1000);

            if ($response->successful()) {
                $integration->update([
                    'last_status' => 'connected',
                    'last_tested_at' => now(),
                    'last_error' => null,
                ]);
                $msg = sprintf('Koneksi berhasil (HTTP %d, %d ms).', $response->status(), $latencyMs);

                if ($request->expectsJson()) {
                    return response()->json([
                        'success' => true,
                        'message' => $msg,
                        'integration' => $integration->fresh()?->toSafePayload(),
                    ]);
                }

                WorkspaceV3Controller::flashToast($request, 'success', 'Koneksi Integrasi Berhasil', $msg);

                return back();
            }

            $msg = sprintf('Endpoint merespons dengan HTTP %d.', $response->status());
            $integration->update([
                'last_status' => 'error',
                'last_tested_at' => now(),
                'last_error' => $msg,
            ]);

            if ($request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'message' => $msg,
                    'integration' => $integration->fresh()?->toSafePayload(),
                ], 422);
            }

            WorkspaceV3Controller::flashToast($request, 'error', 'Tes Koneksi Gagal', $msg);

            return back();
        } catch (Throwable $e) {
            report($e);
            $safeMsg = 'Tidak dapat menghubungi endpoint integrasi. Periksa URL, firewall, atau sertifikat TLS.';
            $integration->update([
                'last_status' => 'error',
                'last_tested_at' => now(),
                'last_error' => $safeMsg,
            ]);

            if ($request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'message' => $safeMsg,
                    'integration' => $integration->fresh()?->toSafePayload(),
                ], 422);
            }

            WorkspaceV3Controller::flashToast($request, 'error', 'Tes Koneksi Gagal', $safeMsg);

            return back();
        }
    }

    /**
     * Delete an integration (`DELETE /integrations/{integration}`).
     */
    public function destroy(Request $request, Integration $integration): RedirectResponse
    {
        Gate::authorize('delete', $integration);

        $name = $integration->name;
        $integration->delete();

        WorkspaceV3Controller::flashToast(
            $request,
            'info',
            'Integrasi Dihapus',
            sprintf('Konektor "%s" telah dihapus.', $name)
        );

        return back();
    }

    private function cleanSecretInput(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }

        $trimmed = trim($value);
        if ($trimmed === '' || str_starts_with($trimmed, '••••')) {
            return null;
        }

        return $trimmed;
    }
}
