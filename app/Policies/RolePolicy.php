<?php

namespace App\Policies;

use App\Models\Role;
use App\Models\User;
use Illuminate\Auth\Access\Response;

class RolePolicy
{
    public function viewAny(User $user): bool
    {
        return $user->hasPermission('roles.view');
    }

    public function view(User $user, Role $role): bool
    {
        return $user->hasPermission('roles.view');
    }

    public function create(User $user): bool
    {
        return $user->hasPermission('roles.manage');
    }

    public function update(User $user, Role $role): Response|bool
    {
        if (! $user->hasPermission('roles.manage')) {
            return Response::deny('Anda tidak memiliki izin mengubah peran.');
        }

        if (! $user->isSuperAdmin() && ($role->is_super_admin || (int) $role->level >= $user->highestRoleLevel())) {
            return Response::deny('Anda tidak diizinkan mengubah peran dengan level setara atau lebih tinggi.');
        }

        return true;
    }

    public function syncPermissions(User $user, Role $role): Response|bool
    {
        if (! $user->hasPermission('roles.manage')) {
            return Response::deny('Anda tidak memiliki izin mengatur matriks izin peran.');
        }

        if ($role->is_super_admin) {
            return Response::deny('Izin peran Super Administrator selalu penuh dan tidak dapat dikurangi.');
        }

        if (! $user->isSuperAdmin() && (int) $role->level >= $user->highestRoleLevel()) {
            return Response::deny('Anda tidak diizinkan mengubah izin peran dengan level setara atau lebih tinggi.');
        }

        return true;
    }

    public function delete(User $user, Role $role): Response|bool
    {
        if (! $user->hasPermission('roles.manage')) {
            return Response::deny('Anda tidak memiliki izin menghapus peran.');
        }

        if ($role->is_system) {
            return Response::deny('Peran bawaan sistem tidak dapat dihapus.');
        }

        if (! $user->isSuperAdmin() && ($role->is_super_admin || (int) $role->level >= $user->highestRoleLevel())) {
            return Response::deny('Anda tidak diizinkan menghapus peran dengan level setara atau lebih tinggi.');
        }

        if ($role->users()->exists()) {
            return Response::deny('Peran masih digunakan oleh anggota tim. Pindahkan anggota ke peran lain terlebih dahulu.');
        }

        return true;
    }
}
