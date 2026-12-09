<?php

namespace Tests\Feature;

use App\Models\ContentItem;
use App\Models\HaloApuConnection;
use App\Models\HaloApuTicket;
use App\Models\User;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class HaloApuIntegrationTest extends TestCase
{
    use RefreshDatabase;

    protected string $secret = 'haloapu-integration-secret-test';

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create([
            'role' => 'admin',
            'primary_role' => 'admin',
        ]);
        $this->actingAs($user);
        $this->withoutMiddleware(PreventRequestForgery::class);

        HaloApuConnection::current()->update([
            'is_enabled' => true,
            'base_url' => 'http://haloapu.test',
            'api_token' => 'sparc-bearer-test-token',
            'webhook_secret' => $this->secret,
            'auto_solve_on_publish' => true,
        ]);
    }

    protected function signedWebhookHeaders(string $event, array $payload): array
    {
        $json = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?: '{}';
        $sig = 'sha256='.hash_hmac('sha256', $json, $this->secret);

        return [
            'X-HaloAPU-Event' => $event,
            'X-HaloAPU-Timestamp' => (string) time(),
            'X-HaloAPU-Signature' => $sig,
            'Content-Type' => 'application/json',
            'Accept' => 'application/json',
        ];
    }

    public function test_webhook_rejects_invalid_signature(): void
    {
        $payload = ['event' => 'ping', 'ticket' => []];

        $response = $this->withHeaders([
            'X-HaloAPU-Event' => 'ping',
            'X-HaloAPU-Signature' => 'sha256=invalid-signature',
            'Content-Type' => 'application/json',
        ])->postJson('/api/webhooks/haloapu', $payload);

        $response->assertStatus(401);
    }

    public function test_webhook_ticket_created_upserts_haloapu_ticket(): void
    {
        $ticketData = [
            'haloapuTicketId' => '045-999-111',
            'rawTicketId' => 999111,
            'sourceType' => 'video_reels',
            'subUnitName' => 'Editing & Produksi Video',
            'title' => 'Reels Edukasi Zakat Fitrah',
            'brief' => 'Video reels panduan zakat fitrah untuk masyarakat umum.',
            'requesterName' => 'Ahmad Humas',
            'requesterUnit' => 'Direktorat Humas',
            'priority' => 'Tinggi',
            'targetDate' => '2026-11-20',
            'haloapuStatus' => 'open',
            'revisionCount' => 0,
            'isResultAccepted' => false,
            'isSlaBreached' => false,
            'createdAt' => '2026-11-05 10:00:00',
            'formSnapshot' => ['Jenis Video' => 'Reels'],
            'attachments' => [],
            'logs' => [],
        ];

        $payload = [
            'event' => 'ticket.created',
            'ticket' => $ticketData,
        ];

        $response = $this->withHeaders($this->signedWebhookHeaders('ticket.created', $payload))
            ->postJson('/api/webhooks/haloapu', $payload);

        $response->assertOk();

        $this->assertDatabaseHas('haloapu_tickets', [
            'haloapu_ticket_id' => '045-999-111',
            'title' => 'Reels Edukasi Zakat Fitrah',
            'priority' => 'Tinggi',
            'sync_status' => 'pending',
            'haloapu_status' => 'open',
        ]);
    }

    public function test_convert_ticket_creates_content_item_and_pushes_on_proses(): void
    {
        Http::fake([
            'http://haloapu.test/api/integrations/sparc/tickets/*/status' => Http::response([
                'message' => 'Status updated',
            ], 200),
        ]);

        $hat = HaloApuTicket::create([
            'haloapu_ticket_id' => '045-888-222',
            'raw_ticket_id' => 888222,
            'source_type' => 'video_reels',
            'sub_unit_name' => 'Editing & Produksi Video',
            'title' => 'Reels Panduan Layanan Online',
            'brief' => 'Brief naskah 3 langkah verifikasi.',
            'requester_name' => 'Budi Santoso',
            'target_date' => '2026-11-10',
            'haloapu_status' => 'open',
            'sync_status' => 'pending',
        ]);

        $response = $this->post(route('incoming.convert.db', ['id' => $hat->id]), [
            'title' => 'Reels Panduan Layanan Online Terpadu',
            'format' => 'reels_shorts',
            'pillar' => 'edukasi',
            'pic_name' => 'Aldwin (Writer)',
            'target_date' => '2026-11-12',
        ]);

        $response->assertRedirect(route('planner.index'));

        $this->assertDatabaseHas('content_items', [
            'ticket_id' => '045-888-222',
            'title' => 'Reels Panduan Layanan Online Terpadu',
            'status' => 'inbox',
        ]);

        $this->assertDatabaseHas('haloapu_tickets', [
            'id' => $hat->id,
            'sync_status' => 'converted',
            'haloapu_status' => 'on_proses',
        ]);

        Http::assertSent(fn ($req) => str_contains($req->url(), 'status') && $req['status'] === 'on_proses');
    }

    public function test_webhook_revision_requested_moves_content_item_to_in_progress(): void
    {
        $item = ContentItem::create([
            'title' => 'Feed Infografis Capaian 2026',
            'ticket_id' => '042-777-333',
            'platform' => 'instagram',
            'format' => 'carousel_feed',
            'pillar' => 'edukasi',
            'pic_name' => 'Designer 1',
            'production_deadline' => '2026-11-15',
            'publish_date' => '2026-11-20',
            'status' => 'ready_to_publish',
        ]);

        $hat = HaloApuTicket::create([
            'haloapu_ticket_id' => '042-777-333',
            'raw_ticket_id' => 777333,
            'source_type' => 'desain_feed',
            'sub_unit_name' => 'Pengajuan Desain Grafis',
            'title' => 'Feed Infografis Capaian 2026',
            'requester_name' => 'Siti Rahma',
            'haloapu_status' => 'solve',
            'sync_status' => 'converted',
            'content_item_id' => $item->id,
        ]);

        $payload = [
            'event' => 'ticket.revision_requested',
            'ticket' => [
                'haloapuTicketId' => '042-777-333',
                'rawTicketId' => 777333,
                'haloapuStatus' => 'need_revision',
                'revisionCount' => 1,
                'logs' => [
                    [
                        'aksi' => 'need_revision',
                        'catatan' => 'Mohon revisi warna font di slide 3 agar lebih kontras.',
                        'actor' => 'Siti Rahma',
                    ],
                ],
            ],
        ];

        $response = $this->withHeaders($this->signedWebhookHeaders('ticket.revision_requested', $payload))
            ->postJson('/api/webhooks/haloapu', $payload);

        $response->assertOk();

        $this->assertDatabaseHas('content_items', [
            'id' => $item->id,
            'status' => 'in_progress',
            'revision_note' => 'Mohon revisi warna font di slide 3 agar lebih kontras.',
        ]);

        $this->assertDatabaseHas('content_comments', [
            'content_item_id' => $item->id,
            'is_revision_note' => true,
            'comment' => 'Mohon revisi warna font di slide 3 agar lebih kontras.',
        ]);

        $this->assertDatabaseHas('haloapu_tickets', [
            'id' => $hat->id,
            'haloapu_status' => 'need_revision',
            'revision_count' => 1,
        ]);
    }

    public function test_deliver_result_pushes_solve_to_haloapu(): void
    {
        Http::fake([
            'http://haloapu.test/api/integrations/sparc/tickets/*/status' => Http::response([
                'message' => 'Status updated to solve',
            ], 200),
        ]);

        $hat = HaloApuTicket::create([
            'haloapu_ticket_id' => '045-666-444',
            'raw_ticket_id' => 666444,
            'source_type' => 'video_reels',
            'sub_unit_name' => 'Editing & Produksi Video',
            'title' => 'Reels Liputan Raker',
            'requester_name' => 'Dewi',
            'haloapu_status' => 'on_proses',
            'sync_status' => 'converted',
        ]);

        $response = $this->post(route('incoming.deliver', ['id' => $hat->id]), [
            'deliverable_url' => 'https://instagram.com/reel/C1234567890',
            'catatan' => 'Video reels telah tayang di akun Instagram resmi.',
        ]);

        $response->assertRedirect();

        $this->assertDatabaseHas('haloapu_tickets', [
            'id' => $hat->id,
            'haloapu_status' => 'solve',
            'deliverable_url' => 'https://instagram.com/reel/C1234567890',
        ]);

        Http::assertSent(fn ($req) => str_contains($req->url(), 'status') && $req['status'] === 'solve');
    }

    public function test_mark_published_auto_solves_haloapu_ticket(): void
    {
        Http::fake([
            'http://haloapu.test/api/integrations/sparc/tickets/*/status' => Http::response([
                'message' => 'Status updated to solve',
            ], 200),
        ]);

        $item = ContentItem::create([
            'title' => 'Video Reels Capaian Semester I',
            'ticket_id' => '045-555-555',
            'platform' => 'instagram',
            'format' => 'reels_shorts',
            'pillar' => 'edukasi',
            'pic_name' => 'Editor Video',
            'production_deadline' => '2026-11-01',
            'publish_date' => '2026-11-05',
            'status' => 'ready_to_publish',
        ]);

        $hat = HaloApuTicket::create([
            'haloapu_ticket_id' => '045-555-555',
            'raw_ticket_id' => 555555,
            'source_type' => 'video_reels',
            'sub_unit_name' => 'Editing & Produksi Video',
            'title' => 'Video Reels Capaian Semester I',
            'requester_name' => 'Hendra',
            'haloapu_status' => 'on_proses',
            'sync_status' => 'converted',
            'content_item_id' => $item->id,
        ]);

        // Publish via updateContentStatus
        $this->patch(route('content.status', ['id' => $item->id]), [
            'status' => 'published',
            'published_url' => 'https://instagram.com/reel/PUBLISHED-REELS-001',
        ])->assertRedirect();

        $this->assertDatabaseHas('haloapu_tickets', [
            'id' => $hat->id,
            'haloapu_status' => 'solve',
            'deliverable_url' => 'https://instagram.com/reel/PUBLISHED-REELS-001',
        ]);

        Http::assertSent(fn ($req) => str_contains($req->url(), 'status') && $req['status'] === 'solve');
    }

    public function test_content_plan_exposes_haloapu_requester_and_assigned_pic(): void
    {
        $ticketData = [
            'haloapuTicketId' => '417-901-526',
            'rawTicketId' => 417901526,
            'sourceType' => 'video_reels',
            'subUnitName' => 'Humas',
            'title' => 'Video Dokumentasi Kegiatan Sarpras',
            'brief' => 'Liputan serah terima fasilitas.',
            'requesterName' => 'sarpras',
            'requesterUnit' => 'Humas',
            'priority' => 'Normal',
            'targetDate' => '2026-11-25',
            'haloapuStatus' => 'open',
            'revisionCount' => 0,
            'isResultAccepted' => false,
            'isSlaBreached' => false,
        ];

        $payload = [
            'event' => 'ticket.created',
            'ticket' => $ticketData,
        ];

        $this->withHeaders($this->signedWebhookHeaders('ticket.created', $payload))
            ->postJson('/api/webhooks/haloapu', $payload)
            ->assertOk();
        $this->flushHeaders();
        $item = ContentItem::where('ticket_id', '417-901-526')->firstOrFail();
        $this->assertSame('Belum Ditugaskan', $item->pic_name);

        $this->get('/content')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Content/Index')
                ->where('contentItems.0.ticketId', '417-901-526')
                ->where('contentItems.0.requesterName', 'sarpras')
                ->where('contentItems.0.requesterUnit', 'Humas')
                ->where('contentItems.0.picName', 'Belum Ditugaskan')
            );

        // Assign PIC via updateContent and verify sync back to HaloApuTicket
        $this->patch(route('content.update', ['id' => $item->id]), [
            'pic_name' => 'Dimas Pratama',
        ])->assertRedirect(route('content.index'));

        $this->assertDatabaseHas('content_items', [
            'id' => $item->id,
            'pic_name' => 'Dimas Pratama',
        ]);
        $this->assertDatabaseHas('haloapu_tickets', [
            'haloapu_ticket_id' => '417-901-526',
            'assigned_operator_name' => 'Dimas Pratama',
        ]);
    }

    public function test_sync_humas_accounts_creates_updates_and_never_downgrades_admin_or_exposes_to_unauthorized_users(): void
    {
        $existingAdmin = User::factory()->create([
            'name' => 'Super Admin Lama',
            'username' => 'super.admin.tetap',
            'email' => 'admin.humas@example.test',
            'password' => bcrypt('KeepMyExistingSecret!99'),
            'role' => 'admin',
            'primary_role' => 'admin',
            'is_active' => true,
        ]);

        // Unauthorized viewer/creator cannot trigger account sync.
        $viewer = User::factory()->create(['role' => 'viewer', 'primary_role' => 'viewer', 'is_active' => true]);
        $this->actingAs($viewer)
            ->post(route('settings.haloapu.syncAccounts'))
            ->assertForbidden();

        $admin = User::factory()->create(['role' => 'admin', 'primary_role' => 'admin', 'is_active' => true]);
        $this->actingAs($admin);

        Http::fake([
            'http://haloapu.test/api/integrations/sparc/humas-accounts*' => Http::response([
                'data' => [
                    [
                        'id' => 1,
                        'name' => 'Admin Humas Updated',
                        'username' => 'admin_humas',
                        'email' => 'admin.humas@example.test',
                        'no_wa' => '081111111111',
                        'role' => 'creator',
                        'is_active' => false,
                        'avatar_url' => 'http://127.0.0.1/ssrf-avatar.png',
                    ],
                    [
                        'id' => 2,
                        'name' => 'Kepala Humas Baru',
                        'username' => 'kepala_humas',
                        'email' => 'kepala.humas@example.test',
                        'no_wa' => '082222222222',
                        'role' => 'Kepala Humas',
                        'is_active' => true,
                        'avatar_url' => 'https://cdn.example.test/avatars/kepala.png',
                    ],
                    [
                        'id' => 3,
                        'name' => 'Kreator Humas Baru',
                        'username' => 'kreator_humas',
                        'email' => 'kreator.humas@example.test',
                        'no_wa' => '083333333333',
                        'role' => 'operator',
                        'is_active' => true,
                        'avatar_url' => null,
                    ],
                ],
            ], 200),
        ]);

        $this->post(route('settings.haloapu.syncAccounts'))->assertRedirect();

        // Existing admin keeps super-admin role, keeps protected username, stays active, keeps original password, and rejects SSRF avatar URL.
        $existingAdmin->refresh();
        $this->assertTrue($existingAdmin->isSuperAdmin());
        $this->assertSame('super.admin.tetap', $existingAdmin->username);
        $this->assertTrue((bool) $existingAdmin->is_active);
        $this->assertTrue(Hash::check('KeepMyExistingSecret!99', $existingAdmin->password));
        $this->assertSame('Admin Humas Updated', $existingAdmin->name);
        $this->assertNotSame('http://127.0.0.1/ssrf-avatar.png', $existingAdmin->avatar);

        // Manager and creator roles and usernames mapped cleanly.
        $managerUser = User::query()->where('email', 'kepala.humas@example.test')->firstOrFail();
        $this->assertTrue($managerUser->hasRole('manager'));
        $this->assertSame('kepala_humas', $managerUser->username);
        $this->assertSame('https://cdn.example.test/avatars/kepala.png', $managerUser->avatar);

        $creatorUser = User::query()->where('email', 'kreator.humas@example.test')->firstOrFail();
        $this->assertTrue($creatorUser->hasRole('creator'));
        $this->assertSame('kreator_humas', $creatorUser->username);
    }

    public function test_deliver_result_without_planner_conversion_creates_or_deduplicates_instagram_auto_sync(): void
    {
        Http::fake([
            'http://haloapu.test/api/integrations/sparc/tickets/*/status' => Http::response([
                'message' => 'Solved',
            ], 200),
        ]);

        // Case A: An Auto-Sync IG item already exists with the same shortcode -> deliverResult claims & deduplicates it.
        $autoSync = ContentItem::factory()->create([
            'title' => 'IG Post Synced',
            'status' => 'published',
            'platform' => 'instagram',
            'format' => 'reels',
            'pic_name' => 'Instagram Auto-Sync',
            'ig_media_id' => 'ig_1789990001',
            'published_url' => 'https://www.instagram.com/reel/DEDUP999/?utm_source=ig_web_copy_link',
            'reach' => 4200,
            'likes' => 310,
        ]);

        $ticketA = HaloApuTicket::create([
            'haloapu_ticket_id' => '045-700-101',
            'raw_ticket_id' => 700101,
            'source_type' => 'video_reels',
            'sub_unit_name' => 'Editing & Produksi Video',
            'title' => 'Liputan Wisuda Kampus',
            'requester_name' => 'Biro Akademik',
            'haloapu_status' => 'on_proses',
            'sync_status' => 'pending',
            'content_item_id' => null,
        ]);

        $this->post(route('incoming.deliver', ['id' => (string) $ticketA->id]), [
            'deliverable_url' => 'https://www.instagram.com/reel/DEDUP999/',
            'catatan' => 'Sudah tayang di IG resmi.',
        ])->assertRedirect();

        $ticketA->refresh();
        $this->assertSame('solve', $ticketA->haloapu_status);
        $this->assertSame($autoSync->id, $ticketA->content_item_id);
        $this->assertDatabaseHas('content_items', [
            'id' => $autoSync->id,
            'ticket_id' => '045-700-101',
            'status' => 'published',
            'reach' => 4200,
        ]);
        $this->assertSame(1, ContentItem::query()->where('ticket_id', '045-700-101')->count());

        // Case B: No prior Planner item and no matching Auto-Sync -> creates a new published ContentItem linked to ticket.
        $ticketB = HaloApuTicket::create([
            'haloapu_ticket_id' => '045-700-202',
            'raw_ticket_id' => 700202,
            'source_type' => 'desain_feed',
            'sub_unit_name' => 'Desain Grafis',
            'title' => 'Poster Penerimaan Mahasiswa',
            'requester_name' => 'Admisi',
            'haloapu_status' => 'on_proses',
            'sync_status' => 'pending',
            'content_item_id' => null,
        ]);

        $this->post(route('incoming.deliver', ['id' => (string) $ticketB->id]), [
            'deliverable_url' => 'https://www.instagram.com/p/BRANDNEW77/',
        ])->assertRedirect();

        $ticketB->refresh();
        $this->assertNotNull($ticketB->content_item_id);
        $this->assertDatabaseHas('content_items', [
            'id' => $ticketB->content_item_id,
            'ticket_id' => '045-700-202',
            'status' => 'published',
            'published_url' => 'https://www.instagram.com/p/BRANDNEW77/',
        ]);
    }

    public function test_ready_to_publish_auto_solves_and_sends_reminder_then_published_pushes_deliverable_link(): void
    {
        Http::fake([
            'http://haloapu.test/api/integrations/sparc/tickets/*/status' => Http::response([
                'message' => 'Status updated to solve',
            ], 200),
            'http://haloapu.test/api/integrations/sparc/tickets/*/publish-reminder' => Http::response([
                'message' => 'Reminder sent',
                'notified_count' => 2,
            ], 200),
            'http://haloapu.test/api/integrations/sparc/tickets/*/deliverable' => Http::response([
                'message' => 'Deliverable synced',
            ], 200),
        ]);

        $item = ContentItem::factory()->create([
            'title' => 'Reels Persiapan Wisuda',
            'ticket_id' => '045-888-100',
            'platform' => 'instagram',
            'status' => 'review_approval',
            'published_url' => null,
        ]);

        $hat = HaloApuTicket::create([
            'haloapu_ticket_id' => '045-888-100',
            'raw_ticket_id' => 888100,
            'source_type' => 'video_reels',
            'sub_unit_name' => 'Editing & Produksi Video',
            'title' => 'Reels Persiapan Wisuda',
            'requester_name' => 'Panitia',
            'haloapu_status' => 'on_proses',
            'sync_status' => 'converted',
            'content_item_id' => $item->id,
        ]);

        // 1. Move to ready_to_publish without IG URL -> auto-solves ticket AND triggers publish-reminder.
        $this->patch(route('content.status', ['id' => (string) $item->id]), [
            'status' => 'ready_to_publish',
        ])->assertRedirect();

        $this->assertSame('solve', $hat->fresh()->haloapu_status);
        Http::assertSent(fn ($req) => str_contains($req->url(), '/tickets/888100/status') && $req['status'] === 'solve');
        Http::assertSent(fn ($req) => str_contains($req->url(), '/tickets/888100/publish-reminder'));

        // 2. Later mark published with real IG URL -> syncs final deliverable link even though ticket is already solve.
        $this->patch(route('content.status', ['id' => (string) $item->id]), [
            'status' => 'published',
            'published_url' => 'https://www.instagram.com/reel/FINAL999/',
        ])->assertRedirect();

        $this->assertSame('https://www.instagram.com/reel/FINAL999/', $hat->fresh()->deliverable_url);
        Http::assertSent(fn ($req) => str_contains($req->url(), '/tickets/888100/deliverable')
            && $req['deliverable_url'] === 'https://www.instagram.com/reel/FINAL999/');

        // 3. Inbound webhook solve without deliverable_url leaves ticket solved cleanly.
        $solveNoLinkPayload = [
            'event' => 'ticket.status_updated',
            'ticket' => [
                'haloapuTicketId' => '045-888-101',
                'rawTicketId' => 888101,
                'sourceType' => 'desain_feed',
                'subUnitName' => 'Desain',
                'title' => 'Tiket Solve Tanpa Link',
                'brief' => 'Diselesaikan langsung.',
                'requesterName' => 'Unit IT',
                'haloapuStatus' => 'solve',
                'deliverableUrl' => null,
            ],
        ];

        $this->withHeaders($this->signedWebhookHeaders('ticket.status_updated', $solveNoLinkPayload))
            ->postJson('/api/webhooks/haloapu', $solveNoLinkPayload)
            ->assertOk();
        $this->assertDatabaseHas('haloapu_tickets', [
            'haloapu_ticket_id' => '045-888-101',
            'haloapu_status' => 'solve',
        ]);
    }

    public function test_bulk_update_published_urls_syncs_haloapu_rejects_unsafe_urls_and_enforces_permissions(): void
    {
        Http::fake([
            'http://haloapu.test/api/integrations/sparc/tickets/*' => Http::response([
                'message' => 'OK',
                'notified_count' => 1,
            ], 200),
        ]);

        $itemOne = ContentItem::factory()->create([
            'title' => 'Konten Bulk Satu',
            'ticket_id' => '045-900-111',
            'platform' => 'instagram',
            'status' => 'ready_to_publish',
        ]);
        $itemTwo = ContentItem::factory()->create([
            'title' => 'Konten Bulk Dua',
            'ticket_id' => '045-900-222',
            'platform' => 'instagram',
            'status' => 'ready_to_publish',
        ]);

        HaloApuTicket::create([
            'haloapu_ticket_id' => '045-900-111',
            'raw_ticket_id' => 900111,
            'source_type' => 'video_reels',
            'sub_unit_name' => 'Video',
            'title' => 'Konten Bulk Satu',
            'requester_name' => 'Humas',
            'haloapu_status' => 'on_proses',
            'sync_status' => 'converted',
            'content_item_id' => $itemOne->id,
        ]);
        HaloApuTicket::create([
            'haloapu_ticket_id' => '045-900-222',
            'raw_ticket_id' => 900222,
            'source_type' => 'desain_feed',
            'sub_unit_name' => 'Desain',
            'title' => 'Konten Bulk Dua',
            'requester_name' => 'Humas',
            'haloapu_status' => 'on_proses',
            'sync_status' => 'converted',
            'content_item_id' => $itemTwo->id,
        ]);

        // Rejects javascript: XSS and SSRF loopback URLs in published_urls.
        $this->postJson(route('content.bulk'), [
            'ids' => [(string) $itemOne->id, (string) $itemTwo->id],
            'status' => 'published',
            'published_urls' => [
                (string) $itemOne->id => 'javascript:alert(1)',
                (string) $itemTwo->id => 'https://www.instagram.com/p/VALID222/',
            ],
            'defer_missing_links' => false,
        ])->assertStatus(422);

        $this->postJson(route('content.bulk'), [
            'ids' => [(string) $itemOne->id],
            'status' => 'published',
            'published_urls' => [
                (string) $itemOne->id => 'http://127.0.0.1/internal-hook',
            ],
            'defer_missing_links' => false,
        ])->assertStatus(422);

        // Unauthorized planner (lacks content.bulk_edit and content.publish) cannot bulk publish.
        $planner = User::factory()->create(['role' => 'planner', 'primary_role' => 'planner', 'is_active' => true]);
        $this->actingAs($planner)
            ->postJson(route('content.bulk'), [
                'ids' => [(string) $itemOne->id],
                'status' => 'published',
                'published_urls' => [
                    (string) $itemOne->id => 'https://www.instagram.com/p/OK111/',
                ],
            ])->assertForbidden();

        // Admin bulk publishes itemOne with URL and defers itemTwo (sends reminder for itemTwo).
        $admin = User::factory()->create(['role' => 'admin', 'primary_role' => 'admin', 'is_active' => true]);
        $this->actingAs($admin)
            ->post(route('content.bulk'), [
                'ids' => [(string) $itemOne->id, (string) $itemTwo->id],
                'status' => 'published',
                'published_urls' => [
                    (string) $itemOne->id => 'https://www.instagram.com/p/BULK111/',
                    (string) $itemTwo->id => '',
                ],
                'defer_missing_links' => true,
            ])->assertRedirect();

        $this->assertDatabaseHas('content_items', [
            'id' => $itemOne->id,
            'status' => 'published',
            'published_url' => 'https://www.instagram.com/p/BULK111/',
        ]);
        $this->assertDatabaseHas('content_items', [
            'id' => $itemTwo->id,
            'status' => 'published',
            'published_url' => null,
        ]);
        $this->assertDatabaseHas('haloapu_tickets', [
            'haloapu_ticket_id' => '045-900-111',
            'haloapu_status' => 'solve',
            'deliverable_url' => 'https://www.instagram.com/p/BULK111/',
        ]);
        Http::assertSent(fn ($req) => str_contains($req->url(), '/tickets/900222/publish-reminder'));
    }
}
