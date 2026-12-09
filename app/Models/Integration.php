<?php

namespace App\Models;

use Database\Factories\IntegrationFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

#[Fillable([
    'name',
    'slug',
    'provider',
    'description',
    'endpoint_url',
    'auth_type',
    'api_key',
    'webhook_secret',
    'headers',
    'config',
    'is_active',
    'last_status',
    'last_tested_at',
    'last_error',
    'created_by',
    'updated_by',
])]
#[Hidden(['api_key', 'webhook_secret', 'headers'])]
class Integration extends Model
{
    /** @use HasFactory<IntegrationFactory> */
    use HasFactory;

    public const PROVIDERS = [
        'webhook',
        'slack',
        'discord',
        'whatsapp',
        'rest_api',
        'custom',
    ];

    public const AUTH_TYPES = [
        'none',
        'bearer',
        'api_key',
        'hmac',
        'basic',
    ];

    /**
     * Get provider metadata options for UI forms and filters.
     *
     * @return list<array{value: string, label: string, description: string, defaultAuthType: string}>
     */
    public static function providerOptions(): array
    {
        return [
            [
                'value' => 'webhook',
                'label' => 'Outbound Webhook',
                'description' => 'Kirim event SPARC terenkripsi & bertanda tangan HMAC ke endpoint eksternal.',
                'defaultAuthType' => 'hmac',
            ],
            [
                'value' => 'rest_api',
                'label' => 'REST API Connector',
                'description' => 'Koneksi layanan eksternal berbasis REST API dengan Bearer token atau API key.',
                'defaultAuthType' => 'bearer',
            ],
            [
                'value' => 'slack',
                'label' => 'Slack Notification',
                'description' => 'Kirim notifikasi approval & publikasi ke channel Slack tim HUMAS.',
                'defaultAuthType' => 'none',
            ],
            [
                'value' => 'discord',
                'label' => 'Discord Webhook',
                'description' => 'Kirim pembaruan status produksi konten ke webhook channel Discord.',
                'defaultAuthType' => 'none',
            ],
            [
                'value' => 'whatsapp',
                'label' => 'WhatsApp Gateway',
                'description' => 'Notifikasi pengingat jadwal & revisi via gateway WhatsApp resmi.',
                'defaultAuthType' => 'bearer',
            ],
            [
                'value' => 'custom',
                'label' => 'Konektor Kustom',
                'description' => 'Integrasi layanan kustom internal/mitra dengan header terenkripsi.',
                'defaultAuthType' => 'api_key',
            ],
        ];
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'api_key' => 'encrypted',
            'webhook_secret' => 'encrypted',
            'headers' => 'encrypted:array',
            'config' => 'array',
            'is_active' => 'boolean',
            'last_tested_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (Integration $integration): void {
            if (empty($integration->slug)) {
                $integration->slug = static::generateUniqueSlug($integration->name);
            }
        });
    }

    public static function generateUniqueSlug(string $name, ?int $ignoreId = null): string
    {
        $base = Str::slug($name) ?: 'integration';
        $candidate = $base;
        $suffix = 2;

        while (static::query()
            ->where('slug', $candidate)
            ->when($ignoreId !== null, fn ($q) => $q->where('id', '!=', $ignoreId))
            ->exists()) {
            $candidate = "{$base}-{$suffix}";
            $suffix++;
        }

        return $candidate;
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    /**
     * Build a strictly secret-free payload safe to serialize into Inertia props or JSON.
     *
     * @param  array{update: bool, delete: bool, toggle: bool, test: bool}|null  $abilities
     * @return array<string, mixed>
     */
    public function toSafePayload(?array $abilities = null): array
    {
        $decryptedHeaders = is_array($this->headers) ? $this->headers : [];
        $headerKeys = array_values(array_filter(array_map('strval', array_keys($decryptedHeaders)), static fn (string $k): bool => $k !== ''));

        return [
            'id' => $this->id,
            'name' => (string) $this->name,
            'slug' => (string) $this->slug,
            'provider' => (string) $this->provider,
            'description' => $this->description,
            'endpointUrl' => $this->endpoint_url,
            'authType' => (string) ($this->auth_type ?: 'bearer'),
            'hasApiKey' => filled($this->api_key),
            'hasWebhookSecret' => filled($this->webhook_secret),
            'hasHeaders' => $headerKeys !== [],
            'headerKeys' => $headerKeys,
            'config' => is_array($this->config) ? $this->config : [],
            'isActive' => (bool) $this->is_active,
            'lastStatus' => (string) ($this->last_status ?: 'untested'),
            'lastTestedAt' => $this->last_tested_at?->format('d M Y, H:i').($this->last_tested_at ? ' WIB' : ''),
            'lastError' => $this->last_error,
            'updatedAt' => $this->updated_at?->format('d M Y, H:i'),
            'can' => $abilities ?? [
                'update' => false,
                'delete' => false,
                'toggle' => false,
                'test' => false,
            ],
        ];
    }

    /**
     * Sanitize custom headers (rejects forbidden hop-by-hop/host headers and control chars).
     *
     * @return array<string, string>
     */
    public static function sanitizeHeaders(mixed $raw): array
    {
        if (! is_array($raw)) {
            return [];
        }

        $blocked = ['host', 'content-length', 'transfer-encoding', 'connection', 'cookie', 'upgrade', 'te'];
        $clean = [];

        foreach ($raw as $key => $value) {
            if (is_array($value) && isset($value['key'])) {
                $headerName = trim((string) $value['key']);
                $headerVal = (string) ($value['value'] ?? '');
            } elseif (is_string($key)) {
                $headerName = trim($key);
                $headerVal = is_scalar($value) ? (string) $value : '';
            } else {
                continue;
            }

            if ($headerName === '' || $headerVal === '' || preg_match('/^[A-Za-z0-9-]+$/', $headerName) !== 1) {
                continue;
            }

            if (in_array(strtolower($headerName), $blocked, true)) {
                continue;
            }

            $cleanValue = str_replace(["\r", "\n"], '', trim($headerVal));
            if ($cleanValue !== '') {
                $clean[$headerName] = $cleanValue;
            }
        }

        return $clean;
    }
}
