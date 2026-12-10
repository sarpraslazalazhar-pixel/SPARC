<?php

namespace App\Http\Requests\Integration;

use App\Policies\TeamPolicy;
use Illuminate\Foundation\Http\FormRequest;

class UpdateBrandProfileRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user !== null && (
            TeamPolicy::userHasPermission($user, 'settings.manage')
            || TeamPolicy::userHasPermission($user, 'ai.configure')
            || TeamPolicy::userHasPermission($user, 'integrations.manage')
        );
    }

    /**
     * @return array<string, array<int, string>>
     */
    public function rules(): array
    {
        return [
            'account_name' => ['nullable', 'string', 'max:120'],
            'niche' => ['nullable', 'string', 'max:300'],
            'target_audience' => ['nullable', 'string', 'max:300'],
            'tone_of_voice' => ['nullable', 'string', 'max:240'],
            'focus_topics' => ['nullable', 'string', 'max:500'],
            'avoid_topics' => ['nullable', 'string', 'max:500'],
        ];
    }
}
