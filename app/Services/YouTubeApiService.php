<?php

namespace App\Services;

use App\Models\ContentItem;
use App\Models\YouTubeConnection;
use App\Models\YouTubeSchedule;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;

class YouTubeApiService
{
    public const SCOPE_READONLY = 'https://www.googleapis.com/auth/youtube.readonly';

    public const SCOPE_ANALYTICS = 'https://www.googleapis.com/auth/yt-analytics.readonly';

    public const SCOPE_UPLOAD = 'https://www.googleapis.com/auth/youtube.upload';

    /**
     * Full recommended Google OAuth scopes for SPARC YouTube integration.
     *
     * @var array<int, string>
     */
    public const FULL_OAUTH_SCOPES = [
        self::SCOPE_READONLY,
        self::SCOPE_ANALYTICS,
        self::SCOPE_UPLOAD,
    ];

    public const OAUTH_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

    public const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';

    public const OAUTH_TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';

    public const OAUTH_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

    public const DATA_API_BASE = 'https://www.googleapis.com/youtube/v3';

    public const UPLOAD_API_BASE = 'https://www.googleapis.com/upload/youtube/v3';

    public const ANALYTICS_API_BASE = 'https://youtubeanalytics.googleapis.com/v2';

    public const DAILY_QUOTA_LIMIT = 10000;

    protected const UPLOAD_CHUNK_BYTES = 8388608; // 8 MiB (multiple of 256 KiB per Google Resumable Upload spec)

    public function __construct(
        protected ?string $overrideAccessToken = null,
        protected ?string $overrideChannelId = null,
    ) {}

    /**
     * Resolve effective Google OAuth Client ID, Secret, and Redirect URI.
     *
     * @return array{client_id: string, client_secret: string, redirect_uri: string}
     */
    public function resolveAppCredentials(): array
    {
        return [
            'client_id' => trim((string) config('services.youtube.client_id', '')),
            'client_secret' => trim((string) config('services.youtube.client_secret', '')),
            'redirect_uri' => $this->resolveRedirectUri(),
        ];
    }

    /**
     * Resolve OAuth callback URI from config or named route.
     */
    public function resolveRedirectUri(): string
    {
        $configured = trim((string) config('services.youtube.redirect_uri', ''));
        if ($configured !== '') {
            return $configured;
        }

        try {
            return route('settings.youtube.oauth.callback');
        } catch (\Throwable) {
            return rtrim((string) config('app.url', 'http://localhost:8000'), '/').'/settings/youtube/oauth/callback';
        }
    }

    /**
     * Check whether Google OAuth Client ID and Client Secret are configured.
     */
    public function isOAuthConfigured(): bool
    {
        $creds = $this->resolveAppCredentials();

        return $creds['client_id'] !== '' && $creds['client_secret'] !== '';
    }

    /**
     * Check whether an active YouTube channel connection is ready for API calls.
     */
    public function isConfigured(): bool
    {
        if ($this->overrideAccessToken !== null && $this->overrideAccessToken !== '') {
            return true;
        }

        try {
            if (! Schema::hasTable('youtube_connections')) {
                return false;
            }

            $conn = YouTubeConnection::current();

            return (bool) $conn->connected
                && ! empty($conn->channel_id)
                && (! empty($conn->access_token) || ! empty($conn->refresh_token));
        } catch (\Throwable) {
            return false;
        }
    }

    /**
     * Resolve requested Google OAuth scopes from DB or config.
     *
     * @return array<int, string>
     */
    public function resolveRequestedScopes(): array
    {
        try {
            if (Schema::hasTable('youtube_connections')) {
                $conn = YouTubeConnection::current();
                if (is_array($conn->requested_scopes) && ! empty($conn->requested_scopes)) {
                    $valid = array_values(array_intersect($conn->requested_scopes, self::FULL_OAUTH_SCOPES));

                    return array_values(array_unique(array_merge([self::SCOPE_READONLY], $valid)));
                }
            }
        } catch (\Throwable) {
            // Fallback to config
        }

        $configured = (string) config('services.youtube.oauth_scopes', implode(' ', self::FULL_OAUTH_SCOPES));
        $parsed = array_values(array_filter(array_map('trim', preg_split('/[\s,]+/', $configured) ?: [])));
        $valid = array_values(array_intersect($parsed, self::FULL_OAUTH_SCOPES));

        return ! empty($valid) ? array_values(array_unique(array_merge([self::SCOPE_READONLY], $valid))) : self::FULL_OAUTH_SCOPES;
    }

    /**
     * Map Google/YouTube OAuth scopes into workspace capability flags.
     *
     * @param  array<int, string>  $scopes
     * @return array{basic: bool, analytics: bool, upload: bool}
     */
    public static function mapCapabilitiesFromScopes(array $scopes): array
    {
        return [
            'basic' => in_array(self::SCOPE_READONLY, $scopes, true)
                || in_array('https://www.googleapis.com/auth/youtube', $scopes, true)
                || in_array('https://www.googleapis.com/auth/youtube.force-ssl', $scopes, true),
            'analytics' => in_array(self::SCOPE_ANALYTICS, $scopes, true),
            'upload' => in_array(self::SCOPE_UPLOAD, $scopes, true)
                || in_array('https://www.googleapis.com/auth/youtube', $scopes, true)
                || in_array('https://www.googleapis.com/auth/youtube.force-ssl', $scopes, true),
        ];
    }

    /**
     * Build Google OAuth 2.0 consent redirect URL.
     *
     * @param  array<int, string>|null  $overrideScopes
     */
    public function buildOAuthUrl(string $state, ?array $overrideScopes = null): string
    {
        $creds = $this->resolveAppCredentials();
        $scopes = ! empty($overrideScopes) ? $overrideScopes : $this->resolveRequestedScopes();
        $scopes = array_values(array_unique(array_merge([self::SCOPE_READONLY], $scopes)));

        $params = http_build_query([
            'client_id' => $creds['client_id'],
            'redirect_uri' => $creds['redirect_uri'],
            'response_type' => 'code',
            'scope' => implode(' ', $scopes),
            'access_type' => 'offline',
            'prompt' => 'consent',
            'include_granted_scopes' => 'true',
            'state' => $state,
        ]);

        return self::OAUTH_AUTH_URL.'?'.$params;
    }

    /**
     * Exchange OAuth authorization code for access_token & refresh_token.
     *
     * @return array{success: bool, access_token?: string, refresh_token?: string, expires_in?: int, scopes?: array<int, string>, error?: string}
     */
    public function exchangeCodeForTokens(string $code): array
    {
        $started = microtime(true);
        $creds = $this->resolveAppCredentials();

        if ($creds['client_id'] === '' || $creds['client_secret'] === '') {
            return [
                'success' => false,
                'error' => 'Google Client ID dan Client Secret belum dikonfigurasi.',
            ];
        }

        try {
            $response = Http::asForm()->timeout(20)->acceptJson()->post(self::OAUTH_TOKEN_URL, [
                'code' => $code,
                'client_id' => $creds['client_id'],
                'client_secret' => $creds['client_secret'],
                'redirect_uri' => $creds['redirect_uri'],
                'grant_type' => 'authorization_code',
            ]);

            if (! $response->successful()) {
                $errMsg = (string) ($response->json('error_description') ?: $response->json('error') ?: 'Gagal menukar authorization code Google.');
                $this->appendSyncLog('oauth_exchange', 'error', $started, $errMsg);

                return [
                    'success' => false,
                    'error' => $errMsg,
                ];
            }

            $accessToken = (string) $response->json('access_token', '');
            $refreshToken = (string) $response->json('refresh_token', '');
            $expiresIn = max(60, (int) $response->json('expires_in', 3600));
            $scopeRaw = trim((string) $response->json('scope', ''));
            $scopes = $scopeRaw !== '' ? array_values(array_filter(preg_split('/\s+/', $scopeRaw) ?: [])) : [];

            if ($accessToken === '') {
                return [
                    'success' => false,
                    'error' => 'Google tidak mengembalikan access token yang valid.',
                ];
            }

            if (Schema::hasTable('youtube_connections')) {
                $conn = YouTubeConnection::current();
                $updates = [
                    'access_token' => $accessToken,
                    'token_expires_at' => now()->addSeconds($expiresIn),
                    'token_refreshed_at' => now(),
                ];
                if ($refreshToken !== '') {
                    $updates['refresh_token'] = $refreshToken;
                }
                if ($scopes !== []) {
                    $updates['granted_scopes'] = $scopes;
                }
                $conn->update($updates);
            }

            $this->appendSyncLog('oauth_exchange', 'success', $started, 'Token Google OAuth 2.0 berhasil diperoleh.');

            return [
                'success' => true,
                'access_token' => $accessToken,
                'refresh_token' => $refreshToken,
                'expires_in' => $expiresIn,
                'scopes' => $scopes,
            ];
        } catch (\Throwable $e) {
            $this->appendSyncLog('oauth_exchange', 'error', $started, $e->getMessage());

            return [
                'success' => false,
                'error' => 'Gagal menghubungi server Google OAuth: '.$e->getMessage(),
            ];
        }
    }

    /**
     * Refresh short-lived Google access token using the stored refresh_token.
     *
     * @return array{success: bool, access_token?: string, expires_in?: int, error?: string}
     */
    public function refreshAccessToken(): array
    {
        $started = microtime(true);
        $creds = $this->resolveAppCredentials();

        if (! Schema::hasTable('youtube_connections')) {
            return ['success' => false, 'error' => 'Tabel koneksi YouTube belum tersedia.'];
        }

        $conn = YouTubeConnection::current();
        $refreshToken = trim((string) ($conn->refresh_token ?? ''));

        if ($refreshToken === '') {
            return [
                'success' => false,
                'error' => 'Refresh token Google belum tersedia. Lakukan otorisasi ulang melalui Google OAuth.',
            ];
        }

        if ($creds['client_id'] === '' || $creds['client_secret'] === '') {
            return [
                'success' => false,
                'error' => 'Google Client ID atau Client Secret belum dikonfigurasi.',
            ];
        }

        try {
            $response = Http::asForm()->timeout(20)->acceptJson()->post(self::OAUTH_TOKEN_URL, [
                'client_id' => $creds['client_id'],
                'client_secret' => $creds['client_secret'],
                'refresh_token' => $refreshToken,
                'grant_type' => 'refresh_token',
            ]);

            if (! $response->successful()) {
                $errMsg = (string) ($response->json('error_description') ?: $response->json('error') ?: 'Gagal memperbarui access token Google.');
                $this->appendSyncLog('token_refresh', 'error', $started, $errMsg);

                return [
                    'success' => false,
                    'error' => $errMsg,
                ];
            }

            $accessToken = (string) $response->json('access_token', '');
            $expiresIn = max(60, (int) $response->json('expires_in', 3600));
            $scopeRaw = trim((string) $response->json('scope', ''));
            $scopes = $scopeRaw !== '' ? array_values(array_filter(preg_split('/\s+/', $scopeRaw) ?: [])) : [];

            $updates = [
                'access_token' => $accessToken,
                'token_expires_at' => now()->addSeconds($expiresIn),
                'token_refreshed_at' => now(),
                'last_tested_at' => now(),
            ];
            if ($scopes !== []) {
                $updates['granted_scopes'] = $scopes;
            }
            $conn->update($updates);

            $this->appendSyncLog('token_refresh', 'success', $started, 'Access token Google berhasil diperbarui.');

            return [
                'success' => true,
                'access_token' => $accessToken,
                'expires_in' => $expiresIn,
            ];
        } catch (\Throwable $e) {
            $this->appendSyncLog('token_refresh', 'error', $started, $e->getMessage());

            return [
                'success' => false,
                'error' => 'Gagal memperbarui token Google: '.$e->getMessage(),
            ];
        }
    }

    /**
     * Ensure an unexpired Google access token is returned, refreshing automatically if expiring within 5 minutes.
     */
    public function ensureValidAccessToken(bool $forceRefresh = false): ?string
    {
        if (! $forceRefresh && $this->overrideAccessToken !== null && $this->overrideAccessToken !== '') {
            return $this->overrideAccessToken;
        }

        if (! Schema::hasTable('youtube_connections')) {
            return null;
        }

        $conn = YouTubeConnection::current();
        $currentToken = trim((string) ($conn->access_token ?? ''));

        if (
            ! $forceRefresh
            && $currentToken !== ''
            && $conn->token_expires_at !== null
            && $conn->token_expires_at->gt(now()->addMinutes(5))
        ) {
            return $currentToken;
        }

        if (! empty($conn->refresh_token)) {
            $refreshed = $this->refreshAccessToken();
            if ($refreshed['success'] && ! empty($refreshed['access_token'])) {
                return (string) $refreshed['access_token'];
            }
        }

        return $currentToken !== '' ? $currentToken : null;
    }

    /**
     * Inspect active token scopes using Google's tokeninfo endpoint.
     *
     * @return array{success: bool, granted: array<int, string>, capabilities: array{basic: bool, analytics: bool, upload: bool}, error?: string}
     */
    public function inspectTokenScopes(?string $accessToken = null): array
    {
        $started = microtime(true);
        $token = $accessToken ?: $this->ensureValidAccessToken();
        $emptyCaps = ['basic' => false, 'analytics' => false, 'upload' => false];

        if (empty($token)) {
            return [
                'success' => false,
                'granted' => [],
                'capabilities' => $emptyCaps,
                'error' => 'Access token belum tersedia.',
            ];
        }

        try {
            $response = Http::timeout(15)->acceptJson()->get(self::OAUTH_TOKENINFO_URL, [
                'access_token' => $token,
            ]);

            if (! $response->successful()) {
                return [
                    'success' => false,
                    'granted' => [],
                    'capabilities' => $emptyCaps,
                    'error' => (string) ($response->json('error_description') ?: 'Token Google tidak valid.'),
                ];
            }

            $scopeRaw = trim((string) $response->json('scope', ''));
            $granted = $scopeRaw !== '' ? array_values(array_filter(preg_split('/\s+/', $scopeRaw) ?: [])) : [];

            if (Schema::hasTable('youtube_connections') && $granted !== []) {
                YouTubeConnection::current()->update([
                    'granted_scopes' => array_values(array_unique($granted)),
                    'last_tested_at' => now(),
                ]);
            }

            $this->appendSyncLog('tokeninfo', 'success', $started, sprintf('%d izin Google OAuth terverifikasi.', count($granted)));

            return [
                'success' => true,
                'granted' => $granted,
                'capabilities' => self::mapCapabilitiesFromScopes($granted),
            ];
        } catch (\Throwable $e) {
            return [
                'success' => false,
                'granted' => [],
                'capabilities' => $emptyCaps,
                'error' => $e->getMessage(),
            ];
        }
    }

    /**
     * Best-effort revocation of Google OAuth token when disconnecting.
     */
    public function revokeToken(): bool
    {
        if (! Schema::hasTable('youtube_connections')) {
            return false;
        }

        $conn = YouTubeConnection::current();
        $token = trim((string) ($conn->refresh_token ?: $conn->access_token ?: ''));
        if ($token === '') {
            return false;
        }

        try {
            $response = Http::asForm()->timeout(10)->post(self::OAUTH_REVOKE_URL, [
                'token' => $token,
            ]);

            return $response->successful();
        } catch (\Throwable) {
            return false;
        }
    }

    /**
     * Discover all YouTube channels owned/managed by the authenticated Google account.
     *
     * @return array{success: bool, channels: array<int, array<string, mixed>>, error?: string}
     */
    public function fetchMyChannels(?string $accessToken = null): array
    {
        $started = microtime(true);
        $token = $accessToken ?: $this->ensureValidAccessToken();

        if (empty($token)) {
            return [
                'success' => false,
                'channels' => [],
                'error' => 'Token akses Google belum tersedia.',
            ];
        }

        try {
            $response = $this->googleHttp($token)->get(self::DATA_API_BASE.'/channels', [
                'part' => 'snippet,statistics,contentDetails',
                'mine' => 'true',
                'maxResults' => 50,
            ]);

            $this->recordQuotaUnits(1, 'channels.list');

            if (! $response->successful()) {
                $err = $this->extractGoogleError($response->json(), 'Gagal membaca daftar channel YouTube.');
                $this->appendSyncLog('channels_discover', 'error', $started, $err);

                return [
                    'success' => false,
                    'channels' => [],
                    'error' => $err,
                ];
            }

            /** @var array<int, array<string, mixed>> $items */
            $items = $response->json('items', []);
            $channels = [];

            foreach ($items as $item) {
                $snippet = is_array($item['snippet'] ?? null) ? $item['snippet'] : [];
                $stats = is_array($item['statistics'] ?? null) ? $item['statistics'] : [];
                $details = is_array($item['contentDetails'] ?? null) ? $item['contentDetails'] : [];
                $thumbs = is_array($snippet['thumbnails'] ?? null) ? $snippet['thumbnails'] : [];

                $channels[] = [
                    'channelId' => (string) ($item['id'] ?? ''),
                    'title' => (string) ($snippet['title'] ?? 'Channel YouTube'),
                    'customUrl' => (string) ($snippet['customUrl'] ?? ''),
                    'description' => (string) ($snippet['description'] ?? ''),
                    'thumbnailUrl' => (string) ($thumbs['high']['url'] ?? $thumbs['medium']['url'] ?? $thumbs['default']['url'] ?? ''),
                    'uploadsPlaylistId' => (string) ($details['relatedPlaylists']['uploads'] ?? ''),
                    'publishedAt' => self::parsePublishedDateString($snippet['publishedAt'] ?? null),
                    'subscriberCount' => isset($stats['subscriberCount']) ? (int) $stats['subscriberCount'] : null,
                    'viewCount' => isset($stats['viewCount']) ? (int) $stats['viewCount'] : null,
                    'videoCount' => isset($stats['videoCount']) ? (int) $stats['videoCount'] : null,
                ];
            }

            $this->appendSyncLog('channels_discover', 'success', $started, sprintf('%d channel YouTube ditemukan.', count($channels)));

            return [
                'success' => true,
                'channels' => $channels,
            ];
        } catch (\Throwable $e) {
            $this->appendSyncLog('channels_discover', 'error', $started, $e->getMessage());

            return [
                'success' => false,
                'channels' => [],
                'error' => $e->getMessage(),
            ];
        }
    }

    /**
     * Parse an ISO-8601 timestamp string into a `YYYY-MM-DD` date string (Asia/Jakarta).
     */
    public static function parsePublishedDateString(mixed $raw): ?string
    {
        if (! is_string($raw) || trim($raw) === '') {
            return null;
        }

        try {
            return Carbon::parse($raw)->timezone('Asia/Jakarta')->toDateString();
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Resolve a normalized YouTube Analytics date window from preset or custom `YYYY-MM-DD` range.
     *
     * @return array{preset: string, start_date: string, end_date: string, period_days: int, granularity: string, period_label: string, short_label: string}
     */
    public static function resolveAnalyticsDateWindow(
        int $defaultDays = 28,
        ?string $datePreset = null,
        ?string $dateFrom = null,
        ?string $dateTo = null,
        ?string $channelPublishedAt = null,
    ): array {
        $today = now();
        $todayStr = $today->toDateString();
        $preset = strtolower(trim((string) $datePreset));

        if ($preset === '' && (($dateFrom !== null && trim($dateFrom) !== '') || ($dateTo !== null && trim($dateTo) !== ''))) {
            $preset = 'custom';
        }

        if ($preset === 'custom') {
            $rawFrom = trim((string) $dateFrom);
            $rawTo = trim((string) $dateTo);
            $validFrom = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawFrom) === 1 ? Carbon::parse($rawFrom)->startOfDay() : null;
            $validTo = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawTo) === 1 ? Carbon::parse($rawTo)->startOfDay() : null;

            if ($validFrom !== null || $validTo !== null) {
                $end = $validTo ?? $today->copy()->startOfDay();
                if ($end->greaterThan($today->copy()->startOfDay())) {
                    $end = $today->copy()->startOfDay();
                }
                $start = $validFrom ?? $end->copy()->subDays(max(1, $defaultDays - 1));
                if ($start->greaterThan($end)) {
                    [$start, $end] = [$end, $start];
                }
                $periodDays = (int) $start->diffInDays($end) + 1;
                $startFmt = $start->format('d M Y');
                $endFmt = $end->format('d M Y');
                $shortFmt = $start->year === $end->year
                    ? $start->format('d M').' – '.$end->format('d M Y')
                    : $startFmt.' – '.$endFmt;

                return [
                    'preset' => 'custom',
                    'start_date' => $start->toDateString(),
                    'end_date' => $end->toDateString(),
                    'period_days' => max(1, $periodDays),
                    'granularity' => $periodDays > 400 ? 'month' : 'day',
                    'period_label' => $startFmt === $endFmt ? $startFmt : "{$startFmt} – {$endFmt}",
                    'short_label' => $startFmt === $endFmt ? $startFmt : $shortFmt,
                ];
            }

            $preset = '';
        }

        if ($preset === '') {
            $preset = match ($defaultDays) {
                7 => 'last_7d',
                90 => 'last_90d',
                365 => 'last_365d',
                default => 'last_28d',
            };
        }

        if ($preset === 'lifetime') {
            $end = $today->copy()->startOfDay();
            $parsedPub = $channelPublishedAt && preg_match('/^\d{4}-\d{2}-\d{2}$/', $channelPublishedAt) === 1
                ? Carbon::parse($channelPublishedAt)->startOfDay()
                : null;
            if ($parsedPub !== null && $parsedPub->lessThanOrEqualTo($end) && $parsedPub->greaterThanOrEqualTo(Carbon::parse('2005-02-14'))) {
                $start = $parsedPub;
            } else {
                $start = Carbon::parse('2015-01-01')->startOfDay();
            }
            $periodDays = max(1, (int) $start->diffInDays($end) + 1);

            return [
                'preset' => 'lifetime',
                'start_date' => $start->toDateString(),
                'end_date' => $todayStr,
                'period_days' => $periodDays,
                'granularity' => $periodDays > 400 ? 'month' : 'day',
                'period_label' => 'Semua Waktu',
                'short_label' => 'Semua Waktu',
            ];
        }

        [$days, $periodLabel, $shortLabel, $normalizedPreset] = match ($preset) {
            'last_7d' => [7, '7 Hari Terakhir', '7 Hari', 'last_7d'],
            'last_90d' => [90, '90 Hari Terakhir', '90 Hari', 'last_90d'],
            'last_365d' => [365, '1 Tahun Terakhir', '1 Tahun', 'last_365d'],
            'last_28d' => [28, '28 Hari Terakhir', '28 Hari', 'last_28d'],
            default => [max(1, $defaultDays), "{$defaultDays} Hari Terakhir", "{$defaultDays} Hari", 'last_28d'],
        };

        $startDate = $today->copy()->subDays(max(1, $days - 1))->toDateString();

        return [
            'preset' => $normalizedPreset,
            'start_date' => $startDate,
            'end_date' => $todayStr,
            'period_days' => $days,
            'granularity' => $days > 400 ? 'month' : 'day',
            'period_label' => $periodLabel,
            'short_label' => $shortLabel,
        ];
    }

    /**
     * Synchronize channel profile statistics and YouTube Analytics summary + daily series for the selected date window.
     *
     * @return array{success: bool, insights?: array<string, mixed>, warning?: string, error?: string}
     */
    public function syncChannelProfileAndAnalytics(
        int $days = 28,
        ?string $dateFrom = null,
        ?string $dateTo = null,
        ?string $datePreset = null,
    ): array {
        $started = microtime(true);
        $token = $this->ensureValidAccessToken();

        if (empty($token)) {
            return ['success' => false, 'error' => 'Koneksi YouTube belum terotorisasi atau token kedaluwarsa.'];
        }

        $conn = YouTubeConnection::current();
        $channelId = $this->overrideChannelId ?: (string) ($conn->channel_id ?? '');

        try {
            $params = ['part' => 'snippet,statistics,contentDetails'];
            if ($channelId !== '') {
                $params['id'] = $channelId;
            } else {
                $params['mine'] = 'true';
            }

            $chanResp = $this->googleHttp($token)->get(self::DATA_API_BASE.'/channels', $params);
            $this->recordQuotaUnits(1, 'channels.list');

            if (! $chanResp->successful()) {
                $err = $this->extractGoogleError($chanResp->json(), 'Gagal menyinkronkan profil channel YouTube.');
                $this->appendSyncLog('sync_profile', 'error', $started, $err);

                return ['success' => false, 'error' => $err];
            }

            $channelItem = $chanResp->json('items.0');
            if (! is_array($channelItem)) {
                return ['success' => false, 'error' => 'Channel YouTube tidak ditemukan pada akun Google ini.'];
            }

            $snippet = is_array($channelItem['snippet'] ?? null) ? $channelItem['snippet'] : [];
            $stats = is_array($channelItem['statistics'] ?? null) ? $channelItem['statistics'] : [];
            $details = is_array($channelItem['contentDetails'] ?? null) ? $channelItem['contentDetails'] : [];
            $thumbs = is_array($snippet['thumbnails'] ?? null) ? $snippet['thumbnails'] : [];

            $resolvedChannelId = (string) ($channelItem['id'] ?? $channelId);
            $resolvedPublishedAt = self::parsePublishedDateString($snippet['publishedAt'] ?? null)
                ?? $conn->channel_published_at?->toDateString();
            $updates = [
                'channel_id' => $resolvedChannelId,
                'channel_title' => (string) ($snippet['title'] ?? $conn->channel_title ?? ''),
                'custom_url' => (string) ($snippet['customUrl'] ?? $conn->custom_url ?? ''),
                'description' => (string) ($snippet['description'] ?? $conn->description ?? ''),
                'thumbnail_url' => (string) ($thumbs['high']['url'] ?? $thumbs['medium']['url'] ?? $thumbs['default']['url'] ?? $conn->thumbnail_url ?? ''),
                'uploads_playlist_id' => (string) ($details['relatedPlaylists']['uploads'] ?? $conn->uploads_playlist_id ?? ''),
                'channel_published_at' => $resolvedPublishedAt,
                'subscriber_count' => isset($stats['subscriberCount']) ? (int) $stats['subscriberCount'] : $conn->subscriber_count,
                'view_count' => isset($stats['viewCount']) ? (int) $stats['viewCount'] : $conn->view_count,
                'video_count' => isset($stats['videoCount']) ? (int) $stats['videoCount'] : $conn->video_count,
                'last_synced_at' => now(),
                'last_tested_at' => now(),
            ];

            $warning = null;
            $insights = is_array($conn->channel_insights) ? $conn->channel_insights : [];
            $effectiveScopes = ! empty($conn->granted_scopes) ? $conn->granted_scopes : $this->resolveRequestedScopes();
            $caps = self::mapCapabilitiesFromScopes($effectiveScopes);

            if ($caps['analytics']) {
                $window = self::resolveAnalyticsDateWindow($days, $datePreset, $dateFrom, $dateTo, $resolvedPublishedAt);
                $startDate = $window['start_date'];
                $endDate = $window['end_date'];
                $granularity = $window['granularity'];

                $summaryResp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                    'ids' => 'channel==MINE',
                    'startDate' => $startDate,
                    'endDate' => $endDate,
                    'metrics' => 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares',
                ]);

                if ($summaryResp->successful()) {
                    $parsedSummary = $this->parseAnalyticsSingleRow($summaryResp->json());

                    // YouTube Analytics API v2 requires 1st-of-month bounds when dimensions=month
                    $seriesStart = $granularity === 'month'
                        ? Carbon::parse($startDate)->startOfMonth()->toDateString()
                        : $startDate;
                    $seriesEnd = $granularity === 'month'
                        ? Carbon::parse($endDate)->startOfMonth()->toDateString()
                        : $endDate;
                    if ($seriesStart > $seriesEnd) {
                        $seriesStart = $seriesEnd;
                    }

                    $seriesResp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                        'ids' => 'channel==MINE',
                        'startDate' => $seriesStart,
                        'endDate' => $seriesEnd,
                        'dimensions' => $granularity,
                        'metrics' => 'views,estimatedMinutesWatched,likes,comments,shares,subscribersGained',
                        'sort' => $granularity,
                        'maxResults' => max(200, min(2000, $granularity === 'month' ? 240 : $window['period_days'] + 10)),
                    ]);

                    $seriesRows = $seriesResp->successful() ? $this->parseAnalyticsKeyedRows($seriesResp->json()) : [];
                    $dailyMapped = array_map(static fn (array $r): array => [
                        'date' => (string) ($r[$granularity] ?? $r['day'] ?? $r['month'] ?? ''),
                        'views' => (int) ($r['views'] ?? 0),
                        'estimated_minutes_watched' => (int) ($r['estimatedMinutesWatched'] ?? 0),
                        'likes' => (int) ($r['likes'] ?? 0),
                        'comments' => (int) ($r['comments'] ?? 0),
                        'shares' => (int) ($r['shares'] ?? 0),
                        'subscribers_gained' => (int) ($r['subscribersGained'] ?? 0),
                    ], $seriesRows);

                    $lastSeriesEntry = $dailyMapped !== [] ? $dailyMapped[count($dailyMapped) - 1] : null;
                    $minutesWatched = (int) round((float) ($parsedSummary['estimatedMinutesWatched'] ?? 0));
                    $subGained = (int) ($parsedSummary['subscribersGained'] ?? 0);
                    $subLost = (int) ($parsedSummary['subscribersLost'] ?? 0);

                    $insights = [
                        'views_28d' => (int) ($parsedSummary['views'] ?? 0),
                        'estimated_minutes_watched_28d' => $minutesWatched,
                        'watch_time_hours_28d' => round($minutesWatched / 60, 1),
                        'avg_view_duration_seconds' => round((float) ($parsedSummary['averageViewDuration'] ?? 0), 1),
                        'avg_view_percentage' => round((float) ($parsedSummary['averageViewPercentage'] ?? 0), 1),
                        'subscribers_gained_28d' => $subGained,
                        'subscribers_lost_28d' => $subLost,
                        'net_subscribers_28d' => $subGained - $subLost,
                        'likes_28d' => (int) ($parsedSummary['likes'] ?? 0),
                        'comments_28d' => (int) ($parsedSummary['comments'] ?? 0),
                        'shares_28d' => (int) ($parsedSummary['shares'] ?? 0),
                        'daily' => $dailyMapped,
                        'granularity' => $granularity,
                        'last_final_date' => is_array($lastSeriesEntry) ? ($lastSeriesEntry['date'] ?? null) : null,
                        'period_days' => $window['period_days'],
                        'date_preset' => $window['preset'],
                        'date_from' => $startDate,
                        'date_to' => $endDate,
                        'period_label' => $window['period_label'],
                        'short_label' => $window['short_label'],
                        'synced_at' => now()->timezone('Asia/Jakarta')->format('d M Y, H:i').' WIB',
                    ];
                    $updates['channel_insights'] = $insights;
                } else {
                    $warning = $this->extractGoogleError($summaryResp->json(), 'Data YouTube Analytics untuk periode terpilih belum tersedia.');
                }
            }

            $conn->update($updates);
            $this->appendSyncLog(
                'sync_profile',
                'success',
                $started,
                sprintf('Profil channel %s diperbarui.%s', $updates['channel_title'], $warning ? ' Catatan: '.$warning : '')
            );

            return [
                'success' => true,
                'insights' => $insights,
                ...($warning ? ['warning' => $warning] : []),
            ];
        } catch (\Throwable $e) {
            $this->appendSyncLog('sync_profile', 'error', $started, $e->getMessage());

            return ['success' => false, 'error' => $e->getMessage()];
        }
    }

    /**
     * Synchronize audience demographics (age/gender, top countries) & traffic sources for the selected date window.
     *
     * @return array{success: bool, demographics?: array<string, mixed>, traffic_sources?: array<string, mixed>, error?: string}
     */
    public function syncDemographicsAndTraffic(
        int $days = 90,
        ?string $dateFrom = null,
        ?string $dateTo = null,
        ?string $datePreset = null,
    ): array {
        $started = microtime(true);
        $token = $this->ensureValidAccessToken();

        if (empty($token)) {
            return ['success' => false, 'error' => 'Koneksi YouTube belum terotorisasi.'];
        }

        $conn = YouTubeConnection::current();
        $channelPubAt = $conn->channel_published_at?->toDateString();
        $window = self::resolveAnalyticsDateWindow(max(7, $days), $datePreset, $dateFrom, $dateTo, $channelPubAt);
        $startDate = $window['start_date'];
        $endDate = $window['end_date'];

        try {
            $ageGenderResp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                'ids' => 'channel==MINE',
                'startDate' => $startDate,
                'endDate' => $endDate,
                'dimensions' => 'ageGroup,gender',
                'metrics' => 'viewerPercentage',
                'sort' => 'ageGroup,gender',
            ]);

            if (! $ageGenderResp->successful()) {
                $err = $this->extractGoogleError($ageGenderResp->json(), 'Gagal menarik data demografi YouTube Analytics.');
                $this->appendSyncLog('sync_demographics', 'error', $started, $err);

                return ['success' => false, 'error' => $err];
            }

            $ageGenderRows = $this->parseAnalyticsKeyedRows($ageGenderResp->json());
            $ageGenderMap = [];
            $genderTotals = ['male' => 0.0, 'female' => 0.0, 'user_specified' => 0.0];

            foreach ($ageGenderRows as $row) {
                $age = (string) ($row['ageGroup'] ?? '');
                $gender = strtolower((string) ($row['gender'] ?? ''));
                $pct = round((float) ($row['viewerPercentage'] ?? 0), 2);
                if ($age === '' || $gender === '') {
                    continue;
                }
                $ageLabel = str_replace('age', '', $age);
                $genderPrefix = $gender === 'female' ? 'F' : ($gender === 'male' ? 'M' : 'U');
                $ageGenderMap["{$genderPrefix}.{$ageLabel}"] = $pct;

                if ($gender === 'male') {
                    $genderTotals['male'] = round($genderTotals['male'] + $pct, 1);
                } elseif ($gender === 'female') {
                    $genderTotals['female'] = round($genderTotals['female'] + $pct, 1);
                } else {
                    $genderTotals['user_specified'] = round($genderTotals['user_specified'] + $pct, 1);
                }
            }

            $countryResp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                'ids' => 'channel==MINE',
                'startDate' => $startDate,
                'endDate' => $endDate,
                'dimensions' => 'country',
                'metrics' => 'views,estimatedMinutesWatched',
                'sort' => '-views',
                'maxResults' => 10,
            ]);

            $topCountries = [];
            if ($countryResp->successful()) {
                foreach ($this->parseAnalyticsKeyedRows($countryResp->json()) as $row) {
                    $code = (string) ($row['country'] ?? '');
                    if ($code !== '') {
                        $topCountries[$code] = (int) ($row['views'] ?? 0);
                    }
                }
            }

            $trafficResp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                'ids' => 'channel==MINE',
                'startDate' => $startDate,
                'endDate' => $endDate,
                'dimensions' => 'insightTrafficSourceType',
                'metrics' => 'views,estimatedMinutesWatched',
                'sort' => '-views',
                'maxResults' => 12,
            ]);

            $trafficSources = [];
            $totalTrafficViews = 0;
            if ($trafficResp->successful()) {
                foreach ($this->parseAnalyticsKeyedRows($trafficResp->json()) as $row) {
                    $sourceType = (string) ($row['insightTrafficSourceType'] ?? '');
                    $views = (int) ($row['views'] ?? 0);
                    $minutes = (int) round((float) ($row['estimatedMinutesWatched'] ?? 0));
                    if ($sourceType === '') {
                        continue;
                    }
                    $totalTrafficViews += $views;
                    $trafficSources[] = [
                        'source' => $sourceType,
                        'label' => $this->formatTrafficSourceLabel($sourceType),
                        'views' => $views,
                        'watch_time_hours' => round($minutes / 60, 1),
                    ];
                }
            }

            $syncedAtWib = now()->timezone('Asia/Jakarta')->format('d M Y, H:i').' WIB';

            $demographicsData = [
                'age_gender' => $ageGenderMap,
                'gender_distribution' => $genderTotals,
                'top_countries' => $topCountries,
                'has_data' => $ageGenderMap !== [] || $topCountries !== [],
                'date_preset' => $window['preset'],
                'date_from' => $startDate,
                'date_to' => $endDate,
                'period_label' => $window['period_label'],
                'short_label' => $window['short_label'],
                'synced_at' => $syncedAtWib,
            ];

            $trafficData = [
                'sources' => $trafficSources,
                'total_views' => $totalTrafficViews,
                'has_data' => $trafficSources !== [],
                'date_preset' => $window['preset'],
                'date_from' => $startDate,
                'date_to' => $endDate,
                'period_label' => $window['period_label'],
                'short_label' => $window['short_label'],
                'synced_at' => $syncedAtWib,
            ];

            YouTubeConnection::current()->update([
                'demographics_data' => $demographicsData,
                'traffic_sources_data' => $trafficData,
            ]);

            $this->appendSyncLog('sync_demographics', 'success', $started, 'Demografi audiens dan sumber trafik YouTube diperbarui.');

            return [
                'success' => true,
                'demographics' => $demographicsData,
                'traffic_sources' => $trafficData,
            ];
        } catch (\Throwable $e) {
            $this->appendSyncLog('sync_demographics', 'error', $started, $e->getMessage());

            return ['success' => false, 'error' => $e->getMessage()];
        }
    }

    /**
     * Synchronize YouTube Studio extended breakdowns: device types, playback locations, and subscribed status.
     *
     * @return array{success: bool, extended?: array<string, mixed>, error?: string}
     */
    public function syncExtendedAnalytics(
        ?int $days = null,
        ?string $dateFrom = null,
        ?string $dateTo = null,
        ?string $datePreset = null,
    ): array {
        $started = microtime(true);
        $token = $this->ensureValidAccessToken();

        if (empty($token)) {
            return ['success' => false, 'error' => 'Koneksi YouTube belum terotorisasi.'];
        }

        $conn = YouTubeConnection::current();
        $existingInsights = is_array($conn->channel_insights) ? $conn->channel_insights : [];
        $resolvedPreset = $datePreset ?? ($existingInsights['date_preset'] ?? null);
        $resolvedFrom = $dateFrom ?? ($resolvedPreset === 'custom' ? ($existingInsights['date_from'] ?? null) : null);
        $resolvedTo = $dateTo ?? ($resolvedPreset === 'custom' ? ($existingInsights['date_to'] ?? null) : null);
        $channelPubAt = $conn->channel_published_at?->toDateString();

        $window = self::resolveAnalyticsDateWindow(max(7, $days ?? 28), $resolvedPreset, $resolvedFrom, $resolvedTo, $channelPubAt);
        $startDate = $window['start_date'];
        $endDate = $window['end_date'];

        try {
            $deviceResp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                'ids' => 'channel==MINE',
                'startDate' => $startDate,
                'endDate' => $endDate,
                'dimensions' => 'deviceType',
                'metrics' => 'views,estimatedMinutesWatched',
                'sort' => '-views',
                'maxResults' => 15,
            ]);

            if (! $deviceResp->successful()) {
                $err = $this->extractGoogleError($deviceResp->json(), 'Gagal menarik data perangkat YouTube Analytics.');
                $this->appendSyncLog('sync_extended_analytics', 'error', $started, $err);

                return ['success' => false, 'error' => $err];
            }

            $deviceTypes = [];
            foreach ($this->parseAnalyticsKeyedRows($deviceResp->json()) as $row) {
                $code = (string) ($row['deviceType'] ?? '');
                if ($code === '') {
                    continue;
                }
                $minutes = (float) ($row['estimatedMinutesWatched'] ?? 0);
                $deviceTypes[] = [
                    'device' => $code,
                    'label' => $this->formatDeviceTypeLabel($code),
                    'views' => (int) ($row['views'] ?? 0),
                    'watch_time_hours' => round($minutes / 60, 1),
                ];
            }

            $playbackResp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                'ids' => 'channel==MINE',
                'startDate' => $startDate,
                'endDate' => $endDate,
                'dimensions' => 'insightPlaybackLocationType',
                'metrics' => 'views,estimatedMinutesWatched',
                'sort' => '-views',
                'maxResults' => 15,
            ]);

            $playbackLocations = [];
            if ($playbackResp->successful()) {
                foreach ($this->parseAnalyticsKeyedRows($playbackResp->json()) as $row) {
                    $code = (string) ($row['insightPlaybackLocationType'] ?? '');
                    if ($code === '') {
                        continue;
                    }
                    $minutes = (float) ($row['estimatedMinutesWatched'] ?? 0);
                    $playbackLocations[] = [
                        'location' => $code,
                        'label' => $this->formatPlaybackLocationLabel($code),
                        'views' => (int) ($row['views'] ?? 0),
                        'watch_time_hours' => round($minutes / 60, 1),
                    ];
                }
            }

            $subsResp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                'ids' => 'channel==MINE',
                'startDate' => $startDate,
                'endDate' => $endDate,
                'dimensions' => 'subscribedStatus',
                'metrics' => 'views,estimatedMinutesWatched',
            ]);

            $subscribedStatus = [];
            if ($subsResp->successful()) {
                foreach ($this->parseAnalyticsKeyedRows($subsResp->json()) as $row) {
                    $code = strtoupper((string) ($row['subscribedStatus'] ?? ''));
                    if ($code === '') {
                        continue;
                    }
                    $minutes = (float) ($row['estimatedMinutesWatched'] ?? 0);
                    $subscribedStatus[] = [
                        'status' => $code,
                        'label' => $code === 'SUBSCRIBED' ? 'Subscriber' : ($code === 'UNSUBSCRIBED' ? 'Bukan Subscriber' : $code),
                        'views' => (int) ($row['views'] ?? 0),
                        'watch_time_hours' => round($minutes / 60, 1),
                    ];
                }
            }

            $extendedData = [
                'device_types' => $deviceTypes,
                'playback_locations' => $playbackLocations,
                'subscribed_status' => $subscribedStatus,
                'has_data' => $deviceTypes !== [] || $playbackLocations !== [] || $subscribedStatus !== [],
                'date_preset' => $window['preset'],
                'date_from' => $startDate,
                'date_to' => $endDate,
                'period_label' => $window['period_label'],
                'short_label' => $window['short_label'],
                'synced_at' => now()->timezone('Asia/Jakarta')->format('d M Y, H:i').' WIB',
            ];

            $conn->update(['extended_analytics_data' => $extendedData]);
            $this->appendSyncLog('sync_extended_analytics', 'success', $started, 'Analitik perangkat, lokasi pemutaran, dan subscriber YouTube diperbarui.');

            return ['success' => true, 'extended' => $extendedData];
        } catch (\Throwable $e) {
            $this->appendSyncLog('sync_extended_analytics', 'error', $started, $e->getMessage());

            return ['success' => false, 'error' => $e->getMessage()];
        }
    }

    /**
     * Synchronize the channel's YouTube playlists for direct upload & organization (1 quota unit per 50 playlists).
     *
     * @return array{success: bool, playlists?: array<int, array<string, mixed>>, error?: string}
     */
    public function syncPlaylists(): array
    {
        $started = microtime(true);
        $token = $this->ensureValidAccessToken();

        if (empty($token)) {
            return ['success' => false, 'error' => 'Koneksi YouTube belum terotorisasi.'];
        }

        try {
            $resp = $this->googleHttp($token)->get(self::DATA_API_BASE.'/playlists', [
                'part' => 'snippet,contentDetails,status',
                'mine' => 'true',
                'maxResults' => 50,
            ]);
            $this->recordQuotaUnits(1, 'playlists.list');

            if (! $resp->successful()) {
                $err = $this->extractGoogleError($resp->json(), 'Gagal menarik daftar playlist YouTube.');
                $this->appendSyncLog('sync_playlists', 'error', $started, $err);

                return ['success' => false, 'error' => $err];
            }

            $playlists = [];
            foreach ((array) $resp->json('items', []) as $item) {
                if (! is_array($item)) {
                    continue;
                }
                $id = trim((string) ($item['id'] ?? ''));
                if ($id === '') {
                    continue;
                }
                $snippet = is_array($item['snippet'] ?? null) ? $item['snippet'] : [];
                $details = is_array($item['contentDetails'] ?? null) ? $item['contentDetails'] : [];
                $status = is_array($item['status'] ?? null) ? $item['status'] : [];
                $thumbs = is_array($snippet['thumbnails'] ?? null) ? $snippet['thumbnails'] : [];

                $playlists[] = [
                    'id' => $id,
                    'title' => (string) ($snippet['title'] ?? 'Playlist YouTube'),
                    'item_count' => (int) ($details['itemCount'] ?? 0),
                    'privacy_status' => (string) ($status['privacyStatus'] ?? 'public'),
                    'thumbnail_url' => (string) ($thumbs['medium']['url'] ?? $thumbs['default']['url'] ?? ''),
                ];
            }

            YouTubeConnection::current()->update([
                'playlists_data' => [
                    'items' => $playlists,
                    'total' => count($playlists),
                    'synced_at' => now()->timezone('Asia/Jakarta')->format('d M Y, H:i').' WIB',
                ],
            ]);

            $this->appendSyncLog('sync_playlists', 'success', $started, sprintf('%d playlist YouTube disinkronkan.', count($playlists)));

            return ['success' => true, 'playlists' => $playlists];
        } catch (\Throwable $e) {
            $this->appendSyncLog('sync_playlists', 'error', $started, $e->getMessage());

            return ['success' => false, 'error' => $e->getMessage()];
        }
    }

    /**
     * Parse ISO-8601 YouTube video duration (e.g., PT1H2M30S, PT45S) into total seconds.
     */
    public static function parseIso8601Duration(?string $iso): int
    {
        if (! is_string($iso) || trim($iso) === '') {
            return 0;
        }

        if (preg_match('/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i', trim($iso), $m) !== 1) {
            return 0;
        }

        $days = (int) ($m[1] ?? 0);
        $hours = (int) ($m[2] ?? 0);
        $minutes = (int) ($m[3] ?? 0);
        $seconds = (int) ($m[4] ?? 0);

        return ($days * 86400) + ($hours * 3600) + ($minutes * 60) + $seconds;
    }

    /**
     * Extract an 11-character YouTube video ID from URL or raw ID.
     */
    public static function extractVideoId(?string $urlOrId): ?string
    {
        $raw = trim((string) $urlOrId);
        if ($raw === '') {
            return null;
        }

        if (preg_match('/^[a-zA-Z0-9_-]{11}$/', $raw) === 1) {
            return $raw;
        }

        if (preg_match('/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i', $raw, $m) === 1) {
            return $m[1];
        }

        return null;
    }

    /**
     * Sync a single chunk of YouTube channel uploads (2 quota units per up to 50 videos).
     *
     * @return array{success: bool, fetched_count: int, synced_count: int, imported_count: int, all_existing: bool, next_cursor: ?string, has_more: bool, saved_archive_cursor: ?string, error?: string}
     */
    public function syncVideosBatch(
        int $maxResults = 50,
        string $mode = 'smart',
        ?string $pageToken = null,
        bool $resetCursor = false,
    ): array {
        $started = microtime(true);
        $token = $this->ensureValidAccessToken();

        if (empty($token)) {
            return [
                'success' => false,
                'fetched_count' => 0,
                'synced_count' => 0,
                'imported_count' => 0,
                'all_existing' => false,
                'next_cursor' => null,
                'has_more' => false,
                'saved_archive_cursor' => null,
                'error' => 'Koneksi YouTube belum terotorisasi atau token kedaluwarsa.',
            ];
        }

        $conn = YouTubeConnection::current();
        $uploadsPlaylistId = trim((string) ($conn->uploads_playlist_id ?? ''));

        if ($uploadsPlaylistId === '') {
            $discovered = $this->fetchMyChannels($token);
            if ($discovered['success'] && ! empty($discovered['channels'])) {
                $matched = collect($discovered['channels'])->firstWhere('channelId', $conn->channel_id)
                    ?? $discovered['channels'][0];
                $uploadsPlaylistId = (string) ($matched['uploadsPlaylistId'] ?? '');
                if ($uploadsPlaylistId !== '') {
                    $conn->update([
                        'channel_id' => $conn->channel_id ?: ($matched['channelId'] ?? null),
                        'uploads_playlist_id' => $uploadsPlaylistId,
                    ]);
                }
            }
        }

        if ($uploadsPlaylistId === '') {
            return [
                'success' => false,
                'fetched_count' => 0,
                'synced_count' => 0,
                'imported_count' => 0,
                'all_existing' => false,
                'next_cursor' => null,
                'has_more' => false,
                'saved_archive_cursor' => null,
                'error' => 'Playlist Uploads channel YouTube tidak ditemukan.',
            ];
        }

        if ($resetCursor) {
            $conn->update(['archive_next_page_token' => null]);
        }

        $effectivePageToken = $pageToken;
        if ($mode === 'archive' && ($effectivePageToken === null || $effectivePageToken === '') && ! $resetCursor) {
            $effectivePageToken = $conn->archive_next_page_token;
        }

        $perPage = max(1, min(50, $maxResults));

        try {
            $query = [
                'part' => 'snippet,contentDetails',
                'playlistId' => $uploadsPlaylistId,
                'maxResults' => $perPage,
            ];
            if (! empty($effectivePageToken)) {
                $query['pageToken'] = $effectivePageToken;
            }

            $listResp = $this->googleHttp($token)->get(self::DATA_API_BASE.'/playlistItems', $query);
            $this->recordQuotaUnits(1, 'playlistItems.list');

            if (! $listResp->successful()) {
                $err = $this->extractGoogleError($listResp->json(), 'Gagal membaca daftar video unggahan YouTube.');
                $this->appendSyncLog('sync_videos_batch', 'error', $started, $err);

                return [
                    'success' => false,
                    'fetched_count' => 0,
                    'synced_count' => 0,
                    'imported_count' => 0,
                    'all_existing' => false,
                    'next_cursor' => null,
                    'has_more' => false,
                    'saved_archive_cursor' => $conn->archive_next_page_token,
                    'error' => $err,
                ];
            }

            /** @var array<int, array<string, mixed>> $playlistItems */
            $playlistItems = $listResp->json('items', []);
            $nextToken = $listResp->json('nextPageToken');
            $nextCursor = is_string($nextToken) && $nextToken !== '' ? $nextToken : null;

            $videoIds = [];
            foreach ($playlistItems as $pItem) {
                $vid = (string) ($pItem['contentDetails']['videoId'] ?? $pItem['snippet']['resourceId']['videoId'] ?? '');
                if ($vid !== '') {
                    $videoIds[] = $vid;
                }
            }
            $videoIds = array_values(array_unique($videoIds));

            if ($videoIds === []) {
                if ($mode === 'archive') {
                    $conn->update(['archive_next_page_token' => null, 'last_synced_at' => now()]);
                } else {
                    $conn->update(['last_synced_at' => now()]);
                }

                return [
                    'success' => true,
                    'fetched_count' => 0,
                    'synced_count' => 0,
                    'imported_count' => 0,
                    'all_existing' => true,
                    'next_cursor' => null,
                    'has_more' => false,
                    'saved_archive_cursor' => null,
                ];
            }

            $videosResp = $this->googleHttp($token)->get(self::DATA_API_BASE.'/videos', [
                'part' => 'snippet,statistics,contentDetails,status',
                'id' => implode(',', $videoIds),
            ]);
            $this->recordQuotaUnits(1, 'videos.list');

            if (! $videosResp->successful()) {
                $err = $this->extractGoogleError($videosResp->json(), 'Gagal menarik detail statistik video YouTube.');
                $this->appendSyncLog('sync_videos_batch', 'error', $started, $err);

                return [
                    'success' => false,
                    'fetched_count' => count($videoIds),
                    'synced_count' => 0,
                    'imported_count' => 0,
                    'all_existing' => false,
                    'next_cursor' => $nextCursor,
                    'has_more' => false,
                    'saved_archive_cursor' => $conn->archive_next_page_token,
                    'error' => $err,
                ];
            }

            /** @var array<int, array<string, mixed>> $videoDetails */
            $videoDetails = $videosResp->json('items', []);
            $syncedCount = 0;
            $importedCount = 0;
            $allExisting = true;

            foreach ($videoDetails as $video) {
                $upsert = $this->upsertVideoContentItem($video);
                if ($upsert['skipped']) {
                    continue;
                }
                $syncedCount++;
                if ($upsert['created']) {
                    $importedCount++;
                    $allExisting = false;
                }
            }

            $hasMore = $nextCursor !== null;
            if ($mode === 'smart' && $allExisting) {
                $hasMore = false;
            }

            $connUpdates = ['last_synced_at' => now()];
            if ($mode === 'archive') {
                $connUpdates['archive_next_page_token'] = $nextCursor;
            }
            $conn->update($connUpdates);

            $this->appendSyncLog(
                'sync_videos_batch',
                'success',
                $started,
                sprintf('Sync %s: %d video diproses (%d video baru diimpor).', $mode, $syncedCount, $importedCount)
            );

            return [
                'success' => true,
                'fetched_count' => count($videoDetails),
                'synced_count' => $syncedCount,
                'imported_count' => $importedCount,
                'all_existing' => $allExisting,
                'next_cursor' => $nextCursor,
                'has_more' => $hasMore,
                'saved_archive_cursor' => $mode === 'archive' ? $nextCursor : $conn->archive_next_page_token,
            ];
        } catch (\Throwable $e) {
            $this->appendSyncLog('sync_videos_batch', 'error', $started, $e->getMessage());

            return [
                'success' => false,
                'fetched_count' => 0,
                'synced_count' => 0,
                'imported_count' => 0,
                'all_existing' => false,
                'next_cursor' => null,
                'has_more' => false,
                'saved_archive_cursor' => $conn->archive_next_page_token,
                'error' => $e->getMessage(),
            ];
        }
    }

    /**
     * Backfill per-video watch time, average view duration, shares, and subscribers gained via YouTube Analytics API v2.
     *
     * @return array{success: bool, updated_count: int, remaining_count: int, error?: string}
     */
    public function syncVideoAnalyticsBatch(int $limit = 50): array
    {
        $started = microtime(true);
        $token = $this->ensureValidAccessToken();

        if (empty($token)) {
            return ['success' => false, 'updated_count' => 0, 'remaining_count' => 0, 'error' => 'Token Google belum tersedia.'];
        }

        $batchSize = max(1, min(50, $limit));
        $candidates = ContentItem::query()
            ->whereRaw('LOWER(platform) = ?', ['youtube'])
            ->whereNotNull('external_id')
            ->where('external_id', '!=', '')
            ->orderByRaw('CASE WHEN watch_time_seconds IS NULL THEN 0 ELSE 1 END ASC')
            ->orderBy('metrics_synced_at')
            ->limit($batchSize)
            ->get();

        if ($candidates->isEmpty()) {
            return ['success' => true, 'updated_count' => 0, 'remaining_count' => 0];
        }

        $videoIds = $candidates->pluck('external_id')->filter()->values()->all();
        $minPublish = $candidates->min('publish_date');
        $startDate = $minPublish instanceof \DateTimeInterface
            ? Carbon::instance($minPublish)->subDays(1)->toDateString()
            : now()->subYears(2)->toDateString();
        $endDate = now()->toDateString();

        try {
            $resp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                'ids' => 'channel==MINE',
                'startDate' => $startDate,
                'endDate' => $endDate,
                'dimensions' => 'video',
                'filters' => 'video=='.implode(',', $videoIds),
                'metrics' => 'views,estimatedMinutesWatched,averageViewDuration,likes,comments,shares,subscribersGained',
                'maxResults' => 200,
            ]);

            if (! $resp->successful()) {
                $err = $this->extractGoogleError($resp->json(), 'Gagal menarik analitik per-video YouTube.');
                $this->appendSyncLog('sync_video_analytics', 'error', $started, $err);

                return [
                    'success' => false,
                    'updated_count' => 0,
                    'remaining_count' => $candidates->count(),
                    'error' => $err,
                ];
            }

            $rowsByVideo = [];
            foreach ($this->parseAnalyticsKeyedRows($resp->json()) as $row) {
                $vid = (string) ($row['video'] ?? '');
                if ($vid !== '') {
                    $rowsByVideo[$vid] = $row;
                }
            }

            $updatedCount = 0;
            foreach ($candidates as $item) {
                $vid = (string) $item->external_id;
                $row = $rowsByVideo[$vid] ?? null;

                if ($row === null) {
                    // Mark watch_time_seconds = 0 and advance metrics_synced_at so zero-view videos do not starve newer videos
                    $item->update([
                        'watch_time_seconds' => $item->watch_time_seconds ?? 0,
                        'avg_view_duration_seconds' => $item->avg_view_duration_seconds ?? 0.0,
                        'subscribers_gained' => $item->subscribers_gained ?? 0,
                        'metrics_synced_at' => now(),
                    ]);
                    $updatedCount++;

                    continue;
                }

                $watchSeconds = (int) round((float) ($row['estimatedMinutesWatched'] ?? 0) * 60);
                $avgDuration = round((float) ($row['averageViewDuration'] ?? 0), 1);

                $item->update([
                    'views' => max((int) $item->views, (int) ($row['views'] ?? 0)),
                    'likes' => max((int) $item->likes, (int) ($row['likes'] ?? 0)),
                    'comments_count' => max((int) $item->comments_count, (int) ($row['comments'] ?? 0)),
                    'shares' => (int) ($row['shares'] ?? $item->shares),
                    'watch_time_seconds' => $watchSeconds,
                    'avg_view_duration_seconds' => $avgDuration,
                    'subscribers_gained' => (int) ($row['subscribersGained'] ?? 0),
                    'metrics_synced_at' => now(),
                ]);
                $updatedCount++;
            }

            $remaining = ContentItem::query()
                ->whereRaw('LOWER(platform) = ?', ['youtube'])
                ->whereNotNull('external_id')
                ->whereNull('watch_time_seconds')
                ->count();

            $this->appendSyncLog(
                'sync_video_analytics',
                'success',
                $started,
                sprintf('Analitik lanjutan %d video YouTube diperbarui.', $updatedCount)
            );

            return [
                'success' => true,
                'updated_count' => $updatedCount,
                'remaining_count' => $remaining,
            ];
        } catch (\Throwable $e) {
            $this->appendSyncLog('sync_video_analytics', 'error', $started, $e->getMessage());

            return [
                'success' => false,
                'updated_count' => 0,
                'remaining_count' => $candidates->count(),
                'error' => $e->getMessage(),
            ];
        }
    }

    /**
     * Sync metrics for a single YouTube ContentItem by its external_id or published_url.
     *
     * @return array{success: bool, item?: ContentItem, error?: string}
     */
    public function syncSingleContentItem(ContentItem $item): array
    {
        $started = microtime(true);
        $videoId = self::extractVideoId($item->external_id ?: $item->published_url);

        if ($videoId === null) {
            return [
                'success' => false,
                'error' => 'Konten ini belum memiliki YouTube Video ID atau URL YouTube yang valid.',
            ];
        }

        $token = $this->ensureValidAccessToken();
        if (empty($token)) {
            return ['success' => false, 'error' => 'Koneksi YouTube belum terotorisasi atau token kedaluwarsa.'];
        }

        try {
            $resp = $this->googleHttp($token)->get(self::DATA_API_BASE.'/videos', [
                'part' => 'snippet,statistics,contentDetails,status',
                'id' => $videoId,
            ]);
            $this->recordQuotaUnits(1, 'videos.list');

            if (! $resp->successful()) {
                return [
                    'success' => false,
                    'error' => $this->extractGoogleError($resp->json(), 'Gagal membaca data video YouTube.'),
                ];
            }

            $video = $resp->json('items.0');
            if (! is_array($video)) {
                return ['success' => false, 'error' => 'Video YouTube tidak ditemukan atau sudah dihapus.'];
            }

            $this->upsertVideoContentItem($video, $item);

            // Best-effort per-video analytics enrichment
            $conn = YouTubeConnection::current();
            $effectiveScopes = ! empty($conn->granted_scopes) ? $conn->granted_scopes : $this->resolveRequestedScopes();
            $caps = self::mapCapabilitiesFromScopes($effectiveScopes);

            if ($caps['analytics']) {
                $pubDate = $item->fresh()?->publish_date?->toDateString() ?? now()->subYears(2)->toDateString();
                $anaResp = $this->googleHttp($token)->get(self::ANALYTICS_API_BASE.'/reports', [
                    'ids' => 'channel==MINE',
                    'startDate' => $pubDate,
                    'endDate' => now()->toDateString(),
                    'dimensions' => 'video',
                    'filters' => 'video=='.$videoId,
                    'metrics' => 'views,estimatedMinutesWatched,averageViewDuration,likes,comments,shares,subscribersGained',
                ]);
                if ($anaResp->successful()) {
                    $row = $this->parseAnalyticsKeyedRows($anaResp->json())[0] ?? null;
                    if (is_array($row)) {
                        $item->refresh()->update([
                            'shares' => (int) ($row['shares'] ?? $item->shares),
                            'watch_time_seconds' => (int) round((float) ($row['estimatedMinutesWatched'] ?? 0) * 60),
                            'avg_view_duration_seconds' => round((float) ($row['averageViewDuration'] ?? 0), 1),
                            'subscribers_gained' => (int) ($row['subscribersGained'] ?? 0),
                            'metrics_synced_at' => now(),
                        ]);
                    }
                }
            }

            $this->appendSyncLog('sync_single_video', 'success', $started, sprintf('Metrik video YouTube %s diperbarui.', $videoId));

            return ['success' => true, 'item' => $item->fresh() ?? $item];
        } catch (\Throwable $e) {
            $this->appendSyncLog('sync_single_video', 'error', $started, $e->getMessage());

            return ['success' => false, 'error' => $e->getMessage()];
        }
    }

    /**
     * Upload and publish/schedule a YouTube video using Google Resumable Upload protocol (8 MiB streaming chunks).
     *
     * @return array{success: bool, status: string, video_id?: string, permalink?: string, warning?: string, error?: string}
     */
    public function publishSchedule(YouTubeSchedule $schedule): array
    {
        $started = microtime(true);
        $token = $this->ensureValidAccessToken();

        if (empty($token)) {
            $msg = 'Koneksi YouTube belum terotorisasi atau token kedaluwarsa.';
            $schedule->update(['status' => 'failed', 'error_message' => $msg]);

            return ['success' => false, 'status' => 'failed', 'error' => $msg];
        }

        $schedule->update(['status' => 'uploading', 'error_message' => null]);

        $tempVideoPath = null;
        $tempThumbPath = null;

        try {
            $resolvedVideo = $this->resolveMediaFile($schedule->video_source, 'yt_vid');
            $tempVideoPath = $resolvedVideo['temp'] ? $resolvedVideo['path'] : null;
            $videoPath = $resolvedVideo['path'];
            $fileSize = filesize($videoPath);

            if ($fileSize === false || $fileSize <= 0) {
                throw new RuntimeException('Ukuran file video tidak valid atau kosong.');
            }

            $mimeType = (string) ($schedule->video_source['mime_type'] ?? $resolvedVideo['mime'] ?? 'video/mp4');
            $isScheduledFuture = $schedule->publish_mode === 'scheduled'
                && $schedule->scheduled_at !== null
                && $schedule->scheduled_at->isFuture();

            $statusPayload = [
                'selfDeclaredMadeForKids' => (bool) $schedule->made_for_kids,
            ];
            if ($isScheduledFuture) {
                $statusPayload['privacyStatus'] = 'private';
                $statusPayload['publishAt'] = $schedule->scheduled_at->clone()->utc()->toIso8601String();
            } else {
                $statusPayload['privacyStatus'] = in_array($schedule->privacy_status, ['public', 'unlisted', 'private'], true)
                    ? $schedule->privacy_status
                    : 'private';
            }

            $snippetPayload = [
                'title' => Str::limit((string) $schedule->title, 100, ''),
                'description' => (string) ($schedule->description ?? ''),
                'categoryId' => (string) ($schedule->category_id ?: '22'),
            ];
            $tags = is_array($schedule->tags) ? array_values(array_filter(array_map('strval', $schedule->tags))) : [];
            if ($tags !== []) {
                $snippetPayload['tags'] = array_slice($tags, 0, 30);
            }

            // Step 1: Initiate Resumable Upload session
            $initResp = Http::withToken($token)
                ->timeout(30)
                ->withHeaders([
                    'X-Upload-Content-Length' => (string) $fileSize,
                    'X-Upload-Content-Type' => $mimeType,
                ])
                ->post(self::UPLOAD_API_BASE.'/videos?uploadType=resumable&part=snippet,status', [
                    'snippet' => $snippetPayload,
                    'status' => $statusPayload,
                ]);

            $this->recordQuotaUnits(1600, 'videos.insert');

            if (! $initResp->successful()) {
                throw new RuntimeException($this->extractGoogleError($initResp->json(), 'Gagal memulai sesi Resumable Upload YouTube.'));
            }

            $sessionUri = trim((string) $initResp->header('Location'));
            if ($sessionUri === '') {
                throw new RuntimeException('Google tidak mengembalikan Upload Session URI.');
            }

            $schedule->update(['upload_session_uri' => $sessionUri]);

            // Step 2: Stream file chunks via fopen/fread (cPanel-safe memory profile)
            $handle = fopen($videoPath, 'rb');
            if ($handle === false) {
                throw new RuntimeException('Gagal membuka file video untuk diunggah.');
            }

            $ytVideoId = '';
            $bytesSent = 0;

            try {
                while (! feof($handle) && $bytesSent < $fileSize) {
                    $chunk = fread($handle, self::UPLOAD_CHUNK_BYTES);
                    if ($chunk === false || $chunk === '') {
                        break;
                    }

                    $chunkLen = strlen($chunk);
                    $rangeEnd = $bytesSent + $chunkLen - 1;

                    $putResp = Http::withToken($token)
                        ->timeout(120)
                        ->withHeaders([
                            'Content-Length' => (string) $chunkLen,
                            'Content-Range' => sprintf('bytes %d-%d/%d', $bytesSent, $rangeEnd, $fileSize),
                        ])
                        ->withBody($chunk, $mimeType)
                        ->put($sessionUri);

                    $statusCode = $putResp->status();
                    if ($statusCode === 308) {
                        $bytesSent += $chunkLen;
                        $schedule->update(['upload_bytes_sent' => $bytesSent]);

                        continue;
                    }

                    if ($putResp->successful()) {
                        $bytesSent += $chunkLen;
                        $ytVideoId = (string) $putResp->json('id', '');
                        break;
                    }

                    throw new RuntimeException($this->extractGoogleError($putResp->json(), sprintf('Upload chunk gagal (HTTP %d).', $statusCode)));
                }
            } finally {
                fclose($handle);
            }

            if ($ytVideoId === '') {
                throw new RuntimeException('Upload selesai tetapi ID video YouTube tidak diterima.');
            }

            $warning = null;

            // Step 3: Optional custom thumbnail
            if (is_array($schedule->thumbnail_source) && ! empty($schedule->thumbnail_source)) {
                try {
                    $resolvedThumb = $this->resolveMediaFile($schedule->thumbnail_source, 'yt_thumb');
                    $tempThumbPath = $resolvedThumb['temp'] ? $resolvedThumb['path'] : null;
                    $thumbBytes = file_get_contents($resolvedThumb['path']);
                    if (is_string($thumbBytes) && $thumbBytes !== '') {
                        $thumbMime = (string) ($schedule->thumbnail_source['mime_type'] ?? $resolvedThumb['mime'] ?? 'image/jpeg');
                        $thumbResp = Http::withToken($token)
                            ->timeout(30)
                            ->withBody($thumbBytes, $thumbMime)
                            ->post(self::UPLOAD_API_BASE.'/thumbnails/set?videoId='.urlencode($ytVideoId).'&uploadType=media');
                        $this->recordQuotaUnits(50, 'thumbnails.set');

                        if (! $thumbResp->successful()) {
                            $warning = 'Video terunggah, namun thumbnail custom ditolak YouTube (pastikan channel terverifikasi untuk thumbnail custom).';
                        }
                    }
                } catch (\Throwable $thumbErr) {
                    $warning = 'Video terunggah, tetapi gagal memasang thumbnail custom: '.$thumbErr->getMessage();
                }
            }

            // Step 4: Optional playlist insertion
            if (! empty($schedule->playlist_id)) {
                try {
                    $this->googleHttp($token)->post(self::DATA_API_BASE.'/playlistItems?part=snippet', [
                        'snippet' => [
                            'playlistId' => (string) $schedule->playlist_id,
                            'resourceId' => [
                                'kind' => 'youtube#video',
                                'videoId' => $ytVideoId,
                            ],
                        ],
                    ]);
                    $this->recordQuotaUnits(50, 'playlistItems.insert');
                } catch (\Throwable) {
                    // Best effort
                }
            }

            $permalink = strtoupper((string) $schedule->video_type) === 'SHORTS'
                ? sprintf('https://www.youtube.com/shorts/%s', $ytVideoId)
                : sprintf('https://www.youtube.com/watch?v=%s', $ytVideoId);

            $finalScheduleStatus = $isScheduledFuture ? 'scheduled_on_youtube' : 'published';

            $schedule->update([
                'status' => $finalScheduleStatus,
                'yt_video_id' => $ytVideoId,
                'permalink' => $permalink,
                'upload_bytes_sent' => $bytesSent,
                'published_at' => $isScheduledFuture ? null : now(),
                'error_message' => $warning,
            ]);

            if ($schedule->contentItem) {
                $item = $schedule->contentItem;
                $oldStatus = $item->status;
                $thumbFallback = sprintf('https://img.youtube.com/vi/%s/hqdefault.jpg', $ytVideoId);

                if ($isScheduledFuture) {
                    $item->update([
                        'external_id' => $ytVideoId,
                        'published_url' => $permalink,
                        'external_thumbnail_url' => $item->external_thumbnail_url ?: $thumbFallback,
                        'external_meta' => array_merge(is_array($item->external_meta) ? $item->external_meta : [], [
                            'privacy_status' => 'private',
                            'publish_at' => $schedule->scheduled_at?->toIso8601String(),
                            'video_type' => $schedule->video_type,
                        ]),
                    ]);
                    $item->history()->create([
                        'from_status' => $oldStatus,
                        'to_status' => $oldStatus,
                        'actor' => 'YouTube Direct Schedule',
                        'note' => sprintf(
                            'Video dijadwalkan tayang otomatis di YouTube pada %s WIB (%s).',
                            $schedule->scheduled_at?->format('d M Y, H:i') ?? '-',
                            $permalink
                        ),
                    ]);
                } else {
                    $item->update([
                        'status' => 'published',
                        'published_url' => $permalink,
                        'external_id' => $ytVideoId,
                        'external_thumbnail_url' => $item->external_thumbnail_url ?: $thumbFallback,
                        'external_meta' => array_merge(is_array($item->external_meta) ? $item->external_meta : [], [
                            'privacy_status' => $statusPayload['privacyStatus'],
                            'video_type' => $schedule->video_type,
                        ]),
                    ]);
                    $item->history()->create([
                        'from_status' => $oldStatus,
                        'to_status' => 'published',
                        'actor' => 'YouTube Direct Publish',
                        'note' => sprintf('Dipublikasikan langsung ke YouTube (%s): %s', $schedule->video_type, $permalink),
                    ]);

                    app(HaloApuClientService::class)->handlePublishedContent($item, $permalink);
                }
            }

            $this->appendSyncLog(
                'video_upload',
                'success',
                $started,
                sprintf('Video YouTube (%s) berhasil diunggah (%s).', $finalScheduleStatus, $permalink)
            );

            return [
                'success' => true,
                'status' => $finalScheduleStatus,
                'video_id' => $ytVideoId,
                'permalink' => $permalink,
                ...($warning ? ['warning' => $warning] : []),
            ];
        } catch (\Throwable $e) {
            $schedule->update([
                'status' => 'failed',
                'error_message' => $e->getMessage(),
            ]);
            $this->appendSyncLog('video_upload', 'error', $started, $e->getMessage());

            return [
                'success' => false,
                'status' => 'failed',
                'error' => $e->getMessage(),
            ];
        } finally {
            if ($tempVideoPath !== null && file_exists($tempVideoPath)) {
                @unlink($tempVideoPath);
            }
            if ($tempThumbPath !== null && file_exists($tempThumbPath)) {
                @unlink($tempThumbPath);
            }
        }
    }

    /**
     * Reconcile native YouTube scheduled videos whose scheduled_at has arrived.
     *
     * @return array{published: int, pending: int, failed: int}
     */
    public function reconcileScheduledVideos(): array
    {
        if (! Schema::hasTable('youtube_schedules')) {
            return ['published' => 0, 'pending' => 0, 'failed' => 0];
        }

        $dueNative = YouTubeSchedule::query()
            ->where('status', 'scheduled_on_youtube')
            ->whereNotNull('yt_video_id')
            ->where('scheduled_at', '<=', now())
            ->limit(25)
            ->get();

        $published = 0;
        $pending = 0;
        $failed = 0;

        if ($dueNative->isNotEmpty()) {
            $token = $this->ensureValidAccessToken();
            $statusMap = [];

            if (! empty($token)) {
                $ids = $dueNative->pluck('yt_video_id')->filter()->values()->all();
                $resp = $this->googleHttp($token)->get(self::DATA_API_BASE.'/videos', [
                    'part' => 'status',
                    'id' => implode(',', $ids),
                ]);
                $this->recordQuotaUnits(1, 'videos.list');
                if ($resp->successful()) {
                    foreach ((array) $resp->json('items', []) as $v) {
                        $vid = (string) ($v['id'] ?? '');
                        if ($vid !== '') {
                            $statusMap[$vid] = $v['status'] ?? [];
                        }
                    }
                }
            }

            foreach ($dueNative as $sched) {
                $vid = (string) $sched->yt_video_id;
                $remoteStatus = $statusMap[$vid] ?? null;
                $privacy = (string) ($remoteStatus['privacyStatus'] ?? '');
                $uploadStatus = (string) ($remoteStatus['uploadStatus'] ?? '');

                if ($uploadStatus === 'failed' || $uploadStatus === 'rejected') {
                    $sched->update(['status' => 'failed', 'error_message' => 'YouTube menolak atau gagal memproses video.']);
                    $failed++;

                    continue;
                }

                // Mark published once time has passed and YouTube hasn't flagged an error
                if ($privacy === 'public' || $privacy === '' || $sched->scheduled_at->lte(now()->subMinutes(5))) {
                    $sched->update(['status' => 'published', 'published_at' => now()]);
                    if ($sched->contentItem) {
                        $item = $sched->contentItem;
                        $oldStatus = $item->status;
                        $permalink = $sched->permalink ?: sprintf('https://www.youtube.com/watch?v=%s', $vid);
                        $item->update(['status' => 'published', 'published_url' => $permalink]);
                        if ($oldStatus !== 'published') {
                            $item->history()->create([
                                'from_status' => $oldStatus,
                                'to_status' => 'published',
                                'actor' => 'YouTube Scheduler',
                                'note' => sprintf('Video YouTube resmi tayang sesuai jadwal (%s).', $permalink),
                            ]);
                            app(HaloApuClientService::class)->handlePublishedContent($item, $permalink);
                        }
                    }
                    $published++;
                } else {
                    $pending++;
                }
            }
        }

        return ['published' => $published, 'pending' => $pending, 'failed' => $failed];
    }

    /**
     * Upsert one YouTube video payload into ContentItem without creating duplicates.
     *
     * @param  array<string, mixed>  $video
     * @return array{created: bool, skipped: bool, item: ?ContentItem}
     */
    protected function upsertVideoContentItem(array $video, ?ContentItem $forcedItem = null): array
    {
        $videoId = trim((string) ($video['id'] ?? ''));
        if ($videoId === '') {
            return ['created' => false, 'skipped' => true, 'item' => null];
        }

        $snippet = is_array($video['snippet'] ?? null) ? $video['snippet'] : [];
        $stats = is_array($video['statistics'] ?? null) ? $video['statistics'] : [];
        $details = is_array($video['contentDetails'] ?? null) ? $video['contentDetails'] : [];
        $status = is_array($video['status'] ?? null) ? $video['status'] : [];
        $thumbs = is_array($snippet['thumbnails'] ?? null) ? $snippet['thumbnails'] : [];

        $title = trim((string) ($snippet['title'] ?? 'Video YouTube'));
        $description = trim((string) ($snippet['description'] ?? ''));
        $tags = is_array($snippet['tags'] ?? null) ? array_values(array_map('strval', $snippet['tags'])) : [];
        $durationSeconds = self::parseIso8601Duration((string) ($details['duration'] ?? ''));
        $lowerTags = array_map('strtolower', $tags);
        $isShort = ($durationSeconds > 0 && $durationSeconds <= 60)
            || str_contains(strtolower($title.' '.$description), '#shorts')
            || in_array('shorts', $lowerTags, true);

        $format = $isShort ? 'reels_shorts' : 'video_long';
        $permalink = $isShort
            ? sprintf('https://www.youtube.com/shorts/%s', $videoId)
            : sprintf('https://www.youtube.com/watch?v=%s', $videoId);

        $thumbnailUrl = (string) (
            $thumbs['maxres']['url']
            ?? $thumbs['standard']['url']
            ?? $thumbs['high']['url']
            ?? $thumbs['medium']['url']
            ?? $thumbs['default']['url']
            ?? sprintf('https://img.youtube.com/vi/%s/hqdefault.jpg', $videoId)
        );

        $publishedAtRaw = (string) ($snippet['publishedAt'] ?? '');
        $publishedAt = $publishedAtRaw !== '' ? Carbon::parse($publishedAtRaw)->timezone('Asia/Jakarta') : now();

        $views = (int) ($stats['viewCount'] ?? 0);
        $likes = (int) ($stats['likeCount'] ?? 0);
        $commentsCount = (int) ($stats['commentCount'] ?? 0);

        $meta = [
            'privacy_status' => (string) ($status['privacyStatus'] ?? 'public'),
            'is_short' => $isShort,
            'tags' => array_slice($tags, 0, 20),
            'category_id' => (string) ($snippet['categoryId'] ?? ''),
            'publish_at' => $status['publishAt'] ?? null,
        ];

        $existing = $forcedItem;
        if ($existing === null) {
            $trashedOrActive = ContentItem::withTrashed()
                ->whereRaw('LOWER(platform) = ?', ['youtube'])
                ->where('external_id', $videoId)
                ->first();

            if ($trashedOrActive?->trashed()) {
                return ['created' => false, 'skipped' => true, 'item' => null];
            }

            $existing = $trashedOrActive;
        }

        if ($existing === null) {
            $existing = ContentItem::query()
                ->whereRaw('LOWER(platform) = ?', ['youtube'])
                ->where(function ($q) use ($videoId): void {
                    $q->where('published_url', 'like', '%v='.$videoId.'%')
                        ->orWhere('published_url', 'like', '%shorts/'.$videoId.'%')
                        ->orWhere('published_url', 'like', '%youtu.be/'.$videoId.'%');
                })
                ->first();
        }

        if ($existing !== null) {
            $existing->update([
                'external_id' => $videoId,
                'published_url' => $existing->published_url ?: $permalink,
                'external_thumbnail_url' => $thumbnailUrl,
                'duration_seconds' => $durationSeconds > 0 ? $durationSeconds : $existing->duration_seconds,
                'views' => $views,
                'likes' => $likes,
                'comments_count' => $commentsCount,
                'metrics_synced_at' => now(),
                'external_meta' => $meta,
            ]);

            return ['created' => false, 'skipped' => false, 'item' => $existing];
        }

        $created = ContentItem::create([
            'title' => Str::limit($title, 180, '…'),
            'status' => 'published',
            'priority' => 'normal',
            'platform' => 'youtube',
            'format' => $format,
            'pillar' => $this->inferPillarFromText($title.' '.$description),
            'pic_name' => 'Tim HUMAS',
            'pic_role' => 'creator',
            'production_deadline' => $publishedAt->toDateString(),
            'publish_date' => $publishedAt->toDateString(),
            'publish_time' => $publishedAt->format('H:i'),
            'brief' => Str::limit($description !== '' ? $description : $title, 400),
            'caption' => $description,
            'published_url' => $permalink,
            'external_id' => $videoId,
            'external_thumbnail_url' => $thumbnailUrl,
            'duration_seconds' => $durationSeconds > 0 ? $durationSeconds : null,
            'views' => $views,
            'likes' => $likes,
            'comments_count' => $commentsCount,
            'shares' => 0,
            'metrics_synced_at' => now(),
            'external_meta' => $meta,
        ]);

        return ['created' => true, 'skipped' => false, 'item' => $created];
    }

    /**
     * Resolve local disk file or safely download validated external HTTPS URL into a temporary path.
     *
     * @param  array<string, mixed>  $source
     * @return array{path: string, temp: bool, mime: ?string}
     */
    protected function resolveMediaFile(array $source, string $prefix): array
    {
        $type = (string) ($source['type'] ?? 'local');
        if ($type === 'local') {
            $disk = (string) ($source['disk'] ?? 'public');
            $diskPath = (string) ($source['disk_path'] ?? '');
            if ($diskPath === '' || ! Storage::disk($disk)->exists($diskPath)) {
                throw new RuntimeException('File media lokal tidak ditemukan di storage.');
            }

            return [
                'path' => Storage::disk($disk)->path($diskPath),
                'temp' => false,
                'mime' => $source['mime_type'] ?? null,
            ];
        }

        $url = trim((string) ($source['url'] ?? ''));
        app(UrlSafetyValidator::class)->assertSafeOrFail($url);

        $tempPath = tempnam(sys_get_temp_dir(), $prefix.'_');
        if ($tempPath === false) {
            throw new RuntimeException('Gagal membuat file sementara untuk mengunduh media.');
        }

        $resp = Http::timeout(120)->withoutRedirecting()->sink($tempPath)->get($url);
        if (! $resp->successful()) {
            @unlink($tempPath);
            throw new RuntimeException(sprintf('Gagal mengunduh media dari URL eksternal (HTTP %d).', $resp->status()));
        }

        return [
            'path' => $tempPath,
            'temp' => true,
            'mime' => $resp->header('Content-Type') ?: ($source['mime_type'] ?? null),
        ];
    }

    protected function inferPillarFromText(string $text): string
    {
        $lower = mb_strtolower($text);
        if (str_contains($lower, 'edukasi') || str_contains($lower, 'literasi') || str_contains($lower, 'tutorial')) {
            return 'edukasi';
        }
        if (str_contains($lower, 'event') || str_contains($lower, 'webinar') || str_contains($lower, 'festival')) {
            return 'event';
        }
        if (str_contains($lower, 'pengumuman') || str_contains($lower, 'siaran pers')) {
            return 'pengumuman';
        }
        if (str_contains($lower, 'program') || str_contains($lower, 'layanan')) {
            return 'program';
        }

        return 'edukasi';
    }

    protected function googleHttp(string $accessToken, int $timeout = 25): PendingRequest
    {
        return Http::withToken($accessToken)
            ->timeout($timeout)
            ->connectTimeout(min(10, $timeout))
            ->acceptJson();
    }

    /**
     * @return array<string, mixed>
     */
    protected function parseAnalyticsSingleRow(mixed $json): array
    {
        $rows = $this->parseAnalyticsKeyedRows($json);

        return $rows[0] ?? [];
    }

    /**
     * Convert YouTube Analytics API v2 `{columnHeaders, rows}` response into associative rows.
     *
     * @return array<int, array<string, mixed>>
     */
    protected function parseAnalyticsKeyedRows(mixed $json): array
    {
        if (! is_array($json)) {
            return [];
        }

        $headers = array_map(
            static fn ($h): string => (string) (is_array($h) ? ($h['name'] ?? '') : ''),
            (array) ($json['columnHeaders'] ?? [])
        );
        $rows = (array) ($json['rows'] ?? []);
        $result = [];

        foreach ($rows as $row) {
            if (! is_array($row)) {
                continue;
            }
            $assoc = [];
            foreach ($headers as $idx => $name) {
                if ($name !== '') {
                    $assoc[$name] = $row[$idx] ?? null;
                }
            }
            $result[] = $assoc;
        }

        return $result;
    }

    protected function formatTrafficSourceLabel(string $code): string
    {
        return match ($code) {
            'YT_SEARCH' => 'Penelusuran YouTube',
            'SUGGESTED' => 'Video yang Disarankan',
            'BROWSE' => 'Fitur Jelajah (Beranda)',
            'SHORTS' => 'Feed YouTube Shorts',
            'EXT_URL' => 'Eksternal (Website / Medsos)',
            'YT_CHANNEL' => 'Halaman Channel',
            'YT_OTHER_PAGE' => 'Halaman YouTube Lainnya',
            'NOTIFICATION' => 'Notifikasi Subscriber',
            'PLAYLIST' => 'Playlist',
            'NO_LINK_OTHER' => 'Langsung / Tidak Diketahui',
            default => str_replace('_', ' ', ucwords(strtolower($code), '_')),
        };
    }

    protected function formatDeviceTypeLabel(string $code): string
    {
        return match (strtoupper($code)) {
            'MOBILE' => 'Ponsel (Smartphone)',
            'DESKTOP' => 'Komputer / Desktop',
            'TV' => 'Smart TV',
            'TABLET' => 'Tablet',
            'GAME_CONSOLE' => 'Konsol Game',
            'UNKNOWN_PLATFORM' => 'Lainnya',
            default => str_replace('_', ' ', ucwords(strtolower($code), '_')),
        };
    }

    protected function formatPlaybackLocationLabel(string $code): string
    {
        return match (strtoupper($code)) {
            'WATCH' => 'Halaman Tonton YouTube',
            'SHORTS' => 'Feed YouTube Shorts',
            'BROWSE' => 'Beranda / Jelajah',
            'EMBEDDED' => 'Tertanam di Website / Aplikasi',
            'CHANNEL' => 'Halaman Channel',
            'MOBILE' => 'Aplikasi Seluler',
            'YT_OTHER' => 'Halaman YouTube Lainnya',
            'EXTERNAL_APP' => 'Aplikasi Eksternal',
            default => str_replace('_', ' ', ucwords(strtolower($code), '_')),
        };
    }

    protected function extractGoogleError(mixed $json, string $fallback): string
    {
        if (! is_array($json)) {
            return $fallback;
        }

        $msg = $json['error']['message'] ?? $json['error_description'] ?? $json['error'] ?? null;
        if (is_string($msg) && trim($msg) !== '') {
            return trim($msg);
        }

        return $fallback;
    }

    /**
     * Track daily estimated YouTube Data API v3 quota usage (reset daily UTC/Pacific date).
     */
    public function recordQuotaUnits(int $units, string $operation): void
    {
        try {
            if (! Schema::hasTable('youtube_connections') || ! Schema::hasColumn('youtube_connections', 'quota_usage')) {
                return;
            }

            $conn = YouTubeConnection::current();
            $today = now('America/Los_Angeles')->toDateString();
            $current = is_array($conn->quota_usage) ? $conn->quota_usage : [];

            if (($current['date'] ?? '') !== $today) {
                $current = [
                    'date' => $today,
                    'used_units' => 0,
                    'daily_limit' => self::DAILY_QUOTA_LIMIT,
                    'by_operation' => [],
                ];
            }

            $used = (int) ($current['used_units'] ?? 0) + $units;
            $byOp = is_array($current['by_operation'] ?? null) ? $current['by_operation'] : [];
            $byOp[$operation] = (int) ($byOp[$operation] ?? 0) + $units;

            $conn->update([
                'quota_usage' => [
                    'date' => $today,
                    'used_units' => $used,
                    'daily_limit' => self::DAILY_QUOTA_LIMIT,
                    'usage_pct' => min(100, round(($used / self::DAILY_QUOTA_LIMIT) * 100, 1)),
                    'by_operation' => $byOp,
                    'updated_at' => now()->timezone('Asia/Jakarta')->format('d M Y, H:i').' WIB',
                ],
            ]);
        } catch (\Throwable) {
            // Quota telemetry must never block execution
        }
    }

    /**
     * Append a structured API telemetry entry to `sync_logs` (capped at 50 entries).
     */
    public function appendSyncLog(string $operation, string $status, float $startedAt, string $note): void
    {
        try {
            if (! Schema::hasTable('youtube_connections') || ! Schema::hasColumn('youtube_connections', 'sync_logs')) {
                return;
            }

            $conn = YouTubeConnection::current();
            $latencyMs = max(1, (int) round((microtime(true) - $startedAt) * 1000));
            $logs = is_array($conn->sync_logs) ? $conn->sync_logs : [];

            array_unshift($logs, [
                'id' => 'ytlog-'.Str::lower(Str::random(6)),
                'timestamp' => now()->timezone('Asia/Jakarta')->format('d M Y H:i:s'),
                'operation' => $operation,
                'status' => $status === 'success' ? 'success' : 'error',
                'latencyMs' => $latencyMs,
                'note' => $note,
            ]);

            $conn->update([
                'sync_logs' => array_slice($logs, 0, 50),
            ]);
        } catch (\Throwable) {
            // Telemetry must never interrupt user flow
        }
    }
}
