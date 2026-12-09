<?php

namespace App\Http\Controllers;

use App\Http\Requests\Team\SyncTeamMemberRequest;
use App\Http\Requests\Team\UpdateTeamRequest;
use App\Models\Team;
use App\Models\User;
use App\Policies\TeamPolicy;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class TeamController extends Controller
{
    /**
     * Display the Team & Members directory (`GET /team`).
     */
    public function index(Request $request): Response
    {
        Gate::authorize('viewAny', Team::class);

        /** @var User $actor */
        $actor = $request->user();
        $state = WorkspaceV3Controller::hydrateWorkspace($request, [
            'includePublications' => false,
            'includeRelations' => false,
            'publishedLimit' => 0,
        ]);

        $search = trim((string) ($request->query('search', $request->query('q', ''))));
        $roleFilter = trim((string) $request->query('role', 'all')) ?: 'all';
        $teamFilter = trim((string) $request->query('team_id', 'all')) ?: 'all';
        $statusFilter = trim((string) $request->query('status', 'all')) ?: 'all';
        $tab = trim((string) $request->query('tab', 'members')) ?: 'members';

        $canManageTeams = TeamPolicy::userHasPermission($actor, 'teams.manage');
        $canAssignRoles = TeamPolicy::userHasPermission($actor, 'users.assign_role');

        $workloadMembers = WorkspaceV3Controller::buildRealTeamWorkloadFromDb($state['team']);
        $usersById = User::query()
            ->when(Schema::hasTable('teams'), fn ($q) => $q->with('teams'))
            ->when(Schema::hasTable('roles') && method_exists(User::class, 'roles'), fn ($q) => $q->with('roles'))
            ->get()
            ->keyBy(static fn (User $u): string => (string) $u->id);

        $roleLabels = $this->resolveRoleLabelMap();

        $members = collect($workloadMembers)->map(function (array $member) use ($usersById, $roleLabels, $actor, $canManageTeams, $canAssignRoles): array {
            $id = (string) ($member['id'] ?? '');
            /** @var User|null $userModel */
            $userModel = $usersById->get($id);
            $primaryRole = (string) ($member['primaryRole'] ?? 'creator');

            $userRoles = [];
            if ($userModel && method_exists($userModel, 'roles') && $userModel->relationLoaded('roles') && $userModel->roles->isNotEmpty()) {
                $userRoles = $userModel->roles->map(static fn ($r): array => [
                    'id' => (int) $r->id,
                    'slug' => (string) $r->slug,
                    'name' => (string) $r->name,
                    'isSystem' => (bool) ($r->is_system ?? false),
                ])->values()->all();
            } else {
                $userRoles = [[
                    'id' => 0,
                    'slug' => $primaryRole,
                    'name' => $roleLabels[$primaryRole] ?? ucfirst($primaryRole),
                    'isSystem' => true,
                ]];
            }

            $userTeams = [];
            $teamIds = [];
            if ($userModel && $userModel->relationLoaded('teams')) {
                foreach ($userModel->teams as $t) {
                    $teamIds[] = (string) $t->id;
                    $userTeams[] = [
                        'id' => (string) $t->id,
                        'name' => (string) $t->name,
                        'teamRole' => (string) ($t->pivot->team_role ?? 'member'),
                    ];
                }
            }

            $canManageTarget = $userModel !== null && ($actor->id === $userModel->id || TeamPolicy::canManageTargetMember($actor, $userModel));

            return array_merge($member, [
                'username' => (string) ($userModel?->username ?? ($member['username'] ?? '')),
                'isActive' => $userModel ? TeamPolicy::userIsActive($userModel) : true,
                'noWa' => $userModel?->no_wa ?? '',
                'roleLabel' => $roleLabels[$primaryRole] ?? ucfirst($primaryRole),
                'roles' => array_values(array_unique(array_map(static fn (array $r): string => $r['slug'], $userRoles))),
                'roleDetails' => $userRoles,
                'teamIds' => $teamIds,
                'teams' => $userTeams,
                'can' => [
                    'update' => $canManageTeams && $canManageTarget,
                    'assignRole' => $canAssignRoles && $canManageTarget,
                    'delete' => $canManageTeams && $userModel !== null && $actor->id !== $userModel->id && TeamPolicy::canManageTargetMember($actor, $userModel),
                ],
            ]);
        });

        $filteredMembers = $members->filter(function (array $member) use ($search, $roleFilter, $teamFilter, $statusFilter): bool {
            if ($roleFilter !== 'all' && ! in_array($roleFilter, (array) ($member['roles'] ?? []), true)) {
                return false;
            }
            if ($teamFilter !== 'all' && ! in_array($teamFilter, (array) ($member['teamIds'] ?? []), true)) {
                return false;
            }
            if ($statusFilter === 'active' && ! ($member['isActive'] ?? true)) {
                return false;
            }
            if ($statusFilter === 'inactive' && ($member['isActive'] ?? true)) {
                return false;
            }
            if ($search !== '') {
                $q = mb_strtolower($search);
                $inName = str_contains(mb_strtolower((string) ($member['name'] ?? '')), $q);
                $inUsername = str_contains(mb_strtolower((string) ($member['username'] ?? '')), $q);
                $inEmail = str_contains(mb_strtolower((string) ($member['email'] ?? '')), $q);
                if (! $inName && ! $inUsername && ! $inEmail) {
                    return false;
                }
            }

            return true;
        })->values()->all();

        $teamsPayload = [];
        $totalTeams = 0;
        $activeTeams = 0;
        if (Schema::hasTable('teams')) {
            $totalTeams = Team::query()->count();
            $activeTeams = Team::query()->where('is_active', true)->count();

            $teamsQuery = Team::query()->with(['lead', 'members']);

            if ($statusFilter === 'active') {
                $teamsQuery->where('is_active', true);
            } elseif ($statusFilter === 'inactive') {
                $teamsQuery->where('is_active', false);
            }

            if ($search !== '') {
                $teamsQuery->where(function ($q) use ($search): void {
                    $q->where('name', 'like', "%{$search}%")
                        ->orWhere('code', 'like', "%{$search}%")
                        ->orWhere('description', 'like', "%{$search}%");
                });
            }

            $teamsPayload = $teamsQuery->orderBy('name')->get()->map(function (Team $team) use ($roleLabels, $canManageTeams): array {
                return [
                    'id' => (string) $team->id,
                    'name' => (string) $team->name,
                    'slug' => (string) $team->slug,
                    'code' => $team->code,
                    'description' => $team->description,
                    'isActive' => (bool) $team->is_active,
                    'leadUserId' => $team->lead_user_id ? (string) $team->lead_user_id : null,
                    'leadName' => $team->lead?->name,
                    'membersCount' => $team->members->count(),
                    'members' => $team->members->map(function (User $m) use ($roleLabels): array {
                        $r = (string) ($m->role ?: $m->primary_role ?: 'creator');

                        return [
                            'id' => (string) $m->id,
                            'name' => (string) $m->name,
                            'username' => (string) ($m->username ?? ''),
                            'email' => (string) $m->email,
                            'avatar' => $m->avatar ?: 'https://ui-avatars.com/api/?name='.urlencode($m->name).'&background=1546D8&color=fff&size=128&bold=true',
                            'role' => $r,
                            'roleLabel' => $roleLabels[$r] ?? ucfirst($r),
                            'teamRole' => (string) ($m->pivot->team_role ?? 'member'),
                        ];
                    })->values()->all(),
                    'can' => [
                        'update' => $canManageTeams,
                        'delete' => $canManageTeams,
                        'manageMembers' => $canManageTeams,
                    ],
                ];
            })->all();
        }

        $allMembers = $members->map(static fn (array $member): array => [
            'id' => (string) ($member['id'] ?? ''),
            'name' => (string) ($member['name'] ?? ''),
            'username' => (string) ($member['username'] ?? ''),
            'email' => (string) ($member['email'] ?? ''),
            'roleLabel' => (string) ($member['roleLabel'] ?? ''),
            'primaryRole' => (string) ($member['primaryRole'] ?? 'creator'),
        ])->values()->all();

        $stats = [
            'totalMembers' => $members->count(),
            'activeMembers' => $members->filter(static fn (array $member): bool => (bool) ($member['isActive'] ?? true))->count(),
            'totalTeams' => $totalTeams,
            'activeTeams' => $activeTeams,
            'overloadedMembers' => $members->filter(static fn (array $member): bool => (int) ($member['effortHours'] ?? 0) > (int) ($member['capacityHours'] ?? 40))->count(),
            'overdueTasks' => (int) $members->sum(static fn (array $member): int => (int) ($member['overdueTasks'] ?? 0)),
        ];

        return Inertia::render('Team/Index', [
            'team' => $filteredMembers,
            'allMembers' => $allMembers,
            'stats' => $stats,
            'teams' => $teamsPayload,
            'roles' => $this->resolveRoleOptions($actor),
            'contentItems' => $state['contentItems'],
            'haloApuStatus' => WorkspaceV3Controller::resolveHaloApuSettingsPayload(),
            'filters' => [
                'search' => $search,
                'role' => $roleFilter,
                'team_id' => $teamFilter,
                'status' => $statusFilter,
                'tab' => $tab,
            ],
        ]);
    }

    /**
     * Update team metadata, lead, or member roster (`PATCH /teams/{team}`).
     */
    public function update(UpdateTeamRequest $request, Team $team): RedirectResponse
    {
        $validated = $request->validated();

        DB::transaction(function () use ($validated, $request, $team): void {
            $team->update([
                'name' => $validated['name'],
                'slug' => Team::generateUniqueSlug($validated['name'], $team->id),
                'code' => $validated['code'] ?? null,
                'description' => $validated['description'] ?? null,
                'lead_user_id' => $validated['lead_user_id'] ?? null,
                'is_active' => $request->has('is_active') ? $request->boolean('is_active') : $team->is_active,
            ]);

            if (array_key_exists('member_ids', $validated)) {
                $this->syncInitialMembers(
                    $team,
                    array_map('intval', (array) ($validated['member_ids'] ?? [])),
                    isset($validated['lead_user_id']) ? (int) $validated['lead_user_id'] : null,
                    replaceExisting: true
                );
            } elseif (! empty($validated['lead_user_id'])) {
                $this->ensureLeadInPivot($team, (int) $validated['lead_user_id']);
            }
        });

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Tim Diperbarui',
            sprintf('Perubahan pada tim "%s" telah disimpan.', $team->name)
        );

        return back();
    }

    /**
     * Delete a team without deleting user accounts (`DELETE /teams/{team}`).
     */
    public function destroy(Request $request, Team $team): RedirectResponse
    {
        Gate::authorize('delete', $team);

        $name = $team->name;
        DB::transaction(static function () use ($team): void {
            $team->members()->detach();
            $team->delete();
        });

        WorkspaceV3Controller::flashToast(
            $request,
            'info',
            'Tim Dihapus',
            sprintf('Tim "%s" dihapus. Akun anggota tetap aman.', $name)
        );

        return back();
    }

    /**
     * Attach or update a user inside a team (`POST /teams/{team}/members`).
     */
    public function attachMember(SyncTeamMemberRequest $request, Team $team): RedirectResponse
    {
        Gate::authorize('manageMembers', $team);

        $validated = $request->validated();
        $userId = (int) $validated['user_id'];
        $teamRole = (string) $validated['team_role'];

        DB::transaction(function () use ($team, $userId, $teamRole): void {
            $exists = $team->members()->where('users.id', $userId)->exists();
            if ($exists) {
                $team->members()->updateExistingPivot($userId, ['team_role' => $teamRole]);
            } else {
                $team->members()->attach($userId, [
                    'team_role' => $teamRole,
                    'joined_at' => now(),
                ]);
            }

            if ($teamRole === 'lead') {
                $this->ensureLeadInPivot($team, $userId);
                $team->update(['lead_user_id' => $userId]);
            }
        });

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Anggota Tim Diperbarui',
            sprintf('Personel berhasil ditempatkan di tim "%s".', $team->name)
        );

        return back();
    }

    /**
     * Update a team member's team role (`PATCH /teams/{team}/members/{user}`).
     */
    public function updateMember(SyncTeamMemberRequest $request, Team $team, User $user): RedirectResponse
    {
        Gate::authorize('manageMembers', $team);

        if (! $team->members()->where('users.id', $user->id)->exists()) {
            throw ValidationException::withMessages([
                'user_id' => 'Personel tersebut belum tergabung di tim ini.',
            ]);
        }

        $teamRole = (string) $request->validated('team_role');

        DB::transaction(function () use ($team, $user, $teamRole): void {
            $team->members()->updateExistingPivot($user->id, ['team_role' => $teamRole]);
            if ($teamRole === 'lead') {
                $this->ensureLeadInPivot($team, $user->id);
                $team->update(['lead_user_id' => $user->id]);
            } elseif ($team->lead_user_id === $user->id) {
                $team->update(['lead_user_id' => null]);
            }
        });

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Peran Tim Diperbarui',
            sprintf('Peran %s di tim "%s" diubah menjadi %s.', $user->name, $team->name, $teamRole)
        );

        return back();
    }

    /**
     * Remove a user from a team (`DELETE /teams/{team}/members/{user}`).
     */
    public function detachMember(Request $request, Team $team, User $user): RedirectResponse
    {
        Gate::authorize('manageMembers', $team);

        DB::transaction(static function () use ($team, $user): void {
            $team->members()->detach($user->id);
            if ($team->lead_user_id === $user->id) {
                $team->update(['lead_user_id' => null]);
            }
        });

        WorkspaceV3Controller::flashToast(
            $request,
            'info',
            'Anggota Dikeluarkan',
            sprintf('%s dikeluarkan dari tim "%s".', $user->name, $team->name)
        );

        return back();
    }

    /**
     * @param  list<int>  $memberIds
     */
    private function syncInitialMembers(Team $team, array $memberIds, ?int $leadUserId, bool $replaceExisting = false): void
    {
        $existingRoles = $replaceExisting
            ? $team->members()->pluck('team_user.team_role', 'users.id')->all()
            : [];

        $payload = [];
        foreach ($memberIds as $memberId) {
            if ($memberId <= 0) {
                continue;
            }
            $payload[$memberId] = [
                'team_role' => ($leadUserId !== null && $memberId === $leadUserId)
                    ? 'lead'
                    : (string) ($existingRoles[$memberId] ?? 'member'),
                'joined_at' => now(),
            ];
        }

        if ($leadUserId !== null && $leadUserId > 0) {
            $payload[$leadUserId] = [
                'team_role' => 'lead',
                'joined_at' => now(),
            ];
        }

        if ($replaceExisting) {
            $team->members()->sync($payload);
        } elseif ($payload !== []) {
            $team->members()->syncWithoutDetaching($payload);
        }
    }

    private function ensureLeadInPivot(Team $team, int $leadUserId): void
    {
        $team->members()
            ->where('users.id', '!=', $leadUserId)
            ->wherePivot('team_role', 'lead')
            ->get()
            ->each(static function (User $oldLead) use ($team): void {
                $team->members()->updateExistingPivot($oldLead->id, ['team_role' => 'member']);
            });

        if ($team->members()->where('users.id', $leadUserId)->exists()) {
            $team->members()->updateExistingPivot($leadUserId, ['team_role' => 'lead']);
        } else {
            $team->members()->attach($leadUserId, ['team_role' => 'lead', 'joined_at' => now()]);
        }
    }

    /**
     * @return array<string, string>
     */
    private function resolveRoleLabelMap(): array
    {
        if (Schema::hasTable('roles')) {
            $rows = DB::table('roles')->get(['slug', 'name']);
            if ($rows->isNotEmpty()) {
                return $rows->pluck('name', 'slug')->map(static fn ($v): string => (string) $v)->all();
            }
        }

        return [
            'admin' => 'Administrator',
            'manager' => 'Kepala HUMAS',
            'planner' => 'Content Planner',
            'creator' => 'Creator / Designer',
            'viewer' => 'Pemantau Eksekutif',
        ];
    }

    /**
     * @return list<array{id: int, slug: string, name: string, isSystem: bool, isSuperAdmin: bool, level: int, assignable: bool}>
     */
    private function resolveRoleOptions(User $actor): array
    {
        if (Schema::hasTable('roles')) {
            $rows = DB::table('roles')
                ->orderByDesc('level')
                ->orderBy('id')
                ->get(['id', 'slug', 'name', 'is_system', 'is_super_admin', 'level']);

            if ($rows->isNotEmpty()) {
                return $rows->map(static fn ($r): array => [
                    'id' => (int) $r->id,
                    'slug' => (string) $r->slug,
                    'name' => (string) $r->name,
                    'isSystem' => (bool) $r->is_system,
                    'isSuperAdmin' => (bool) $r->is_super_admin,
                    'level' => (int) $r->level,
                    'assignable' => TeamPolicy::canAssignRoleSlugs($actor, [(string) $r->slug]),
                ])->values()->all();
            }
        }

        $defaults = [
            ['id' => 1, 'slug' => 'admin', 'name' => 'Administrator', 'level' => 100, 'isSuperAdmin' => true],
            ['id' => 2, 'slug' => 'manager', 'name' => 'Kepala HUMAS', 'level' => 80, 'isSuperAdmin' => false],
            ['id' => 3, 'slug' => 'planner', 'name' => 'Content Planner', 'level' => 50, 'isSuperAdmin' => false],
            ['id' => 4, 'slug' => 'creator', 'name' => 'Creator / Designer', 'level' => 40, 'isSuperAdmin' => false],
            ['id' => 5, 'slug' => 'viewer', 'name' => 'Pemantau Eksekutif', 'level' => 10, 'isSuperAdmin' => false],
        ];

        return array_map(static fn (array $r): array => [
            'id' => $r['id'],
            'slug' => $r['slug'],
            'name' => $r['name'],
            'isSystem' => true,
            'isSuperAdmin' => $r['isSuperAdmin'],
            'level' => $r['level'],
            'assignable' => TeamPolicy::canAssignRoleSlugs($actor, [$r['slug']]),
        ], $defaults);
    }
}
