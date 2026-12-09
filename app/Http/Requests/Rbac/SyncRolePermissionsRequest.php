<?php

namespace App\Http\Requests\Rbac;

use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Http\FormRequest;

class SyncRolePermissionsRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();
        $role = $this->route('role');

        return $user instanceof User && $role instanceof Role && $user->can('syncPermissions', $role);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'permissions' => ['present', 'array'],
            'permissions.*' => ['string', 'exists:permissions,key'],
        ];
    }
}
