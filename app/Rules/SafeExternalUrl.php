<?php

namespace App\Rules;

use App\Services\UrlSafetyValidator;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

class SafeExternalUrl implements ValidationRule
{
    public function __construct(
        private readonly bool $allowPrivateOverride = false
    ) {}

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if ($value === null || $value === '') {
            return;
        }

        if (! is_string($value)) {
            $fail('URL harus berupa teks yang valid.');

            return;
        }

        $result = app(UrlSafetyValidator::class)->validateExternalUrl($value, $this->allowPrivateOverride);
        if (! $result['safe']) {
            $fail($result['reason'] ?? 'URL tujuan tidak memenuhi standar keamanan.');
        }
    }
}
