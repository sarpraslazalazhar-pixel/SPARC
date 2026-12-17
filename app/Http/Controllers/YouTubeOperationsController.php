<?php

namespace App\Http\Controllers;

use App\Http\Requests\Integration\UpdateYouTubeSettingsRequest;
use App\Http\Requests\Publishing\PublishYouTubeVideoRequest;
use App\Models\ContentItem;
use App\Models\YouTubeConnection;
use App\Models\YouTubeSchedule;
use App\Services\YouTubeApiService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

class YouTubeOperationsController extends Controller
{
    /**
     * Resolve a ContentItem from numeric ID, `ci-X`, `pub-db-X`, or `SPARC-YYYY-XXXX` code.
     */
    protected function resolveContentItem(?string $identifier): ?ContentItem
    {
        if ($identifier === null || trim($identifier) === '') {
            return null;
        }

        $raw = trim($identifier);
        if (is_numeric($raw)) {
            return ContentItem::find((int) $raw);
        }

        $clean = str_replace(['pub-db-', 'ci-', 'p-'], '', $raw);
        if (is_numeric($clean)) {
            $found = ContentItem::find((int) $clean);
            if ($found) {
                return $found;
            }
        }

        return ContentItem::where('content_id', $raw)->first();
    }

    /**
     * Update Google OAuth requested scopes (`PATCH /settings/youtube`).
     * Client credentials are managed exclusively in server .env.
     */
    public function updateSettings(UpdateYouTubeSettingsRequest $request): RedirectResponse
    {
        $validated = $request->validated();
        $conn = YouTubeConnection::current();

        if (array_key_exists('requested_scopes', $validated) && is_array($validated['requested_scopes'])) {
            $scopes = array_values(array_unique(array_merge(
                [YouTubeApiService::SCOPE_READONLY],
                array_intersect($validated['requested_scopes'], YouTubeApiService::FULL_OAUTH_SCOPES)
            )));
            $conn->update(['requested_scopes' => $scopes]);
        }

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Konfigurasi YouTube Disimpan',
            'Cakupan izin Google OAuth YouTube berhasil diperbarui.'
        );

        return back();
    }

    /**
     * Test current YouTube API connection & token validity (`POST /settings/youtube/test`).
     */
    public function testConnection(Request $request): RedirectResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang memiliki akses menguji integrasi.');
        }

        $service = new YouTubeApiService;
        if (! $service->isConfigured()) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'YouTube Belum Terhubung',
                'Lakukan otorisasi Google OAuth terlebih dahulu sebelum menguji koneksi.'
            );

            return back();
        }

        $channelsRes = $service->fetchMyChannels();
        if (! ($channelsRes['success'] ?? false)) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Uji Koneksi YouTube Gagal',
                $channelsRes['error'] ?? 'Tidak dapat terhubung ke YouTube Data API v3.'
            );

            return back();
        }

        $service->inspectTokenScopes();
        YouTubeConnection::current()->update(['last_tested_at' => now()]);

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Koneksi YouTube Sehat',
            sprintf('Terhubung ke YouTube Data API v3 (%d channel terdeteksi).', count($channelsRes['channels'] ?? []))
        );

        return back();
    }

    /**
     * Redirect administrator to Google OAuth 2.0 consent dialog (`GET /settings/youtube/oauth/redirect`).
     */
    public function redirectToOAuth(Request $request): Response|RedirectResponse|SymfonyResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang memiliki akses menghubungkan integrasi.');
        }

        $service = new YouTubeApiService;
        if (! $service->isOAuthConfigured()) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Kredensial Google OAuth Belum Lengkap',
                'Pastikan YOUTUBE_CLIENT_ID dan YOUTUBE_CLIENT_SECRET sudah diisi di file .env server sebelum menghubungkan akun YouTube.'
            );

            return to_route('settings.index');
        }

        $oauthState = Str::random(40);
        $request->session()->put('sparc_v3.yt_oauth_state', $oauthState);

        return Inertia::location($service->buildOAuthUrl($oauthState));
    }

    /**
     * Handle Google OAuth 2.0 callback (`GET /settings/youtube/oauth/callback`).
     */
    public function handleOAuthCallback(Request $request): RedirectResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang dapat memproses otorisasi Google.');
        }

        if ($request->filled('error')) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Otorisasi Google Dibatalkan',
                (string) $request->query('error_description', $request->query('error', 'Proses otorisasi Google tidak diselesaikan.'))
            );

            return to_route('settings.index');
        }

        $savedState = $request->session()->pull('sparc_v3.yt_oauth_state');
        $incomingState = (string) $request->query('state');
        $code = (string) $request->query('code');

        if (! is_string($savedState) || $savedState === '' || ! hash_equals($savedState, $incomingState) || $code === '') {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Sesi Otorisasi Tidak Valid',
                'Sesi otorisasi Google kedaluwarsa atau tidak valid. Silakan coba hubungkan kembali.'
            );

            return to_route('settings.index');
        }

        $service = new YouTubeApiService;
        $tokenRes = $service->exchangeCodeForTokens($code);

        if (! ($tokenRes['success'] ?? false) || empty($tokenRes['access_token'])) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Gagal Menukar Token Google',
                $tokenRes['error'] ?? 'Tidak dapat memperoleh token akses dari server Google.'
            );

            return to_route('settings.index');
        }

        $accessToken = (string) $tokenRes['access_token'];
        $channelsRes = $service->fetchMyChannels($accessToken);

        if (! ($channelsRes['success'] ?? false) || empty($channelsRes['channels'])) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Channel YouTube Tidak Ditemukan',
                $channelsRes['error'] ?? 'Akun Google yang dipilih belum memiliki channel YouTube aktif.'
            );

            return to_route('settings.index');
        }

        $channels = $channelsRes['channels'];
        $chosen = $channels[0];
        $conn = YouTubeConnection::current();

        $conn->update([
            'channel_id' => $chosen['channelId'],
            'channel_title' => $chosen['title'],
            'custom_url' => $chosen['customUrl'],
            'description' => $chosen['description'],
            'thumbnail_url' => $chosen['thumbnailUrl'],
            'uploads_playlist_id' => $chosen['uploadsPlaylistId'],
            'channel_published_at' => $chosen['publishedAt'] ?? null,
            'subscriber_count' => $chosen['subscriberCount'],
            'view_count' => $chosen['viewCount'],
            'video_count' => $chosen['videoCount'],
            'candidate_channels' => $channels,
            'connected' => true,
            'last_tested_at' => now(),
            'connected_by' => auth()->id(),
        ]);

        if (empty($tokenRes['scopes'])) {
            $service->inspectTokenScopes($accessToken);
        }

        // Best-effort initial playlists & analytics pull (silent if not yet permitted or testing)
        try {
            $service->syncPlaylists();
        } catch (\Throwable) {
            // Best effort
        }

        $displayHandle = $chosen['customUrl'] !== '' ? $chosen['customUrl'] : $chosen['title'];

        if (count($channels) > 1) {
            WorkspaceV3Controller::flashToast(
                $request,
                'info',
                'Pilih Channel YouTube',
                sprintf('Ditemukan %d channel YouTube. Channel %s otomatis dipilih; Anda dapat menggantinya di kartu YouTube.', count($channels), $displayHandle)
            );
        } else {
            WorkspaceV3Controller::flashToast(
                $request,
                'success',
                'YouTube Terhubung!',
                sprintf('Berhasil terhubung ke channel %s melalui Google OAuth 2.0.', $displayHandle)
            );
        }

        return to_route('settings.index');
    }

    /**
     * Select active YouTube channel from discovered candidate channels (`POST /settings/youtube/select-channel`).
     */
    public function selectChannel(Request $request): RedirectResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang dapat memilih channel integrasi.');
        }

        $validated = $request->validate([
            'channel_id' => ['required', 'string', 'max:100'],
        ]);

        $conn = YouTubeConnection::current();
        $candidates = is_array($conn->candidate_channels) ? $conn->candidate_channels : [];
        $chosen = collect($candidates)->firstWhere('channelId', $validated['channel_id']);

        if (! is_array($chosen)) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Channel Tidak Ditemukan',
                'Channel yang dipilih tidak tersedia pada daftar hasil otorisasi.'
            );

            return back();
        }

        $conn->update([
            'channel_id' => (string) $chosen['channelId'],
            'channel_title' => (string) ($chosen['title'] ?? ''),
            'custom_url' => (string) ($chosen['customUrl'] ?? ''),
            'description' => (string) ($chosen['description'] ?? ''),
            'thumbnail_url' => (string) ($chosen['thumbnailUrl'] ?? ''),
            'uploads_playlist_id' => (string) ($chosen['uploadsPlaylistId'] ?? ''),
            'channel_published_at' => $chosen['publishedAt'] ?? null,
            'subscriber_count' => $chosen['subscriberCount'] ?? null,
            'view_count' => $chosen['viewCount'] ?? null,
            'video_count' => $chosen['videoCount'] ?? null,
            'channel_insights' => null,
            'demographics_data' => null,
            'traffic_sources_data' => null,
            'extended_analytics_data' => null,
            'playlists_data' => null,
            'archive_next_page_token' => null,
            'connected' => true,
            'last_tested_at' => now(),
            'connected_by' => auth()->id(),
        ]);

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Channel Aktif Diperbarui',
            sprintf('SPARC kini terhubung ke channel YouTube %s.', $chosen['title'] ?? $chosen['channelId'])
        );

        return back();
    }

    /**
     * Manually refresh Google OAuth access token (`POST /settings/youtube/refresh-token`).
     */
    public function refreshToken(Request $request): RedirectResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang dapat memperbarui token Google OAuth.');
        }

        $service = new YouTubeApiService;
        $res = $service->refreshAccessToken();

        if (! ($res['success'] ?? false)) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Gagal Memperbarui Token',
                $res['error'] ?? 'Tidak dapat memperbarui access token dari server Google.'
            );

            return back();
        }

        $service->inspectTokenScopes($res['access_token'] ?? null);

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Token Google Diperbarui!',
            'Access token Google OAuth aktif telah diperbarui menggunakan refresh token.'
        );

        return back();
    }

    /**
     * Sync channel profile & YouTube Analytics for an optional date preset / custom range (`POST /settings/youtube/sync-profile`).
     */
    public function syncProfile(Request $request): RedirectResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false) || $state['can']['managePublishing'] || $state['can']['editContent'])) {
            abort(403, 'Peran Anda tidak diizinkan menyinkronkan profil & analitik YouTube.');
        }

        $validated = $request->validate([
            'date_preset' => ['nullable', 'string', 'in:last_7d,last_28d,last_90d,last_365d,lifetime,custom'],
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'],
            'include_demographics' => ['nullable', 'boolean'],
            'include_extended' => ['nullable', 'boolean'],
            'include_playlists' => ['nullable', 'boolean'],
        ]);

        $service = new YouTubeApiService;
        if (! $service->isConfigured()) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'YouTube Belum Terhubung',
                'Hubungkan channel YouTube melalui Google OAuth di menu Pengaturan terlebih dahulu.'
            );

            return back();
        }

        $datePreset = $validated['date_preset'] ?? null;
        $dateFrom = $validated['date_from'] ?? null;
        $dateTo = $validated['date_to'] ?? null;

        $res = $service->syncChannelProfileAndAnalytics(28, $dateFrom, $dateTo, $datePreset);
        if (! ($res['success'] ?? false)) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Sinkronisasi Profil YouTube Gagal',
                $res['error'] ?? 'Gagal menyinkronkan data channel YouTube.'
            );

            return back();
        }

        if (! empty($validated['include_demographics'])) {
            $service->syncDemographicsAndTraffic(90, $dateFrom, $dateTo, $datePreset);
        }

        if (! empty($validated['include_extended']) || ! empty($validated['include_demographics'])) {
            $service->syncExtendedAnalytics(28, $dateFrom, $dateTo, $datePreset);
        }

        if (! empty($validated['include_playlists'])) {
            $service->syncPlaylists();
        }

        $periodLabel = (string) ($res['insights']['period_label'] ?? '28 Hari Terakhir');

        WorkspaceV3Controller::flashToast(
            $request,
            isset($res['warning']) ? 'warning' : 'success',
            'Profil & Analitik YouTube Disinkronkan',
            $res['warning'] ?? sprintf('Statistik subscriber, views, dan watch time channel (%s) telah diperbarui.', $periodLabel)
        );

        return back();
    }

    /**
     * Sync audience demographics & traffic sources (`POST /settings/youtube/sync-demographics`).
     */
    public function syncDemographics(Request $request): RedirectResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false) || $state['can']['managePublishing'] || $state['can']['editContent'])) {
            abort(403, 'Peran Anda tidak diizinkan menyinkronkan demografi audiens YouTube.');
        }

        $validated = $request->validate([
            'date_preset' => ['nullable', 'string', 'in:last_7d,last_28d,last_90d,last_365d,lifetime,custom'],
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'],
        ]);

        $service = new YouTubeApiService;
        if (! $service->isConfigured()) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'YouTube Belum Terhubung',
                'Hubungkan channel YouTube terlebih dahulu di menu Pengaturan.'
            );

            return back();
        }

        $res = $service->syncDemographicsAndTraffic(
            90,
            $validated['date_from'] ?? null,
            $validated['date_to'] ?? null,
            $validated['date_preset'] ?? null,
        );
        if (! ($res['success'] ?? false)) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Sinkronisasi Demografi Gagal',
                $res['error'] ?? 'Gagal menarik demografi dan sumber trafik dari YouTube Analytics API.'
            );

            return back();
        }

        $service->syncExtendedAnalytics(
            90,
            $validated['date_from'] ?? null,
            $validated['date_to'] ?? null,
            $validated['date_preset'] ?? null,
        );

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Demografi, Trafik & Perangkat Disinkronkan',
            'Data sebaran usia, gender, negara, sumber trafik, perangkat, dan status subscriber telah diperbarui.'
        );

        return back();
    }

    /**
     * Sync channel playlists from YouTube Data API (`POST /settings/youtube/sync-playlists`).
     */
    public function syncPlaylists(Request $request): RedirectResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false) || $state['can']['managePublishing'] || $state['can']['editContent'])) {
            abort(403, 'Peran Anda tidak diizinkan menyinkronkan daftar playlist YouTube.');
        }

        $service = new YouTubeApiService;
        if (! $service->isConfigured()) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'YouTube Belum Terhubung',
                'Hubungkan channel YouTube terlebih dahulu di menu Pengaturan.'
            );

            return back();
        }

        $res = $service->syncPlaylists();
        if (! ($res['success'] ?? false)) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Sinkronisasi Playlist Gagal',
                $res['error'] ?? 'Gagal menarik daftar playlist dari YouTube Data API.'
            );

            return back();
        }

        $count = count($res['playlists'] ?? []);
        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Daftar Playlist YouTube Disinkronkan',
            sprintf('%d playlist aktif dari channel Anda siap dipilih saat unggah video.', $count)
        );

        return back();
    }

    /**
     * Disconnect YouTube OAuth connection (`DELETE /settings/youtube/disconnect`).
     */
    public function disconnect(Request $request): RedirectResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang memiliki akses memutuskan integrasi.');
        }

        $service = new YouTubeApiService;
        $service->revokeToken();

        YouTubeConnection::current()->update([
            'channel_id' => null,
            'channel_title' => null,
            'custom_url' => null,
            'description' => null,
            'thumbnail_url' => null,
            'uploads_playlist_id' => null,
            'subscriber_count' => null,
            'view_count' => null,
            'video_count' => null,
            'channel_insights' => null,
            'demographics_data' => null,
            'traffic_sources_data' => null,
            'extended_analytics_data' => null,
            'playlists_data' => null,
            'channel_published_at' => null,
            'granted_scopes' => null,
            'archive_next_page_token' => null,
            'access_token' => null,
            'refresh_token' => null,
            'candidate_channels' => null,
            'token_expires_at' => null,
            'token_refreshed_at' => null,
            'connected' => false,
        ]);

        WorkspaceV3Controller::flashToast(
            $request,
            'info',
            'Integrasi YouTube Diputuskan',
            'Koneksi channel YouTube telah diputuskan dari SPARC Workspace.'
        );

        return back();
    }

    /**
     * Render every synced YouTube video/Shorts with performance metrics (`GET /youtube/library`).
     */
    public function libraryIndex(Request $request): Response
    {
        WorkspaceV3Controller::resolveAuthContextData($request);
        $pageData = WorkspaceV3Controller::queryYouTubeLibraryPage($request, 50);

        return Inertia::render('YoutubeLibrary/Index', [
            'today' => now()->toDateString(),
            'contentItems' => $pageData['contentItems'],
            'monthOptions' => $pageData['monthOptions'],
            'kpi' => $pageData['kpi'],
            'pagination' => $pageData['pagination'],
            'filters' => $pageData['filters'],
            'archiveSyncState' => WorkspaceV3Controller::buildYouTubeArchiveSyncState(),
            'team' => WorkspaceV3Controller::loadRealTeam(),
        ]);
    }

    /**
     * Chunked batch video sync endpoint (`POST /content/youtube/sync-batch`).
     */
    public function syncBatch(Request $request): JsonResponse
    {
        $auth = WorkspaceV3Controller::resolveAuthContextData($request);
        $can = $auth['can'] ?? [];
        if (! (($can['editContent'] ?? false) || ($can['managePublishing'] ?? false))) {
            abort(403, 'Peran Anda tidak diizinkan menyinkronkan video YouTube.');
        }

        $validated = $request->validate([
            'page_token' => ['nullable', 'string', 'max:500'],
            'batch_size' => ['nullable', 'integer', 'min:5', 'max:50'],
            'finish' => ['nullable', 'boolean'],
            'include_full_analytics' => ['nullable', 'boolean'],
            'date_preset' => ['nullable', 'string', 'in:last_7d,last_28d,last_90d,last_365d,lifetime,custom'],
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'],
            'mode' => ['nullable', 'string', 'in:smart,archive'],
            'reset_cursor' => ['nullable', 'boolean'],
        ]);

        $service = new YouTubeApiService;
        if (! $service->isConfigured()) {
            return response()->json([
                'success' => false,
                'error' => 'Koneksi YouTube belum terhubung. Hubungkan akun Google di menu Pengaturan terlebih dahulu.',
            ], 422);
        }

        if ($request->boolean('finish')) {
            $savedInsights = YouTubeConnection::current()->channel_insights ?? [];
            $savedPreset = is_array($savedInsights) && ! empty($savedInsights['date_preset'])
                ? (string) $savedInsights['date_preset']
                : null;
            $preset = $validated['date_preset'] ?? $savedPreset;
            $from = $validated['date_from'] ?? ($preset === 'custom' && is_array($savedInsights) ? ($savedInsights['date_from'] ?? null) : null);
            $to = $validated['date_to'] ?? ($preset === 'custom' && is_array($savedInsights) ? ($savedInsights['date_to'] ?? null) : null);

            $service->syncChannelProfileAndAnalytics(28, $from, $to, $preset);

            if ($request->boolean('include_full_analytics')) {
                $service->syncDemographicsAndTraffic(90, $from, $to, $preset);
                $service->syncExtendedAnalytics(28, $from, $to, $preset);
                $service->syncPlaylists();
            }

            return response()->json([
                'success' => true,
                'finished' => true,
            ]);
        }

        $mode = (string) ($validated['mode'] ?? 'smart');
        $batchSize = (int) ($validated['batch_size'] ?? 50);
        $pageToken = isset($validated['page_token']) && trim((string) $validated['page_token']) !== ''
            ? trim((string) $validated['page_token'])
            : null;

        $result = $service->syncVideosBatch(
            $batchSize,
            $mode,
            $pageToken,
            $request->boolean('reset_cursor')
        );

        if (! ($result['success'] ?? false)) {
            return response()->json($result, 422);
        }

        return response()->json($result);
    }

    /**
     * Backfill per-video watch time & analytics (`POST /content/youtube/sync-analytics-batch`).
     */
    public function syncAnalyticsBatch(Request $request): JsonResponse
    {
        $auth = WorkspaceV3Controller::resolveAuthContextData($request);
        $can = $auth['can'] ?? [];
        if (! (($can['editContent'] ?? false) || ($can['managePublishing'] ?? false))) {
            abort(403, 'Peran Anda tidak diizinkan menyinkronkan analitik video YouTube.');
        }

        $validated = $request->validate([
            'batch_size' => ['nullable', 'integer', 'min:5', 'max:50'],
        ]);

        $service = new YouTubeApiService;
        if (! $service->isConfigured()) {
            return response()->json([
                'success' => false,
                'error' => 'Koneksi YouTube belum terhubung.',
            ], 422);
        }

        $res = $service->syncVideoAnalyticsBatch((int) ($validated['batch_size'] ?? 50));

        if (! ($res['success'] ?? false)) {
            return response()->json($res, 422);
        }

        return response()->json($res);
    }

    /**
     * Sync single YouTube content item (`POST /content/{id}/sync-youtube`).
     */
    public function syncSingleContent(Request $request, string $id): RedirectResponse
    {
        $auth = WorkspaceV3Controller::resolveAuthContextData($request);
        $can = $auth['can'] ?? [];
        if (! (($can['editContent'] ?? false) || ($can['managePublishing'] ?? false))) {
            abort(403, 'Peran Anda tidak diizinkan menyinkronkan metrik konten YouTube.');
        }

        $item = $this->resolveContentItem($id);
        if (! $item instanceof ContentItem) {
            WorkspaceV3Controller::flashToast($request, 'error', 'Konten Tidak Ditemukan', 'Item konten YouTube tidak ditemukan.');

            return back();
        }

        $service = new YouTubeApiService;
        if (! $service->isConfigured()) {
            WorkspaceV3Controller::flashToast($request, 'error', 'YouTube Belum Terhubung', 'Hubungkan channel YouTube di menu Pengaturan terlebih dahulu.');

            return back();
        }

        $res = $service->syncSingleContentItem($item);
        if (! ($res['success'] ?? false)) {
            WorkspaceV3Controller::flashToast($request, 'error', 'Sinkronisasi YouTube Gagal', $res['error'] ?? 'Gagal menarik metrik video YouTube.');

            return back();
        }

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Metrik YouTube Disinkronkan',
            sprintf('Statistik views, likes, dan watch time untuk "%s" telah diperbarui.', $item->title)
        );

        return back();
    }

    /**
     * Direct upload or native YouTube schedule (`POST /publishing/youtube/publish`).
     */
    public function publishOrSchedule(PublishYouTubeVideoRequest $request): RedirectResponse
    {
        $state = WorkspaceV3Controller::hydrateWorkspace($request);
        $validated = $request->validated();

        $publicationId = isset($validated['publication_id']) ? trim((string) $validated['publication_id']) : '';
        if ($publicationId !== '') {
            /** @var array<int, array<string, mixed>> $allPubs */
            $allPubs = $state['publications'];
            $matchedPub = collect($allPubs)->firstWhere('id', $publicationId);

            if (is_array($matchedPub)) {
                $checklist = is_array($matchedPub['checklist'] ?? null) ? $matchedPub['checklist'] : [];
                $hasUnchecked = collect($checklist)->contains(fn (array $c): bool => empty($c['checked']));
                if ($hasUnchecked) {
                    throw ValidationException::withMessages([
                        'checklist' => 'Seluruh butir checklist pra-publikasi kanal wajib dicentang 100% sebelum mengunggah atau menjadwalkan video ke YouTube.',
                    ]);
                }
            }
        }

        $videoSource = null;
        /** @var UploadedFile|null $videoFile */
        $videoFile = $request->file('video_file');
        if ($videoFile !== null && $videoFile->isValid()) {
            $storedPath = Storage::disk('public')->putFile('youtube-uploads/videos', $videoFile);
            $videoSource = [
                'type' => 'local',
                'disk' => 'public',
                'disk_path' => $storedPath,
                'mime_type' => $videoFile->getMimeType() ?: 'video/mp4',
                'original_name' => $videoFile->getClientOriginalName(),
                'size_bytes' => $videoFile->getSize(),
            ];
        } elseif (! empty($validated['video_url'])) {
            $videoSource = [
                'type' => 'url',
                'url' => trim((string) $validated['video_url']),
                'mime_type' => 'video/mp4',
            ];
        }

        if ($videoSource === null) {
            throw ValidationException::withMessages([
                'video_file' => 'Unggah berkas video (.mp4/.mov/.webm) atau masukkan tautan video HTTPS publik terlebih dahulu.',
            ]);
        }

        $thumbnailSource = null;
        /** @var UploadedFile|null $thumbFile */
        $thumbFile = $request->file('thumbnail_file');
        if ($thumbFile !== null && $thumbFile->isValid()) {
            $storedThumbPath = Storage::disk('public')->putFile('youtube-uploads/thumbnails', $thumbFile);
            $thumbnailSource = [
                'type' => 'local',
                'disk' => 'public',
                'disk_path' => $storedThumbPath,
                'mime_type' => $thumbFile->getMimeType() ?: 'image/jpeg',
                'original_name' => $thumbFile->getClientOriginalName(),
            ];
        } elseif (! empty($validated['thumbnail_url'])) {
            $thumbnailSource = [
                'type' => 'url',
                'url' => trim((string) $validated['thumbnail_url']),
                'mime_type' => 'image/jpeg',
            ];
        }

        $rawTags = $validated['tags'] ?? [];
        $tags = [];
        if (is_array($rawTags)) {
            $tags = array_values(array_filter(array_map(static fn ($t): string => trim((string) $t), $rawTags)));
        } elseif (is_string($rawTags) && trim($rawTags) !== '') {
            $tags = array_values(array_filter(array_map('trim', explode(',', $rawTags))));
        }

        $contentItem = $this->resolveContentItem($validated['content_item_id'] ?? null)
            ?? $this->resolveContentItem($publicationId);

        $publishMode = (string) $validated['publish_mode'];
        $scheduledAt = $publishMode === 'scheduled' && ! empty($validated['scheduled_at'])
            ? Carbon::parse((string) $validated['scheduled_at'])
            : now();

        $schedule = YouTubeSchedule::create([
            'publication_slot_id' => $publicationId !== '' ? $publicationId : null,
            'content_item_id' => $contentItem?->id,
            'video_type' => strtoupper((string) $validated['video_type']),
            'title' => trim((string) $validated['title']),
            'description' => isset($validated['description']) ? (string) $validated['description'] : ($contentItem?->caption ?? ''),
            'tags' => array_slice($tags, 0, 30),
            'category_id' => trim((string) ($validated['category_id'] ?? '22')) ?: '22',
            'privacy_status' => (string) $validated['privacy_status'],
            'made_for_kids' => $request->boolean('made_for_kids'),
            'playlist_id' => ! empty($validated['playlist_id']) ? trim((string) $validated['playlist_id']) : null,
            'video_source' => $videoSource,
            'thumbnail_source' => $thumbnailSource,
            'publish_mode' => $publishMode,
            'status' => 'queued',
            'scheduled_at' => $scheduledAt,
            'created_by' => auth()->id(),
        ]);

        $service = new YouTubeApiService;
        if (! $service->isConfigured()) {
            $schedule->update([
                'status' => 'failed',
                'error_message' => 'Koneksi YouTube OAuth belum terhubung.',
            ]);

            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'YouTube Belum Terhubung',
                'Hubungkan channel YouTube di menu Pengaturan sebelum mengunggah video langsung dari SPARC.'
            );

            return back();
        }

        $result = $service->publishSchedule($schedule);
        if (! ($result['success'] ?? false)) {
            WorkspaceV3Controller::flashToast(
                $request,
                'error',
                'Upload YouTube Gagal',
                $result['error'] ?? 'Gagal mengunggah video ke YouTube Data API.'
            );

            return back();
        }

        $permalink = (string) ($result['permalink'] ?? '');
        if (($result['status'] ?? '') === 'scheduled_on_youtube') {
            WorkspaceV3Controller::pushNotification(
                $request,
                'info',
                'Video YouTube Dijadwalkan',
                sprintf(
                    'Video "%s" berhasil diunggah dan dijadwalkan tayang otomatis di YouTube pada %s WIB.',
                    $schedule->title,
                    $scheduledAt->format('d M Y, H:i')
                ),
                '/publishing'
            );

            WorkspaceV3Controller::flashToast(
                $request,
                isset($result['warning']) ? 'warning' : 'success',
                'Dijadwalkan di YouTube!',
                $result['warning'] ?? sprintf('Video diunggah & dijadwalkan tayang pada %s WIB (%s).', $scheduledAt->format('d M Y, H:i'), $permalink)
            );

            return back();
        }

        $this->markSessionPublicationLive($request, $publicationId, $contentItem?->id ? (string) $contentItem->id : null, $permalink);

        WorkspaceV3Controller::pushNotification(
            $request,
            'success',
            'Berhasil Tayang di YouTube!',
            sprintf('"%s" telah dipublikasikan langsung ke YouTube (%s).', $schedule->title, $permalink),
            '/report'
        );

        WorkspaceV3Controller::flashToast(
            $request,
            isset($result['warning']) ? 'warning' : 'success',
            'Berhasil Dipublikasikan ke YouTube!',
            $result['warning'] ?? sprintf('Video YouTube resmi tayang: %s', $permalink)
        );

        return back();
    }

    /**
     * Cancel a queued/failed/scheduled YouTube upload (`DELETE /publishing/youtube/schedules/{schedule}`).
     */
    public function cancelSchedule(Request $request, YouTubeSchedule $schedule): RedirectResponse
    {
        $state = WorkspaceV3Controller::resolveAuthContextData($request);
        if (! $state['can']['managePublishing']) {
            abort(403, 'Peran Anda tidak diizinkan membatalkan jadwal publikasi YouTube.');
        }

        if ($schedule->status === 'published') {
            WorkspaceV3Controller::flashToast(
                $request,
                'warning',
                'Sudah Tayang',
                'Video yang sudah resmi tayang di YouTube tidak dapat dibatalkan dari antrean.'
            );

            return back();
        }

        $schedule->update(['status' => 'cancelled']);

        WorkspaceV3Controller::flashToast(
            $request,
            'info',
            'Jadwal YouTube Dibatalkan',
            'Antrean publikasi YouTube telah dibatalkan di SPARC.'
        );

        return back();
    }

    /**
     * Mirror live YouTube permalink back to session publication & content items when present.
     */
    protected function markSessionPublicationLive(
        Request $request,
        string $publicationId,
        ?string $contentItemId,
        string $permalink
    ): void {
        if (! $request->hasSession()) {
            return;
        }

        /** @var array<int, array<string, mixed>> $pubs */
        $pubs = $request->session()->get('sparc_v3.publications', []);
        $matchedSessionContentId = null;

        foreach ($pubs as $idx => $pub) {
            if (
                ($publicationId !== '' && ($pub['id'] ?? '') === $publicationId)
                || ($contentItemId !== null && (string) ($pub['contentItemId'] ?? '') === $contentItemId)
            ) {
                $pubs[$idx]['publishedActualAt'] = WorkspaceV3Controller::TODAY.' '.now()->format('H:i');
                $pubs[$idx]['publishedUrl'] = $permalink;
                $matchedSessionContentId = (string) ($pub['contentItemId'] ?? '');
            }
        }
        $request->session()->put('sparc_v3.publications', $pubs);

        $targetContentId = $matchedSessionContentId ?: $contentItemId;
        if ($targetContentId) {
            /** @var array<int, array<string, mixed>> $items */
            $items = $request->session()->get('sparc_v3.content_items', []);
            foreach ($items as $idx => $item) {
                if (($item['id'] ?? '') === $targetContentId) {
                    $items[$idx]['status'] = 'published';
                    $items[$idx]['publishedUrl'] = $permalink;
                }
            }
            $request->session()->put('sparc_v3.content_items', $items);
        }
    }
}
