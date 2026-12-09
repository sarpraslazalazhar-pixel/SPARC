<?php

namespace App\Http\Requests\Team;

use App\Models\Team;
use App\Policies\TeamPolicy;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateTeamRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user !== null && TeamPolicy::userHasPermission($user, 'teams.manage');
    }

    /**
     * @return array<string, array<int, mixed>>
     */
    public function rules(): array
    {
        /** @var Team|null $team */
        $team = $this->route('team');

        return [
            'name' => ['required', 'string', 'min:2', 'max:100'],
            'code' => [
                'nullable',
                'string',
                'max:32',
                'alpha_dash',
                Rule::unique('teams', 'code')->ignore($team?->id),
            ],
            'description' => ['nullable', 'string', 'max:1000'],
            'lead_user_id' => ['nullable', 'integer', Rule::exists('users', 'id')],
            'is_active' => ['nullable', 'boolean'],
            'member_ids' => ['nullable', 'array'],
            'member_ids.*' => ['integer', Rule::exists('users', 'id')],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'name.required' => 'Nama tim wajib diisi.',
            'name.min' => 'Nama tim minimal 2 karakter.',
            'code.unique' => 'Kode tim sudah digunakan.',
            'lead_user_id.exists' => 'Ketua tim yang dipilih tidak ditemukan.',
        ];
    }

    protected function prepareForValidation(): void
    {
        $this->merge([
            'name' => is_string($this->input('name')) ? trim($this->input('name')) : $this->input('name'),
            'code' => is_string($this->input('code')) && trim($this->input('code')) !== ''
                ? strtoupper(trim($this->input('code')))
                : null,
            'lead_user_id' => $this->input('lead_user_id') ?: null,
        ]);
    }
}
