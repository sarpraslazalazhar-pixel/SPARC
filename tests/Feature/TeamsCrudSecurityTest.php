<?php

namespace Tests\Feature;

use App\Models\HaloApuConnection;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use App\Services\RbacService;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class TeamsCrudSecurityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(PreventRequestForgery::class);
        RbacService::ensureSeeded();
    }

    /**
     * Create an active user explicitly synchronized to the given role slug.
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
    private function createCustomRole(string $slug, string $name, int $level, array $permissions): Role
    {
        $role = Role::query()->create([
            'slug' => $slug,
            'name' => $name,
            'description' => "Custom role {$name}",
            'level' => $level,
            'is_super_admin' => false,
            'is_system' => false,
        ]);

        $permissionIds = Permission::query()
            ->whereIn('key', $permissions)
            ->pluck('id')
            ->all();
        $role->permissions()->sync($permissionIds);
        RbacService::flushCache();

        return $role->fresh(['permissions']) ?? $role;
    }

    public function test_guests_cannot_access_or_mutate_teams_or_members(): void
    {
        $team = Team::factory()->create();
        $member = $this->createUserWithRole('creator');

        $this->get(route('team.index'))->assertRedirect(route('login'));
        $this->patch(route('teams.update', $team), ['name' => 'Guest Update'])->assertRedirect(route('login'));
        $this->delete(route('teams.destroy', $team))->assertRedirect(route('login'));

        $this->post(route('teams.members.store', $team), ['user_id' => $member->id, 'team_role' => 'member'])
            ->assertRedirect(route('login'));
        $this->patch(route('teams.members.update', [$team, $member]), ['team_role' => 'lead'])
            ->assertRedirect(route('login'));
        $this->delete(route('teams.members.destroy', [$team, $member]))
            ->assertRedirect(route('login'));

        $this->post(route('team.invite'), ['name' => 'Guest', 'email' => 'guest@example.test'])
            ->assertRedirect(route('login'));
        $this->patch(route('team.member.update', $member), ['name' => 'Guest', 'email' => $member->email])
            ->assertRedirect(route('login'));
        $this->patch(route('team.role', $member->id), ['roles' => ['creator']])
            ->assertRedirect(route('login'));
        $this->delete(route('team.destroy', $member->id))
            ->assertRedirect(route('login'));
    }

    public function test_admin_can_crud_teams_and_manage_membership_without_deleting_users(): void
    {
        $admin = $this->createUserWithRole('admin');
        $lead = $this->createUserWithRole('planner', ['name' => 'Budi Planner']);
        $creator = $this->createUserWithRole('creator', ['name' => 'Siti Creator']);

        HaloApuConnection::current()->update([
            'is_enabled' => true,
            'base_url' => 'https://haloapu.example.test',
            'api_token' => 'secret-haloapu-token-must-not-leak',
            'webhook_secret' => 'secret-haloapu-webhook-must-not-leak',
        ]);

        $this->actingAs($admin);

        // Teams are provisioned outside the UI; seed one with lead + members.
        $team = Team::factory()->create([
            'name' => 'Tim Video Kreatif',
            'code' => 'VID-KREATIF',
            'description' => 'Produksi Reels & YouTube Shorts.',
            'lead_user_id' => $lead->id,
            'is_active' => true,
        ]);
        $team->members()->attach($lead->id, ['team_role' => 'lead', 'joined_at' => now()]);
        $team->members()->attach($creator->id, ['team_role' => 'member', 'joined_at' => now()]);
        $this->assertDatabaseHas('team_user', [
            'team_id' => $team->id,
            'user_id' => $lead->id,
            'team_role' => 'lead',
        ]);
        $this->assertDatabaseHas('team_user', [
            'team_id' => $team->id,
            'user_id' => $creator->id,
            'team_role' => 'member',
        ]);

        // Index returns teams + safe non-secret HaloAPU status summary.
        $response = $this->get(route('team.index'));
        $response->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Team/Index')
                ->has('teams')
                ->has('team')
                ->has('roles')
                ->where('haloApuStatus.isEnabled', true)
                ->missing('haloApuStatus.apiToken')
                ->missing('haloApuStatus.webhookSecret')
            );

        $this->assertStringNotContainsString('secret-haloapu-token-must-not-leak', $response->getContent() ?: '');
        $this->assertStringNotContainsString('secret-haloapu-webhook-must-not-leak', $response->getContent() ?: '');

        // Update team details & lead.
        $this->patch(route('teams.update', $team), [
            'name' => 'Tim Video & Motion',
            'code' => 'vid-motion',
            'description' => 'Unit produksi video dan motion graphics.',
            'lead_user_id' => $creator->id,
            'is_active' => true,
        ])->assertRedirect();

        $this->assertDatabaseHas('teams', [
            'id' => $team->id,
            'name' => 'Tim Video & Motion',
            'code' => 'VID-MOTION',
            'lead_user_id' => $creator->id,
        ]);

        // Re-attaching an existing member updates pivot cleanly without duplicate rows.
        $extra = $this->createUserWithRole('viewer', ['name' => 'Rina Reviewer']);
        $this->post(route('teams.members.store', $team), [
            'user_id' => $extra->id,
            'team_role' => 'reviewer',
        ])->assertRedirect();

        $this->post(route('teams.members.store', $team), [
            'user_id' => $extra->id,
            'team_role' => 'lead',
        ])->assertRedirect();

        $this->assertSame(1, $team->members()->where('users.id', $extra->id)->count());
        $this->assertDatabaseHas('team_user', [
            'team_id' => $team->id,
            'user_id' => $extra->id,
            'team_role' => 'lead',
        ]);

        // Update team member role inside unit.
        $this->patch(route('teams.members.update', [$team, $extra]), [
            'team_role' => 'member',
        ])->assertRedirect();

        $this->assertDatabaseHas('team_user', [
            'team_id' => $team->id,
            'user_id' => $extra->id,
            'team_role' => 'member',
        ]);

        // Detach preserves User record.
        $this->delete(route('teams.members.destroy', [$team, $extra]))->assertRedirect();
        $this->assertDatabaseMissing('team_user', [
            'team_id' => $team->id,
            'user_id' => $extra->id,
        ]);
        $this->assertDatabaseHas('users', ['id' => $extra->id]);

        // Deleting team removes team and pivot rows, leaving users untouched.
        $this->delete(route('teams.destroy', $team))->assertRedirect();
        $this->assertDatabaseMissing('teams', ['id' => $team->id]);
        $this->assertDatabaseHas('users', ['id' => $lead->id]);
        $this->assertDatabaseHas('users', ['id' => $creator->id]);
    }

    public function test_team_index_supports_server_side_search_role_team_and_status_filters(): void
    {
        $admin = $this->createUserWithRole('admin');
        $teamA = Team::factory()->create(['name' => 'Tim Desain', 'code' => 'desain']);
        $teamB = Team::factory()->create(['name' => 'Tim Riset', 'code' => 'riset']);

        $activeCreator = $this->createUserWithRole('creator', [
            'name' => 'Andi Desainer',
            'email' => 'andi.desainer@example.test',
            'is_active' => true,
        ]);
        $inactivePlanner = $this->createUserWithRole('planner', [
            'name' => 'Nadia Nonaktif',
            'email' => 'nadia.nonaktif@example.test',
            'is_active' => false,
        ]);

        $teamA->members()->attach($activeCreator->id, ['team_role' => 'member']);
        $teamB->members()->attach($inactivePlanner->id, ['team_role' => 'member']);

        $expectedTotalUsers = User::query()->count();
        $expectedActiveUsers = User::query()->where('is_active', true)->count();

        $this->actingAs($admin);

        $this->get(route('team.index', ['search' => 'Andi']))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Team/Index')
                ->has('team', 1)
                ->where('team.0.name', 'Andi Desainer')
                ->where('filters.search', 'Andi')
                ->has('allMembers', $expectedTotalUsers)
                ->missing('allMembers.0.password')
                ->missing('allMembers.0.remember_token')
                ->where('stats.totalMembers', $expectedTotalUsers)
                ->where('stats.activeMembers', $expectedActiveUsers)
                ->where('stats.totalTeams', 2)
                ->where('stats.activeTeams', 2)
            );

        $this->get(route('team.index', ['role' => 'planner']))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->has('team', 1)
                ->where('team.0.name', 'Nadia Nonaktif')
                ->where('filters.role', 'planner')
                ->has('allMembers', $expectedTotalUsers)
            );

        $this->get(route('team.index', ['team_id' => $teamA->id]))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->has('team', 1)
                ->where('team.0.name', 'Andi Desainer')
                ->has('allMembers', $expectedTotalUsers)
            );

        $this->get(route('team.index', ['status' => 'inactive']))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->has('team', 1)
                ->where('team.0.name', 'Nadia Nonaktif')
                ->where('filters.status', 'inactive')
                ->has('allMembers', $expectedTotalUsers)
                ->where('stats.totalMembers', $expectedTotalUsers)
                ->where('stats.activeMembers', $expectedActiveUsers)
            );
    }

    public function test_admin_can_invite_update_assign_role_and_remove_team_member(): void
    {
        $admin = $this->createUserWithRole('admin');
        $unit = Team::factory()->create(['name' => 'Unit Produksi']);
        $this->actingAs($admin);

        $this->post(route('team.invite'), [
            'name' => 'Dewi Konten',
            'username' => 'Dewi.Konten',
            'email' => 'dewi.konten@example.test',
            'no_wa' => '081234567890',
            'capacity_hours' => 36,
            'is_active' => true,
            'roles' => ['creator'],
            'team_ids' => [$unit->id],
            'password' => 'StrongPass!123',
        ])->assertRedirect();

        $invited = User::query()->where('email', 'dewi.konten@example.test')->firstOrFail();
        $this->assertSame('dewi.konten', $invited->username);
        $this->assertTrue($invited->hasRole('creator'));
        $this->assertSame(36, (int) $invited->capacity_hours);
        $this->assertDatabaseHas('team_user', ['team_id' => $unit->id, 'user_id' => $invited->id]);

        // Duplicate username on invite fails cleanly.
        $this->post(route('team.invite'), [
            'name' => 'Dewi Duplikat',
            'username' => 'dewi.konten',
            'email' => 'dewi.dup@example.test',
            'roles' => ['creator'],
        ])->assertSessionHasErrors('username');

        // Inviting without username or with blank username is rejected because username is mandatory.
        $this->post(route('team.invite'), [
            'name' => 'Tanpa Username',
            'email' => 'tanpa.username@example.test',
            'roles' => ['creator'],
        ])->assertSessionHasErrors('username');
        $this->assertDatabaseMissing('users', ['email' => 'tanpa.username@example.test']);

        $this->post(route('team.invite'), [
            'name' => 'Username Kosong',
            'username' => '   ',
            'email' => 'kosong.username@example.test',
            'roles' => ['creator'],
        ])->assertSessionHasErrors('username');
        $this->assertDatabaseMissing('users', ['email' => 'kosong.username@example.test']);

        // Clearing username on update is also rejected.
        $this->patch(route('team.member.update', $invited), [
            'name' => 'Dewi Konten',
            'username' => '',
            'email' => 'dewi.konten@example.test',
            'roles' => ['creator'],
        ])->assertSessionHasErrors('username');

        $this->patch(route('team.member.update', $invited), [
            'name' => 'Dewi Senior',
            'username' => 'Dewi.Senior',
            'email' => 'dewi.konten@example.test',
            'capacity_hours' => 42,
            'is_active' => true,
            'roles' => ['planner'],
            'team_ids' => [$unit->id],
        ])->assertRedirect();

        $invited->refresh();
        $this->assertSame('Dewi Senior', $invited->name);
        $this->assertSame('dewi.senior', $invited->username);
        $this->assertTrue($invited->hasRole('planner'));

        // Server search filters cleanly by username and exposes username in props.
        $this->get(route('team.index', ['search' => 'dewi.senior']))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Team/Index')
                ->has('team', 1)
                ->where('team.0.username', 'dewi.senior')
            );

        $this->patch(route('team.role', $invited->id), [
            'roles' => ['viewer'],
        ])->assertRedirect();
        $this->assertTrue($invited->fresh()->hasRole('viewer'));

        $this->delete(route('team.destroy', $invited->id))->assertRedirect();
        $this->assertDatabaseMissing('users', ['id' => $invited->id]);
    }

    public function test_unauthorized_and_view_only_users_cannot_mutate_teams_or_members(): void
    {
        $unit = Team::factory()->create();
        $targetMember = $this->createUserWithRole('creator');

        foreach (['viewer', 'creator', 'planner'] as $roleSlug) {
            $actor = $this->createUserWithRole($roleSlug);
            $this->actingAs($actor);

            if ($roleSlug === 'viewer') {
                $this->get(route('team.index'))->assertForbidden();
            }

            $this->patch(route('teams.update', $unit), ['name' => 'Denied Update'])->assertForbidden();
            $this->delete(route('teams.destroy', $unit))->assertForbidden();
            $this->post(route('teams.members.store', $unit), [
                'user_id' => $targetMember->id,
                'team_role' => 'member',
            ])->assertForbidden();
            $this->patch(route('teams.members.update', [$unit, $targetMember]), [
                'team_role' => 'lead',
            ])->assertForbidden();
            $this->delete(route('teams.members.destroy', [$unit, $targetMember]))->assertForbidden();
            $this->post(route('team.invite'), [
                'name' => 'Blocked Invite',
                'email' => "blocked_{$roleSlug}@example.test",
            ])->assertForbidden();
            $this->patch(route('team.member.update', $targetMember), [
                'name' => 'Blocked Profile',
                'email' => $targetMember->email,
            ])->assertForbidden();
            $this->patch(route('team.role', $targetMember->id), [
                'roles' => ['viewer'],
            ])->assertForbidden();
            $this->delete(route('team.destroy', $targetMember->id))->assertForbidden();
        }

        $viewOnlyRole = $this->createCustomRole('team_viewer', 'Team Viewer', 45, ['teams.view']);
        $viewOnly = $this->createUserWithRole($viewOnlyRole->slug);
        $this->actingAs($viewOnly);

        $this->get(route('team.index'))->assertOk();
        $this->post(route('team.invite'), ['name' => 'Denied', 'email' => 'denied.viewonly@example.test'])->assertForbidden();
    }

    public function test_teams_manage_without_users_assign_role_cannot_change_member_roles(): void
    {
        $unitCoordRole = $this->createCustomRole('unit_coord', 'Unit Coordinator', 70, ['teams.view', 'teams.manage']);
        $coordinator = $this->createUserWithRole($unitCoordRole->slug);
        $member = $this->createUserWithRole('creator', ['name' => 'Anggota Asli']);

        $this->actingAs($coordinator);

        // Editing non-role profile fields without changing roles succeeds.
        $this->patch(route('team.member.update', $member), [
            'name' => 'Anggota Diperbarui',
            'username' => $member->username,
            'email' => $member->email,
            'capacity_hours' => 35,
            'is_active' => true,
        ])->assertRedirect();

        $this->assertSame('Anggota Diperbarui', $member->fresh()->name);

        // Submitting changed roles on PATCH /team/{user} MUST abort 403 without users.assign_role.
        $this->patch(route('team.member.update', $member), [
            'name' => 'Anggota Escalated',
            'username' => $member->username,
            'email' => $member->email,
            'roles' => ['planner'],
        ])->assertForbidden();

        // Direct role assignment endpoint MUST abort 403 without users.assign_role.
        $this->patch(route('team.role', $member->id), [
            'roles' => ['planner'],
        ])->assertForbidden();

        // Inviting with an unassignable higher role is blocked.
        $this->post(route('team.invite'), [
            'name' => 'Fake Super',
            'username' => 'fake.super',
            'email' => 'fake.super@example.test',
            'roles' => ['admin'],
            'password' => 'StrongPass!123',
        ])->assertForbidden();
        $this->assertDatabaseMissing('users', ['email' => 'fake.super@example.test']);
    }

    public function test_hierarchy_self_lockout_and_last_admin_protections_are_enforced(): void
    {
        $admin = $this->createUserWithRole('admin', ['name' => 'Last Admin']);
        $manager = $this->createUserWithRole('manager', ['name' => 'Mid Manager']);
        $subRole = $this->createCustomRole(
            'sub_rbac_manager',
            'Sub RBAC Manager',
            75,
            ['teams.view', 'teams.manage', 'users.assign_role', 'roles.manage']
        );
        $subManager = $this->createUserWithRole($subRole->slug, ['name' => 'Sub RBAC']);

        // Manager (level 80, non-super-admin) cannot update/assign-role/delete admin.
        $this->actingAs($manager);
        $this->patch(route('team.member.update', $admin), [
            'name' => 'Tampered Admin',
            'email' => $admin->email,
        ])->assertForbidden();

        $this->patch(route('team.role', $admin->id), [
            'roles' => ['viewer'],
        ])->assertForbidden();

        $this->patch(route('team.role', $manager->id), [
            'roles' => ['admin'],
        ])->assertForbidden();

        $this->delete(route('team.destroy', $admin->id))->assertForbidden();

        // Non-super-admin cannot lock self out of roles.manage.
        $this->actingAs($subManager);
        $this->patch(route('team.member.update', $subManager), [
            'name' => $subManager->name,
            'username' => $subManager->username,
            'email' => $subManager->email,
            'roles' => ['viewer'],
        ])->assertSessionHasErrors('role');
        $this->assertTrue($subManager->fresh()->hasPermission('roles.manage'));

        $this->patch(route('team.role', $subManager->id), [
            'roles' => ['viewer'],
        ])->assertSessionHasErrors('role');

        // Admin cannot self-delete, self-deactivate, self-demote, or deactivate/delete last admin.
        $this->actingAs($admin);
        $this->delete(route('team.destroy', $admin->id))->assertRedirect();
        $this->assertDatabaseHas('users', ['id' => $admin->id]);

        $this->patch(route('team.member.update', $admin), [
            'name' => $admin->name,
            'username' => $admin->username,
            'email' => $admin->email,
            'is_active' => false,
        ])->assertSessionHasErrors('is_active');
        $this->assertTrue((bool) $admin->fresh()->is_active);

        $this->patch(route('team.member.update', $admin), [
            'name' => $admin->name,
            'username' => $admin->username,
            'email' => $admin->email,
            'roles' => ['viewer'],
        ])->assertSessionHasErrors('role');
        $this->assertTrue($admin->fresh()->isSuperAdmin());
    }
}
