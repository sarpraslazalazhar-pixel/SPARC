<?php

namespace App\Http\Requests\Team;

use App\Models\User;
use App\Policies\TeamPolicy;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateTeamMemberRoleRequest extends FormRequest
{
    public function authorize(): bool
    {
        $actor = $this->user();
        if ($actor === null) {
            return false;
        }

        $canAssign = TeamPolicy::userHasPermission($actor, 'users.assign_role');

        if (! $canAssign) {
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

    /**
     * @return array<string, array<int, mixed>>
     */
    public function rules(): array
    {
        $validSlugs = TeamPolicy::validRoleSlugs();

        return [
            'role' => ['required_without_all:roles,role_ids', 'nullable', 'string', Rule::in($validSlugs)],
            'roles' => ['nullable', 'array', 'min:1'],
            'roles.*' => ['string', Rule::in($validSlugs)],
            'role_ids' => ['nullable', 'array', 'min:1'],
            'role_ids.*' => ['integer', Rule::exists('roles', 'id')],
        ];
    }

    public function targetUser(): ?User
    {
        $param = $this->route('id') ?? $this->route('user');
        if ($param instanceof User) {
            return $param;
        }
        if ($param === null || $param === '') {
            return null;
        }

        return User::find($param);
    }

    /**
     * @return list<string>
     */
    public function resolvedRoleSlugs(): array
    {
        return TeamPolicy::resolveRoleSlugsFromInput(
            is_array($this->input('role_ids')) ? $this->input('role_ids') : null,
            is_array($this->input('roles')) ? $this->input('roles') : null,
            is_string($this->input('role')) ? $this->input('role') : null,
            []
        ) ?? [];
    }
}
