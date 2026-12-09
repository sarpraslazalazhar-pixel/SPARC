<?php

namespace App\Http\Requests\Integration;

use App\Models\AiSetting;
use App\Policies\TeamPolicy;
use App\Rules\SafeExternalUrl;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateAiProviderRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user !== null && (
            TeamPolicy::userHasPermission($user, 'ai.configure')
            || TeamPolicy::userHasPermission($user, 'integrations.manage')
            || TeamPolicy::userHasPermission($user, 'settings.manage')
        );
    }

    /**
     * @return array<string, array<int, mixed>>
     */
    public function rules(): array
    {
        return [
            'provider' => ['nullable', Rule::in(AiSetting::PROVIDERS)],
            'base_url' => ['nullable', 'url', 'max:255', new SafeExternalUrl],
            'api_key' => ['nullable', 'string', 'max:255'],
            'model' => ['nullable', 'string', 'max:120'],
            'embedding_model' => ['nullable', 'string', 'max:120'],
        ];
    }
}
