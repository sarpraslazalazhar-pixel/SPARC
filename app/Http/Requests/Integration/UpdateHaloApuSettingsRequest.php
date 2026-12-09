<?php

namespace App\Http\Requests\Integration;

use App\Policies\TeamPolicy;
use App\Rules\SafeExternalUrl;
use Illuminate\Foundation\Http\FormRequest;

class UpdateHaloApuSettingsRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user !== null && (
            TeamPolicy::userHasPermission($user, 'integrations.manage')
            || TeamPolicy::userHasPermission($user, 'settings.manage')
        );
    }

    /**
     * @return array<string, array<int, mixed>>
     */
    public function rules(): array
    {
        return [
            'is_enabled' => ['nullable', 'boolean'],
            'base_url' => ['required_unless:is_enabled,false,0', 'nullable', 'url', 'max:255', new SafeExternalUrl],
            'api_token' => ['nullable', 'string', 'max:500'],
            'webhook_secret' => ['nullable', 'string', 'max:500'],
            'clear_api_token' => ['nullable', 'boolean'],
            'clear_webhook_secret' => ['nullable', 'boolean'],
            'auto_solve_on_publish' => ['nullable', 'boolean'],
        ];
    }
}
