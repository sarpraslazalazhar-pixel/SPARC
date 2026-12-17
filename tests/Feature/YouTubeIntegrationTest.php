<?php

namespace Tests\Feature;

use App\Models\AiAnalysis;
use App\Models\ContentItem;
use App\Models\Role;
use App\Models\User;
use App\Models\YouTubeConnection;
use App\Models\YouTubeSchedule;
use App\Services\ContentAnalyzerService;
use App\Services\RbacService;
use App\Services\SparcExcelReportService;
use App\Services\TraceApuToolRegistry;
use App\Services\YouTubeApiService;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia;
use Prism\Prism\Facades\Prism;
use Prism\Prism\Testing\StructuredResponseFake;
use Tests\TestCase;
use ZipArchive;

class YouTubeIntegrationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(PreventRequestForgery::class);
        RbacService::ensureSeeded();
        Storage::fake('public');

        config([
            'services.youtube.client_id' => 'test-yt-client-id.apps.googleusercontent.com',
            'services.youtube.client_secret' => 'test-yt-client-secret',
            'services.youtube.redirect_uri' => 'https://sparc.test/settings/youtube/oauth/callback',
            'services.youtube.oauth_scopes' => implode(' ', YouTubeApiService::FULL_OAUTH_SCOPES),
        ]);
    }

    /**
     * Create an active user synchronized to the requested role slug.
     *
     * @param  array<string, mixed>  $overrides
     */
    private function createUserWithRole(string $roleSlug, array $overrides = []): User
    {
        $user = User::factory()->create(array_merge([
            'role' => $roleSlug,
            'primary_role' => $roleSlug,
            'is_active' => true,
        ], $overrides));

        $roleId = Role::query()->where('slug', $roleSlug)->value('id');
        if ($roleId !== null) {
            $user->syncRbacRoles([(int) $roleId], $roleSlug);
        }

        return $user->fresh(['roles']) ?? $user;
    }

    /**
     * Build a connected YouTube connection for test scenarios.
     *
     * @param  array<string, mixed>  $overrides
     */
    private function seedConnectedYouTube(array $overrides = []): YouTubeConnection
    {
        $conn = YouTubeConnection::current();
        $conn->update(array_merge([
            'channel_id' => 'UC_SPARC_TEST_01',
            'channel_title' => 'Kanal Humas Resmi',
            'custom_url' => '@humasresmi',
            'description' => 'Channel resmi layanan informasi publik.',
            'thumbnail_url' => 'https://yt3.ggpht.com/channel-avatar.jpg',
            'uploads_playlist_id' => 'UU_SPARC_TEST_01',
            'subscriber_count' => 14200,
            'view_count' => 520000,
            'video_count' => 12,
            'access_token' => 'ya29.test-access-token',
            'refresh_token' => '1//test-refresh-token',
            'token_expires_at' => now()->addHour(),
            'token_refreshed_at' => now(),
            'granted_scopes' => YouTubeApiService::FULL_OAUTH_SCOPES,
            'requested_scopes' => YouTubeApiService::FULL_OAUTH_SCOPES,
            'connected' => true,
            'last_tested_at' => now(),
        ], $overrides));

        return $conn->fresh() ?? $conn;
    }

    public function test_env_only_credentials_and_no_secret_or_client_id_leak_in_settings(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);

        $conn = YouTubeConnection::current();
        $this->assertSame('test-yt-client-id.apps.googleusercontent.com', $conn->resolvedClientId());
        $this->assertSame('test-yt-client-secret', $conn->resolvedClientSecret());

        // Even if credential fields are sent via PATCH, only requested_scopes are persisted; DB credentials stay ignored
        $conn->forceFill([
            'client_id' => 'db-override-should-ignore.apps.googleusercontent.com',
            'client_secret' => 'db-secret-should-ignore',
        ])->save();

        $this->patch('/settings/youtube', [
            'client_id' => 'attacker-client-id.apps.googleusercontent.com',
            'client_secret' => 'attacker-secret-value-999',
            'requested_scopes' => [
                YouTubeApiService::SCOPE_READONLY,
                YouTubeApiService::SCOPE_ANALYTICS,
            ],
        ])->assertRedirect();

        $freshConn = YouTubeConnection::current();
        $this->assertSame('test-yt-client-id.apps.googleusercontent.com', $freshConn->resolvedClientId());
        $this->assertSame('test-yt-client-secret', $freshConn->resolvedClientSecret());
        $this->assertSame([
            YouTubeApiService::SCOPE_READONLY,
            YouTubeApiService::SCOPE_ANALYTICS,
        ], $freshConn->requested_scopes);

        $freshConn->update([
            'access_token' => 'secret-access-tok-abc',
            'refresh_token' => 'secret-refresh-tok-xyz',
        ]);

        $this->get('/settings')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Settings/Index')
                ->where('settings.youtube.hasClientId', true)
                ->where('settings.youtube.hasClientSecret', true)
                ->where('settings.youtube.oauthReady', true)
                ->where('settings.youtube.hasAccessToken', true)
                ->where('settings.youtube.hasRefreshToken', true)
                ->where('settings.youtube', function ($yt): bool {
                    $arr = collect($yt)->all();
                    $serialized = json_encode($arr) ?: '';

                    return ! array_key_exists('clientId', $arr)
                        && ! array_key_exists('clientIdSource', $arr)
                        && ! array_key_exists('client_id', $arr)
                        && ! array_key_exists('client_secret', $arr)
                        && ! array_key_exists('access_token', $arr)
                        && ! array_key_exists('refresh_token', $arr)
                        && ! str_contains($serialized, 'test-yt-client-id.apps.googleusercontent.com')
                        && ! str_contains($serialized, 'test-yt-client-secret')
                        && ! str_contains($serialized, 'db-override-should-ignore')
                        && ! str_contains($serialized, 'attacker-secret-value-999')
                        && ! str_contains($serialized, 'secret-access-tok-abc')
                        && ! str_contains($serialized, 'secret-refresh-tok-xyz');
                })
            );
    }

    public function test_google_oauth_redirect_csrf_guard_and_multi_channel_callback_selection(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);

        $redirectRes = $this->get('/settings/youtube/oauth/redirect');
        $redirectRes->assertRedirect();
        $location = (string) $redirectRes->headers->get('Location');

        $this->assertStringStartsWith(YouTubeApiService::OAUTH_AUTH_URL.'?', $location);
        $this->assertStringContainsString('access_type=offline', $location);
        $this->assertStringContainsString('prompt=consent', $location);
        $this->assertStringContainsString('client_id=test-yt-client-id.apps.googleusercontent.com', $location);

        parse_str((string) parse_url($location, PHP_URL_QUERY), $queryParams);
        $validState = (string) ($queryParams['state'] ?? '');
        $this->assertNotSame('', $validState);

        // State mismatch must be rejected
        $this->withSession(['sparc_v3.yt_oauth_state' => $validState])
            ->get('/settings/youtube/oauth/callback?state=invalid-csrf-state&code=auth-code-1')
            ->assertRedirect('/settings');

        $this->assertFalse(YouTubeConnection::current()->connected);

        Http::fake([
            YouTubeApiService::OAUTH_TOKEN_URL => Http::response([
                'access_token' => 'ya29.oauth-live-token',
                'refresh_token' => '1//oauth-live-refresh',
                'expires_in' => 3600,
                'scope' => implode(' ', YouTubeApiService::FULL_OAUTH_SCOPES),
            ], 200),
            YouTubeApiService::DATA_API_BASE.'/channels*' => Http::response([
                'items' => [
                    [
                        'id' => 'UC_MAIN_01',
                        'snippet' => [
                            'title' => 'Kanal Utama Instansi',
                            'customUrl' => '@kanalutama',
                            'description' => 'Deskripsi utama',
                            'thumbnails' => ['high' => ['url' => 'https://yt3.ggpht.com/main.jpg']],
                        ],
                        'statistics' => [
                            'subscriberCount' => '15000',
                            'viewCount' => '450000',
                            'videoCount' => '80',
                        ],
                        'contentDetails' => [
                            'relatedPlaylists' => ['uploads' => 'UU_MAIN_01'],
                        ],
                    ],
                    [
                        'id' => 'UC_SECOND_02',
                        'snippet' => [
                            'title' => 'Kanal Layanan Khusus',
                            'customUrl' => '@layanankhusus',
                            'description' => 'Deskripsi kedua',
                            'thumbnails' => ['high' => ['url' => 'https://yt3.ggpht.com/second.jpg']],
                        ],
                        'statistics' => [
                            'subscriberCount' => '4200',
                            'viewCount' => '98000',
                            'videoCount' => '25',
                        ],
                        'contentDetails' => [
                            'relatedPlaylists' => ['uploads' => 'UU_SECOND_02'],
                        ],
                    ],
                ],
            ], 200),
        ]);

        $this->withSession(['sparc_v3.yt_oauth_state' => $validState])
            ->get('/settings/youtube/oauth/callback?state='.$validState.'&code=valid-google-code')
            ->assertRedirect('/settings');

        $conn = YouTubeConnection::current();
        $this->assertTrue($conn->connected);
        $this->assertSame('UC_MAIN_01', $conn->channel_id);
        $this->assertSame('UU_MAIN_01', $conn->uploads_playlist_id);
        $this->assertCount(2, $conn->candidate_channels ?? []);

        // Switch active channel via multi-channel selector
        $this->post('/settings/youtube/select-channel', [
            'channel_id' => 'UC_SECOND_02',
        ])->assertRedirect();

        $switched = YouTubeConnection::current();
        $this->assertSame('UC_SECOND_02', $switched->channel_id);
        $this->assertSame('Kanal Layanan Khusus', $switched->channel_title);
        $this->assertSame('UU_SECOND_02', $switched->uploads_playlist_id);
    }

    public function test_automatic_access_token_refresh_when_expiring(): void
    {
        $this->seedConnectedYouTube([
            'access_token' => 'ya29.expired-token',
            'refresh_token' => '1//valid-refresh-tok',
            'token_expires_at' => now()->subMinute(),
        ]);

        Http::fake([
            YouTubeApiService::OAUTH_TOKEN_URL => Http::response([
                'access_token' => 'ya29.refreshed-fresh-token',
                'expires_in' => 3600,
                'scope' => implode(' ', YouTubeApiService::FULL_OAUTH_SCOPES),
            ], 200),
        ]);

        $service = new YouTubeApiService;
        $token = $service->ensureValidAccessToken();

        $this->assertSame('ya29.refreshed-fresh-token', $token);
        $this->assertSame('ya29.refreshed-fresh-token', YouTubeConnection::current()->access_token);

        Http::assertSent(fn (HttpClientRequest $req): bool => $req->url() === YouTubeApiService::OAUTH_TOKEN_URL
            && ($req['grant_type'] ?? null) === 'refresh_token'
            && ($req['refresh_token'] ?? null) === '1//valid-refresh-tok'
        );
    }

    public function test_chunked_archive_and_smart_sync_classifies_shorts_deduplicates_and_renders_library(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);
        $this->seedConnectedYouTube();

        Http::fake([
            YouTubeApiService::DATA_API_BASE.'/playlistItems*' => function (HttpClientRequest $req) {
                $pageToken = (string) ($req['pageToken'] ?? '');
                if ($pageToken === 'PAGE_2') {
                    return Http::response([
                        'items' => [
                            ['contentDetails' => ['videoId' => 'VID_HASHTAG_03']],
                        ],
                    ], 200);
                }

                return Http::response([
                    'nextPageToken' => 'PAGE_2',
                    'items' => [
                        ['contentDetails' => ['videoId' => 'VID_SHORT_01']],
                        ['contentDetails' => ['videoId' => 'VID_LONG_02']],
                    ],
                ], 200);
            },
            YouTubeApiService::DATA_API_BASE.'/videos*' => function (HttpClientRequest $req) {
                $idParam = (string) ($req['id'] ?? '');
                if (str_contains($idParam, 'VID_HASHTAG_03')) {
                    return Http::response([
                        'items' => [
                            [
                                'id' => 'VID_HASHTAG_03',
                                'snippet' => [
                                    'title' => 'Tips Cepat Antrean Online',
                                    'description' => 'Penjelasan layanan publik singkat #Shorts',
                                    'publishedAt' => now()->subDays(5)->toIso8601String(),
                                    'thumbnails' => ['high' => ['url' => 'https://i.ytimg.com/vi/VID_HASHTAG_03/hqdefault.jpg']],
                                ],
                                'contentDetails' => ['duration' => 'PT1M10S'],
                                'statistics' => ['viewCount' => '4200', 'likeCount' => '310', 'commentCount' => '18'],
                            ],
                        ],
                    ], 200);
                }

                return Http::response([
                    'items' => [
                        [
                            'id' => 'VID_SHORT_01',
                            'snippet' => [
                                'title' => 'Alur Pendaftaran 45 Detik',
                                'description' => 'Panduan cepat di loket pelayanan.',
                                'publishedAt' => now()->subDays(2)->toIso8601String(),
                                'thumbnails' => ['high' => ['url' => 'https://i.ytimg.com/vi/VID_SHORT_01/hqdefault.jpg']],
                            ],
                            'contentDetails' => ['duration' => 'PT45S'],
                            'statistics' => ['viewCount' => '9800', 'likeCount' => '640', 'commentCount' => '42'],
                        ],
                        [
                            'id' => 'VID_LONG_02',
                            'snippet' => [
                                'title' => 'Sosialisasi Lengkap Kebijakan Publik 2026',
                                'description' => 'Rekaman paparan lengkap pimpinan.',
                                'publishedAt' => now()->subDays(1)->toIso8601String(),
                                'thumbnails' => ['high' => ['url' => 'https://i.ytimg.com/vi/VID_LONG_02/hqdefault.jpg']],
                            ],
                            'contentDetails' => ['duration' => 'PT12M30S'],
                            'statistics' => ['viewCount' => '3500', 'likeCount' => '210', 'commentCount' => '19'],
                        ],
                    ],
                ], 200);
            },
        ]);

        // Page 1 archive batch
        $this->postJson('/content/youtube/sync-batch', [
            'mode' => 'archive',
            'batch_size' => 50,
        ])->assertOk()
            ->assertJson([
                'success' => true,
                'fetched_count' => 2,
                'synced_count' => 2,
                'imported_count' => 2,
                'next_cursor' => 'PAGE_2',
                'has_more' => true,
            ]);

        $this->assertSame('PAGE_2', YouTubeConnection::current()->archive_next_page_token);

        $shortItem = ContentItem::where('platform', 'youtube')->where('external_id', 'VID_SHORT_01')->firstOrFail();
        $longItem = ContentItem::where('platform', 'youtube')->where('external_id', 'VID_LONG_02')->firstOrFail();
        $this->assertSame('reels_shorts', $shortItem->format);
        $this->assertSame(45, $shortItem->duration_seconds);
        $this->assertSame(9800, (int) $shortItem->views);
        $this->assertSame('video_long', $longItem->format);
        $this->assertSame(750, $longItem->duration_seconds);

        // Page 2 archive batch resumes from stored archive_next_page_token automatically
        $this->postJson('/content/youtube/sync-batch', [
            'mode' => 'archive',
            'batch_size' => 50,
        ])->assertOk()
            ->assertJson([
                'success' => true,
                'fetched_count' => 1,
                'imported_count' => 1,
                'next_cursor' => null,
                'has_more' => false,
            ]);

        $hashtagShort = ContentItem::where('platform', 'youtube')->where('external_id', 'VID_HASHTAG_03')->firstOrFail();
        $this->assertSame('reels_shorts', $hashtagShort->format);
        $this->assertNull(YouTubeConnection::current()->archive_next_page_token);

        // Smart re-sync on existing items stops early and does not duplicate
        $this->postJson('/content/youtube/sync-batch', [
            'mode' => 'smart',
            'batch_size' => 50,
        ])->assertOk()
            ->assertJson([
                'success' => true,
                'imported_count' => 0,
                'all_existing' => true,
                'has_more' => false,
            ]);

        $this->assertSame(3, ContentItem::where('platform', 'youtube')->count());

        // Dedicated /youtube/library renders all 3 videos
        $this->get('/youtube/library')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('YoutubeLibrary/Index')
                ->has('contentItems', 3)
                ->where('kpi.totalVideos', 3)
            );
    }

    public function test_profile_analytics_demographics_traffic_and_video_analytics_backfill(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);
        $this->seedConnectedYouTube();

        $item = ContentItem::factory()->create([
            'platform' => 'youtube',
            'format' => 'video_long',
            'status' => 'published',
            'publish_date' => now()->subDays(10)->toDateString(),
            'external_id' => 'VID_METRIC_01',
            'published_url' => 'https://www.youtube.com/watch?v=VID_METRIC_01',
            'views' => 1000,
            'watch_time_seconds' => null,
        ]);

        Http::fake([
            YouTubeApiService::DATA_API_BASE.'/channels*' => Http::response([
                'items' => [
                    [
                        'id' => 'UC_SPARC_TEST_01',
                        'snippet' => [
                            'title' => 'Kanal Humas Resmi Updated',
                            'customUrl' => '@humasresmi',
                            'thumbnails' => ['high' => ['url' => 'https://yt3.ggpht.com/avatar2.jpg']],
                        ],
                        'statistics' => [
                            'subscriberCount' => '15400',
                            'viewCount' => '590000',
                            'videoCount' => '15',
                        ],
                        'contentDetails' => ['relatedPlaylists' => ['uploads' => 'UU_SPARC_TEST_01']],
                    ],
                ],
            ], 200),
            YouTubeApiService::ANALYTICS_API_BASE.'/reports*' => function (HttpClientRequest $req) {
                $dimensions = (string) ($req['dimensions'] ?? '');
                if ($dimensions === 'day') {
                    return Http::response([
                        'columnHeaders' => [
                            ['name' => 'day'],
                            ['name' => 'views'],
                            ['name' => 'estimatedMinutesWatched'],
                            ['name' => 'likes'],
                            ['name' => 'comments'],
                            ['name' => 'shares'],
                            ['name' => 'subscribersGained'],
                        ],
                        'rows' => [
                            [now()->subDay()->toDateString(), 1200, 3600, 95, 12, 8, 22],
                        ],
                    ], 200);
                }

                if ($dimensions === 'ageGroup,gender') {
                    return Http::response([
                        'columnHeaders' => [
                            ['name' => 'ageGroup'],
                            ['name' => 'gender'],
                            ['name' => 'viewerPercentage'],
                        ],
                        'rows' => [
                            ['age25-34', 'female', 44.5],
                            ['age25-34', 'male', 55.5],
                        ],
                    ], 200);
                }

                if ($dimensions === 'country') {
                    return Http::response([
                        'columnHeaders' => [
                            ['name' => 'country'],
                            ['name' => 'views'],
                            ['name' => 'estimatedMinutesWatched'],
                        ],
                        'rows' => [
                            ['ID', 28400, 92000],
                            ['MY', 1400, 3100],
                        ],
                    ], 200);
                }

                if ($dimensions === 'insightTrafficSourceType') {
                    return Http::response([
                        'columnHeaders' => [
                            ['name' => 'insightTrafficSourceType'],
                            ['name' => 'views'],
                            ['name' => 'estimatedMinutesWatched'],
                        ],
                        'rows' => [
                            ['YT_SEARCH', 14200, 46000],
                            ['SUGGESTED', 9100, 29000],
                        ],
                    ], 200);
                }

                if ($dimensions === 'video') {
                    return Http::response([
                        'columnHeaders' => [
                            ['name' => 'video'],
                            ['name' => 'views'],
                            ['name' => 'estimatedMinutesWatched'],
                            ['name' => 'averageViewDuration'],
                            ['name' => 'likes'],
                            ['name' => 'comments'],
                            ['name' => 'shares'],
                            ['name' => 'subscribersGained'],
                        ],
                        'rows' => [
                            ['VID_METRIC_01', 6500, 1200, 245.5, 420, 35, 64, 58],
                        ],
                    ], 200);
                }

                // Channel summary 28d
                return Http::response([
                    'columnHeaders' => [
                        ['name' => 'views'],
                        ['name' => 'estimatedMinutesWatched'],
                        ['name' => 'averageViewDuration'],
                        ['name' => 'averageViewPercentage'],
                        ['name' => 'subscribersGained'],
                        ['name' => 'subscribersLost'],
                        ['name' => 'likes'],
                        ['name' => 'comments'],
                        ['name' => 'shares'],
                    ],
                    'rows' => [
                        [48500, 180000, 212, 49.4, 380, 30, 2400, 190, 310],
                    ],
                ], 200);
            },
            YouTubeApiService::DATA_API_BASE.'/videos*' => Http::response([
                'items' => [
                    [
                        'id' => 'VID_METRIC_01',
                        'snippet' => [
                            'title' => $item->title,
                            'description' => 'Deskripsi metrik terbaru',
                            'publishedAt' => now()->subDays(10)->toIso8601String(),
                            'thumbnails' => ['high' => ['url' => 'https://i.ytimg.com/vi/VID_METRIC_01/hqdefault.jpg']],
                        ],
                        'contentDetails' => ['duration' => 'PT8M10S'],
                        'statistics' => ['viewCount' => '6500', 'likeCount' => '420', 'commentCount' => '35'],
                    ],
                ],
            ], 200),
        ]);

        $this->post('/settings/youtube/sync-profile')->assertRedirect();
        $this->post('/settings/youtube/sync-demographics')->assertRedirect();

        $conn = YouTubeConnection::current();
        $this->assertSame(15400, $conn->subscriber_count);
        $this->assertSame(48500, $conn->channel_insights['views_28d'] ?? null);
        $this->assertSame(3000.0, (float) ($conn->channel_insights['watch_time_hours_28d'] ?? 0));
        $this->assertSame(28400, $conn->demographics_data['top_countries']['ID'] ?? null);
        $this->assertSame('YT_SEARCH', $conn->traffic_sources_data['sources'][0]['source'] ?? null);

        // Per-video analytics batch backfill
        $this->postJson('/content/youtube/sync-analytics-batch', ['batch_size' => 50])
            ->assertOk()
            ->assertJson([
                'success' => true,
                'updated_count' => 1,
                'remaining_count' => 0,
            ]);

        $item->refresh();
        $this->assertSame(72000, $item->watch_time_seconds);
        $this->assertSame(245.5, $item->avg_view_duration_seconds);
        $this->assertSame(58, $item->subscribers_gained);
        $this->assertSame(64, (int) $item->shares);
        $this->assertNotNull($item->metrics_synced_at);

        // Single content manual refresh route
        $this->post("/content/{$item->id}/sync-youtube")->assertRedirect();
        $this->assertSame(6500, (int) $item->fresh()->views);
    }

    public function test_resumable_upload_native_scheduling_checklist_guard_ssrf_and_cancel(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);
        $this->seedConnectedYouTube();

        $item = ContentItem::factory()->create([
            'platform' => 'youtube',
            'format' => 'video_long',
            'status' => 'ready_to_publish',
            'publish_date' => now()->toDateString(),
        ]);
        $pubId = 'pub-db-'.$item->id;

        // SSRF private IP rejection on video_url
        $this->post('/publishing/youtube/publish', [
            'publication_id' => $pubId,
            'content_item_id' => (string) $item->id,
            'video_type' => 'VIDEO',
            'title' => 'Uji SSRF URL',
            'privacy_status' => 'public',
            'publish_mode' => 'immediate',
            'video_url' => 'http://127.0.0.1/evil.mp4',
        ])->assertSessionHasErrors('video_url');

        $mp4Stub = "\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom".str_repeat("\x00", 2048);

        // Checklist guard rejects when QC checklist items are unchecked
        $this->post('/publishing/youtube/publish', [
            'publication_id' => $pubId,
            'content_item_id' => (string) $item->id,
            'video_type' => 'VIDEO',
            'title' => 'Video Layanan Publik Resmi',
            'privacy_status' => 'public',
            'publish_mode' => 'immediate',
            'video_file' => UploadedFile::fake()->createWithContent('demo.mp4', $mp4Stub),
        ])->assertSessionHasErrors('checklist');

        // Bulk-check QC checklist
        $this->patch("/publications/{$pubId}/checklist", [
            'key' => '__all__',
            'checked' => true,
        ])->assertRedirect();

        Http::fake([
            YouTubeApiService::UPLOAD_API_BASE.'/videos*' => Http::response([], 200, [
                'Location' => 'https://www.googleapis.com/upload/youtube/v3/session/yt-sess-01',
            ]),
            'https://www.googleapis.com/upload/youtube/v3/session/yt-sess-01' => Http::response([
                'id' => 'YT_UPLOAD_001',
            ], 200),
            YouTubeApiService::UPLOAD_API_BASE.'/thumbnails/set*' => Http::response([
                'items' => [['default' => ['url' => 'https://i.ytimg.com/vi/YT_UPLOAD_001/default.jpg']]],
            ], 200),
        ]);

        // Immediate upload with thumbnail
        $this->post('/publishing/youtube/publish', [
            'publication_id' => $pubId,
            'content_item_id' => (string) $item->id,
            'video_type' => 'VIDEO',
            'title' => 'Video Layanan Publik Resmi',
            'description' => 'Panduan pelayanan terpadu.',
            'tags' => 'humas,layanan,edukasi',
            'category_id' => '22',
            'privacy_status' => 'public',
            'made_for_kids' => false,
            'publish_mode' => 'immediate',
            'video_file' => UploadedFile::fake()->createWithContent('demo.mp4', $mp4Stub),
            'thumbnail_file' => UploadedFile::fake()->image('thumb.jpg', 1280, 720),
        ])->assertRedirect()
            ->assertSessionHasNoErrors();

        $publishedSchedule = YouTubeSchedule::query()->where('content_item_id', $item->id)->firstOrFail();
        $this->assertSame('published', $publishedSchedule->status, 'Upload error: '.($publishedSchedule->error_message ?? 'none'));
        $this->assertSame('YT_UPLOAD_001', $publishedSchedule->yt_video_id);
        $this->assertSame('https://www.youtube.com/watch?v=YT_UPLOAD_001', $publishedSchedule->permalink);

        $item->refresh();
        $this->assertSame('published', $item->status);
        $this->assertSame('https://www.youtube.com/watch?v=YT_UPLOAD_001', $item->published_url);

        // Native publishAt scheduling sends privacyStatus=private + status.publishAt
        $scheduledItem = ContentItem::factory()->create([
            'platform' => 'youtube',
            'format' => 'shorts',
            'status' => 'ready_to_publish',
            'publish_date' => now()->addDay()->toDateString(),
        ]);

        $this->post('/publishing/youtube/publish', [
            'content_item_id' => (string) $scheduledItem->id,
            'video_type' => 'SHORTS',
            'title' => 'Shorts Terjadwal Resmi',
            'privacy_status' => 'public',
            'publish_mode' => 'scheduled',
            'scheduled_at' => now()->addDays(2)->format('Y-m-d\TH:i'),
            'video_file' => UploadedFile::fake()->createWithContent('shorts.mp4', $mp4Stub),
        ])->assertRedirect()
            ->assertSessionHasNoErrors();

        Http::assertSent(function (HttpClientRequest $req): bool {
            if (! str_starts_with($req->url(), YouTubeApiService::UPLOAD_API_BASE.'/videos')) {
                return false;
            }
            $data = $req->data();

            return ($data['status']['privacyStatus'] ?? null) === 'private'
                && ! empty($data['status']['publishAt']);
        });

        $nativeSched = YouTubeSchedule::query()->where('content_item_id', $scheduledItem->id)->firstOrFail();
        $this->assertSame('scheduled_on_youtube', $nativeSched->status);
        $this->assertSame('https://www.youtube.com/shorts/YT_UPLOAD_001', $nativeSched->permalink);

        // Cancel non-published schedule works cleanly
        $this->delete("/publishing/youtube/schedules/{$nativeSched->id}")->assertRedirect();
        $this->assertSame('cancelled', $nativeSched->fresh()->status);
    }

    public function test_artisan_commands_and_rbac_enforcement(): void
    {
        $viewer = $this->createUserWithRole('viewer');
        $this->actingAs($viewer);

        $this->get('/youtube/library')->assertOk();
        $this->patch('/settings/youtube', ['client_id' => 'blocked'])->assertForbidden();
        $this->postJson('/content/youtube/sync-batch', ['mode' => 'smart'])->assertForbidden();
        $this->post('/publishing/youtube/publish', [
            'video_type' => 'VIDEO',
            'title' => 'Blocked Viewer Upload',
            'privacy_status' => 'private',
            'publish_mode' => 'immediate',
        ])->assertForbidden();

        // Setup connected account + due scheduled video + stale token for CLI commands
        $this->seedConnectedYouTube([
            'token_expires_at' => now()->subMinutes(10),
        ]);
        $dueItem = ContentItem::factory()->create([
            'platform' => 'youtube',
            'format' => 'video_long',
            'status' => 'ready_to_publish',
            'publish_date' => now()->toDateString(),
        ]);
        $dueSched = YouTubeSchedule::create([
            'content_item_id' => $dueItem->id,
            'video_type' => 'VIDEO',
            'title' => 'Jadwal Siap Rekonsiliasi',
            'privacy_status' => 'public',
            'video_source' => ['type' => 'local', 'disk' => 'public', 'disk_path' => 'dummy.mp4'],
            'publish_mode' => 'scheduled',
            'status' => 'scheduled_on_youtube',
            'scheduled_at' => now()->subMinutes(10),
            'yt_video_id' => 'VID_RECON_01',
            'permalink' => 'https://www.youtube.com/watch?v=VID_RECON_01',
        ]);

        Http::fake([
            YouTubeApiService::OAUTH_TOKEN_URL => Http::response([
                'access_token' => 'ya29.cli-refreshed',
                'expires_in' => 3600,
            ], 200),
            YouTubeApiService::DATA_API_BASE.'/channels*' => Http::response([
                'items' => [
                    [
                        'id' => 'UC_SPARC_TEST_01',
                        'snippet' => ['title' => 'Kanal Humas Resmi'],
                        'statistics' => ['subscriberCount' => '15000', 'videoCount' => '10'],
                        'contentDetails' => ['relatedPlaylists' => ['uploads' => 'UU_SPARC_TEST_01']],
                    ],
                ],
            ], 200),
            YouTubeApiService::DATA_API_BASE.'/playlistItems*' => Http::response([
                'items' => [['contentDetails' => ['videoId' => 'VID_CLI_01']]],
            ], 200),
            YouTubeApiService::DATA_API_BASE.'/videos*' => function (HttpClientRequest $req) {
                $ids = (string) ($req['id'] ?? '');
                if (str_contains($ids, 'VID_RECON_01')) {
                    return Http::response([
                        'items' => [
                            ['id' => 'VID_RECON_01', 'status' => ['privacyStatus' => 'public', 'uploadStatus' => 'processed']],
                        ],
                    ], 200);
                }

                return Http::response([
                    'items' => [
                        [
                            'id' => 'VID_CLI_01',
                            'snippet' => ['title' => 'Video Sync CLI', 'publishedAt' => now()->toIso8601String()],
                            'contentDetails' => ['duration' => 'PT3M15S'],
                            'statistics' => ['viewCount' => '1200', 'likeCount' => '90', 'commentCount' => '8'],
                        ],
                    ],
                ], 200);
            },
            YouTubeApiService::ANALYTICS_API_BASE.'/reports*' => Http::response([
                'columnHeaders' => [['name' => 'views']],
                'rows' => [[1200]],
            ], 200),
        ]);

        $this->artisan('youtube:refresh-token')->assertExitCode(0);
        $this->artisan('youtube:process-scheduled')->assertExitCode(0);
        $this->artisan('youtube:sync-metrics')->assertExitCode(0);

        $this->assertSame('published', $dueSched->fresh()->status);
        $this->assertSame('published', $dueItem->fresh()->status);
        $this->assertDatabaseHas('content_items', [
            'platform' => 'youtube',
            'external_id' => 'VID_CLI_01',
        ]);
    }

    public function test_dashboard_integrations_report_excel_sheet_trace_apu_and_content_analyzer(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);
        $this->seedConnectedYouTube();

        $today = now()->toDateString();

        // YouTube published item (reach is null, views > 0 -> MUST count as measured)
        $ytItem = ContentItem::factory()->create([
            'title' => 'Panduan Layanan Terpadu YouTube',
            'platform' => 'youtube',
            'format' => 'video_long',
            'pillar' => 'edukasi',
            'status' => 'published',
            'publish_date' => $today,
            'external_id' => 'VID_CROSS_01',
            'published_url' => 'https://www.youtube.com/watch?v=VID_CROSS_01',
            'reach' => null,
            'views' => 12500,
            'likes' => 620,
            'comments_count' => 45,
            'shares' => 85,
            'watch_time_seconds' => 36000,
            'avg_view_duration_seconds' => 185.0,
            'subscribers_gained' => 42,
            'metrics_synced_at' => now(),
        ]);

        // Unmeasured Instagram archive post (reach === null -> MUST NOT be counted as measured)
        ContentItem::factory()->create([
            'title' => 'Arsip IG Tanpa Reach',
            'platform' => 'instagram',
            'format' => 'feed',
            'status' => 'published',
            'publish_date' => $today,
            'ig_media_id' => 'IG_ARCHIVE_NULL',
            'reach' => null,
            'views' => 0,
            'likes' => 80,
            'comments_count' => 4,
        ]);

        $this->get('/dashboard')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Dashboard/Index')
                ->where('youtubeStatus.connected', true)
                ->where('youtubeStatus.channelTitle', 'Kanal Humas Resmi')
            );

        $this->get('/integrations')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Integrations/Index')
                ->where('systemIntegrations.youtube.isConnected', true)
                ->where('systemIntegrations.youtube.channelTitle', 'Kanal Humas Resmi')
            );

        $this->get('/report')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Report/Index')
                ->where('youtubeSettings.connected', true)
                ->where('youtubeArchiveSyncState.dbYtCount', 1)
                ->where('reportSummary.kpi.measuredCount', 1)
                ->where('reportSummary.kpi.totalViews', 12500)
            );

        // Excel workbook includes `6. Analitik YouTube` and renders the YouTube video
        $excelBinary = app(SparcExcelReportService::class)->generateReportWorkbook([
            'today' => $today,
            'platformFilter' => 'all',
            'formatFilter' => 'all',
            'publications' => [
                [
                    'id' => 'pub-db-'.$ytItem->id,
                    'contentItemId' => (string) $ytItem->id,
                    'contentId' => $ytItem->content_id,
                    'title' => $ytItem->title,
                    'platform' => 'youtube',
                    'format' => 'video_long',
                    'scheduledAt' => $today.' 10:00',
                    'publishedActualAt' => $today.' 10:00',
                    'publishedUrl' => $ytItem->published_url,
                    'picName' => 'Tim Humas',
                    'metrics' => [
                        'reach' => null,
                        'impressions' => 12500,
                        'views' => 12500,
                        'likes' => 620,
                        'comments' => 45,
                        'shares' => 85,
                        'saves' => 0,
                        'clicks' => null,
                        'source' => 'api',
                        'recordedAt' => $today,
                    ],
                ],
            ],
            'contentItems' => [
                [
                    'id' => (string) $ytItem->id,
                    'contentId' => $ytItem->content_id,
                    'title' => $ytItem->title,
                    'platform' => 'youtube',
                    'format' => 'video_long',
                    'pillar' => 'edukasi',
                    'priority' => 'normal',
                    'picName' => 'Tim Humas',
                    'status' => 'published',
                    'productionDeadline' => $today,
                    'publishDate' => $today,
                    'views' => 12500,
                    'likes' => 620,
                    'commentsCount' => 45,
                    'watchTimeSeconds' => 36000,
                ],
            ],
            'team' => [],
            'instagramSettings' => [],
            'youtubeSettings' => [
                'connected' => true,
                'channelTitle' => 'Kanal Humas Resmi',
                'subscriberCount' => 14200,
                'videoCount' => 12,
                'channelInsights' => [
                    'views_28d' => 48500,
                    'watch_time_hours_28d' => 1800,
                    'avg_view_duration_seconds' => 210,
                    'net_subscribers_28d' => 320,
                ],
            ],
        ]);

        $tmpXlsx = tempnam(sys_get_temp_dir(), 'sparc_yt_');
        $this->assertNotFalse($tmpXlsx);
        file_put_contents($tmpXlsx, $excelBinary);

        $zip = new ZipArchive;
        $this->assertTrue($zip->open($tmpXlsx) === true);
        $workbookXml = (string) $zip->getFromName('xl/workbook.xml');
        $sheet6Xml = (string) $zip->getFromName('xl/worksheets/sheet6.xml');
        $zip->close();
        @unlink($tmpXlsx);

        $this->assertStringContainsString('6. Analitik YouTube', $workbookXml);
        $this->assertStringContainsString('Panduan Layanan Terpadu YouTube', $sheet6Xml);

        // TRACE APU tools support platform='youtube'
        $tools = collect(app(TraceApuToolRegistry::class)->tools())
            ->keyBy(fn ($tool): string => $tool->name());

        $searchOut = (string) $tools->get('search_content')?->handle(query: 'Layanan Terpadu', limit: 5, platform: 'youtube');
        $this->assertStringContainsString('Panduan Layanan Terpadu YouTube', $searchOut);

        $perfOut = (string) $tools->get('content_performance')?->handle(platform: 'youtube');
        $perfData = json_decode($perfOut, true);
        $this->assertIsArray($perfData);
        $this->assertSame('Panduan Layanan Terpadu YouTube', $perfData['top_performing'][0]['title'] ?? null);
        $this->assertSame(36000, $perfData['top_performing'][0]['watch_time_seconds'] ?? null);

        // ContentAnalyzerService + /ai/analyze-post support YouTube metrics
        config(['prism.providers.gemini.api_key' => 'test-ai-key']);
        $ytZeroLikes = ContentItem::factory()->create([
            'title' => 'Video Informasi Views Tanpa Likes',
            'platform' => 'youtube',
            'format' => 'video_long',
            'status' => 'published',
            'publish_date' => $today,
            'reach' => null,
            'views' => 8400,
            'likes' => 0,
            'watch_time_seconds' => 18000,
        ]);

        $reviewPayload = [
            'overall_score' => 81,
            'status_label' => 'Bagus',
            'metrics_breakdown' => [
                'hook_strength' => 80,
                'message_clarity' => 85,
                'cta_effectiveness' => 76,
                'visual_readability' => null,
            ],
            'executive_summary' => 'Video YouTube memperoleh 8.400 views dengan durasi tonton stabil.',
            'strengths' => ['Alur penjelasan runtut'],
            'improvements' => ['Tambahkan CTA klik deskripsi'],
            'actionable_next_steps' => ['Sematkan pin komentar berisi tautan layanan'],
            'suggested_captions' => [['style' => 'Informatif', 'text' => 'Pelajari alur layanan resmi kami.']],
        ];

        Prism::fake([
            StructuredResponseFake::make()->withStructured($reviewPayload),
            StructuredResponseFake::make()->withStructured([
                'headline' => 'Video edukasi YouTube konsisten',
                'summary' => 'Penayangan YouTube mendorong retensi audiens bulan ini.',
                'winning_patterns' => ['Judul spesifik', 'Durasi terfokus'],
                'audience_preferences' => ['Tutorial langkah demi langkah'],
                'pillar_recommendations' => ['Edukasi', 'Program'],
            ]),
        ]);

        $this->postJson(route('ai.analyzePost', ['id' => (string) $ytZeroLikes->id]))
            ->assertOk()
            ->assertJsonPath('result.overall_score', 81);

        $digest = app(ContentAnalyzerService::class)->digest(true);
        $this->assertSame(AiAnalysis::PERIODIC_DIGEST, $digest->type);
        $this->assertSame('Video edukasi YouTube konsisten', $digest->result['headline'] ?? null);
    }

    public function test_youtube_analytics_date_preset_and_custom_range_filter_plus_library_date_filter(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);
        $this->seedConnectedYouTube();

        Http::fake([
            YouTubeApiService::DATA_API_BASE.'/channels*' => Http::response([
                'items' => [
                    [
                        'id' => 'UC_SPARC_TEST_01',
                        'snippet' => ['title' => 'Kanal Humas Resmi', 'customUrl' => '@humasresmi'],
                        'statistics' => ['subscriberCount' => '14500', 'viewCount' => '540000', 'videoCount' => '14'],
                        'contentDetails' => ['relatedPlaylists' => ['uploads' => 'UU_SPARC_TEST_01']],
                    ],
                ],
            ], 200),
            YouTubeApiService::ANALYTICS_API_BASE.'/reports*' => function (HttpClientRequest $req) {
                $dims = (string) ($req['dimensions'] ?? '');
                if ($dims === 'day') {
                    return Http::response([
                        'columnHeaders' => [
                            ['name' => 'day'],
                            ['name' => 'views'],
                            ['name' => 'estimatedMinutesWatched'],
                            ['name' => 'likes'],
                            ['name' => 'comments'],
                            ['name' => 'shares'],
                            ['name' => 'subscribersGained'],
                        ],
                        'rows' => [
                            ['2026-10-05', 2400, 720, 120, 14, 18, 22],
                            ['2026-10-12', 3600, 1080, 190, 21, 30, 35],
                        ],
                    ], 200);
                }
                if ($dims === 'ageGroup,gender') {
                    return Http::response([
                        'columnHeaders' => [['name' => 'ageGroup'], ['name' => 'gender'], ['name' => 'viewerPercentage']],
                        'rows' => [['age25-34', 'male', 55.0], ['age25-34', 'female', 45.0]],
                    ], 200);
                }
                if ($dims === 'country') {
                    return Http::response([
                        'columnHeaders' => [['name' => 'country'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched']],
                        'rows' => [['ID', 5800, 1740]],
                    ], 200);
                }
                if ($dims === 'insightTrafficSourceType') {
                    return Http::response([
                        'columnHeaders' => [['name' => 'insightTrafficSourceType'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched']],
                        'rows' => [['YT_SEARCH', 4100, 1260]],
                    ], 200);
                }

                return Http::response([
                    'columnHeaders' => [
                        ['name' => 'views'],
                        ['name' => 'estimatedMinutesWatched'],
                        ['name' => 'averageViewDuration'],
                        ['name' => 'averageViewPercentage'],
                        ['name' => 'subscribersGained'],
                        ['name' => 'subscribersLost'],
                        ['name' => 'likes'],
                        ['name' => 'comments'],
                        ['name' => 'shares'],
                    ],
                    'rows' => [[6000, 1800, 195.4, 52.3, 57, 5, 310, 35, 48]],
                ], 200);
            },
        ]);

        // 1. Custom date range sync on `/settings/youtube/sync-profile` (including demographics & traffic)
        $this->post('/settings/youtube/sync-profile', [
            'date_preset' => 'custom',
            'date_from' => '2026-10-01',
            'date_to' => '2026-10-20',
            'include_demographics' => true,
        ])->assertRedirect();

        Http::assertSent(fn (HttpClientRequest $req): bool => str_starts_with($req->url(), YouTubeApiService::ANALYTICS_API_BASE.'/reports')
            && ($req['startDate'] ?? null) === '2026-10-01'
            && ($req['endDate'] ?? null) === '2026-10-20'
        );

        $conn = YouTubeConnection::current();
        $this->assertSame('custom', $conn->channel_insights['date_preset'] ?? null);
        $this->assertSame('2026-10-01', $conn->channel_insights['date_from'] ?? null);
        $this->assertSame('2026-10-20', $conn->channel_insights['date_to'] ?? null);
        $this->assertSame(20, $conn->channel_insights['period_days'] ?? null);
        $this->assertEquals(30.0, $conn->channel_insights['watch_time_hours_28d'] ?? null);
        $this->assertSame(1800, $conn->channel_insights['estimated_minutes_watched_28d'] ?? null);
        $this->assertSame('custom', $conn->traffic_sources_data['date_preset'] ?? null);
        $this->assertSame('2026-10-01', $conn->traffic_sources_data['date_from'] ?? null);

        // 2. Preset 90-day sync
        $this->post('/settings/youtube/sync-profile', [
            'date_preset' => 'last_90d',
        ])->assertRedirect();

        $conn90 = YouTubeConnection::current();
        $this->assertSame('last_90d', $conn90->channel_insights['date_preset'] ?? null);
        $this->assertSame(90, $conn90->channel_insights['period_days'] ?? null);
        $this->assertSame('90 Hari Terakhir', $conn90->channel_insights['period_label'] ?? null);

        // 3. `/youtube/library` date_from & date_to filtering + filtered watch-time KPI
        ContentItem::factory()->create([
            'title' => 'Video September Lama',
            'platform' => 'youtube',
            'format' => 'video_long',
            'status' => 'published',
            'publish_date' => '2026-09-10',
            'external_id' => 'VID_SEP_01',
            'views' => 9000,
            'watch_time_seconds' => 18000, // 5.0 hours
            'metrics_synced_at' => now(),
        ]);

        ContentItem::factory()->create([
            'title' => 'Video Oktober Terfilter',
            'platform' => 'youtube',
            'format' => 'video_long',
            'status' => 'published',
            'publish_date' => '2026-10-12',
            'external_id' => 'VID_OCT_02',
            'views' => 4500,
            'watch_time_seconds' => 10800, // 3.0 hours
            'metrics_synced_at' => now(),
        ]);

        $this->get('/youtube/library?date_from=2026-10-01&date_to=2026-10-31')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('YoutubeLibrary/Index')
                ->where('filters.date_from', '2026-10-01')
                ->where('filters.date_to', '2026-10-31')
                ->where('kpi.totalVideos', 1)
                ->where('kpi.totalViews', 4500)
                ->where('kpi.totalWatchTimeHours', 3)
                ->has('contentItems', 1)
                ->where('contentItems.0.title', 'Video Oktober Terfilter')
            );
    }

    public function test_lifetime_preset_uses_channel_published_at_with_monthly_granularity_and_first_of_month_bounds(): void
    {
        $user = $this->createUserWithRole('admin');
        $this->actingAs($user);
        $this->seedConnectedYouTube([
            'channel_published_at' => '2022-03-14',
        ]);

        Http::fake([
            'https://www.googleapis.com/youtube/v3/channels*' => Http::response([
                'items' => [[
                    'id' => 'UC_SPARC_TEST_01',
                    'snippet' => [
                        'title' => 'Kanal Humas Resmi',
                        'customUrl' => '@humasresmi',
                        'publishedAt' => '2022-03-14T08:30:00Z',
                        'thumbnails' => ['high' => ['url' => 'https://yt3.ggpht.com/avatar.jpg']],
                    ],
                    'statistics' => [
                        'subscriberCount' => '15000',
                        'viewCount' => '800000',
                        'videoCount' => '45',
                    ],
                    'contentDetails' => [
                        'relatedPlaylists' => ['uploads' => 'UU_SPARC_TEST_01'],
                    ],
                ]],
            ], 200),
            'https://youtubeanalytics.googleapis.com/v2/reports*' => function (HttpClientRequest $req) {
                $query = [];
                parse_str((string) parse_url($req->url(), PHP_URL_QUERY), $query);

                if (($query['dimensions'] ?? '') === 'month') {
                    return Http::response([
                        'columnHeaders' => [
                            ['name' => 'month'],
                            ['name' => 'views'],
                            ['name' => 'estimatedMinutesWatched'],
                            ['name' => 'likes'],
                            ['name' => 'comments'],
                            ['name' => 'shares'],
                            ['name' => 'subscribersGained'],
                        ],
                        'rows' => [
                            ['2022-03', 12000, 48000, 450, 40, 20, 120],
                            ['2026-10', 42000, 180000, 1900, 140, 95, 410],
                        ],
                    ], 200);
                }

                return Http::response([
                    'columnHeaders' => [
                        ['name' => 'views'],
                        ['name' => 'estimatedMinutesWatched'],
                        ['name' => 'averageViewDuration'],
                        ['name' => 'averageViewPercentage'],
                        ['name' => 'subscribersGained'],
                        ['name' => 'subscribersLost'],
                        ['name' => 'likes'],
                        ['name' => 'comments'],
                        ['name' => 'shares'],
                    ],
                    'rows' => [
                        [800000, 2400000, 210, 44.5, 16000, 1000, 32000, 2500, 1900],
                    ],
                ], 200);
            },
        ]);

        $this->post('/settings/youtube/sync-profile', [
            'date_preset' => 'lifetime',
        ])->assertRedirect();

        $expectedMonthStart = now()->startOfMonth()->toDateString();

        Http::assertSent(function (HttpClientRequest $req): bool {
            if (! str_contains($req->url(), 'youtubeanalytics.googleapis.com/v2/reports')) {
                return false;
            }
            $query = [];
            parse_str((string) parse_url($req->url(), PHP_URL_QUERY), $query);

            return empty($query['dimensions'])
                && ($query['startDate'] ?? '') === '2022-03-14'
                && ($query['endDate'] ?? '') === now()->toDateString();
        });

        Http::assertSent(function (HttpClientRequest $req) use ($expectedMonthStart): bool {
            if (! str_contains($req->url(), 'youtubeanalytics.googleapis.com/v2/reports')) {
                return false;
            }
            $query = [];
            parse_str((string) parse_url($req->url(), PHP_URL_QUERY), $query);

            return ($query['dimensions'] ?? '') === 'month'
                && ($query['startDate'] ?? '') === '2022-03-01'
                && ($query['endDate'] ?? '') === $expectedMonthStart;
        });

        $conn = YouTubeConnection::current()->fresh();
        $this->assertSame('2022-03-14', $conn->channel_published_at?->toDateString());
        $this->assertSame('lifetime', $conn->channel_insights['date_preset'] ?? null);
        $this->assertSame('month', $conn->channel_insights['granularity'] ?? null);
        $this->assertSame('2026-10', $conn->channel_insights['last_final_date'] ?? null);
        $this->assertCount(2, $conn->channel_insights['daily'] ?? []);
    }

    public function test_sync_batch_finish_preserves_saved_date_preset_and_populates_extended_analytics_and_playlists(): void
    {
        $user = $this->createUserWithRole('admin');
        $this->actingAs($user);
        $this->seedConnectedYouTube([
            'channel_insights' => [
                'date_preset' => 'last_90d',
                'date_from' => now()->subDays(89)->toDateString(),
                'date_to' => now()->toDateString(),
            ],
        ]);

        Http::fake([
            'https://www.googleapis.com/youtube/v3/channels*' => Http::response([
                'items' => [[
                    'id' => 'UC_SPARC_TEST_01',
                    'snippet' => [
                        'title' => 'Kanal Humas Resmi',
                        'customUrl' => '@humasresmi',
                        'publishedAt' => '2023-06-01T00:00:00Z',
                        'thumbnails' => ['high' => ['url' => 'https://yt3.ggpht.com/avatar.jpg']],
                    ],
                    'statistics' => ['subscriberCount' => '14250', 'viewCount' => '525000', 'videoCount' => '15'],
                    'contentDetails' => ['relatedPlaylists' => ['uploads' => 'UU_SPARC_TEST_01']],
                ]],
            ], 200),
            'https://www.googleapis.com/youtube/v3/playlists*' => Http::response([
                'items' => [[
                    'id' => 'PL_EDUKASI_01',
                    'snippet' => [
                        'title' => 'Edukasi Layanan Publik',
                        'thumbnails' => ['medium' => ['url' => 'https://i.ytimg.com/pl.jpg']],
                    ],
                    'contentDetails' => ['itemCount' => 14],
                    'status' => ['privacyStatus' => 'public'],
                ]],
            ], 200),
            'https://youtubeanalytics.googleapis.com/v2/reports*' => function (HttpClientRequest $req) {
                $query = [];
                parse_str((string) parse_url($req->url(), PHP_URL_QUERY), $query);
                $dims = (string) ($query['dimensions'] ?? '');

                return match ($dims) {
                    'day' => Http::response([
                        'columnHeaders' => [['name' => 'day'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched'], ['name' => 'likes'], ['name' => 'comments'], ['name' => 'shares'], ['name' => 'subscribersGained']],
                        'rows' => [[now()->subDays(2)->toDateString(), 1500, 3600, 80, 12, 5, 18]],
                    ], 200),
                    'insightTrafficSourceType' => Http::response([
                        'columnHeaders' => [['name' => 'insightTrafficSourceType'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched']],
                        'rows' => [['YT_SEARCH', 4200, 12600]],
                    ], 200),
                    'ageGroup,gender' => Http::response([
                        'columnHeaders' => [['name' => 'ageGroup'], ['name' => 'gender'], ['name' => 'viewerPercentage']],
                        'rows' => [['age25-34', 'female', 48.0]],
                    ], 200),
                    'country' => Http::response([
                        'columnHeaders' => [['name' => 'country'], ['name' => 'views']],
                        'rows' => [['ID', 9100]],
                    ], 200),
                    'deviceType' => Http::response([
                        'columnHeaders' => [['name' => 'deviceType'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched']],
                        'rows' => [['MOBILE', 7200, 18000], ['TV', 1200, 5400]],
                    ], 200),
                    'insightPlaybackLocationType' => Http::response([
                        'columnHeaders' => [['name' => 'insightPlaybackLocationType'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched']],
                        'rows' => [['WATCH', 6900, 19200]],
                    ], 200),
                    'subscribedStatus' => Http::response([
                        'columnHeaders' => [['name' => 'subscribedStatus'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched']],
                        'rows' => [['UNSUBSCRIBED', 5800, 14400], ['SUBSCRIBED', 2600, 9000]],
                    ], 200),
                    default => Http::response([
                        'columnHeaders' => [['name' => 'views'], ['name' => 'estimatedMinutesWatched'], ['name' => 'averageViewDuration'], ['name' => 'averageViewPercentage'], ['name' => 'subscribersGained'], ['name' => 'subscribersLost'], ['name' => 'likes'], ['name' => 'comments'], ['name' => 'shares']],
                        'rows' => [[9100, 23400, 155, 42.1, 140, 15, 320, 24, 18]],
                    ], 200),
                };
            },
        ]);

        $this->postJson('/content/youtube/sync-batch', [
            'finish' => true,
            'include_full_analytics' => true,
        ])->assertOk()->assertJsonPath('success', true);

        $conn = YouTubeConnection::current()->fresh();
        $this->assertSame('last_90d', $conn->channel_insights['date_preset'] ?? null);
        $this->assertSame(90, $conn->channel_insights['period_days'] ?? null);
        $this->assertTrue($conn->extended_analytics_data['has_data'] ?? false);
        $this->assertSame('MOBILE', $conn->extended_analytics_data['device_types'][0]['device'] ?? null);
        $this->assertSame('WATCH', $conn->extended_analytics_data['playback_locations'][0]['location'] ?? null);
        $this->assertSame('Bukan Subscriber', $conn->extended_analytics_data['subscribed_status'][0]['label'] ?? null);
        $this->assertSame(1, $conn->playlists_data['total'] ?? 0);
        $this->assertSame('Edukasi Layanan Publik', $conn->playlists_data['items'][0]['title'] ?? null);
    }

    public function test_report_passes_complete_youtube_videos_beyond_500_mixed_items_and_excel_exports_extended_analytics(): void
    {
        $user = $this->createUserWithRole('admin');
        $this->actingAs($user);
        $this->seedConnectedYouTube([
            'extended_analytics_data' => [
                'has_data' => true,
                'short_label' => '28 Hari',
                'device_types' => [
                    ['device' => 'MOBILE', 'label' => 'Ponsel', 'views' => 4200, 'watch_time_hours' => 120.5],
                ],
                'playback_locations' => [
                    ['location' => 'WATCH', 'label' => 'Halaman Watch YouTube', 'views' => 3800, 'watch_time_hours' => 110.0],
                ],
                'subscribed_status' => [
                    ['status' => 'SUBSCRIBED', 'label' => 'Subscriber', 'views' => 1500, 'watch_time_hours' => 60.0],
                ],
            ],
        ]);

        // Bulk-insert 508 published Instagram rows newer than older YouTube videos to prove no 500-row cutoff
        $now = now()->format('Y-m-d H:i:s');
        $bulkRows = [];
        for ($i = 1; $i <= 508; $i++) {
            $bulkRows[] = [
                'content_id' => sprintf('SPARC-IG-BULK-%04d', $i),
                'title' => "Bulk IG Post #{$i}",
                'platform' => 'instagram',
                'format' => 'Feed IG',
                'pillar' => 'edukasi',
                'status' => 'published',
                'priority' => 'normal',
                'pic_name' => 'Tim Humas',
                'pic_role' => 'creator',
                'pic_avatar' => '',
                'production_deadline' => '2026-10-15',
                'publish_date' => '2026-10-20',
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }
        foreach (array_chunk($bulkRows, 50) as $chunk) {
            DB::table('content_items')->insert($chunk);
        }

        for ($y = 1; $y <= 3; $y++) {
            ContentItem::factory()->create([
                'title' => "Arsip YouTube Lengkap #{$y}",
                'platform' => 'youtube',
                'format' => 'video_long',
                'status' => 'published',
                'publish_date' => '2025-05-0'.$y,
                'external_id' => 'YT_ARCHIVE_00'.$y,
                'views' => 1000 * $y,
                'watch_time_seconds' => 3600 * $y,
                'updated_at' => now()->subMonths(6),
            ]);
        }

        $this->get('/report')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Report/Index')
                ->has('youtubeVideos', 3)
            );

        $excelResp = $this->get('/report/export-excel');
        $excelResp->assertOk();

        $tmpXlsx = tempnam(sys_get_temp_dir(), 'sparc_yt_');
        $this->assertNotFalse($tmpXlsx);
        file_put_contents($tmpXlsx, $excelResp->getContent());

        $zip = new ZipArchive;
        $this->assertTrue($zip->open($tmpXlsx) === true);
        $sheet6Xml = $zip->getFromName('xl/worksheets/sheet6.xml');
        $zip->close();
        @unlink($tmpXlsx);

        $this->assertIsString($sheet6Xml);
        $this->assertStringContainsString('Arsip YouTube Lengkap #1', $sheet6Xml);
        $this->assertStringContainsString('Status Langganan', $sheet6Xml);
        $this->assertStringContainsString('Ponsel', $sheet6Xml);
        $this->assertStringContainsString('PERANGKAT &amp; STATUS SUBSCRIBER PENONTON', $sheet6Xml);
    }

    public function test_youtube_sync_all_command_and_playlist_sync_endpoint_succeed(): void
    {
        $user = $this->createUserWithRole('admin');
        $this->actingAs($user);
        $this->seedConnectedYouTube();

        Http::fake([
            'https://www.googleapis.com/youtube/v3/playlists*' => Http::response([
                'items' => [[
                    'id' => 'PL_MAIN_01',
                    'snippet' => ['title' => 'Berita Utama SPARC', 'thumbnails' => []],
                    'contentDetails' => ['itemCount' => 8],
                    'status' => ['privacyStatus' => 'public'],
                ]],
            ], 200),
            'https://www.googleapis.com/youtube/v3/playlistItems*' => Http::response([
                'items' => [[
                    'contentDetails' => ['videoId' => 'VID_CMD_01'],
                    'snippet' => ['publishedAt' => '2026-10-15T10:00:00Z'],
                ]],
            ], 200),
            'https://www.googleapis.com/youtube/v3/videos*' => Http::response([
                'items' => [[
                    'id' => 'VID_CMD_01',
                    'snippet' => [
                        'title' => 'Video Sync All CLI',
                        'description' => 'Diambil via youtube:sync-all',
                        'publishedAt' => '2026-10-15T10:00:00Z',
                        'thumbnails' => ['high' => ['url' => 'https://i.ytimg.com/cmd.jpg']],
                    ],
                    'contentDetails' => ['duration' => 'PT3M15S'],
                    'statistics' => ['viewCount' => '3200', 'likeCount' => '180', 'commentCount' => '12'],
                ]],
            ], 200),
            'https://www.googleapis.com/youtube/v3/channels*' => Http::response([
                'items' => [[
                    'id' => 'UC_SPARC_TEST_01',
                    'snippet' => ['title' => 'Kanal Humas Resmi', 'publishedAt' => '2023-01-10T00:00:00Z'],
                    'statistics' => ['subscriberCount' => '14210', 'viewCount' => '523200', 'videoCount' => '13'],
                    'contentDetails' => ['relatedPlaylists' => ['uploads' => 'UU_SPARC_TEST_01']],
                ]],
            ], 200),
            'https://youtubeanalytics.googleapis.com/v2/reports*' => function (HttpClientRequest $req) {
                $query = [];
                parse_str((string) parse_url($req->url(), PHP_URL_QUERY), $query);
                $dims = (string) ($query['dimensions'] ?? '');

                return match ($dims) {
                    'video' => Http::response([
                        'columnHeaders' => [['name' => 'video'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched'], ['name' => 'averageViewDuration'], ['name' => 'shares'], ['name' => 'subscribersGained']],
                        'rows' => [['VID_CMD_01', 3200, 720, 135, 11, 9]],
                    ], 200),
                    'deviceType' => Http::response([
                        'columnHeaders' => [['name' => 'deviceType'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched']],
                        'rows' => [['MOBILE', 2100, 500]],
                    ], 200),
                    'subscribedStatus' => Http::response([
                        'columnHeaders' => [['name' => 'subscribedStatus'], ['name' => 'views'], ['name' => 'estimatedMinutesWatched']],
                        'rows' => [['SUBSCRIBED', 1100, 300]],
                    ], 200),
                    default => Http::response([
                        'columnHeaders' => [['name' => 'views'], ['name' => 'estimatedMinutesWatched']],
                        'rows' => [[3200, 720]],
                    ], 200),
                };
            },
        ]);

        $this->post('/settings/youtube/sync-playlists')->assertRedirect();
        $this->assertSame('Berita Utama SPARC', YouTubeConnection::current()->playlists_data['items'][0]['title'] ?? null);

        $exitCode = Artisan::call('youtube:sync-all');
        $this->assertSame(0, $exitCode);

        $this->assertDatabaseHas('content_items', [
            'external_id' => 'VID_CMD_01',
            'platform' => 'youtube',
            'views' => 3200,
            'watch_time_seconds' => 43200,
        ]);
        $this->assertTrue(YouTubeConnection::current()->extended_analytics_data['has_data'] ?? false);
    }
}
