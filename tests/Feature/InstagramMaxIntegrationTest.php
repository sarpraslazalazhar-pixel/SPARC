<?php

namespace Tests\Feature;

use App\Models\ContentItem;
use App\Models\InstagramComment;
use App\Models\InstagramConnection;
use App\Models\InstagramSchedule;
use App\Models\User;
use App\Services\InstagramGraphService;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class InstagramMaxIntegrationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();

        $user = User::factory()->create([
            'role' => 'admin',
            'primary_role' => 'admin',
        ]);
        $this->actingAs($user);
        $this->withoutMiddleware(PreventRequestForgery::class);

        config([
            'services.instagram.app_id' => '9988776655',
            'services.instagram.app_secret' => 'secret_meta_key_xyz',
            'services.instagram.graph_version' => 'v21.0',
        ]);

        InstagramConnection::current()->update([
            'account_id' => '17841400111222',
            'access_token' => 'EAAPageToken999',
            'user_access_token' => 'EAAUserLongToken999',
            'username' => 'humas_sparc',
            'name' => 'HUMAS SPARC Resmi',
            'connected' => true,
            'token_expires_at' => now()->addDays(55),
        ]);
    }

    public function test_concurrent_batch_media_insights_separates_pure_metrics_and_unifies_report_and_dashboard(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response([
                'id' => '17841400111222',
                'username' => 'humas_sparc',
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media*' => Http::response([
                'data' => [
                    [
                        'id' => '1801001',
                        'caption' => "Sosialisasi Layanan Digital Terpadu\n#HumasSPARC",
                        'media_type' => 'VIDEO',
                        'media_url' => 'https://cdn.example.com/video-1.mp4',
                        'thumbnail_url' => 'https://cdn.example.com/thumb-1.jpg',
                        'permalink' => 'https://www.instagram.com/reel/IGBatch001/',
                        'timestamp' => '2026-10-26T09:00:00+0000',
                        'like_count' => 540,
                        'comments_count' => 62,
                    ],
                    [
                        'id' => '1801002',
                        'caption' => 'Infografis Transparansi Kinerja Oktober',
                        'media_type' => 'CAROUSEL_ALBUM',
                        'media_url' => 'https://cdn.example.com/slide-1.jpg',
                        'permalink' => 'https://www.instagram.com/p/IGBatch002/',
                        'timestamp' => '2026-10-25T08:30:00+0000',
                        'like_count' => 310,
                        'comments_count' => 28,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/1801001/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'values' => [['value' => 14500]]],
                    ['name' => 'views', 'values' => [['value' => 19800]]],
                    ['name' => 'saved', 'values' => [['value' => 310]]],
                    ['name' => 'shares', 'values' => [['value' => 88]]],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/1801002/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'values' => [['value' => 7200]]],
                    ['name' => 'views', 'values' => [['value' => 9400]]],
                    ['name' => 'saved', 'values' => [['value' => 125]]],
                    ['name' => 'shares', 'values' => [['value' => 42]]],
                ],
            ], 200),
        ]);

        $res = $this->post('/content/instagram/sync-all');
        $res->assertRedirect();

        $first = ContentItem::where('ig_media_id', '1801001')->firstOrFail();
        $second = ContentItem::where('ig_media_id', '1801002')->firstOrFail();

        // Pure separated metrics without synthetic `likes * 3`
        $this->assertSame(14500, $first->reach);
        $this->assertSame(19800, (int) $first->views);
        $this->assertSame(540, (int) $first->likes);
        $this->assertSame(310, $first->saves);
        $this->assertSame(88, (int) $first->shares);
        $this->assertSame('https://cdn.example.com/thumb-1.jpg', $first->ig_thumbnail_url);

        $this->assertSame(7200, $second->reach);
        $this->assertSame(125, $second->saves);
        $this->assertSame(42, (int) $second->shares);

        // Cross-module unification in /report and /dashboard
        $this->get('/report')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Report/Index')
                ->where('publications', function ($pubs) use ($first): bool {
                    $matched = collect($pubs)->firstWhere('id', 'pub-db-'.$first->id);

                    return is_array($matched)
                        && ($matched['metrics']['reach'] ?? null) === 14500
                        && ($matched['metrics']['saves'] ?? null) === 310
                        && ($matched['metrics']['shares'] ?? null) === 88;
                })
            );

        $this->get('/dashboard')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Dashboard/Index')
                ->where('contentItems', function ($items) use ($first): bool {
                    return collect($items)->contains(fn ($i): bool => ($i['contentId'] ?? '') === $first->content_id);
                })
            );
    }

    public function test_account_profile_28d_insights_and_pst_to_wib_best_posting_hours_sync(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222/insights*online_followers*' => Http::response([
                'data' => [
                    [
                        'name' => 'online_followers',
                        'values' => [
                            [
                                // PST (UTC-8) + 15h = WIB (UTC+7):
                                // PST 4 -> 19:00 WIB (950), PST 1 -> 16:00 WIB (820), PST 20 -> 11:00 WIB (710)
                                'value' => [
                                    '4' => 950,
                                    '1' => 820,
                                    '20' => 710,
                                    '10' => 120,
                                ],
                            ],
                        ],
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/insights*breakdown=follow_type*' => Http::response([
                'data' => [
                    [
                        'name' => 'reach',
                        'total_value' => [
                            'breakdowns' => [
                                [
                                    'dimension_keys' => ['follow_type'],
                                    'results' => [
                                        ['dimension_values' => ['NON_FOLLOWER'], 'value' => 12400],
                                        ['dimension_values' => ['FOLLOWER'], 'value' => 71800],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    [
                        'name' => 'views',
                        'total_value' => [
                            'breakdowns' => [
                                [
                                    'dimension_keys' => ['follow_type'],
                                    'results' => [
                                        ['dimension_values' => ['NON_FOLLOWER'], 'value' => 28500],
                                        ['dimension_values' => ['FOLLOWER'], 'value' => 101000],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'total_value' => ['value' => 84200]],
                    ['name' => 'views', 'total_value' => ['value' => 129500]],
                    ['name' => 'accounts_engaged', 'total_value' => ['value' => 9430]],
                    ['name' => 'total_interactions', 'total_value' => ['value' => 11200]],
                    ['name' => 'profile_views', 'total_value' => ['value' => 450]],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response([
                'id' => '17841400111222',
                'username' => 'humas_sparc',
                'name' => 'HUMAS Instansi SPARC',
                'biography' => 'Melayani Informasi Publik Cepat & Transparan',
                'website' => 'https://sparc.go.id',
                'profile_picture_url' => 'https://cdn.example.com/avatar.jpg',
                'followers_count' => 68400,
                'follows_count' => 145,
                'media_count' => 312,
            ], 200, [
                'X-App-Usage' => json_encode([
                    'call_count' => 18,
                    'total_cputime' => 7,
                    'total_time' => 11,
                ]),
            ]),
            'https://graph.facebook.com/v21.0/me/permissions*' => Http::response([
                'data' => [
                    ['permission' => 'instagram_basic', 'status' => 'granted'],
                    ['permission' => 'pages_show_list', 'status' => 'granted'],
                    ['permission' => 'pages_read_engagement', 'status' => 'granted'],
                    ['permission' => 'instagram_manage_insights', 'status' => 'granted'],
                    ['permission' => 'instagram_content_publish', 'status' => 'granted'],
                    ['permission' => 'instagram_manage_comments', 'status' => 'granted'],
                ],
            ], 200),
        ]);

        $this->post('/settings/instagram/sync-profile')->assertRedirect();

        $conn = InstagramConnection::current()->fresh();
        $this->assertSame(68400, $conn->followers_count);
        $this->assertSame(312, $conn->media_count);
        $this->assertSame(84200, $conn->account_insights['reach_28d'] ?? null);
        $this->assertSame(129500, $conn->account_insights['views_28d'] ?? null);
        $this->assertSame(450, $conn->account_insights['profile_views_28d'] ?? null);
        $this->assertSame(12400, $conn->account_insights['reach_non_followers'] ?? null);
        $this->assertSame(71800, $conn->account_insights['reach_followers'] ?? null);
        $this->assertSame(28500, $conn->account_insights['views_non_followers'] ?? null);
        $this->assertSame(101000, $conn->account_insights['views_followers'] ?? null);
        $this->assertSame(
            ['19:00 WIB', '16:00 WIB', '11:00 WIB'],
            $conn->account_insights['best_posting_hours'] ?? []
        );
        $this->assertSame(18, $conn->rate_limit_usage['call_pct'] ?? null);
        $this->assertContains('instagram_content_publish', $conn->granted_scopes ?? []);
        $this->assertContains('instagram_manage_comments', $conn->granted_scopes ?? []);
    }

    public function test_direct_publishing_enforces_checklist_gate_and_publishes_image_carousel_resumable_reels_and_schedules(): void
    {
        Storage::fake('public');

        $readyItem = ContentItem::factory()->create([
            'title' => 'Panduan Layanan Terpadu 2026',
            'platform' => 'instagram',
            'format' => 'reels',
            'status' => 'ready_to_publish',
            'caption' => 'Panduan resmi layanan publik #SPARC',
            'published_url' => null,
        ]);

        $pubSlotId = 'pub-db-'.$readyItem->id;

        // 1. Pre-Publish Checklist gate blocks incomplete publication slot
        $blockedRes = $this->post('/publishing/instagram/publish', [
            'publication_id' => $pubSlotId,
            'content_item_id' => (string) $readyItem->id,
            'media_type' => 'IMAGE',
            'publish_mode' => 'immediate',
            'media_urls' => 'https://cdn.example.com/poster.jpg',
        ]);
        $blockedRes->assertSessionHasErrors('checklist');

        // Complete all 5 Instagram checklist items
        foreach (['caption', 'hashtag', 'cta', 'thumbnail', 'mention'] as $checkKey) {
            $this->patch("/publications/{$pubSlotId}/checklist", [
                'key' => $checkKey,
                'checked' => true,
            ])->assertRedirect();
        }

        // 2. Immediate Single IMAGE URL Publish
        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response(['id' => '17841400111222'], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media' => Http::sequence()
                ->push(['id' => 'cnt_img_01'], 200)
                ->push(['id' => 'cnt_car_child_1'], 200)
                ->push(['id' => 'cnt_car_child_2'], 200)
                ->push(['id' => 'cnt_car_parent'], 200)
                ->push(['id' => 'cnt_reels_resumable'], 200)
                ->push(['id' => 'cnt_sched_due'], 200),
            'https://rupload.facebook.com/ig-api-upload/v21.0/cnt_reels_resumable' => Http::response([
                'success' => true,
            ], 200),
            'https://graph.facebook.com/v21.0/cnt_*' => Http::response([
                'status_code' => 'FINISHED',
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media_publish' => Http::sequence()
                ->push(['id' => 'ig_live_img_101'], 200)
                ->push(['id' => 'ig_live_car_102'], 200)
                ->push(['id' => 'ig_live_reel_103'], 200)
                ->push(['id' => 'ig_live_sched_104'], 200),
            'https://graph.facebook.com/v21.0/ig_live_*' => Http::sequence()
                ->push(['id' => 'ig_live_img_101', 'permalink' => 'https://www.instagram.com/p/LiveImg101/'], 200)
                ->push(['id' => 'ig_live_car_102', 'permalink' => 'https://www.instagram.com/p/LiveCar102/'], 200)
                ->push(['id' => 'ig_live_reel_103', 'permalink' => 'https://www.instagram.com/reel/LiveReel103/'], 200)
                ->push(['id' => 'ig_live_sched_104', 'permalink' => 'https://www.instagram.com/p/LiveSched104/'], 200),
        ]);

        $this->post('/publishing/instagram/publish', [
            'publication_id' => $pubSlotId,
            'content_item_id' => (string) $readyItem->id,
            'media_type' => 'IMAGE',
            'publish_mode' => 'immediate',
            'caption' => 'Poster resmi layanan publik',
            'media_urls' => 'https://cdn.example.com/poster.jpg',
        ])->assertSessionHasNoErrors()->assertRedirect();

        $this->assertSame('published', $readyItem->fresh()->status);
        $this->assertSame('https://www.instagram.com/p/LiveImg101/', $readyItem->fresh()->published_url);

        // 3. Immediate CAROUSEL Multi-Slide Publish
        $this->post('/publishing/instagram/publish', [
            'media_type' => 'CAROUSEL',
            'publish_mode' => 'immediate',
            'caption' => 'Carousel 2 slide kinerja',
            'media_urls' => "https://cdn.example.com/s1.jpg\nhttps://cdn.example.com/s2.jpg",
        ])->assertSessionHasNoErrors()->assertRedirect();

        $this->assertDatabaseHas('instagram_schedules', [
            'media_type' => 'CAROUSEL',
            'status' => 'published',
            'permalink' => 'https://www.instagram.com/p/LiveCar102/',
        ]);

        // 4. Immediate REELS Local File Resumable Binary Upload (works even on localhost)
        $fakeVideo = UploadedFile::fake()->create('liputan-humas.mp4', 256, 'video/mp4');
        $this->post('/publishing/instagram/publish', [
            'media_type' => 'REELS',
            'publish_mode' => 'immediate',
            'caption' => 'Reels liputan lapangan via Resumable Upload',
            'share_to_feed' => true,
            'media_files' => [$fakeVideo],
        ])->assertSessionHasNoErrors()->assertRedirect();

        $this->assertDatabaseHas('instagram_schedules', [
            'media_type' => 'REELS',
            'status' => 'published',
            'permalink' => 'https://www.instagram.com/reel/LiveReel103/',
        ]);

        Http::assertSent(function (HttpClientRequest $req): bool {
            return str_contains($req->url(), 'rupload.facebook.com/ig-api-upload/v21.0/cnt_reels_resumable')
                && $req->hasHeader('Authorization', 'OAuth EAAPageToken999');
        });

        // 5. Auto-Publish Terjadwal (`scheduled`) + Artisan `instagram:process-scheduled`
        $futureItem = ContentItem::factory()->create([
            'platform' => 'instagram',
            'status' => 'ready_to_publish',
            'published_url' => null,
        ]);

        $this->post('/publishing/instagram/publish', [
            'content_item_id' => (string) $futureItem->id,
            'media_type' => 'IMAGE',
            'publish_mode' => 'scheduled',
            'scheduled_at' => now()->subMinute()->toDateTimeString(),
            'caption' => 'Konten terjadwal otomatis',
            'media_urls' => 'https://cdn.example.com/scheduled.jpg',
        ])->assertSessionHasNoErrors()->assertRedirect();

        $queuedSchedule = InstagramSchedule::where('content_item_id', $futureItem->id)->firstOrFail();
        $this->assertSame('queued', $queuedSchedule->status);

        Artisan::call('instagram:process-scheduled');

        $this->assertSame('published', $queuedSchedule->fresh()->status);
        $this->assertSame('https://www.instagram.com/p/LiveSched104/', $futureItem->fresh()->published_url);
    }

    public function test_public_comments_sync_reply_hide_convert_to_content_idea_and_delete(): void
    {
        $publishedPost = ContentItem::factory()->create([
            'platform' => 'instagram',
            'status' => 'published',
            'ig_media_id' => '180555999',
            'published_url' => 'https://www.instagram.com/p/PostPublic01/',
        ]);

        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response(['id' => '17841400111222'], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media*' => Http::response([
                'data' => [
                    [
                        'id' => '180555999',
                        'caption' => 'Informasi Jadwal Pelayanan Paspor Akhir Pekan',
                        'permalink' => 'https://www.instagram.com/p/PostPublic01/',
                        'comments' => [
                            'data' => [
                                [
                                    'id' => '179000111222',
                                    'username' => 'warga_budiman',
                                    'text' => 'Kak apakah hari Sabtu buka untuk lansia tanpa kuota online?',
                                    'timestamp' => '2026-10-27T04:15:00+0000',
                                    'like_count' => 9,
                                    'hidden' => false,
                                ],
                            ],
                        ],
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/179000111222/replies' => Http::response([
                'id' => '179000999888',
            ], 200),
            'https://graph.facebook.com/v21.0/179000111222*' => Http::response([
                'success' => true,
            ], 200),
        ]);

        // 1. Sync public comments
        $this->post('/instagram/comments/sync')->assertRedirect();

        $comment = InstagramComment::where('ig_comment_id', '179000111222')->firstOrFail();
        $this->assertSame($publishedPost->id, $comment->content_item_id);
        $this->assertFalse($comment->is_replied);

        // 2. Render centralized IG Comments inbox (and test media_id filter & reset)
        $this->get('/instagram/comments')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Comments/Index')
                ->where('summary.unreplied', 1)
                ->has('comments', 1)
                ->has('postsWithComments', 1)
            );

        $this->get('/instagram/comments?media_id=180555999')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Comments/Index')
                ->where('filters.media_id', '180555999')
                ->where('summary.total', 1)
                ->has('comments', 1)
            );

        $this->get('/instagram/comments?media_id=all')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Comments/Index')
                ->where('filters.media_id', '')
                ->where('summary.total', 1)
                ->has('comments', 1)
            );

        // 3. Reply officially
        $this->post("/instagram/comments/{$comment->id}/reply", [
            'message' => 'Halo Kak @warga_budiman, layanan ramah lansia buka setiap Sabtu pukul 08.00–11.30 WIB langsung di loket prioritas.',
        ])->assertRedirect();

        $this->assertTrue($comment->fresh()->is_replied);
        $this->assertStringContainsString('loket prioritas', (string) $comment->fresh()->reply_text);

        // 4. Hide comment
        $this->patch("/instagram/comments/{$comment->id}/hide", ['hide' => true])->assertRedirect();
        $this->assertTrue($comment->fresh()->is_hidden);

        // 5. Convert audience question into SPARC ContentItem idea
        $this->post("/instagram/comments/{$comment->id}/convert", [
            'title' => 'Panduan Loket Prioritas Lansia Hari Sabtu',
            'format' => 'reels',
            'pillar' => 'edukasi',
            'pic_name' => 'Nadia Putri',
        ])->assertRedirect();

        $convertedId = $comment->fresh()->converted_content_item_id;
        $this->assertNotNull($convertedId);
        $this->assertDatabaseHas('content_items', [
            'id' => $convertedId,
            'title' => 'Panduan Loket Prioritas Lansia Hari Sabtu',
            'status' => 'inbox',
            'platform' => 'instagram',
        ]);

        // 6. Delete comment permanently
        $this->delete("/instagram/comments/{$comment->id}")->assertRedirect();
        $this->assertDatabaseMissing('instagram_comments', ['id' => $comment->id]);
    }

    public function test_instagram_grid_routes_are_removed_and_return_404(): void
    {
        $this->get('/grid')->assertNotFound();
        $this->post('/grid/slots', [])->assertNotFound();
        $this->patch('/grid/reorder', [])->assertNotFound();
        $this->delete('/grid/slots/1')->assertNotFound();
        $this->post('/grid/sync-live-feed')->assertNotFound();
    }

    public function test_scheduled_token_auto_refresh_renews_expiring_long_lived_token(): void
    {
        InstagramConnection::current()->update([
            'token_expires_at' => now()->addDays(6),
            'user_access_token' => 'EAAExpiringSoonToken',
        ]);

        Http::fake([
            'https://graph.facebook.com/v21.0/oauth/access_token*' => Http::response([
                'access_token' => 'EAARefreshed60DayUserToken',
                'expires_in' => 5184000,
            ], 200),
            'https://graph.facebook.com/v21.0/me/accounts*' => Http::response([
                'data' => [
                    [
                        'id' => '100200300',
                        'name' => 'Humas Page',
                        'access_token' => 'EAARefreshedPageToken',
                        'instagram_business_account' => [
                            'id' => '17841400111222',
                            'username' => 'humas_sparc',
                        ],
                    ],
                ],
            ], 200),
        ]);

        Artisan::call('instagram:refresh-token');

        $fresh = InstagramConnection::current()->fresh();
        $this->assertSame('EAARefreshed60DayUserToken', $fresh->user_access_token);
        $this->assertSame('EAARefreshedPageToken', $fresh->access_token);
        $this->assertGreaterThan(50, now()->diffInDays($fresh->token_expires_at, false));
    }

    public function test_cache_thumbnail_url_saves_remote_media_to_local_disk(): void
    {
        Storage::fake('public');

        Http::fake([
            'https://scontent.cdninstagram.com/v/t51.2885-15/dummy.jpg*' => Http::response('fake_image_binary_bytes', 200),
        ]);

        $service = new InstagramGraphService;
        $localUrl = $service->cacheThumbnailUrl('https://scontent.cdninstagram.com/v/t51.2885-15/dummy.jpg?token=abc', 'test_thumb');

        $this->assertNotNull($localUrl);
        $this->assertStringContainsString('ig_cache/test_thumb_', $localUrl);

        // Cache hit test: subsequent call does not re-download
        $secondUrl = $service->cacheThumbnailUrl('https://scontent.cdninstagram.com/v/t51.2885-15/dummy.jpg?token=abc', 'test_thumb');
        $this->assertSame($localUrl, $secondUrl);
    }

    public function test_sync_ads_performance_stores_marketing_api_data(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/me/adaccounts*' => Http::response([
                'data' => [
                    [
                        'id' => 'act_1234567890',
                        'name' => 'SPARC Humas Ads Account',
                        'account_id' => '1234567890',
                        'currency' => 'IDR',
                        'account_status' => 1,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/act_1234567890/campaigns*' => Http::response([
                'data' => [
                    [
                        'id' => 'cmp_1001',
                        'name' => 'Sosialisasi Kebijakan Publik Q4',
                        'status' => 'ACTIVE',
                        'objective' => 'OUTCOME_ENGAGEMENT',
                        'daily_budget' => '150000',
                        'budget_remaining' => '450000',
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/act_1234567890/insights*' => Http::response([
                'data' => [
                    [
                        'campaign_name' => 'Sosialisasi Kebijakan Publik Q4',
                        'campaign_id' => 'cmp_1001',
                        'spend' => '1250000.50',
                        'impressions' => '85000',
                        'reach' => '62000',
                        'clicks' => '4200',
                        'cpc' => '297.62',
                        'cpm' => '14705.88',
                        'ctr' => '4.94',
                    ],
                ],
            ], 200),
        ]);

        $response = $this->post(route('settings.instagram.syncAds'));
        $response->assertRedirect();

        $conn = InstagramConnection::current()->fresh();
        $this->assertNotNull($conn->ads_data);
        $this->assertSame('SPARC Humas Ads Account', $conn->ads_data['active_account']['name']);
        $this->assertEquals(1250000.50, $conn->ads_data['summary']['total_spend']);
        $this->assertSame(85000, $conn->ads_data['summary']['total_impressions']);
        $this->assertSame(4200, $conn->ads_data['summary']['total_clicks']);
    }

    public function test_sync_creator_demographics_and_stories(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222/insights*follower_demographics*' => Http::response(['data' => []], 200),
            'https://graph.facebook.com/v21.0/17841400111222/insights*audience*' => Http::response([
                'data' => [
                    [
                        'name' => 'audience_gender_age',
                        'values' => [
                            [
                                'value' => [
                                    'M.18-24' => 150,
                                    'F.18-24' => 200,
                                    'M.25-34' => 300,
                                    'F.25-34' => 350,
                                ],
                            ],
                        ],
                    ],
                    [
                        'name' => 'audience_country',
                        'values' => [
                            [
                                'value' => [
                                    'Indonesia' => 950,
                                    'Malaysia' => 50,
                                ],
                            ],
                        ],
                    ],
                    [
                        'name' => 'audience_city',
                        'values' => [
                            [
                                'value' => [
                                    'Jakarta' => 500,
                                    'Surabaya' => 300,
                                ],
                            ],
                        ],
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/stories*' => Http::response([
                'data' => [
                    [
                        'id' => 'story_9901',
                        'caption' => 'Update Pelayanan Hari Ini',
                        'media_type' => 'IMAGE',
                        'media_url' => 'https://instagram.com/story1.jpg',
                        'timestamp' => '2026-11-05T08:00:00+0000',
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/story_9901/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'values' => [['value' => 840]]],
                    ['name' => 'impressions', 'values' => [['value' => 1100]]],
                    ['name' => 'replies', 'values' => [['value' => 12]]],
                    ['name' => 'exits', 'values' => [['value' => 45]]],
                ],
            ], 200),
        ]);

        $demoResp = $this->post(route('settings.instagram.syncDemographics'));
        $demoResp->assertRedirect();

        $storyResp = $this->post(route('settings.instagram.syncStories'));
        $storyResp->assertRedirect();

        $conn = InstagramConnection::current()->fresh();
        $this->assertNotNull($conn->demographics_data);
        $this->assertTrue($conn->demographics_data['has_data']);
        $this->assertArrayHasKey('Jakarta', $conn->demographics_data['top_cities']);

        $this->assertIsArray($conn->stories_data);
        $this->assertCount(1, $conn->stories_data);
        $this->assertSame(840, $conn->stories_data[0]['metrics']['reach']);
    }

    public function test_sync_all_instagram_media_follows_paging_next_cursor_beyond_single_page(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response([
                'id' => '17841400111222',
                'username' => 'humas_sparc',
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media?after=cursor_page_2*' => Http::response([
                'data' => [
                    [
                        'id' => '1802003',
                        'caption' => 'Postingan Halaman Kedua #1',
                        'media_type' => 'IMAGE',
                        'media_url' => 'https://cdn.example.com/p2-1.jpg',
                        'permalink' => 'https://www.instagram.com/p/Page2Post1/',
                        'timestamp' => '2026-10-10T08:00:00+0000',
                        'like_count' => 110,
                        'comments_count' => 9,
                    ],
                    [
                        'id' => '1802004',
                        'caption' => 'Postingan Halaman Kedua #2',
                        'media_type' => 'VIDEO',
                        'media_url' => 'https://cdn.example.com/p2-2.mp4',
                        'thumbnail_url' => 'https://cdn.example.com/p2-2.jpg',
                        'permalink' => 'https://www.instagram.com/reel/Page2Post2/',
                        'timestamp' => '2026-10-09T08:00:00+0000',
                        'like_count' => 220,
                        'comments_count' => 18,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media*' => Http::response([
                'data' => [
                    [
                        'id' => '1802001',
                        'caption' => 'Postingan Halaman Pertama #1',
                        'media_type' => 'IMAGE',
                        'media_url' => 'https://cdn.example.com/p1-1.jpg',
                        'permalink' => 'https://www.instagram.com/p/Page1Post1/',
                        'timestamp' => '2026-10-20T08:00:00+0000',
                        'like_count' => 95,
                        'comments_count' => 4,
                    ],
                    [
                        'id' => '1802002',
                        'caption' => 'Postingan Halaman Pertama #2',
                        'media_type' => 'IMAGE',
                        'media_url' => 'https://cdn.example.com/p1-2.jpg',
                        'permalink' => 'https://www.instagram.com/p/Page1Post2/',
                        'timestamp' => '2026-10-19T08:00:00+0000',
                        'like_count' => 80,
                        'comments_count' => 2,
                    ],
                ],
                'paging' => [
                    'next' => 'https://graph.facebook.com/v21.0/17841400111222/media?after=cursor_page_2&limit=100',
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/*/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'values' => [['value' => 1200]]],
                    ['name' => 'views', 'values' => [['value' => 1500]]],
                    ['name' => 'saved', 'values' => [['value' => 25]]],
                    ['name' => 'shares', 'values' => [['value' => 10]]],
                ],
            ], 200),
        ]);

        $this->post('/content/instagram/sync-all')->assertRedirect();

        $this->assertDatabaseHas('content_items', ['ig_media_id' => '1802001']);
        $this->assertDatabaseHas('content_items', ['ig_media_id' => '1802002']);
        $this->assertDatabaseHas('content_items', ['ig_media_id' => '1802003']);
        $this->assertDatabaseHas('content_items', ['ig_media_id' => '1802004']);
        $this->assertSame(4, ContentItem::whereNotNull('ig_media_id')->count());
    }

    public function test_sync_comments_uses_two_phase_pagination_across_multiple_media_pages(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response([
                'id' => '17841400111222',
                'username' => 'humas_sparc',
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media?after=cm_cursor_2*' => Http::response([
                'data' => [
                    [
                        'id' => '1809992',
                        'caption' => 'Postingan Lama dengan Komentar',
                        'permalink' => 'https://www.instagram.com/p/OldCommented/',
                        'comments_count' => 1,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media*' => Http::response([
                'data' => [
                    [
                        'id' => '1809991',
                        'caption' => 'Postingan Tanpa Komentar',
                        'permalink' => 'https://www.instagram.com/p/NoComments/',
                        'comments_count' => 0,
                    ],
                ],
                'paging' => [
                    'next' => 'https://graph.facebook.com/v21.0/17841400111222/media?after=cm_cursor_2&limit=50',
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/1809992/comments*' => Http::response([
                'data' => [
                    [
                        'id' => '179888001',
                        'from' => ['id' => '991', 'username' => 'penanya_lama'],
                        'text' => 'Izin bertanya jadwal pendaftaran gelombang kedua?',
                        'timestamp' => '2026-10-05T09:00:00+0000',
                        'like_count' => 4,
                        'hidden' => false,
                    ],
                ],
            ], 200),
        ]);

        $this->post('/instagram/comments/sync')->assertRedirect();

        $this->assertDatabaseHas('instagram_comments', [
            'ig_comment_id' => '179888001',
            'ig_media_id' => '1809992',
            'username' => 'penanya_lama',
            'is_replied' => false,
        ]);
    }

    public function test_sync_audience_demographics_uses_meta_v21_follower_demographics_breakdowns(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222/insights*breakdown=gender*' => Http::response([
                'data' => [
                    [
                        'name' => 'follower_demographics',
                        'total_value' => [
                            'breakdowns' => [
                                [
                                    'dimension_keys' => ['gender'],
                                    'results' => [
                                        ['dimension_values' => ['F'], 'value' => 14000],
                                        ['dimension_values' => ['M'], 'value' => 8000],
                                        ['dimension_values' => ['U'], 'value' => 733],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/insights*breakdown=age*' => Http::response([
                'data' => [
                    [
                        'name' => 'follower_demographics',
                        'total_value' => [
                            'breakdowns' => [
                                [
                                    'dimension_keys' => ['age'],
                                    'results' => [
                                        ['dimension_values' => ['25-34'], 'value' => 9500],
                                        ['dimension_values' => ['18-24'], 'value' => 7200],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/insights*breakdown=city*' => Http::response([
                'data' => [
                    [
                        'name' => 'follower_demographics',
                        'total_value' => [
                            'breakdowns' => [
                                [
                                    'dimension_keys' => ['city'],
                                    'results' => [
                                        ['dimension_values' => ['Jakarta, Jakarta'], 'value' => 6200],
                                        ['dimension_values' => ['Bekasi, West Java'], 'value' => 2400],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/insights*breakdown=country*' => Http::response([
                'data' => [
                    [
                        'name' => 'follower_demographics',
                        'total_value' => [
                            'breakdowns' => [
                                [
                                    'dimension_keys' => ['country'],
                                    'results' => [
                                        ['dimension_values' => ['ID'], 'value' => 21500],
                                        ['dimension_values' => ['MY'], 'value' => 450],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ], 200),
        ]);

        $this->post(route('settings.instagram.syncDemographics'))->assertRedirect();

        $conn = InstagramConnection::current()->fresh();
        $this->assertTrue((bool) ($conn->demographics_data['has_data'] ?? false));
        $this->assertEqualsWithDelta(61.6, $conn->demographics_data['gender_distribution']['female'], 0.2);
        $this->assertSame(9500, $conn->demographics_data['gender_age']['25-34']);
        $this->assertSame(6200, $conn->demographics_data['top_cities']['Jakarta, Jakarta']);
        $this->assertSame(21500, $conn->demographics_data['top_countries']['ID']);
    }

    public function test_sync_ads_performance_uses_user_token_and_discovers_business_ad_accounts(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/me/adaccounts*' => Http::response(['data' => []], 200),
            'https://graph.facebook.com/v21.0/me/businesses*' => Http::response([
                'data' => [
                    [
                        'id' => 'biz-99',
                        'name' => 'HUMAS Business',
                        'owned_ad_accounts' => [
                            'data' => [
                                [
                                    'id' => 'act_555666777',
                                    'name' => 'Akun Iklan Portfolio Humas',
                                    'account_id' => '555666777',
                                    'currency' => 'IDR',
                                    'account_status' => 1,
                                ],
                            ],
                        ],
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/act_555666777/campaigns*' => Http::response([
                'data' => [
                    [
                        'id' => 'cmp_biz_1',
                        'name' => 'Kampanye Zakat Portfolio',
                        'status' => 'ACTIVE',
                        'objective' => 'OUTCOME_AWARENESS',
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/act_555666777/insights*' => Http::response([
                'data' => [
                    [
                        'campaign_name' => 'Kampanye Zakat Portfolio',
                        'campaign_id' => 'cmp_biz_1',
                        'spend' => '500000',
                        'impressions' => '42000',
                        'reach' => '31000',
                        'clicks' => '1800',
                    ],
                ],
            ], 200),
        ]);

        $this->post(route('settings.instagram.syncAds'))->assertRedirect();

        Http::assertSent(fn (HttpClientRequest $req): bool => str_contains($req->url(), 'adaccounts') && ($req['access_token'] ?? '') === 'EAAUserLongToken999');

        $conn = InstagramConnection::current()->fresh();
        $this->assertSame('Akun Iklan Portfolio Humas', $conn->ads_data['active_account']['name']);
        $this->assertSame(42000, $conn->ads_data['summary']['total_impressions']);
        $this->assertCount(1, $conn->ads_data['campaigns']);
    }

    public function test_sync_instagram_batch_resumes_across_cursors_for_unlimited_pull(): void
    {
        $batchOnePosts = [];
        for ($i = 1; $i <= 10; $i++) {
            $batchOnePosts[] = [
                'id' => (string) (1807000 + $i),
                'caption' => "Batch Satu Post #{$i}",
                'media_type' => 'IMAGE',
                'media_url' => "https://cdn.example.com/b1-{$i}.jpg",
                'permalink' => "https://www.instagram.com/p/Batch1Post{$i}/",
                'timestamp' => '2026-10-20T08:00:00+0000',
                'like_count' => 10 + $i,
                'comments_count' => $i,
            ];
        }

        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222/insights*online_followers*' => Http::response(['data' => []], 200),
            'https://graph.facebook.com/v21.0/17841400111222/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'total_value' => ['value' => 5000]],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response([
                'id' => '17841400111222',
                'username' => 'humas_sparc',
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media*after=batch_cursor_2*' => Http::response([
                'data' => [
                    [
                        'id' => '1807011',
                        'caption' => 'Batch Dua Post #11',
                        'media_type' => 'IMAGE',
                        'media_url' => 'https://cdn.example.com/b2-11.jpg',
                        'permalink' => 'https://www.instagram.com/p/Batch2Post11/',
                        'timestamp' => '2026-10-18T08:00:00+0000',
                        'like_count' => 99,
                        'comments_count' => 7,
                    ],
                    [
                        'id' => '1807012',
                        'caption' => 'Batch Dua Post #12',
                        'media_type' => 'VIDEO',
                        'media_url' => 'https://cdn.example.com/b2-12.mp4',
                        'permalink' => 'https://www.instagram.com/reel/Batch2Post12/',
                        'timestamp' => '2026-10-17T08:00:00+0000',
                        'like_count' => 150,
                        'comments_count' => 12,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media*' => Http::response([
                'data' => $batchOnePosts,
                'paging' => [
                    'next' => 'https://graph.facebook.com/v21.0/17841400111222/media?after=batch_cursor_2&limit=10',
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/*/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'values' => [['value' => 900]]],
                    ['name' => 'views', 'values' => [['value' => 1100]]],
                ],
            ], 200),
        ]);

        $b1 = $this->postJson(route('content.syncBatchInstagram'), ['batch_size' => 10]);
        $b1->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('fetched_count', 10)
            ->assertJsonPath('imported_count', 10)
            ->assertJsonPath('next_cursor', 'batch_cursor_2')
            ->assertJsonPath('has_more', true);

        $b2 = $this->postJson(route('content.syncBatchInstagram'), [
            'after' => 'batch_cursor_2',
            'batch_size' => 10,
        ]);
        $b2->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('fetched_count', 2)
            ->assertJsonPath('imported_count', 2)
            ->assertJsonPath('next_cursor', null)
            ->assertJsonPath('has_more', false);

        $finish = $this->postJson(route('content.syncBatchInstagram'), ['finish' => true]);
        $finish->assertOk()->assertJsonPath('finished', true);

        $this->assertSame(12, ContentItem::whereNotNull('ig_media_id')->count());
    }

    public function test_archive_sync_persists_cursor_skips_insights_and_handles_10000_content_ids(): void
    {
        $year = now()->year;
        ContentItem::factory()->create([
            'content_id' => sprintf('SPARC-%d-9999', $year),
            'title' => 'Item Batas 9999',
            'platform' => 'instagram',
            'status' => 'published',
        ]);
        ContentItem::factory()->create([
            'content_id' => sprintf('SPARC-%d-10000', $year),
            'title' => 'Item Batas 10000',
            'platform' => 'instagram',
            'status' => 'published',
        ]);

        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response([
                'id' => '17841400111222',
                'username' => 'humas_sparc',
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media*after=arc_cursor_5000*' => Http::response([
                'data' => [
                    [
                        'id' => '1809002',
                        'caption' => 'Arsip Lama #5001',
                        'media_type' => 'IMAGE',
                        'media_url' => 'https://cdn.example.com/arc2.jpg',
                        'permalink' => 'https://www.instagram.com/p/Arc5001/',
                        'timestamp' => '2025-06-10T08:00:00+0000',
                        'like_count' => 45,
                        'comments_count' => 3,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media*' => Http::response([
                'data' => [
                    [
                        'id' => '1809001',
                        'caption' => 'Konten Baru #1',
                        'media_type' => 'IMAGE',
                        'media_url' => 'https://cdn.example.com/arc1.jpg',
                        'permalink' => 'https://www.instagram.com/p/Arc1/',
                        'timestamp' => '2026-11-10T08:00:00+0000',
                        'like_count' => 88,
                        'comments_count' => 6,
                    ],
                ],
                'paging' => [
                    'next' => 'https://graph.facebook.com/v21.0/17841400111222/media?after=arc_cursor_5000&limit=100',
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/1809002/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'values' => [['value' => 1450]]],
                    ['name' => 'views', 'values' => [['value' => 1900]]],
                    ['name' => 'saved', 'values' => [['value' => 22]]],
                    ['name' => 'shares', 'values' => [['value' => 9]]],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/1809001/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'values' => [['value' => 3200]]],
                    ['name' => 'views', 'values' => [['value' => 4100]]],
                ],
            ], 200),
        ]);

        // 1. Archive batch 1 saves cursor & skips /insights
        $b1 = $this->postJson(route('content.syncBatchInstagram'), [
            'mode' => 'archive',
            'batch_size' => 10,
        ]);
        $b1->assertOk()
            ->assertJsonPath('imported_count', 1)
            ->assertJsonPath('has_more', true)
            ->assertJsonPath('saved_archive_cursor', 'arc_cursor_5000');

        Http::assertNotSent(fn (HttpClientRequest $req): bool => str_contains($req->url(), '1809001/insights'));

        // Verify content_id sequence cleanly stepped past 10000 -> 10001
        $firstImported = ContentItem::where('ig_media_id', '1809001')->firstOrFail();
        $this->assertSame(sprintf('SPARC-%d-10001', $year), $firstImported->content_id);
        $this->assertNull($firstImported->metrics_synced_at);

        // 2. Calling archive batch again without explicit `after` automatically resumes from saved cursor!
        $b2 = $this->postJson(route('content.syncBatchInstagram'), [
            'mode' => 'archive',
            'batch_size' => 10,
        ]);
        $b2->assertOk()
            ->assertJsonPath('imported_count', 1)
            ->assertJsonPath('has_more', false)
            ->assertJsonPath('saved_archive_cursor', null);

        $secondImported = ContentItem::where('ig_media_id', '1809002')->firstOrFail();
        $this->assertSame(sprintf('SPARC-%d-10002', $year), $secondImported->content_id);

        // 3. Smart mode returns all_existing=true when page 1 only has existing posts
        $smart = $this->postJson(route('content.syncBatchInstagram'), [
            'mode' => 'smart',
            'batch_size' => 10,
        ]);
        $smart->assertOk()
            ->assertJsonPath('imported_count', 0)
            ->assertJsonPath('all_existing', true);

        // 4. Backfill missing insights fills reach/views for archived item
        $backfill = $this->postJson(route('content.syncInsightsBatchInstagram'), ['batch_size' => 10]);
        $backfill->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('updated_count', 1)
            ->assertJsonPath('remaining_count', 0);

        $this->assertSame(1450, (int) $secondImported->fresh()->reach);
        $this->assertNotNull($secondImported->fresh()->metrics_synced_at);
    }

    public function test_report_analytics_dashboard_calendar_and_team_unify_instagram_data_and_reels_retention(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response([
                'id' => '17841400111222',
                'username' => 'humas_sparc',
            ], 200),
            'https://graph.facebook.com/v21.0/17841400111222/media*' => Http::response([
                'data' => [
                    [
                        'id' => '1811001',
                        'caption' => 'Reels Edukasi Retensi Tinggi',
                        'media_type' => 'VIDEO',
                        'media_url' => 'https://cdn.example.com/reel-ret.mp4',
                        'thumbnail_url' => 'https://cdn.example.com/reel-ret.jpg',
                        'permalink' => 'https://www.instagram.com/reel/Ret001/',
                        'timestamp' => '2026-11-08T10:00:00+0000',
                        'like_count' => 240,
                        'comments_count' => 18,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/1811001/insights*ig_reels*' => Http::response([
                'data' => [
                    ['name' => 'ig_reels_video_view_total_time', 'values' => [['value' => 125000]]],
                    ['name' => 'ig_reels_avg_watch_time', 'values' => [['value' => 14500]]],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/1811001/insights*' => Http::response([
                'data' => [
                    ['name' => 'reach', 'values' => [['value' => 4200]]],
                    ['name' => 'views', 'values' => [['value' => 6100]]],
                    ['name' => 'saved', 'values' => [['value' => 95]]],
                    ['name' => 'shares', 'values' => [['value' => 30]]],
                ],
            ], 200),
        ]);

        $this->postJson(route('content.syncBatchInstagram'), ['mode' => 'smart'])->assertOk();

        $reelsItem = ContentItem::where('ig_media_id', '1811001')->firstOrFail();
        $this->assertSame(125, $reelsItem->reels_watch_time);
        $this->assertEqualsWithDelta(14.5, (float) $reelsItem->reels_avg_watch_time, 0.01);

        // Unmeasured older IG post (reach=null, likes=10, comments=50) must NOT fabricate reach=60
        $unmeasuredOld = ContentItem::factory()->create([
            'title' => 'Arsip Lama Tanpa Reach',
            'platform' => 'instagram',
            'format' => 'feed',
            'status' => 'published',
            'publish_date' => '2026-01-18',
            'ig_media_id' => '1811002',
            'reach' => null,
            'views' => 0,
            'likes' => 10,
            'comments_count' => 50,
            'shares' => 0,
            'saves' => null,
            'metrics_synced_at' => now(),
        ]);

        $queuedSched = InstagramSchedule::create([
            'content_item_id' => $reelsItem->id,
            'media_type' => 'REELS',
            'media_sources' => [['type' => 'url', 'url' => 'https://cdn.example.com/r.mp4', 'media_kind' => 'video']],
            'publish_mode' => 'scheduled',
            'status' => 'queued',
            'scheduled_at' => now()->addDay(),
        ]);

        // /report exposes full-DB reportSummary preserving NULL != 0 and archiveSyncState
        $this->get('/report')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Report/Index')
                ->where('reportSummary.kpi.totalReach', 4200)
                ->where('reportSummary.kpi.measuredCount', 1)
                ->where('reportSummary.kpi.unmeasuredCount', 1)
                ->where('archiveSyncState.dbIgCount', 2)
                ->where('publications', function ($pubs) use ($unmeasuredOld): bool {
                    $matched = collect($pubs)->firstWhere('contentItemId', (string) $unmeasuredOld->id);

                    return is_array($matched)
                        && array_key_exists('reach', (array) ($matched['metrics'] ?? []))
                        && $matched['metrics']['reach'] === null
                        && ($matched['metrics']['likes'] ?? 0) === 10
                        && ($matched['metrics']['comments'] ?? 0) === 50;
                })
            );

        // Date-scoped /report?date_from=... filters reportSummary & publications accurately
        $this->get('/report?date_from=2026-01-01&date_to=2026-02-01')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Report/Index')
                ->where('reportSummary.kpi.totalSlots', 1)
                ->where('reportSummary.kpi.totalReach', null)
                ->where('filters.date_from', '2026-01-01')
            );

        // /analytics forwards instagramSettings, archiveSyncState, and reportSummary
        $this->get('/analytics')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Analytics/Index')
                ->where('instagramSettings.connected', true)
                ->where('reportSummary.kpi.totalReach', 4200)
                ->where('archiveSyncState.dbIgCount', 2)
            );

        // /dashboard receives full-DB dashboardStats
        $this->get('/dashboard')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Dashboard/Index')
                ->where('dashboardStats.channels.instagram.posts', 2)
                ->where('dashboardStats.channels.instagram.reach', 4200)
                ->where('today', now()->toDateString())
            );

        // /calendar receives igSchedules and instagramSettings
        $this->get('/calendar')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Calendar/Index')
                ->where('instagramSettings.connected', true)
                ->where('igSchedules', fn ($list): bool => collect($list)->contains('id', (string) $queuedSched->id))
            );

        // /team receives haloApuStatus alongside shared instagramStatus
        $this->get('/team')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Team/Index')
                ->has('haloApuStatus')
                ->where('instagramStatus.connected', true)
            );

        // /report/export-excel works cleanly with non-OOM lite hydration & date filter
        $this->get(route('report.export.excel', ['date_from' => '2026-11-01', 'date_to' => '2026-11-30']))
            ->assertOk();
    }

    public function test_sync_ads_prioritizes_ig_linked_ad_account_filters_ig_placement_and_matches_boosted_posts(): void
    {
        $boostedItem = ContentItem::factory()->create([
            'title' => 'Reels Edukasi Publik Boosted',
            'platform' => 'instagram',
            'format' => 'reels',
            'status' => 'published',
            'ig_media_id' => '180999001',
            'published_url' => 'https://www.instagram.com/reel/BoostReel01/',
            'is_ad_boosted' => false,
            'ad_spend' => null,
        ]);

        Http::fake(function (HttpClientRequest $request) {
            $url = $request->url();
            $data = $request->data();

            if (str_contains($url, '/17841400111222/media')) {
                return Http::response([
                    'data' => [
                        [
                            'id' => '180999001',
                            'caption' => 'Reels Edukasi Publik Boosted',
                            'media_type' => 'VIDEO',
                            'permalink' => 'https://www.instagram.com/reel/BoostReel01/',
                            'boost_ads_list' => [
                                ['ad_id' => 'ad_ig_1', 'ad_status' => 'ACTIVE'],
                            ],
                        ],
                    ],
                ], 200);
            }

            if (str_contains($url, '/17841400111222')) {
                return Http::response(['id' => '17841400111222', 'username' => 'humas_sparc'], 200);
            }

            if (str_contains($url, '/me/adaccounts')) {
                return Http::response([
                    'data' => [
                        [
                            'id' => 'act_111111',
                            'account_id' => '111111',
                            'name' => 'Personal Unlinked Account',
                            'currency' => 'IDR',
                            'account_status' => 1,
                        ],
                        [
                            'id' => 'act_222222',
                            'account_id' => '222222',
                            'name' => 'HUMAS Official IG Ads',
                            'currency' => 'IDR',
                            'account_status' => 1,
                        ],
                    ],
                ], 200);
            }

            if (str_contains($url, '/act_111111/connected_instagram_accounts')) {
                return Http::response(['data' => []], 200);
            }

            if (str_contains($url, '/act_222222/connected_instagram_accounts')) {
                return Http::response([
                    'data' => [
                        ['id' => '17841400111222', 'username' => 'humas_sparc'],
                    ],
                ], 200);
            }

            if (str_contains($url, '/act_222222/campaigns')) {
                return Http::response([
                    'data' => [
                        [
                            'id' => 'cmp_ig_1',
                            'name' => 'Boost Reels Edukasi',
                            'status' => 'ACTIVE',
                            'effective_status' => 'ACTIVE',
                            'objective' => 'OUTCOME_ENGAGEMENT',
                        ],
                    ],
                ], 200);
            }

            if (str_contains($url, '/act_222222/adsets')) {
                return Http::response([
                    'data' => [
                        [
                            'id' => 'adset_1',
                            'name' => 'IG Feed & Reels Placement',
                            'campaign_id' => 'cmp_ig_1',
                            'daily_budget' => '200000',
                            'budget_remaining' => '120000',
                            'targeting' => ['publisher_platforms' => ['instagram', 'facebook']],
                        ],
                    ],
                ], 200);
            }

            if (str_contains($url, '/act_222222/ads')) {
                return Http::response([
                    'data' => [
                        [
                            'id' => 'ad_ig_1',
                            'name' => 'Boost: Reels Edukasi Publik',
                            'status' => 'ACTIVE',
                            'effective_status' => 'ACTIVE',
                            'campaign_id' => 'cmp_ig_1',
                            'adset_id' => 'adset_1',
                            'creative' => [
                                'id' => 'cr_1',
                                'instagram_user_id' => '17841400111222',
                                'source_instagram_media_id' => '180999001',
                                'effective_instagram_media_id' => '180999001',
                                'instagram_permalink_url' => 'https://www.instagram.com/reel/BoostReel01/',
                                'thumbnail_url' => 'https://cdn.example.com/boost-thumb.jpg',
                            ],
                        ],
                    ],
                ], 200);
            }

            if (str_contains($url, '/act_222222/insights')) {
                $level = $data['level'] ?? 'campaign';
                $breakdowns = $data['breakdowns'] ?? '';

                if ($level === 'account' && $breakdowns === 'publisher_platform') {
                    return Http::response([
                        'data' => [
                            [
                                'publisher_platform' => 'instagram',
                                'spend' => '350000',
                                'impressions' => '45000',
                                'reach' => '32000',
                                'clicks' => '1450',
                                'inline_link_clicks' => '900',
                                'actions' => [
                                    ['action_type' => 'post_engagement', 'value' => '2100'],
                                    ['action_type' => 'onsite_conversion.post_save', 'value' => '140'],
                                    ['action_type' => 'ig_profile_visit', 'value' => '320'],
                                ],
                            ],
                            [
                                'publisher_platform' => 'facebook',
                                'spend' => '150000',
                                'impressions' => '20000',
                                'reach' => '15000',
                                'clicks' => '400',
                            ],
                        ],
                    ], 200);
                }

                if ($level === 'campaign' && $breakdowns === 'publisher_platform') {
                    return Http::response([
                        'data' => [
                            [
                                'campaign_id' => 'cmp_ig_1',
                                'campaign_name' => 'Boost Reels Edukasi',
                                'publisher_platform' => 'instagram',
                                'spend' => '350000',
                                'impressions' => '45000',
                                'reach' => '32000',
                                'clicks' => '1450',
                            ],
                            [
                                'campaign_id' => 'cmp_ig_1',
                                'campaign_name' => 'Boost Reels Edukasi',
                                'publisher_platform' => 'facebook',
                                'spend' => '150000',
                                'impressions' => '20000',
                                'reach' => '15000',
                                'clicks' => '400',
                            ],
                        ],
                    ], 200);
                }

                if ($level === 'ad' && $breakdowns === 'publisher_platform') {
                    return Http::response([
                        'data' => [
                            [
                                'ad_id' => 'ad_ig_1',
                                'campaign_id' => 'cmp_ig_1',
                                'publisher_platform' => 'instagram',
                                'spend' => '350000',
                                'impressions' => '45000',
                                'reach' => '32000',
                                'clicks' => '1450',
                                'actions' => [
                                    ['action_type' => 'post_engagement', 'value' => '2100'],
                                    ['action_type' => 'onsite_conversion.post_save', 'value' => '140'],
                                ],
                            ],
                        ],
                    ], 200);
                }

                if ($level === 'ad') {
                    return Http::response([
                        'data' => [
                            [
                                'ad_id' => 'ad_ig_1',
                                'campaign_id' => 'cmp_ig_1',
                                'spend' => '500000',
                                'impressions' => '65000',
                                'reach' => '47000',
                                'clicks' => '1850',
                            ],
                        ],
                    ], 200);
                }

                return Http::response([
                    'data' => [
                        [
                            'campaign_id' => 'cmp_ig_1',
                            'campaign_name' => 'Boost Reels Edukasi',
                            'spend' => '500000',
                            'impressions' => '65000',
                            'reach' => '47000',
                            'clicks' => '1850',
                        ],
                    ],
                ], 200);
            }

            return Http::response(['data' => []], 200);
        });

        $this->post(route('settings.instagram.syncAds'), ['date_preset' => 'last_28d'])
            ->assertRedirect();

        $conn = InstagramConnection::current()->fresh();
        $adsData = $conn->ads_data;

        $this->assertSame('222222', $adsData['active_account']['account_id']);
        $this->assertTrue($adsData['active_account']['is_ig_linked']);
        $this->assertSame('last_28d', $adsData['summary']['date_preset']);
        $this->assertTrue($adsData['summary']['has_ig_breakdown']);
        $this->assertEquals(350000.0, $adsData['summary']['ig_spend']);
        $this->assertSame(32000, $adsData['summary']['ig_reach']);
        $this->assertSame(45000, $adsData['summary']['ig_impressions']);
        $this->assertSame(1450, $adsData['summary']['ig_clicks']);
        $this->assertSame(2100, $adsData['summary']['ig_engagements']);
        $this->assertSame(140, $adsData['summary']['ig_saves']);
        $this->assertSame(320, $adsData['summary']['ig_profile_visits']);

        // AdSet budget fallback populated on campaign
        $this->assertEquals(200000, $adsData['campaigns'][0]['daily_budget_amount']);
        $this->assertSame('adset', $adsData['campaigns'][0]['budget_source']);

        // Boosted post matched to ContentItem with IG placement spend
        $this->assertCount(1, $adsData['ig_ads']);
        $this->assertTrue($adsData['ig_ads'][0]['is_boosted_post']);
        $this->assertSame($boostedItem->content_id, $adsData['ig_ads'][0]['content_code']);
        $this->assertCount(1, $adsData['ig_boost_media']);

        $boostedItem->refresh();
        $this->assertTrue($boostedItem->is_ad_boosted);
        $this->assertEquals(350000.0, (float) $boostedItem->ad_spend);
    }

    public function test_sync_ads_normalizes_usd_currency_offset_and_adset_budgets(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/17841400111222?*' => Http::response([
                'id' => '17841400111222',
                'username' => 'humas_sparc',
            ], 200),
            'https://graph.facebook.com/v21.0/me/adaccounts*' => Http::response([
                'data' => [
                    [
                        'id' => 'act_998877',
                        'account_id' => '998877',
                        'name' => 'Global USD Account',
                        'currency' => 'USD',
                        'amount_spent' => '12500',
                        'account_status' => 1,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/act_998877/campaigns*' => Http::response([
                'data' => [
                    [
                        'id' => 'cmp_usd_1',
                        'name' => 'Global Campaign',
                        'status' => 'ACTIVE',
                        'effective_status' => 'ACTIVE',
                        'daily_budget' => '5000',
                        'budget_remaining' => '2500',
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/act_998877/insights*' => Http::response([
                'data' => [
                    [
                        'campaign_id' => 'cmp_usd_1',
                        'campaign_name' => 'Global Campaign',
                        'spend' => '25.00',
                        'impressions' => '5000',
                        'reach' => '4100',
                        'clicks' => '150',
                    ],
                ],
            ], 200),
            '*' => Http::response(['data' => []], 200),
        ]);

        $this->post(route('settings.instagram.syncAds'))->assertRedirect();

        $conn = InstagramConnection::current()->fresh();
        $this->assertSame(100, $conn->ads_data['active_account']['currency_offset']);
        $this->assertEquals(125.0, $conn->ads_data['active_account']['amount_spent_amount']);
        $this->assertEquals(50.0, $conn->ads_data['campaigns'][0]['daily_budget_amount']);
        $this->assertEquals(25.0, $conn->ads_data['campaigns'][0]['budget_remaining_amount']);
    }

    public function test_sync_ads_supports_custom_date_range_validation_and_37_month_error(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/me/adaccounts*' => Http::response([
                'data' => [
                    [
                        'id' => 'act_776655',
                        'account_id' => '776655',
                        'name' => 'LAZ Al Azhar Ads',
                        'currency' => 'IDR',
                        'account_status' => 1,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/act_776655/campaigns*' => Http::response([
                'data' => [
                    [
                        'id' => 'cmp_nov_1',
                        'name' => 'Kampanye November 2026',
                        'status' => 'ACTIVE',
                        'effective_status' => 'ACTIVE',
                        'objective' => 'OUTCOME_ENGAGEMENT',
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/act_776655/insights*' => Http::response([
                'data' => [
                    [
                        'campaign_id' => 'cmp_nov_1',
                        'campaign_name' => 'Kampanye November 2026',
                        'spend' => '450000',
                        'impressions' => '38000',
                        'reach' => '29000',
                        'clicks' => '1120',
                    ],
                ],
            ], 200),
            '*' => Http::response(['data' => []], 200),
        ]);

        // Invalid custom ranges are rejected cleanly at controller validation
        $this->post(route('settings.instagram.syncAds'), [
            'date_preset' => 'custom',
            'date_from' => '2026-11-30',
            'date_to' => '2026-11-01',
        ])->assertSessionHasErrors(['date_to']);

        $this->post(route('settings.instagram.syncAds'), [
            'date_preset' => 'custom',
        ])->assertSessionHasErrors(['date_from', 'date_to']);

        // Valid custom date range queries Meta Marketing API with time_range JSON and persists metadata
        $this->post(route('settings.instagram.syncAds'), [
            'date_preset' => 'custom',
            'date_from' => '2026-11-01',
            'date_to' => '2026-11-30',
        ])->assertRedirect();

        Http::assertSent(function (HttpClientRequest $req): bool {
            if (! str_contains($req->url(), '/act_776655/insights')) {
                return false;
            }
            $data = $req->data();

            return ($data['time_range'] ?? '') === '{"since":"2026-11-01","until":"2026-11-30"}'
                && ! array_key_exists('date_preset', $data);
        });

        $conn = InstagramConnection::current()->fresh();
        $this->assertSame('custom', $conn->ads_data['summary']['date_preset']);
        $this->assertSame('2026-11-01', $conn->ads_data['summary']['date_from']);
        $this->assertSame('2026-11-30', $conn->ads_data['summary']['date_to']);
        $this->assertEquals(450000.0, $conn->ads_data['summary']['total_spend']);
    }

    public function test_sync_ads_surfaces_37_month_error_when_insights_returns_code_3018(): void
    {
        Http::fake([
            'https://graph.facebook.com/v21.0/me/adaccounts*' => Http::response([
                'data' => [
                    [
                        'id' => 'act_776655',
                        'account_id' => '776655',
                        'name' => 'LAZ Al Azhar Ads',
                        'currency' => 'IDR',
                        'account_status' => 1,
                    ],
                ],
            ], 200),
            'https://graph.facebook.com/v21.0/act_776655/campaigns*' => Http::response(['data' => []], 200),
            'https://graph.facebook.com/v21.0/act_776655/insights*' => Http::response([
                'error' => [
                    'message' => '(#3018) The start date of the time range cannot be beyond 37 months from the current date. The earliest start date available for this ad account is 2023-11-09.',
                    'code' => 3018,
                    'type' => 'OAuthException',
                ],
            ], 400),
            '*' => Http::response(['data' => []], 200),
        ]);

        $res3018 = (new InstagramGraphService)->syncAdsPerformance('act_776655', 'custom', [
            'since' => '2022-01-01',
            'until' => '2022-01-31',
        ]);
        $this->assertFalse($res3018['success']);
        $this->assertStringContainsString('37 bulan', (string) ($res3018['error'] ?? ''));
        $this->assertStringContainsString('2023-11-09', (string) ($res3018['error'] ?? ''));
    }

    public function test_report_summary_aggregates_timeline_interactions_breakdown_formats_and_respects_date_filter_without_secret_leaks(): void
    {
        ContentItem::factory()->create([
            'title' => 'Reels Nov Awal',
            'status' => 'published',
            'platform' => 'instagram',
            'format' => 'Reels',
            'publish_date' => '2026-11-05',
            'reach' => 1000,
            'views' => 1600,
            'likes' => 80,
            'comments_count' => 10,
            'shares' => 5,
            'saves' => 5,
        ]);

        ContentItem::factory()->create([
            'title' => 'Carousel Nov Tengah',
            'status' => 'published',
            'platform' => 'instagram',
            'format' => 'Carousel',
            'publish_date' => '2026-11-10',
            'reach' => 2000,
            'views' => 2500,
            'likes' => 120,
            'comments_count' => 20,
            'shares' => 30,
            'saves' => 30,
        ]);

        ContentItem::factory()->create([
            'title' => 'Feed YouTube Akhir',
            'status' => 'published',
            'platform' => 'youtube',
            'format' => 'Feed IG',
            'publish_date' => '2026-11-20',
            'reach' => 500,
            'views' => 900,
            'likes' => 25,
            'comments_count' => 5,
            'shares' => 10,
            'saves' => 10,
        ]);

        $response = $this->get('/report');
        $response->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Report/Index')
                ->where('reportSummary.kpi.totalReach', 3500)
                ->where('reportSummary.kpi.totalViews', 5000)
                ->where('reportSummary.kpi.totalInteractions', 350)
                ->where('reportSummary.kpi.avgEr', 10)
                ->where('reportSummary.interactionsBreakdown', [
                    'likes' => 225,
                    'comments' => 35,
                    'shares' => 45,
                    'saves' => 45,
                ])
                ->has('reportSummary.timeline', 3)
                ->where('reportSummary.timeline.0.date', '2026-11-05')
                ->where('reportSummary.timeline.0.reach', 1000)
                ->where('reportSummary.timeline.0.views', 1600)
                ->where('reportSummary.timeline.0.interactions', 100)
                ->where('reportSummary.timeline.0.er', 10)
                ->where('reportSummary.timeline.1.date', '2026-11-10')
                ->where('reportSummary.timeline.2.date', '2026-11-20')
                ->where('reportSummary.channels', fn ($channels): bool => collect($channels)->contains(
                    fn (array $ch): bool => ($ch['platform'] ?? '') === 'instagram'
                        && (int) ($ch['reach'] ?? 0) === 3000
                        && (int) ($ch['views'] ?? 0) === 4100
                        && (int) ($ch['interactions'] ?? 0) === 300
                        && (int) ($ch['measuredPosts'] ?? 0) === 2
                ))
                ->where('reportSummary.formats', fn ($formats): bool => collect($formats)->contains(
                    fn (array $fmt): bool => ($fmt['format'] ?? '') === 'reels'
                        && (int) ($fmt['posts'] ?? 0) === 1
                        && (int) ($fmt['reach'] ?? 0) === 1000
                        && (int) ($fmt['views'] ?? 0) === 1600
                        && (int) ($fmt['interactions'] ?? 0) === 100
                ))
            );

        $html = $response->getContent() ?: '';
        $this->assertStringNotContainsString('secret_meta_key_xyz', $html);
        $this->assertStringNotContainsString('EAAPageToken999', $html);
        $this->assertStringNotContainsString('EAAUserLongToken999', $html);

        // Date range filter excludes 2026-11-20 from timeline, formats, and breakdown.
        $this->get('/report?date_from=2026-11-01&date_to=2026-11-15')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Report/Index')
                ->where('reportSummary.kpi.totalReach', 3000)
                ->where('reportSummary.kpi.totalViews', 4100)
                ->where('reportSummary.kpi.totalInteractions', 300)
                ->where('reportSummary.interactionsBreakdown', [
                    'likes' => 200,
                    'comments' => 30,
                    'shares' => 35,
                    'saves' => 35,
                ])
                ->has('reportSummary.timeline', 2)
                ->where('reportSummary.timeline.0.date', '2026-11-05')
                ->where('reportSummary.timeline.1.date', '2026-11-10')
            );
    }
}
