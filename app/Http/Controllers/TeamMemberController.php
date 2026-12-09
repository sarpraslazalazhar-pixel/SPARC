<?php

namespace App\Http\Controllers;

use App\Http\Requests\Team\StoreTeamMemberRequest;
use App\Http\Requests\Team\UpdateTeamMemberRequest;
use App\Http\Requests\Team\UpdateTeamMemberRoleRequest;
use App\Models\User;
use App\Policies\TeamPolicy;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;

class TeamMemberController extends Controller
{
    /**
     * Invite/create a new HUMAS team member (`POST /team/invite`).
     */
    public function store(StoreTeamMemberRequest $request): RedirectResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $validated = $request->validated();
        $roleSlugs = $request->resolvedRoleSlugs();

        if (! TeamPolicy::canAssignRoleSlugs($actor, $roleSlugs)) {
            abort(403, 'Anda tidak memiliki izin menetapkan peran setara atau lebih tinggi dari peran Anda.');
        }

        $primaryRole = $roleSlugs[0] ?? 'creator';
        $rawPassword = (string) $validated['password'];
        $resolvedUsername = strtolower(trim((string) $validated['username']));

        $user = DB::transaction(function () use ($validated, $request, $rawPassword, $primaryRole, $roleSlugs, $resolvedUsername): User {
            $member = new User([
                'name' => $validated['name'],
                'username' => $resolvedUsername,
                'email' => $validated['email'],
                'no_wa' => $validated['no_wa'] ?? null,
                'password' => Hash::make($rawPassword),
                'capacity_hours' => (int) ($validated['capacity_hours'] ?? 30),
                'avatar' => 'https://ui-avatars.com/api/?name='.urlencode($validated['name']).'&background=1546D8&color=fff&size=128&bold=true',
            ]);
            $member->role = $primaryRole;
            $member->primary_role = $primaryRole;
            if (Schema::hasColumn('users', 'is_active')) {
                $member->is_active = $request->has('is_active') ? $request->boolean('is_active') : true;
            }
            $member->save();

            $this->syncRolesOnUser($member, $roleSlugs, $primaryRole);

            if (! empty($validated['team_ids']) && Schema::hasTable('team_user')) {
                $syncData = [];
                foreach (array_map('intval', $validated['team_ids']) as $teamId) {
                    $syncData[$teamId] = ['team_role' => 'member', 'joined_at' => now()];
                }
                $member->teams()->sync($syncData);
            }

            return $member;
        });

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Personel Berhasil Ditambahkan',
            sprintf('Akun personel untuk %s (%s) telah resmi aktif di database SPARC.', $user->name, $user->email)
        );

        return back();
    }

    /**
     * Update member profile, active state, team assignments, and optionally roles (`PATCH /team/{user}`).
     */
    public function update(UpdateTeamMemberRequest $request, User $user): RedirectResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $validated = $request->validated();

        if ($request->has('is_active') && ! $request->boolean('is_active')) {
            if ($actor->id === $user->id) {
                throw ValidationException::withMessages([
                    'is_active' => 'Anda tidak dapat menonaktifkan akun Anda sendiri.',
                ]);
            }

            if (TeamPolicy::userIsSuperAdmin($user) && TeamPolicy::activeAdminCount() <= 1) {
                throw ValidationException::withMessages([
                    'is_active' => 'Administrator aktif terakhir tidak dapat dinonaktifkan.',
                ]);
            }
        }

        $requestedRoles = $request->resolvedRoleSlugs();
        $rolesChanged = false;
        if ($requestedRoles !== null) {
            $currentRoles = method_exists($user, 'roles') && Schema::hasTable('role_user')
                ? $user->roles()->pluck('slug')->map(static fn ($s): string => (string) $s)->all()
                : [];
            if ($currentRoles === []) {
                $currentRoles = [(string) ($user->role ?: $user->primary_role ?: 'creator')];
            }

            $normalizedCurrent = array_values(array_unique($currentRoles));
            $normalizedRequested = array_values(array_unique($requestedRoles));
            sort($normalizedCurrent);
            sort($normalizedRequested);
            $rolesChanged = $normalizedRequested !== $normalizedCurrent;

            if ($rolesChanged) {
                if (! TeamPolicy::userHasPermission($actor, 'users.assign_role')) {
                    abort(403, 'Anda tidak memiliki izin mengubah peran anggota.');
                }
                $this->guardRoleAssignment($actor, $user, $requestedRoles);
            }
        }

        DB::transaction(function () use ($validated, $request, $user, $requestedRoles, $rolesChanged): void {
            $user->name = $validated['name'];
            $user->username = strtolower(trim((string) $validated['username']));
            $user->email = $validated['email'];
            if (array_key_exists('no_wa', $validated)) {
                $user->no_wa = $validated['no_wa'] ?: null;
            }
            if (isset($validated['capacity_hours'])) {
                $user->capacity_hours = (int) $validated['capacity_hours'];
            }
            if ($request->has('is_active') && Schema::hasColumn('users', 'is_active')) {
                $user->is_active = $request->boolean('is_active');
            }
            $user->save();

            if ($rolesChanged && $requestedRoles !== null) {
                $primary = $requestedRoles[0] ?? 'creator';
                $this->syncRolesOnUser($user, $requestedRoles, $primary);
            }

            if (array_key_exists('team_ids', $validated) && Schema::hasTable('team_user')) {
                $existingPivots = $user->teams()->pluck('team_user.team_role', 'teams.id')->all();
                $syncData = [];
                foreach (array_map('intval', (array) ($validated['team_ids'] ?? [])) as $teamId) {
                    $syncData[$teamId] = [
                        'team_role' => (string) ($existingPivots[$teamId] ?? 'member'),
                        'joined_at' => now(),
                    ];
                }
                $user->teams()->sync($syncData);
            }
        });

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Profil Personel Diperbarui',
            sprintf('Data %s berhasil diperbarui.', $user->name)
        );

        return back();
    }

    /**
     * Update a team member's role(s) (`PATCH /team/{id}/role`).
     */
    public function updateRole(UpdateTeamMemberRoleRequest $request, string $id): RedirectResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $user = User::findOrFail($id);
        $roleSlugs = $request->resolvedRoleSlugs();

        $this->guardRoleAssignment($actor, $user, $roleSlugs);

        $primaryRole = $roleSlugs[0] ?? 'creator';
        $this->syncRolesOnUser($user, $roleSlugs, $primaryRole);

        $roleLabel = $this->resolveRoleDisplayName($primaryRole);

        WorkspaceV3Controller::flashToast(
            $request,
            'success',
            'Peran Diperbarui',
            sprintf('Peran %s berhasil diubah ke %s.', $user->name, $roleLabel)
        );

        return back();
    }

    /**
     * Remove a member from HUMAS team (`DELETE /team/{id}`).
     */
    public function destroy(Request $request, string $id): RedirectResponse
    {
        /** @var User|null $actor */
        $actor = $request->user();
        if ($actor === null || ! TeamPolicy::userHasPermission($actor, 'teams.manage')) {
            abort(403, 'Hanya pengelola tim atau Administrator yang dapat menghapus anggota tim.');
        }

        if ((string) $actor->id === (string) $id) {
            WorkspaceV3Controller::flashToast($request, 'error', 'Tindakan Ditolak', 'Anda tidak dapat menghapus akun Anda sendiri.');

            return back();
        }

        $user = User::findOrFail($id);

        if (! TeamPolicy::canManageTargetMember($actor, $user)) {
            abort(403, 'Anda tidak memiliki izin menghapus personel dengan peran setara atau lebih tinggi.');
        }

        if (TeamPolicy::userIsSuperAdmin($user) && TeamPolicy::activeAdminCount() <= 1) {
            WorkspaceV3Controller::flashToast($request, 'error', 'Tindakan Ditolak', 'Administrator aktif terakhir tidak dapat dihapus.');

            throw ValidationException::withMessages([
                'member' => 'Administrator aktif terakhir tidak dapat dihapus.',
            ]);
        }

        $name = $user->name;

        DB::transaction(static function () use ($user): void {
            if (Schema::hasTable('team_user')) {
                $user->teams()->detach();
            }
            if (Schema::hasTable('teams')) {
                DB::table('teams')->where('lead_user_id', $user->id)->update(['lead_user_id' => null]);
            }
            if (method_exists($user, 'roles') && Schema::hasTable('role_user')) {
                $user->roles()->detach();
            }
            $user->delete();
        });

        WorkspaceV3Controller::flashToast(
            $request,
            'info',
            'Personel Dihapus',
            sprintf('%s telah dihapus dari direktori tim HUMAS.', $name)
        );

        return back();
    }

    /**
     * Enforce privilege-escalation, self-demotion, and last-admin lockout protection.
     *
     * @param  list<string>  $roleSlugs
     */
    private function guardRoleAssignment(User $actor, User $target, array $roleSlugs): void
    {
        if (! TeamPolicy::canAssignRoleSlugs($actor, $roleSlugs)) {
            abort(403, 'Anda tidak memiliki izin menetapkan peran setara atau lebih tinggi dari peran Anda.');
        }

        $keepsAdmin = $this->containsSuperAdminRole($roleSlugs);

        if ($actor->id === $target->id) {
            if (TeamPolicy::userIsSuperAdmin($actor) && ! $keepsAdmin) {
                throw ValidationException::withMessages([
                    'role' => 'Anda tidak dapat menurunkan peran Administrator milik Anda sendiri.',
                ]);
            }

            if (TeamPolicy::userHasPermission($actor, 'roles.manage') && ! $keepsAdmin && ! $this->rolesRetainPermission($roleSlugs, 'roles.manage')) {
                throw ValidationException::withMessages([
                    'role' => 'Anda tidak dapat mencabut hak kelola peran dari akun Anda sendiri.',
                ]);
            }
        }

        if (TeamPolicy::userIsSuperAdmin($target) && ! $keepsAdmin && TeamPolicy::activeAdminCount() <= 1) {
            throw ValidationException::withMessages([
                'role' => 'Tidak dapat menurunkan Administrator aktif terakhir di workspace.',
            ]);
        }
    }

    /**
     * @param  list<string>  $roleSlugs
     */
    private function rolesRetainPermission(array $roleSlugs, string $permissionKey): bool
    {
        if (! Schema::hasTable('roles') || ! Schema::hasTable('permission_role') || ! Schema::hasTable('permissions')) {
            return false;
        }

        return DB::table('roles')
            ->join('permission_role', 'roles.id', '=', 'permission_role.role_id')
            ->join('permissions', 'permissions.id', '=', 'permission_role.permission_id')
            ->whereIn('roles.slug', $roleSlugs)
            ->where('permissions.key', $permissionKey)
            ->exists();
    }

    /**
     * @param  list<string>  $roleSlugs
     */
    private function containsSuperAdminRole(array $roleSlugs): bool
    {
        if (in_array('admin', $roleSlugs, true)) {
            return true;
        }

        if (Schema::hasTable('roles')) {
            return DB::table('roles')
                ->whereIn('slug', $roleSlugs)
                ->where('is_super_admin', true)
                ->exists();
        }

        return false;
    }

    /**
     * @param  list<string>  $roleSlugs
     */
    private function syncRolesOnUser(User $user, array $roleSlugs, string $primaryRole): void
    {
        $user->role = $primaryRole;
        $user->primary_role = $primaryRole;
        $user->save();

        if (method_exists($user, 'syncRbacRoles') && Schema::hasTable('roles')) {
            $roleIds = DB::table('roles')->whereIn('slug', $roleSlugs)->pluck('id')->map(static fn ($id): int => (int) $id)->all();
            if ($roleIds !== []) {
                $user->syncRbacRoles($roleIds, $primaryRole);
            }
        } elseif (method_exists($user, 'roles') && Schema::hasTable('roles') && Schema::hasTable('role_user')) {
            $roleIds = DB::table('roles')->whereIn('slug', $roleSlugs)->pluck('id')->map(static fn ($id): int => (int) $id)->all();
            if ($roleIds !== []) {
                $user->roles()->sync($roleIds);
            }
        }

        $rbacService = 'App\\Services\\RbacService';
        if (class_exists($rbacService) && method_exists($rbacService, 'flushCache')) {
            $rbacService::flushCache();
        }
    }

    private function resolveRoleDisplayName(string $slug): string
    {
        if (Schema::hasTable('roles')) {
            $name = DB::table('roles')->where('slug', $slug)->value('name');
            if (is_string($name) && $name !== '') {
                return $name;
            }
        }

        return WorkspaceV3Controller::rolePersonas()[$slug]['roleLabel'] ?? ucfirst($slug);
    }
}
