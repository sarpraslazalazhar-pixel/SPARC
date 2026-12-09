<?php

namespace App\Policies;

use App\Models\Team;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class TeamPolicy
{
    /**
     * Fallback permission matrix aligned with the locked RBAC specification
     * when dynamic Role/User methods are not yet hydrated.
     *
     * @var array<string, list<string>>
     */
    private const ROLE_PERMISSIONS_FALLBACK = [
        'admin' => ['*'],
        'manager' => ['teams.view', 'teams.workload', 'teams.manage', 'users.assign_role', 'roles.view', 'integrations.view', 'tickets.manage'],
        'planner' => ['teams.view', 'teams.workload', 'tickets.manage'],
        'creator' => ['teams.view'],
        'viewer' => [],
    ];

    private const ROLE_LEVELS_FALLBACK = [
        'admin' => 100,
        'manager' => 80,
        'planner' => 50,
        'creator' => 40,
        'viewer' => 10,
    ];

    public function viewAny(User $user): bool
    {
        return self::userHasPermission($user, 'teams.view');
    }

    public function view(User $user, Team $team): bool
    {
        return self::userHasPermission($user, 'teams.view');
    }

    public function create(User $user): bool
    {
        return self::userHasPermission($user, 'teams.manage');
    }

    public function update(User $user, Team $team): bool
    {
        return self::userHasPermission($user, 'teams.manage');
    }

    public function delete(User $user, Team $team): bool
    {
        return self::userHasPermission($user, 'teams.manage');
    }

    public function manageMembers(User $user, Team $team): bool
    {
        return self::userHasPermission($user, 'teams.manage');
    }

    public static function userIsActive(User $user): bool
    {
        return (bool) ($user->is_active ?? true);
    }

    public static function userIsSuperAdmin(User $user): bool
    {
        if (! self::userIsActive($user)) {
            return false;
        }

        if (method_exists($user, 'isSuperAdmin')) {
            return (bool) $user->isSuperAdmin();
        }

        $role = (string) ($user->role ?: $user->primary_role ?: '');

        return $role === 'admin';
    }

    public static function userHasPermission(User $user, string $permission): bool
    {
        if (! self::userIsActive($user)) {
            return false;
        }

        if (self::userIsSuperAdmin($user)) {
            return true;
        }

        if (method_exists($user, 'hasPermission')) {
            return (bool) $user->hasPermission($permission);
        }

        $role = (string) ($user->role ?: $user->primary_role ?: '');
        $perms = self::ROLE_PERMISSIONS_FALLBACK[$role] ?? [];

        return in_array('*', $perms, true) || in_array($permission, $perms, true);
    }

    public static function userHighestLevel(User $user): int
    {
        if (method_exists($user, 'highestRoleLevel')) {
            return (int) $user->highestRoleLevel();
        }

        $role = (string) ($user->role ?: $user->primary_role ?: '');

        return self::ROLE_LEVELS_FALLBACK[$role] ?? 0;
    }

    /**
     * Determine whether actor may edit/delete/reassign target user without privilege escalation.
     */
    public static function canManageTargetMember(User $actor, User $target): bool
    {
        if (! self::userIsActive($actor)) {
            return false;
        }

        if (self::userIsSuperAdmin($actor)) {
            return true;
        }

        if (self::userIsSuperAdmin($target)) {
            return false;
        }

        return self::userHighestLevel($target) < self::userHighestLevel($actor);
    }

    /**
     * Determine whether actor may assign all requested role slugs without privilege escalation.
     *
     * @param  list<string>  $roleSlugs
     */
    public static function canAssignRoleSlugs(User $actor, array $roleSlugs): bool
    {
        if (! self::userIsActive($actor)) {
            return false;
        }

        if (self::userIsSuperAdmin($actor)) {
            return true;
        }

        $actorLevel = self::userHighestLevel($actor);

        if (Schema::hasTable('roles')) {
            $roles = DB::table('roles')
                ->whereIn('slug', $roleSlugs)
                ->get(['slug', 'is_super_admin', 'level']);

            foreach ($roles as $role) {
                if ((bool) $role->is_super_admin || $role->slug === 'admin' || (int) $role->level >= $actorLevel) {
                    return false;
                }
            }

            return true;
        }

        foreach ($roleSlugs as $slug) {
            $level = self::ROLE_LEVELS_FALLBACK[$slug] ?? 999;
            if ($slug === 'admin' || $level >= $actorLevel) {
                return false;
            }
        }

        return true;
    }

    /**
     * Return all valid role slugs from RBAC roles table or fallback defaults.
     *
     * @return list<string>
     */
    public static function validRoleSlugs(): array
    {
        if (Schema::hasTable('roles')) {
            $slugs = DB::table('roles')->orderByDesc('level')->pluck('slug')->map(static fn ($s): string => (string) $s)->all();
            if ($slugs !== []) {
                return $slugs;
            }
        }

        return array_keys(self::ROLE_LEVELS_FALLBACK);
    }

    /**
     * Count active admin / super-admin users to guard against last-admin lockout.
     */
    public static function activeAdminCount(): int
    {
        $hasIsActive = Schema::hasColumn('users', 'is_active');

        if (Schema::hasTable('roles') && Schema::hasTable('role_user')) {
            $query = DB::table('users')
                ->join('role_user', 'users.id', '=', 'role_user.user_id')
                ->join('roles', 'role_user.role_id', '=', 'roles.id')
                ->where(function ($q): void {
                    $q->where('roles.is_super_admin', true)->orWhere('roles.slug', 'admin');
                });

            if ($hasIsActive) {
                $query->where('users.is_active', true);
            }

            $pivotCount = (int) $query->distinct()->count('users.id');
            if ($pivotCount > 0) {
                return $pivotCount;
            }
        }

        $fallback = User::query()->where(function ($q): void {
            $q->where('role', 'admin')->orWhere('primary_role', 'admin');
        });
        if ($hasIsActive) {
            $fallback->where('is_active', true);
        }

        return (int) $fallback->count();
    }

    /**
     * Resolve requested role slugs cleanly from `role_ids`, `roles`, or single `role` input.
     *
     * @param  array<int, mixed>|null  $roleIds
     * @param  array<int, mixed>|null  $roles
     * @param  list<string>|null  $default
     * @return list<string>|null
     */
    public static function resolveRoleSlugsFromInput(
        ?array $roleIds,
        ?array $roles,
        ?string $singleRole,
        ?array $default = null
    ): ?array {
        $cleanIds = array_values(array_filter(array_map('intval', $roleIds ?? [])));
        if ($cleanIds !== [] && Schema::hasTable('roles')) {
            $slugs = DB::table('roles')
                ->whereIn('id', $cleanIds)
                ->orderByDesc('level')
                ->pluck('slug')
                ->map(static fn ($s): string => (string) $s)
                ->all();
            if ($slugs !== []) {
                return array_values(array_unique($slugs));
            }
        }

        $cleanRoles = array_values(array_filter(array_map('strval', $roles ?? [])));
        if (is_string($singleRole) && trim($singleRole) !== '') {
            $cleanRoles = array_values(array_unique([trim($singleRole), ...$cleanRoles]));
        }

        return $cleanRoles !== [] ? $cleanRoles : $default;
    }
}
