<?php

namespace App\Http\Requests\Integration;

use App\Models\Integration;
use App\Policies\TeamPolicy;
use App\Rules\SafeExternalUrl;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreIntegrationRequest extends FormRequest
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
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'provider' => ['required', 'string', Rule::in(Integration::PROVIDERS)],
            'description' => ['nullable', 'string', 'max:1000'],
            'endpoint_url' => ['nullable', 'url', 'max:500', new SafeExternalUrl],
            'auth_type' => ['required', 'string', Rule::in(Integration::AUTH_TYPES)],
            'api_key' => ['nullable', 'string', 'max:1000'],
            'webhook_secret' => ['nullable', 'string', 'max:1000'],
            'headers' => ['nullable', 'array', 'max:20'],
            'config' => ['nullable', 'array'],
            'config.api_key_header' => ['nullable', 'string', 'max:80', 'regex:/^[A-Za-z0-9-]+$/'],
            'config.timeout_seconds' => ['nullable', 'integer', 'min:1', 'max:30'],
            'config.events' => ['nullable', 'array', 'max:20'],
            'config.events.*' => ['string', 'max:80'],
            'is_active' => ['nullable', 'boolean'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'name.required' => 'Nama integrasi wajib diisi.',
            'provider.required' => 'Jenis provider integrasi wajib dipilih.',
            'endpoint_url.url' => 'Endpoint URL harus berupa alamat HTTP/HTTPS yang valid.',
        ];
    }

    protected function prepareForValidation(): void
    {
        $this->merge([
            'name' => is_string($this->input('name')) ? trim($this->input('name')) : $this->input('name'),
            'endpoint_url' => is_string($this->input('endpoint_url')) && trim($this->input('endpoint_url')) !== ''
                ? trim($this->input('endpoint_url'))
                : null,
            'auth_type' => $this->input('auth_type') ?: 'bearer',
        ]);
    }
}
