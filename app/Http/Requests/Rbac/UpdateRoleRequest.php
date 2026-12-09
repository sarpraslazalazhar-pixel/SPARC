<?php

namespace App\Http\Requests\Rbac;

use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Http\FormRequest;

class UpdateRoleRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();
        $role = $this->route('role');

        return $user instanceof User && $role instanceof Role && $user->can('update', $role);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $actor = $this->user();
        $role = $this->route('role');
        $isSuperAdminRole = $role instanceof Role && $role->is_super_admin;

        $maxLevel = $isSuperAdminRole
            ? 100
            : ($actor instanceof User && $actor->isSuperAdmin()
                ? 99
                : max(1, ($actor?->highestRoleLevel() ?? 1) - 1));

        return [
            'name' => ['required', 'string', 'min:2', 'max:80'],
            'description' => ['nullable', 'string', 'max:255'],
            'level' => ['nullable', 'integer', 'min:1', 'max:'.$maxLevel],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'name.required' => 'Nama peran wajib diisi.',
            'name.min' => 'Nama peran minimal 2 karakter.',
            'level.max' => 'Level peran tidak boleh menyamai atau melebihi batas yang diizinkan.',
        ];
    }
}
