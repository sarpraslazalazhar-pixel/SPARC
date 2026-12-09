<?php

namespace App\Policies;

use App\Models\Role;
use App\Models\User;
use App\Services\RbacService;
use Illuminate\Auth\Access\Response;

class UserPolicy
{
    /**
     * Authorize inviting/creating a team member with the requested role slugs.
     *
     * @param  list<string>  $targetRoleSlugs
     */
    public function inviteWithRoles(User $actor, array $targetRoleSlugs = []): Response|bool
    {
        if (! $actor->hasPermission('teams.manage')) {
            return Response::deny('Anda tidak memiliki izin menambahkan anggota tim.');
        }

        if (empty($targetRoleSlugs) || $actor->isSuperAdmin()) {
            return true;
        }

        $actorLevel = $actor->highestRoleLevel();
        $roles = Role::query()->whereIn('slug', $targetRoleSlugs)->get();

        foreach ($roles as $role) {
            if ($role->is_super_admin || (int) $role->level >= $actorLevel) {
                return Response::deny('Anda tidak diizinkan menetapkan peran yang setara atau lebih tinggi dari peran Anda.');
            }
        }

        return true;
    }

    /**
     * Authorize changing a user's roles with anti-escalation, anti-self-demotion, and anti-lockout guards.
     *
     * @param  list<int>  $targetRoleIds
     */
    public function updateRole(User $actor, User $target, array $targetRoleIds = []): Response|bool
    {
        if (! $actor->hasPermission('users.assign_role')) {
            return Response::deny('Anda tidak memiliki izin mengubah peran anggota.');
        }

        $targetIsSuperAdmin = $target->isSuperAdmin();

        if (! $actor->isSuperAdmin()) {
            $actorLevel = $actor->highestRoleLevel();

            if ($targetIsSuperAdmin || $target->highestRoleLevel() >= $actorLevel) {
                return Response::deny('Anda tidak diizinkan mengubah peran anggota dengan level setara atau lebih tinggi.');
            }
        }

        if (empty($targetRoleIds)) {
            return true;
        }

        $requestedRoles = Role::query()->whereIn('id', $targetRoleIds)->get();
        $requestsSuperAdmin = $requestedRoles->contains(static fn (Role $r): bool => (bool) $r->is_super_admin);

        if (! $actor->isSuperAdmin()) {
            $actorLevel = $actor->highestRoleLevel();
            foreach ($requestedRoles as $role) {
                if ($role->is_super_admin || (int) $role->level >= $actorLevel) {
                    return Response::deny('Anda tidak diizinkan menetapkan peran yang setara atau lebih tinggi dari peran Anda.');
                }
            }
        }

        // Prevent self-demotion out of super-admin or role/user management capabilities.
        if ((int) $actor->id === (int) $target->id) {
            if ($targetIsSuperAdmin && ! $requestsSuperAdmin) {
                return Response::deny('Anda tidak dapat menurunkan peran Super Administrator milik Anda sendiri.');
            }

            if ($actor->hasPermission('roles.manage') && ! $requestsSuperAdmin) {
                $retainsRoleAdmin = $requestedRoles->contains(static function (Role $role): bool {
                    return $role->permissions()->where('key', 'roles.manage')->exists();
                });
                if (! $retainsRoleAdmin) {
                    return Response::deny('Anda tidak dapat mencabut hak kelola peran dari akun Anda sendiri.');
                }
            }
        }

        // Prevent removing the last remaining active Super Administrator.
        if ($targetIsSuperAdmin && ! $requestsSuperAdmin) {
            if (RbacService::countSuperAdmins((int) $target->id) < 1) {
                return Response::deny('Sistem wajib memiliki minimal satu Administrator aktif.');
            }
        }

        return true;
    }

    /**
     * Authorize updating a team member's profile/status without privilege escalation.
     */
    public function updateMember(User $actor, User $target): Response|bool
    {
        if (! $actor->hasPermission('teams.manage')) {
            return Response::deny('Anda tidak memiliki izin menyunting data anggota tim.');
        }

        if (! $actor->isSuperAdmin()) {
            if ($target->isSuperAdmin() || $target->highestRoleLevel() >= $actor->highestRoleLevel()) {
                return Response::deny('Anda tidak diizinkan menyunting akun dengan level setara atau lebih tinggi.');
            }
        }

        return true;
    }

    /**
     * Authorize deleting a team member with self-delete, anti-escalation, and last-admin lockout guards.
     */
    public function deleteMember(User $actor, User $target): Response|bool
    {
        if (! $actor->hasPermission('teams.manage')) {
            return Response::deny('Anda tidak memiliki izin menghapus anggota tim.');
        }

        if ((int) $actor->id === (int) $target->id) {
            return Response::deny('Anda tidak dapat menghapus akun Anda sendiri.');
        }

        if (! $actor->isSuperAdmin()) {
            if ($target->isSuperAdmin() || $target->highestRoleLevel() >= $actor->highestRoleLevel()) {
                return Response::deny('Anda tidak diizinkan menghapus akun dengan level setara atau lebih tinggi.');
            }
        }

        if ($target->isSuperAdmin() && RbacService::countSuperAdmins((int) $target->id) < 1) {
            return Response::deny('Administrator terakhir tidak dapat dihapus untuk mencegah terkuncinya sistem.');
        }

        return true;
    }
}
