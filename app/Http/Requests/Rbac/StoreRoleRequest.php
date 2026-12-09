<?php

namespace App\Http\Requests\Rbac;

use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreRoleRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user instanceof User && $user->can('create', Role::class);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $actor = $this->user();
        $maxLevel = $actor instanceof User && $actor->isSuperAdmin()
            ? 99
            : max(1, ($actor?->highestRoleLevel() ?? 1) - 1);

        return [
            'name' => ['required', 'string', 'min:2', 'max:80'],
            'slug' => [
                'nullable',
                'string',
                'min:2',
                'max:64',
                'regex:/^[a-z0-9_-]+$/',
                Rule::notIn(['all']),
                Rule::unique('roles', 'slug'),
            ],
            'description' => ['nullable', 'string', 'max:255'],
            'level' => ['nullable', 'integer', 'min:1', 'max:'.$maxLevel],
            'permissions' => ['nullable', 'array'],
            'permissions.*' => ['string', 'exists:permissions,key'],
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
            'slug.regex' => 'Slug peran hanya boleh berisi huruf kecil, angka, tanda hubung, atau garis bawah.',
            'slug.unique' => 'Slug peran sudah digunakan.',
            'slug.not_in' => 'Slug peran tersebut tidak diperbolehkan.',
            'level.max' => 'Level peran tidak boleh menyamai atau melebihi level peran Anda.',
        ];
    }
}
