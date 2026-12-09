<?php

namespace Tests\Feature;

use App\Models\ContentItem;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\RbacService;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class RbacManagementTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(PreventRequestForgery::class);
        RbacService::ensureSeeded();
    }

    /**
     * Create an active user explicitly synchronized to the requested role slug.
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
     * Create a custom role with deterministic permissions and hierarchy level.
     *
     * @param  list<string>  $permissions
     */
    private function createCustomRole(
        string $slug,
        string $name,
        int $level,
        array $permissions,
        bool $isSuperAdmin = false,
        bool $isSystem = false,
    ): Role {
        $role = Role::query()->create([
            'slug' => $slug,
            'name' => $name,
            'description' => "Custom role {$name}",
            'level' => $level,
            'is_super_admin' => $isSuperAdmin,
            'is_system' => $isSystem,
        ]);

        $permissionIds = Permission::query()
            ->whereIn('key', $permissions)
            ->pluck('id')
            ->all();
        $role->permissions()->sync($permissionIds);
        RbacService::flushCache();

        return $role->fresh(['permissions']) ?? $role;
    }

    public function test_guests_cannot_access_or_mutate_rbac_routes(): void
    {
        $role = Role::query()->where('slug', 'creator')->firstOrFail();

        $this->get(route('roles.index'))->assertRedirect(route('login'));
        $this->post(route('roles.store'), ['name' => 'Guest Role'])->assertRedirect(route('login'));
        $this->patch(route('roles.update', $role), ['name' => 'Updated'])->assertRedirect(route('login'));
        $this->put(route('roles.permissions.sync', $role), ['permissions' => []])->assertRedirect(route('login'));
        $this->delete(route('roles.destroy', $role))->assertRedirect(route('login'));
    }

    public function test_admin_can_view_filter_create_update_sync_and_delete_custom_roles(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);

        $this->get(route('roles.index'))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Roles/Index')
                ->has('roles', 5)
                ->has('permissionGroups', 6)
                ->has('usersSummary')
                ->has('assignableRoles')
                ->where('filters.search', '')
            );

        $this->get(route('roles.index', ['search' => 'creator']))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Roles/Index')
                ->has('roles', 1)
                ->where('roles.0.slug', 'creator')
                ->where('filters.search', 'creator')
            );

        $this->post(route('roles.store'), [
            'name' => 'Social Analyst',
            'slug' => 'social_analyst',
            'description' => 'Memantau analitik dan tren.',
            'level' => 30,
            'is_super_admin' => true,
            'is_system' => true,
            'permissions' => ['content.view', 'reports.view'],
        ])->assertRedirect();

        $createdRole = Role::query()->where('slug', 'social_analyst')->firstOrFail();
        $this->assertFalse($createdRole->is_super_admin);
        $this->assertFalse($createdRole->is_system);
        $this->assertSame(30, (int) $createdRole->level);
        $this->assertEqualsCanonicalizing(
            ['content.view', 'reports.view'],
            $createdRole->permissions()->pluck('key')->all()
        );

        $this->patch(route('roles.update', $createdRole), [
            'name' => 'Senior Social Analyst',
            'description' => 'Analis konten dan tren tingkat lanjut.',
            'level' => 35,
        ])->assertRedirect();

        $this->assertDatabaseHas('roles', [
            'id' => $createdRole->id,
            'name' => 'Senior Social Analyst',
            'level' => 35,
        ]);

        $this->put(route('roles.permissions.sync', $createdRole), [
            'permissions' => ['content.view', 'reports.view', 'ai.use'],
        ])->assertRedirect();

        $this->assertEqualsCanonicalizing(
            ['content.view', 'reports.view', 'ai.use'],
            $createdRole->fresh()->permissions()->pluck('key')->all()
        );

        $this->delete(route('roles.destroy', $createdRole))
            ->assertRedirect();

        $this->assertDatabaseMissing('roles', ['id' => $createdRole->id]);
    }

    public function test_unauthorized_and_view_only_roles_cannot_mutate_rbac(): void
    {
        $targetRole = $this->createCustomRole('removable_test_role', 'Removable Test', 25, ['content.view']);

        foreach (['viewer', 'creator', 'planner'] as $roleSlug) {
            $actor = $this->createUserWithRole($roleSlug);
            $this->actingAs($actor);

            $this->get(route('roles.index'))->assertForbidden();
            $this->post(route('roles.store'), ['name' => 'Blocked Role', 'level' => 5])->assertForbidden();
            $this->patch(route('roles.update', $targetRole), ['name' => 'Blocked Update'])->assertForbidden();
            $this->put(route('roles.permissions.sync', $targetRole), ['permissions' => ['content.view']])->assertForbidden();
            $this->delete(route('roles.destroy', $targetRole))->assertForbidden();
        }

        $viewOnlyRole = $this->createCustomRole('rbac_auditor', 'RBAC Auditor', 65, ['roles.view']);
        $auditor = $this->createUserWithRole($viewOnlyRole->slug);
        $this->actingAs($auditor);

        $this->get(route('roles.index'))->assertOk();
        $this->post(route('roles.store'), ['name' => 'Blocked Role', 'level' => 10])->assertForbidden();
        $this->patch(route('roles.update', $targetRole), ['name' => 'Blocked Update'])->assertForbidden();
        $this->put(route('roles.permissions.sync', $targetRole), ['permissions' => []])->assertForbidden();
        $this->delete(route('roles.destroy', $targetRole))->assertForbidden();
    }

    public function test_non_super_admin_with_roles_manage_cannot_escalate_privileges_or_delete_higher_roles(): void
    {
        $delegatedRole = $this->createCustomRole(
            'delegated_rbac',
            'Delegated RBAC',
            80,
            ['roles.view', 'roles.manage', 'users.assign_role', 'content.view']
        );
        $actor = $this->createUserWithRole($delegatedRole->slug);
        $adminRole = Role::query()->where('slug', 'admin')->firstOrFail();
        $higherCustomRole = $this->createCustomRole('lead_advisor', 'Lead Advisor', 90, ['content.view']);
        $emptySuperCustomRole = $this->createCustomRole('shadow_super', 'Shadow Super', 70, ['content.view'], isSuperAdmin: true);

        $this->actingAs($actor);

        // Cannot create role at or above own hierarchy level.
        $this->post(route('roles.store'), [
            'name' => 'Equal Level Escalation',
            'level' => 80,
            'permissions' => ['content.view'],
        ])->assertSessionHasErrors('level');

        $this->post(route('roles.store'), [
            'name' => 'Higher Level Escalation',
            'level' => 95,
            'permissions' => ['content.view'],
        ])->assertSessionHasErrors('level');

        // Creating a lower role intersects permissions with what actor holds.
        $this->post(route('roles.store'), [
            'name' => 'Bounded Helper',
            'slug' => 'bounded_helper',
            'level' => 45,
            'permissions' => ['content.view', 'integrations.manage', 'settings.manage'],
        ])->assertRedirect();

        $boundedRole = Role::query()->where('slug', 'bounded_helper')->firstOrFail();
        $this->assertSame(['content.view'], $boundedRole->permissions()->pluck('key')->all());

        // Cannot update or sync permissions on super-admin, own equal-level role, or higher-level custom role.
        $this->patch(route('roles.update', $adminRole), ['name' => 'Hacked Admin'])->assertForbidden();
        $this->put(route('roles.permissions.sync', $adminRole), ['permissions' => ['content.view']])->assertForbidden();
        $this->patch(route('roles.update', $delegatedRole), ['name' => 'Self Bump', 'level' => 75])->assertForbidden();
        $this->put(route('roles.permissions.sync', $delegatedRole), ['permissions' => ['integrations.manage']])->assertForbidden();
        $this->patch(route('roles.update', $higherCustomRole), ['name' => 'Down Rank', 'level' => 20])->assertForbidden();

        // Syncing permissions onto a lower custom role cannot grant permissions the actor does not possess.
        $this->put(route('roles.permissions.sync', $boundedRole), [
            'permissions' => ['content.view', 'integrations.manage', 'teams.manage'],
        ])->assertRedirect();
        $this->assertSame(['content.view'], $boundedRole->fresh()->permissions()->pluck('key')->all());

        // Deleting a 0-user non-system custom role >= actor's level or marked is_super_admin MUST abort 403.
        $this->delete(route('roles.destroy', $higherCustomRole))->assertForbidden();
        $this->delete(route('roles.destroy', $emptySuperCustomRole))->assertForbidden();
        $this->assertDatabaseHas('roles', ['id' => $higherCustomRole->id]);
        $this->assertDatabaseHas('roles', ['id' => $emptySuperCustomRole->id]);
    }

    public function test_system_roles_in_use_roles_and_super_admin_protections_hold(): void
    {
        $admin = $this->createUserWithRole('admin');
        $adminRole = Role::query()->where('slug', 'admin')->firstOrFail();
        $viewerRole = Role::query()->where('slug', 'viewer')->firstOrFail();
        $inUseCustom = $this->createCustomRole('editorial_qa', 'Editorial QA', 35, ['content.view']);
        $this->createUserWithRole($inUseCustom->slug);

        $this->actingAs($admin);

        // System roles cannot be deleted.
        $this->delete(route('roles.destroy', $viewerRole))->assertForbidden();
        $this->delete(route('roles.destroy', $adminRole))->assertForbidden();
        $this->assertDatabaseHas('roles', ['id' => $viewerRole->id]);
        $this->assertDatabaseHas('roles', ['id' => $adminRole->id]);

        // In-use custom roles cannot be deleted (403 plain request, validation error on X-Inertia).
        $this->delete(route('roles.destroy', $inUseCustom))->assertForbidden();
        $this->withHeader('X-Inertia', 'true')
            ->from(route('roles.index'))
            ->delete(route('roles.destroy', $inUseCustom))
            ->assertSessionHasErrors('role');
        $this->assertDatabaseHas('roles', ['id' => $inUseCustom->id]);

        // Super-admin permissions are immutable and protected from reduction.
        $this->put(route('roles.permissions.sync', $adminRole), [
            'permissions' => ['content.view'],
        ])->assertForbidden();

        $adminPermKeys = $adminRole->fresh()->permissions()->pluck('key')->all();
        $this->assertContains('roles.view', $adminPermKeys);
        $this->assertContains('roles.manage', $adminPermKeys);
        $this->assertContains('users.assign_role', $adminPermKeys);

        // Admin cannot self-demote or remove the last remaining admin.
        $this->patch(route('team.role', $admin->id), [
            'roles' => ['viewer'],
        ])->assertSessionHasErrors();
        $this->assertTrue($admin->fresh()->isSuperAdmin());
    }

    public function test_custom_role_permission_changes_invalidate_cache_immediately(): void
    {
        config()->set('prism.providers.gemini.api_key', null);

        $admin = $this->createUserWithRole('admin');
        $dynamicRole = $this->createCustomRole('dynamic_ops', 'Dynamic Ops', 30, ['content.view']);
        $operator = $this->createUserWithRole($dynamicRole->slug);

        // Initially lacks integrations.view and ai.use.
        $this->actingAs($operator);
        $this->get(route('integrations.index'))->assertForbidden();
        $this->getJson(route('traceapu.panel'))->assertOk();
        $this->postJson(route('ai.analyzeDraft'), [
            'caption' => 'Caption uji coba izin AI minimal sepuluh karakter.',
        ])->assertForbidden();

        // Admin grants integrations.view + ai.use -> cache flushes immediately.
        $this->actingAs($admin);
        $this->put(route('roles.permissions.sync', $dynamicRole), [
            'permissions' => ['content.view', 'integrations.view', 'ai.use'],
        ])->assertRedirect();

        $this->actingAs($operator->fresh());
        $this->get(route('integrations.index'))->assertOk();
        $this->postJson(route('ai.analyzeDraft'), [
            'caption' => 'Caption uji coba izin AI minimal sepuluh karakter.',
        ])->assertStatus(503); // Passed auth gate; only AI key unconfigured.

        // Admin revokes integrations.view -> takes effect immediately without re-login.
        $this->actingAs($admin);
        $this->put(route('roles.permissions.sync', $dynamicRole), [
            'permissions' => ['content.view'],
        ])->assertRedirect();

        $this->actingAs($operator->fresh());
        $this->get(route('integrations.index'))->assertForbidden();
    }

    public function test_inactive_and_unknown_role_users_fail_closed(): void
    {
        $inactiveAdmin = $this->createUserWithRole('admin', ['is_active' => false]);

        $this->actingAs($inactiveAdmin);
        $this->get(route('roles.index'))->assertForbidden();
        $this->get(route('team.index'))->assertForbidden();
        $this->get(route('integrations.index'))->assertForbidden();
        $this->post(route('planner.items.store'), [
            'title' => 'Blocked Inactive',
            'platform' => 'instagram',
        ])->assertForbidden();
        $this->post(route('settings.pilars.store'), [
            'label' => 'Blocked Pilar',
            'accent' => 'blue',
        ])->assertForbidden();

        $unknownUser = User::factory()->create([
            'role' => 'ghost_unknown_role',
            'primary_role' => 'ghost_unknown_role',
            'is_active' => true,
        ]);
        $unknownUser->roles()->detach();
        RbacService::flushCache();

        $this->actingAs($unknownUser);
        $this->get(route('roles.index'))->assertForbidden();
        $this->get(route('team.index'))->assertForbidden();
        $this->get(route('integrations.index'))->assertForbidden();
        $this->post(route('content.store'), [
            'title' => 'Blocked Ghost',
            'platform' => 'instagram',
            'format' => 'Reels',
            'pillar' => 'edukasi',
            'pic_name' => 'Ghost',
        ])->assertForbidden();
    }

    public function test_viewer_fails_closed_across_global_endpoints_and_content_workflow_bypass_is_blocked(): void
    {
        $contentItem = ContentItem::factory()->create(['status' => 'in_progress']);
        $viewer = $this->createUserWithRole('viewer');
        $this->actingAs($viewer);

        // Shared Inertia capabilities must be denied for viewer.
        $this->get(route('content.index'))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->where('auth.can.viewRoles', false)
                ->where('auth.can.manageRoles', false)
                ->where('auth.can.assignRoles', false)
                ->where('auth.can.viewTeams', false)
                ->where('auth.can.manageTeams', false)
                ->where('auth.can.viewIntegrations', false)
                ->where('auth.can.manageIntegrations', false)
                ->where('auth.can.manageSettings', false)
            );

        // Global BFLA sweep across admin, AI, workflow, publishing, settings, and operations endpoints.
        $this->get(route('roles.index'))->assertForbidden();
        $this->post(route('roles.store'), ['name' => 'No'])->assertForbidden();
        $this->get(route('team.index'))->assertForbidden();
        $this->post(route('team.invite'), ['name' => 'No', 'email' => 'no@example.test'])->assertForbidden();
        $this->get(route('integrations.index'))->assertForbidden();
        $this->post(route('integrations.store'), ['name' => 'No'])->assertForbidden();

        $this->putJson(route('traceapu.provider.update'), ['base_url' => 'https://example.test'])->assertForbidden();
        $this->getJson(route('traceapu.provider.models'))->assertForbidden();

        $this->post(route('planner.items.store'), ['title' => 'Blocked', 'platform' => 'instagram'])->assertForbidden();
        $this->put(route('planner.items.update', ['id' => 'demo-1']), ['title' => 'Blocked', 'platform' => 'instagram'])->assertForbidden();
        $this->patch(route('planner.items.status', ['id' => 'demo-1']), ['status' => 'todo'])->assertForbidden();
        $this->delete(route('planner.items.destroy', ['id' => 'demo-1']))->assertForbidden();
        $this->post(route('calendar.events.store'), ['title' => 'Blocked'])->assertForbidden();
        $this->post(route('incoming.convert', ['id' => '1']), ['title' => 'Blocked'])->assertForbidden();
        $this->post(route('analytics.metrics.store'), ['title' => 'Blocked'])->assertForbidden();
        $this->post(route('studio.store'), ['title' => 'Blocked'])->assertForbidden();

        $this->post(route('trends.refresh'))->assertForbidden();
        $this->postJson(route('ai.analyzeDraft'), ['caption' => 'Forbidden draft analysis test.'])->assertForbidden();
        $this->postJson(route('ai.analyzePost', ['id' => (string) $contentItem->id]))->assertForbidden();
        $this->postJson(route('traceapu.chat'), ['message' => 'Halo'])->assertForbidden();
        $this->putJson(route('traceapu.instructions'), ['persona' => 'Test'])->assertForbidden();
        $this->deleteJson(route('traceapu.forget'))->assertForbidden();
        $this->postJson(route('traceapu.draft'), ['project' => ['title' => 'Blocked']])->assertForbidden();
        $this->postJson(route('traceapu.caption.apply'), ['content_ref' => (string) $contentItem->id, 'caption' => 'No'])->assertForbidden();

        $this->patch(route('settings.update'), ['monthly_content_target' => 99])->assertForbidden();
        $this->post(route('settings.pilars.store'), ['label' => 'No', 'accent' => 'blue'])->assertForbidden();
        $this->patch(route('settings.haloapu.update'), ['base_url' => 'https://example.test'])->assertForbidden();
        $this->postJson(route('settings.haloapu.test'))->assertForbidden();
        $this->delete(route('settings.instagram.disconnect'))->assertForbidden();
        $this->postJson(route('publishing.instagram.publish'), [])->assertForbidden();
        $this->post(route('content.store'), ['title' => 'No'])->assertForbidden();
        $this->post(route('content.bulk'), ['ids' => [(string) $contentItem->id], 'status' => 'published'])->assertForbidden();

        // Planner (content.create + content.edit, WITHOUT content.approve or content.publish) cannot escalate status.
        $planner = $this->createUserWithRole('planner');
        $this->actingAs($planner);

        $this->post(route('planner.items.store'), [
            'title' => 'Status Escalation Draft',
            'platform' => 'instagram',
            'status' => 'ready_to_publish',
        ])->assertForbidden();

        $this->post(route('planner.items.store'), [
            'title' => 'Status Escalation Published',
            'platform' => 'instagram',
            'status' => 'published',
        ])->assertForbidden();

        $this->patch(route('planner.items.status', ['id' => 'demo-1']), [
            'status' => 'ready_to_publish',
        ])->assertForbidden();

        $this->patch(route('planner.items.status', ['id' => 'demo-1']), [
            'status' => 'published',
        ])->assertForbidden();

        $this->post(route('content.store'), [
            'title' => 'Content Escalation Item',
            'priority' => 'normal',
            'platform' => 'instagram',
            'format' => 'Reels',
            'pillar' => 'edukasi',
            'pic_name' => $planner->name,
            'production_deadline' => '2026-12-10',
            'publish_date' => '2026-12-12',
            'status' => 'ready_to_publish',
        ])->assertForbidden();

        $this->post(route('content.store'), [
            'title' => 'Content Escalation Published',
            'priority' => 'normal',
            'platform' => 'instagram',
            'format' => 'Reels',
            'pillar' => 'edukasi',
            'pic_name' => $planner->name,
            'production_deadline' => '2026-12-10',
            'publish_date' => '2026-12-12',
            'status' => 'published',
        ])->assertForbidden();

        $this->post(route('content.bulk'), [
            'ids' => [(string) $contentItem->id],
            'status' => 'published',
        ])->assertForbidden();

        // Creator (has content.publish, lacks content.approve) still cannot bypass approval status.
        $creator = $this->createUserWithRole('creator');
        $this->actingAs($creator);

        $this->post(route('planner.items.store'), [
            'title' => 'Creator Approval Bypass',
            'platform' => 'instagram',
            'publish_date' => '2026-12-12',
            'status' => 'ready_to_publish',
        ])->assertForbidden();

        $this->patch(route('planner.items.status', ['id' => 'demo-1']), [
            'status' => 'ready_to_publish',
        ])->assertForbidden();

        // Dangerous javascript: scheme on published_url is rejected at validation layer.
        $this->put(route('planner.items.update', ['id' => 'demo-1']), [
            'title' => 'XSS Link Guard',
            'platform' => 'instagram',
            'published_url' => 'javascript:alert(1)',
        ])->assertSessionHasErrors('published_url');
    }
}
