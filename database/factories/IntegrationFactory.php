<?php

namespace Database\Factories;

use App\Models\Integration;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<Integration>
 */
class IntegrationFactory extends Factory
{
    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        $name = fake()->unique()->company().' Webhook';

        return [
            'name' => $name,
            'slug' => Str::slug($name).'-'.Str::lower(Str::random(4)),
            'provider' => fake()->randomElement(Integration::PROVIDERS),
            'description' => fake()->sentence(),
            'endpoint_url' => 'https://hooks.example.com/sparc/'.Str::lower(Str::random(8)),
            'auth_type' => 'bearer',
            'api_key' => 'sk_test_'.Str::random(24),
            'webhook_secret' => 'whsec_'.Str::random(24),
            'headers' => ['X-Custom-Source' => 'sparc-test'],
            'config' => ['timeout_seconds' => 5],
            'is_active' => true,
            'last_status' => 'untested',
            'last_tested_at' => null,
            'last_error' => null,
            'created_by' => User::factory(),
            'updated_by' => null,
        ];
    }
}
