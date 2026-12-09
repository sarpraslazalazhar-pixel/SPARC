<?php

namespace App\Http\Controllers;

use App\Http\Requests\Rbac\StoreRoleRequest;
use App\Http\Requests\Rbac\SyncRolePermissionsRequest;
use App\Http\Requests\Rbac\UpdateRoleRequest;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\RbacService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class RoleController extends Controller
{
    /**
     * Display the Roles & Permissions management screen (`GET /roles`).
     */
    public function index(Request $request): Response
    {
        Gate::authorize('viewAny', Role::class);
        RbacService::ensureSeeded();

        /** @var User $actor */
        $actor = $request->user();
        $search = trim((string) $request->query('search', ''));
        $allKeys = RbacService::matrix()['allPermissionKeys'];

        $rolesQuery = Role::query()
            ->with(['permissions:id,key'])
            ->withCount('users')
            ->orderByDesc('level')
            ->orderBy('id');

        $allRoles = $rolesQuery->get();

        $filteredRoles = $search === ''
            ? $allRoles
            : $allRoles->filter(static function (Role $role) use ($search): bool {
                $needle = mb_strtolower($search);

                return str_contains(mb_strtolower($role->name), $needle)
                    || str_contains(mb_strtolower($role->slug), $needle)
                    || str_contains(mb_strtolower((string) ($role->description ?? '')), $needle);
            });

        $rolesPayload = $filteredRoles->map(static function (Role $role) use ($actor, $allKeys): array {
            $permKeys = $role->is_super_admin
                ? $allKeys
                : $role->permissions->pluck('key')->map(static fn ($k): string => (string) $k)->values()->all();

            return [
                'id' => (int) $role->id,
                'slug' => (string) $role->slug,
                'name' => (string) $role->name,
                'description' => $role->description !== null ? (string) $role->description : null,
                'isSystem' => (bool) $role->is_system,
                'isSuperAdmin' => (bool) $role->is_super_admin,
                'level' => (int) $role->level,
                'usersCount' => (int) $role->users_count,
                'permissions' => $permKeys,
                'can' => [
                    'update' => Gate::forUser($actor)->allows('update', $role),
                    'delete' => Gate::forUser($actor)->allows('delete', $role),
                    'syncPermissions' => Gate::forUser($actor)->allows('syncPermissions', $role),
                ],
            ];
        })->values()->all();

        $actorIsSuperAdmin = $actor->isSuperAdmin();
        $actorLevel = $actor->highestRoleLevel();

        $assignableRoles = $allRoles
            ->filter(static fn (Role $role): bool => $actorIsSuperAdmin || (! $role->is_super_admin && (int) $role->level < $actorLevel))
            ->map(static fn (Role $role): array => [
                'id' => (int) $role->id,
                'slug' => (string) $role->slug,
                'name' => (string) $role->name,
                'isSystem' => (bool) $role->is_system,
                'isSuperAdmin' => (bool) $role->is_super_admin,
                'level' => (int) $role->level,
            ])
            ->values()
            ->all();

        $userColumns = ['id', 'name', 'email', 'avatar', 'role', 'primary_role'];
        if (Schema::hasColumn('users', 'is_active')) {
            $userColumns[] = 'is_active';
        }

        $users = User::query()
            ->with(['roles:id,slug,name,is_system,is_super_admin,level'])
            ->orderBy('id')
            ->get($userColumns);

        $usersSummary = $users->map(static function (User $user) use ($actor): array {
            $resolvedRoles = RbacService::resolveUserRoles($user);
            $primary = RbacService::primaryRoleForUser($user);

            return [
                'id' => (string) $user->id,
                'name' => (string) $user->name,
                'email' => (string) $user->email,
                'avatar' => $user->avatar ?: 'https://ui-avatars.com/api/?name='.urlencode((string) $user->name).'&background=1546D8&color=fff&size=128&bold=true',
                'isActive' => RbacService::isUserActive($user),
                'primaryRole' => $primary['slug'] ?? 'viewer',
                'roles' => array_map(static fn (array $r): array => [
                    'id' => $r['id'],
                    'slug' => $r['slug'],
                    'name' => $r['name'],
                    'isSystem' => $r['isSystem'],
                ], $resolvedRoles),
                'canAssignRole' => Gate::forUser($actor)->allows('updateRole', [$user, []]),
            ];
        })->values()->all();

        return Inertia::render('Roles/Index', [
            'roles' => $rolesPayload,
            'permissionGroups' => RbacService::groupedPermissions(),
            'usersSummary' => $usersSummary,
            'assignableRoles' => $assignableRoles,
            'filters' => [
                'search' => $search,
            ],
        ]);
    }

    /**
     * Create a new custom RBAC role (`POST /roles`).
     */
    public function store(StoreRoleRequest $request): RedirectResponse
    {
        $validated = $request->validated();
        $slug = ! empty($validated['slug'])
            ? strtolower(trim((string) $validated['slug']))
            : $this->uniqueSlug((string) $validated['name']);

        /** @var User $actor */
        $actor = $request->user();
        $defaultLevel = $actor->isSuperAdmin() ? 30 : min(30, max(1, $actor->highestRoleLevel() - 1));

        $role = Role::query()->create([
            'slug' => $slug,
            'name' => trim((string) $validated['name']),
            'description' => isset($validated['description']) ? trim((string) $validated['description']) ?: null : null,
            'is_system' => false,
            'is_super_admin' => false,
            'level' => (int) ($validated['level'] ?? $defaultLevel),
        ]);

        if (! empty($validated['permissions']) && is_array($validated['permissions'])) {
            $requestedKeys = array_values(array_unique(array_map('strval', $validated['permissions'])));
            if (! $actor->isSuperAdmin()) {
                $requestedKeys = array_values(array_intersect($requestedKeys, $actor->allPermissionKeys()));
            }
            $permIds = Permission::query()
                ->whereIn('key', $requestedKeys)
                ->pluck('id')
                ->all();
            $role->permissions()->sync($permIds);
        }

        RbacService::flushCache();

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Peran Baru Dibuat',
            sprintf('Peran "%s" (%s) siap digunakan dan diatur izinnya.', $role->name, $role->slug)
        );

        return back();
    }

    /**
     * Update an existing role's metadata (`PATCH /roles/{role}`).
     */
    public function update(UpdateRoleRequest $request, Role $role): RedirectResponse
    {
        $validated = $request->validated();

        $updates = [
            'name' => trim((string) $validated['name']),
            'description' => array_key_exists('description', $validated)
                ? (trim((string) ($validated['description'] ?? '')) ?: null)
                : $role->description,
        ];

        if (! $role->is_super_admin && ! $role->is_system && isset($validated['level'])) {
            $updates['level'] = (int) $validated['level'];
        }

        $role->update($updates);
        RbacService::flushCache();

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Peran Diperbarui',
            sprintf('Detail peran "%s" berhasil disimpan.', $role->name)
        );

        return back();
    }

    /**
     * Synchronize the permission matrix for a role (`PUT /roles/{role}/permissions`).
     */
    public function syncPermissions(SyncRolePermissionsRequest $request, Role $role): RedirectResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $validated = $request->validated();
        $keys = array_values(array_unique(array_map('strval', $validated['permissions'] ?? [])));

        if (! $actor->isSuperAdmin()) {
            $keys = array_values(array_intersect($keys, $actor->allPermissionKeys()));
        }

        $permissionIds = Permission::query()
            ->whereIn('key', $keys)
            ->pluck('id')
            ->all();

        $role->permissions()->sync($permissionIds);
        RbacService::flushCache();

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Matriks Izin Disimpan',
            sprintf('%d izin aktif untuk peran "%s" telah diperbarui.', count($permissionIds), $role->name)
        );

        return back();
    }

    /**
     * Delete a custom role (`DELETE /roles/{role}`).
     */
    public function destroy(Request $request, Role $role): RedirectResponse
    {
        $actor = $request->user();

        if (
            $request->header('X-Inertia')
            && ! $role->is_system
            && $role->users()->exists()
            && $actor instanceof User
            && $actor->hasPermission('roles.manage')
            && ($actor->isSuperAdmin() || (! $role->is_super_admin && (int) $role->level < $actor->highestRoleLevel()))
        ) {
            throw ValidationException::withMessages([
                'role' => sprintf('Peran "%s" masih digunakan oleh anggota tim. Pindahkan anggota ke peran lain terlebih dahulu.', $role->name),
            ]);
        }

        Gate::authorize('delete', $role);

        $roleName = $role->name;
        $role->delete();
        RbacService::flushCache();

        WorkspaceV3Controller::flashToast(
            $request,
            'info',
            'Peran Dihapus',
            sprintf('Peran "%s" telah dihapus dari sistem.', $roleName)
        );

        return back();
    }

    private function uniqueSlug(string $name): string
    {
        $base = Str::slug($name, '_') ?: 'custom_role';
        if ($base === 'all') {
            $base = 'custom_all';
        }

        $candidate = $base;
        $suffix = 2;
        while (Role::query()->where('slug', $candidate)->exists()) {
            $candidate = $base.'_'.$suffix;
            $suffix++;
        }

        return $candidate;
    }
}
