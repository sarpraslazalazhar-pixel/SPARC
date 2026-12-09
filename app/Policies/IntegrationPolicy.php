<?php

namespace App\Policies;

use App\Models\Integration;
use App\Models\User;

class IntegrationPolicy
{
    public function viewAny(User $user): bool
    {
        return TeamPolicy::userHasPermission($user, 'integrations.view')
            || TeamPolicy::userHasPermission($user, 'settings.manage');
    }

    public function view(User $user, Integration $integration): bool
    {
        return $this->viewAny($user);
    }

    public function create(User $user): bool
    {
        return $this->canManage($user);
    }

    public function update(User $user, Integration $integration): bool
    {
        return $this->canManage($user);
    }

    public function delete(User $user, Integration $integration): bool
    {
        return $this->canManage($user);
    }

    public function toggle(User $user, Integration $integration): bool
    {
        return $this->canManage($user);
    }

    public function test(User $user, Integration $integration): bool
    {
        return $this->canManage($user);
    }

    private function canManage(User $user): bool
    {
        return TeamPolicy::userHasPermission($user, 'integrations.manage')
            || TeamPolicy::userHasPermission($user, 'settings.manage');
    }
}
