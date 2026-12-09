<?php

namespace App\Http\Requests\Team;

use App\Policies\TeamPolicy;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreTeamMemberRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user !== null && TeamPolicy::userHasPermission($user, 'teams.manage');
    }

    protected function prepareForValidation(): void
    {
        if ($this->has('username')) {
            $this->merge([
                'username' => strtolower(trim((string) $this->input('username', ''))),
            ]);
        }
    }

    /**
     * @return array<string, array<int, mixed>>
     */
    public function rules(): array
    {
        $validSlugs = TeamPolicy::validRoleSlugs();

        return [
            'name' => ['required', 'string', 'min:3', 'max:100'],
            'username' => ['required', 'string', 'min:3', 'max:60', 'regex:/^[a-zA-Z0-9._-]+$/', Rule::unique('users', 'username')],
            'email' => ['required', 'email', 'max:150', Rule::unique('users', 'email')],
            'no_wa' => ['nullable', 'string', 'max:30'],
            'capacity_hours' => ['nullable', 'integer', 'min:1', 'max:168'],
            'is_active' => ['nullable', 'boolean'],
            'role' => ['nullable', 'string', Rule::in($validSlugs)],
            'roles' => ['nullable', 'array'],
            'roles.*' => ['string', Rule::in($validSlugs)],
            'role_ids' => ['nullable', 'array'],
            'role_ids.*' => ['integer', Rule::exists('roles', 'id')],
            'team_ids' => ['nullable', 'array'],
            'team_ids.*' => ['integer', Rule::exists('teams', 'id')],
            'password' => ['required', 'string', 'min:8', 'max:100'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'name.required' => 'Nama lengkap anggota wajib diisi.',
            'username.required' => 'Username wajib diisi.',
            'username.min' => 'Username minimal terdiri dari 3 karakter.',
            'username.max' => 'Username maksimal 60 karakter.',
            'username.regex' => 'Username hanya boleh berisi huruf, angka, titik (.), garis bawah (_), atau tanda hubung (-).',
            'username.unique' => 'Username ini sudah terdaftar untuk personel lain.',
            'email.required' => 'Alamat email kedinasan wajib diisi.',
            'email.email' => 'Format email tidak valid.',
            'email.unique' => 'Alamat email ini sudah terdaftar sebagai personel.',
            'password.required' => 'Kata sandi awal wajib diisi.',
            'password.min' => 'Kata sandi minimal 8 karakter.',
        ];
    }

    /**
     * Resolve requested role slugs in priority order (`role_ids`, `roles`, `role`, or default `creator`).
     *
     * @return list<string>
     */
    public function resolvedRoleSlugs(): array
    {
        return TeamPolicy::resolveRoleSlugsFromInput(
            is_array($this->input('role_ids')) ? $this->input('role_ids') : null,
            is_array($this->input('roles')) ? $this->input('roles') : null,
            is_string($this->input('role')) ? $this->input('role') : null,
            ['creator']
        ) ?? ['creator'];
    }
}
