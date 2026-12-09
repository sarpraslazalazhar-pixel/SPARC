<?php

namespace Database\Factories;

use App\Models\Team;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<Team>
 */
class TeamFactory extends Factory
{
    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        $name = fake()->unique()->words(2, true).' Tim';

        return [
            'name' => Str::title($name),
            'slug' => Str::slug($name).'-'.Str::lower(Str::random(4)),
            'code' => strtoupper(Str::random(3)).'-'.fake()->unique()->numberBetween(100, 999),
            'description' => fake()->sentence(),
            'lead_user_id' => null,
            'is_active' => true,
            'created_by' => User::factory(),
        ];
    }
}
