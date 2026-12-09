<?php

namespace App\Http\Requests\Team;

use App\Models\Team;
use App\Policies\TeamPolicy;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class SyncTeamMemberRequest extends FormRequest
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
        $isUpdate = $this->isMethod('PATCH') || $this->isMethod('PUT');

        return [
            'user_id' => [$isUpdate ? 'nullable' : 'required', 'integer', Rule::exists('users', 'id')],
            'team_role' => ['required', 'string', Rule::in(Team::TEAM_ROLES)],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'user_id.required' => 'Pilih anggota yang ingin ditambahkan ke tim.',
            'user_id.exists' => 'Pengguna tidak ditemukan.',
            'team_role.required' => 'Peran di dalam tim wajib dipilih.',
            'team_role.in' => 'Peran tim harus lead, member, atau reviewer.',
        ];
    }
}
