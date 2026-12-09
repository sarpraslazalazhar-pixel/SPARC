<?php

namespace Tests\Feature;

use App\Models\ContentItem;
use App\Models\User;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class ContentKanbanOrderTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Carbon::setTestNow('2026-11-11 09:00:00');

        $user = User::factory()->create([
            'role' => 'admin',
            'primary_role' => 'admin',
        ]);
        $this->actingAs($user);
        $this->withoutMiddleware(PreventRequestForgery::class);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_intra_column_reorder_persists_kanban_order_and_silently_orders_content_plan(): void
    {
        $first = ContentItem::factory()->create([
            'title' => 'Kartu Pertama',
            'status' => 'briefing',
            'publish_date' => '2026-11-10',
        ]);
        $second = ContentItem::factory()->create([
            'title' => 'Kartu Kedua',
            'status' => 'briefing',
            'publish_date' => '2026-11-12',
        ]);
        $third = ContentItem::factory()->create([
            'title' => 'Kartu Ketiga',
            'status' => 'briefing',
            'publish_date' => '2026-11-15',
        ]);

        $response = $this->from(route('content.index'))
            ->patch(route('content.reorder'), [
                'status' => 'briefing',
                'ordered_ids' => [(string) $third->id, (string) $first->id, (string) $second->id],
            ]);

        $response
            ->assertRedirect(route('content.index'))
            ->assertSessionMissing('toast');

        $this->assertDatabaseHas('content_items', ['id' => $third->id, 'kanban_order' => 0]);
        $this->assertDatabaseHas('content_items', ['id' => $first->id, 'kanban_order' => 1]);
        $this->assertDatabaseHas('content_items', ['id' => $second->id, 'kanban_order' => 2]);

        $this->get(route('content.index'))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Content/Index')
                ->has('contentItems', 3)
                ->where('contentItems.0.id', (string) $third->id)
                ->where('contentItems.0.kanbanOrder', 0)
                ->where('contentItems.1.id', (string) $first->id)
                ->where('contentItems.1.kanbanOrder', 1)
                ->where('contentItems.2.id', (string) $second->id)
                ->where('contentItems.2.kanbanOrder', 2)
            );
    }

    public function test_cross_column_status_update_with_ordered_ids_persists_status_order_and_history(): void
    {
        $targetA = ContentItem::factory()->create([
            'title' => 'Target Atas',
            'status' => 'ready_to_publish',
            'publish_date' => '2026-11-05',
            'kanban_order' => 0,
        ]);
        $targetB = ContentItem::factory()->create([
            'title' => 'Target Bawah',
            'status' => 'ready_to_publish',
            'publish_date' => '2026-11-06',
            'kanban_order' => 1,
        ]);
        $moved = ContentItem::factory()->create([
            'title' => 'Kartu Dipindah',
            'status' => 'in_progress',
            'publish_date' => '2026-11-08',
            'kanban_order' => 0,
        ]);

        $response = $this->from(route('content.index'))
            ->patch(route('content.status', ['id' => (string) $moved->id]), [
                'status' => 'ready_to_publish',
                'ordered_ids' => [(string) $targetA->id, (string) $moved->id, (string) $targetB->id],
            ]);

        $response
            ->assertRedirect(route('content.index'))
            ->assertSessionHas('toast.type', 'success');

        $this->assertDatabaseHas('content_items', [
            'id' => $targetA->id,
            'status' => 'ready_to_publish',
            'kanban_order' => 0,
        ]);
        $this->assertDatabaseHas('content_items', [
            'id' => $moved->id,
            'status' => 'ready_to_publish',
            'kanban_order' => 1,
        ]);
        $this->assertDatabaseHas('content_items', [
            'id' => $targetB->id,
            'status' => 'ready_to_publish',
            'kanban_order' => 2,
        ]);
        $this->assertDatabaseHas('content_workflow_history', [
            'content_item_id' => $moved->id,
            'from_status' => 'in_progress',
            'to_status' => 'ready_to_publish',
        ]);

        $this->get(route('content.index'))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Content/Index')
                ->where('contentItems.0.id', (string) $targetA->id)
                ->where('contentItems.1.id', (string) $moved->id)
                ->where('contentItems.2.id', (string) $targetB->id)
            );
    }

    public function test_viewer_role_is_blocked_from_reordering_kanban_cards(): void
    {
        $item = ContentItem::factory()->create([
            'title' => 'Kartu Terkunci',
            'status' => 'inbox',
            'publish_date' => '2026-11-10',
            'kanban_order' => null,
        ]);

        $viewer = User::factory()->create([
            'role' => 'viewer',
            'primary_role' => 'viewer',
        ]);
        $this->actingAs($viewer);

        $this->patch(route('content.reorder'), [
            'status' => 'inbox',
            'ordered_ids' => [(string) $item->id],
        ])->assertForbidden();

        $this->from(route('content.index'))
            ->withHeader('X-Inertia', 'true')
            ->patch(route('content.reorder'), [
                'status' => 'inbox',
                'ordered_ids' => [(string) $item->id],
            ])
            ->assertRedirect(route('content.index'))
            ->assertSessionHasErrors(['status']);

        $this->assertDatabaseHas('content_items', [
            'id' => $item->id,
            'kanban_order' => null,
        ]);
    }

    public function test_null_kanban_order_items_fall_back_to_publish_date_and_id_ascending_after_ordered_items(): void
    {
        $nullLate = ContentItem::factory()->create([
            'title' => 'Tanpa Urutan Akhir A',
            'status' => 'briefing',
            'publish_date' => '2026-11-20',
            'kanban_order' => null,
        ]);
        $nullEarly = ContentItem::factory()->create([
            'title' => 'Tanpa Urutan Awal',
            'status' => 'briefing',
            'publish_date' => '2026-11-05',
            'kanban_order' => null,
        ]);
        $nullSameDateLater = ContentItem::factory()->create([
            'title' => 'Tanpa Urutan Akhir B',
            'status' => 'briefing',
            'publish_date' => '2026-11-20',
            'kanban_order' => null,
        ]);
        $ordered = ContentItem::factory()->create([
            'title' => 'Sudah Diurutkan',
            'status' => 'briefing',
            'publish_date' => '2026-11-25',
            'kanban_order' => 0,
        ]);

        $this->get(route('content.index'))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Content/Index')
                ->has('contentItems', 4)
                ->where('contentItems.0.id', (string) $ordered->id)
                ->where('contentItems.0.kanbanOrder', 0)
                ->where('contentItems.1.id', (string) $nullEarly->id)
                ->where('contentItems.1.kanbanOrder', null)
                ->where('contentItems.2.id', (string) $nullLate->id)
                ->where('contentItems.3.id', (string) $nullSameDateLater->id)
            );
    }

    public function test_duplicate_content_resets_kanban_order_to_null(): void
    {
        $original = ContentItem::factory()->create([
            'title' => 'Konten Sumber',
            'status' => 'ready_to_publish',
            'publish_date' => '2026-11-12',
            'kanban_order' => 4,
        ]);

        $response = $this->post(route('content.duplicate', ['id' => (string) $original->id]));

        $response->assertRedirect(route('content.index'));

        $duplicate = ContentItem::query()
            ->where('id', '!=', $original->id)
            ->firstOrFail();

        $this->assertSame('[Duplikat] Konten Sumber', $duplicate->title);
        $this->assertSame('inbox', $duplicate->status);
        $this->assertNull($duplicate->kanban_order);
        $this->assertSame(4, $original->fresh()->kanban_order);
    }

    public function test_json_background_status_update_persists_order_returns_badges_without_flashing_session_toast(): void
    {
        $existingReady = ContentItem::factory()->create([
            'title' => 'Sudah Siap Tayang',
            'status' => 'ready_to_publish',
            'publish_date' => '2026-11-05',
            'kanban_order' => 0,
        ]);
        $moved = ContentItem::factory()->create([
            'title' => 'Dipindah Cepat JSON',
            'status' => 'review_approval',
            'publish_date' => '2026-11-08',
            'kanban_order' => 0,
        ]);

        $response = $this->patchJson(route('content.status', ['id' => (string) $moved->id]), [
            'status' => 'ready_to_publish',
            'ordered_ids' => [(string) $moved->id, (string) $existingReady->id],
        ]);

        $response
            ->assertOk()
            ->assertSessionMissing('toast')
            ->assertJsonPath('ok', true)
            ->assertJsonPath('id', (string) $moved->id)
            ->assertJsonPath('status', 'ready_to_publish')
            ->assertJsonPath('workspaceBadges.readyToPublish', 2)
            ->assertJsonPath('workspaceBadges.reviewApproval', 0)
            ->assertJsonStructure([
                'ok',
                'id',
                'status',
                'publishedUrl',
                'workspaceBadges' => ['incoming', 'readyToPublish', 'reviewApproval', 'unrepliedComments'],
                'workspaceNotifications' => ['unreadCount', 'items', 'serverTime'],
            ]);

        $this->assertDatabaseHas('content_items', [
            'id' => $moved->id,
            'status' => 'ready_to_publish',
            'kanban_order' => 0,
        ]);
        $this->assertDatabaseHas('content_items', [
            'id' => $existingReady->id,
            'status' => 'ready_to_publish',
            'kanban_order' => 1,
        ]);
        $this->assertDatabaseHas('content_workflow_history', [
            'content_item_id' => $moved->id,
            'from_status' => 'review_approval',
            'to_status' => 'ready_to_publish',
        ]);
    }

    public function test_json_background_reorder_persists_kanban_order_and_returns_ok_json(): void
    {
        $first = ContentItem::factory()->create([
            'title' => 'JSON Kartu 1',
            'status' => 'briefing',
            'publish_date' => '2026-11-10',
        ]);
        $second = ContentItem::factory()->create([
            'title' => 'JSON Kartu 2',
            'status' => 'briefing',
            'publish_date' => '2026-11-12',
        ]);
        $third = ContentItem::factory()->create([
            'title' => 'JSON Kartu 3',
            'status' => 'briefing',
            'publish_date' => '2026-11-14',
        ]);

        $response = $this->patchJson(route('content.reorder'), [
            'status' => 'briefing',
            'ordered_ids' => [(string) $second->id, (string) $third->id, (string) $first->id],
        ]);

        $response
            ->assertOk()
            ->assertSessionMissing('toast')
            ->assertJsonPath('ok', true)
            ->assertJsonPath('status', 'briefing')
            ->assertJsonPath('ordered_ids', [(string) $second->id, (string) $third->id, (string) $first->id]);

        $this->assertDatabaseHas('content_items', ['id' => $second->id, 'kanban_order' => 0]);
        $this->assertDatabaseHas('content_items', ['id' => $third->id, 'kanban_order' => 1]);
        $this->assertDatabaseHas('content_items', ['id' => $first->id, 'kanban_order' => 2]);
    }

    public function test_json_background_mutations_enforce_rbac_and_validation_errors(): void
    {
        $item = ContentItem::factory()->create([
            'title' => 'Uji Izin JSON',
            'status' => 'in_progress',
            'publish_date' => '2026-11-10',
        ]);

        $viewer = User::factory()->create([
            'role' => 'viewer',
            'primary_role' => 'viewer',
        ]);
        $this->actingAs($viewer)
            ->patchJson(route('content.reorder'), [
                'status' => 'in_progress',
                'ordered_ids' => [(string) $item->id],
            ])
            ->assertForbidden();

        $creator = User::factory()->create([
            'role' => 'creator',
            'primary_role' => 'creator',
        ]);
        $this->actingAs($creator)
            ->patchJson(route('content.status', ['id' => (string) $item->id]), [
                'status' => 'ready_to_publish',
                'ordered_ids' => [(string) $item->id],
            ])
            ->assertForbidden();

        $admin = User::factory()->create([
            'role' => 'admin',
            'primary_role' => 'admin',
        ]);
        $this->actingAs($admin)
            ->patchJson(route('content.status', ['id' => (string) $item->id]), [
                'status' => 'published',
                'defer_link' => false,
                'published_url' => '',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['published_url']);

        $this->assertDatabaseHas('content_items', [
            'id' => $item->id,
            'status' => 'in_progress',
        ]);
    }
}
