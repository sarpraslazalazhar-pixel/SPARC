<?php

namespace App\Http\Requests\Integration;

use App\Policies\TeamPolicy;
use App\Services\YouTubeApiService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateYouTubeSettingsRequest extends FormRequest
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
            'client_id' => ['nullable', 'string', 'max:255'],
            'client_secret' => ['nullable', 'string', 'max:500'],
            'clear_client_secret' => ['nullable', 'boolean'],
            'requested_scopes' => ['nullable', 'array'],
            'requested_scopes.*' => ['string', Rule::in(YouTubeApiService::FULL_OAUTH_SCOPES)],
        ];
    }
}
