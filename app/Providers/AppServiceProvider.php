<?php

namespace App\Providers;

use App\Models\AiSetting;
use App\Models\Role;
use App\Models\User;
use App\Policies\RolePolicy;
use App\Policies\UserPolicy;
use App\Services\HaloApuClientService;
use App\Services\RbacService;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;
use Prism\Prism\PrismManager;
use Throwable;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->singleton(HaloApuClientService::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        if (str_starts_with((string) config('app.url'), 'https://') || $this->app->environment('production')) {
            URL::forceScheme('https');
        }

        $this->registerOpenAiCompatibleGateway();
        $this->applyAiSettings();
        $this->registerRbacAuthorization();
    }

    /**
     * Register Gate::before super-admin bypass, dynamic RBAC permission Gates, and core Policies.
     */
    private function registerRbacAuthorization(): void
    {
        Gate::policy(Role::class, RolePolicy::class);
        Gate::policy(User::class, UserPolicy::class);

        Gate::before(static function (User $user, string $ability, array $arguments = []): ?bool {
            if (! $user->isSuperAdmin()) {
                return null;
            }

            $subject = $arguments[0] ?? null;
            if (
                $subject instanceof Role
                || $subject instanceof User
                || $subject === Role::class
                || $subject === User::class
            ) {
                // Keep system-role, in-use role, self-demotion, and last-admin invariants enforced in Policies.
                return null;
            }

            return true;
        });

        foreach (RbacService::catalogKeys() as $permissionKey) {
            Gate::define($permissionKey, static fn (User $user): bool => $user->hasPermission($permissionKey));
        }
    }

    /**
     * Route the `openai` Prism provider through the Chat Completions bridge.
     */
    private function registerOpenAiCompatibleGateway(): void
    {
        if (! class_exists(PrismManager::class)) {
            // Vendor server belum berisi prism-php/prism (composer install belum dijalankan).
            return;
        }

        app(PrismManager::class)->extend('openai', fn ($app, array $config): OpenAiCompatibleGateway => new OpenAiCompatibleGateway(
            apiKey: (string) ($config['api_key'] ?? ''),
            url: (string) ($config['url'] ?? ''),
            organization: $config['organization'] ?? null,
            project: $config['project'] ?? null,
        ));
    }

    /**
     * Apply admin-configured AI credentials (DB) over env defaults.
     */
    private function applyAiSettings(): void
    {
        // Runs for HTTP, console commands and queue workers alike.
        try {
            if (! Schema::hasTable('ai_settings')) {
                return;
            }

            AiSetting::apply();
        } catch (Throwable) {
            // Database not ready (fresh install, migration in progress): keep env defaults.
        }
    }
}
