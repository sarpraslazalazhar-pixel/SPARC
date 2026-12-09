<?php

namespace App\Http\Requests\Team;

use App\Models\User;
use App\Policies\TeamPolicy;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateTeamMemberRequest extends FormRequest
{
    public function authorize(): bool
    {
        $actor = $this->user();
        if ($actor === null || ! TeamPolicy::userHasPermission($actor, 'teams.manage')) {
            return false;
        }

        $target = $this->targetUser();
        if ($target === null) {
            return true;
        }

        if ($actor->id === $target->id) {
            return true;
        }

        return TeamPolicy::canManageTargetMember($actor, $target);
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
        $target = $this->targetUser();
        $validSlugs = TeamPolicy::validRoleSlugs();

        return [
            'name' => ['required', 'string', 'min:2', 'max:100'],
            'username' => ['required', 'string', 'min:3', 'max:60', 'regex:/^[a-zA-Z0-9._-]+$/', Rule::unique('users', 'username')->ignore($target?->id)],
            'email' => ['required', 'email', 'max:150', Rule::unique('users', 'email')->ignore($target?->id)],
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
            'username.unique' => 'Username ini sudah digunakan personel lain.',
            'email.required' => 'Alamat email kedinasan wajib diisi.',
            'email.email' => 'Format email tidak valid.',
            'email.unique' => 'Alamat email ini sudah digunakan personel lain.',
        ];
    }

    public function targetUser(): ?User
    {
        $param = $this->route('user') ?? $this->route('id');
        if ($param instanceof User) {
            return $param;
        }
        if ($param === null || $param === '') {
            return null;
        }

        return User::find($param);
    }

    /**
     * @return list<string>|null Null when roles were not included in the request payload.
     */
    public function resolvedRoleSlugs(): ?array
    {
        if (! $this->hasAny(['role', 'roles', 'role_ids'])) {
            return null;
        }

        return TeamPolicy::resolveRoleSlugsFromInput(
            is_array($this->input('role_ids')) ? $this->input('role_ids') : null,
            is_array($this->input('roles')) ? $this->input('roles') : null,
            is_string($this->input('role')) ? $this->input('role') : null
        );
    }
}
