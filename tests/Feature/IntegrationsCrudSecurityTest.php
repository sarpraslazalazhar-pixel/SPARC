<?php

namespace Tests\Feature;

use App\Models\AiSetting;
use App\Models\HaloApuConnection;
use App\Models\HaloApuTicket;
use App\Models\InstagramConnection;
use App\Models\Integration;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\RbacService;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class IntegrationsCrudSecurityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(PreventRequestForgery::class);
        RbacService::ensureSeeded();
    }

    /**
     * Create an active user synchronized to the requested role slug.
     *
     * @param  array<string, mixed>  $overrides
     */
    private function createUserWithRole(string $roleSlug, array $overrides = []): User
    {
        $user = User::factory()->create(array_merge([
            'role' => $roleSlug,
            'primary_role' => $roleSlug,
            'is_active' => true,
        ], $overrides));

        $roleId = Role::query()->where('slug', $roleSlug)->value('id');
        if ($roleId !== null) {
            $user->syncRbacRoles([(int) $roleId], $roleSlug);
        }

        return $user->fresh(['roles']) ?? $user;
    }

    /**
     * Create a custom role with deterministic permissions.
     *
     * @param  list<string>  $permissions
     */
    private function createCustomRole(string $slug, string $name, int $level, array $permissions): Role
    {
        $role = Role::query()->create([
            'slug' => $slug,
            'name' => $name,
            'description' => "Custom role {$name}",
            'level' => $level,
            'is_super_admin' => false,
            'is_system' => false,
        ]);

        $permissionIds = Permission::query()
            ->whereIn('key', $permissions)
            ->pluck('id')
            ->all();
        $role->permissions()->sync($permissionIds);
        RbacService::flushCache();

        return $role->fresh(['permissions']) ?? $role;
    }

    public function test_guests_cannot_access_or_mutate_integrations(): void
    {
        $integration = Integration::factory()->create();

        $this->get(route('integrations.index'))->assertRedirect(route('login'));
        $this->post(route('integrations.store'), ['name' => 'Guest Hook'])->assertRedirect(route('login'));
        $this->patch(route('integrations.update', $integration), ['name' => 'Updated'])->assertRedirect(route('login'));
        $this->patch(route('integrations.toggle', $integration))->assertRedirect(route('login'));
        $this->postJson(route('integrations.test', $integration))->assertUnauthorized();
        $this->delete(route('integrations.destroy', $integration))->assertRedirect(route('login'));
    }

    public function test_admin_can_crud_toggle_and_test_integrations_with_encrypted_secrets(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);

        // Create integration with encrypted secrets & headers.
        $this->post(route('integrations.store'), [
            'name' => 'Webhook Notifikasi',
            'provider' => 'webhook',
            'description' => 'Notifikasi rilis konten',
            'endpoint_url' => 'https://hooks.example.test/sparc',
            'auth_type' => 'bearer',
            'api_key' => 'super-secret-api-key-999',
            'webhook_secret' => 'whsec-secret-888',
            'headers' => [
                ['key' => 'X-Custom-Auth', 'value' => 'header-secret-777'],
            ],
            'is_active' => true,
        ])->assertRedirect();

        $integration = Integration::query()->where('name', 'Webhook Notifikasi')->firstOrFail();

        // Raw DB columns must be encrypted, never plaintext.
        $this->assertNotSame('super-secret-api-key-999', $integration->getRawOriginal('api_key'));
        $this->assertStringNotContainsString('super-secret-api-key-999', (string) $integration->getRawOriginal('api_key'));
        $this->assertNotSame('whsec-secret-888', $integration->getRawOriginal('webhook_secret'));
        $this->assertStringNotContainsString('whsec-secret-888', (string) $integration->getRawOriginal('webhook_secret'));
        $this->assertStringNotContainsString('header-secret-777', (string) $integration->getRawOriginal('headers'));

        // Inertia response exposes safe flags and header keys, never raw secret values.
        $indexResponse = $this->get(route('integrations.index'));
        $indexResponse->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Integrations/Index')
                ->has('integrations', 1)
                ->has('systemIntegrations')
                ->has('providers')
                ->where('integrations.0.hasApiKey', true)
                ->where('integrations.0.hasWebhookSecret', true)
                ->where('integrations.0.hasHeaders', true)
                ->where('integrations.0.headerKeys', ['X-Custom-Auth'])
                ->missing('integrations.0.api_key')
                ->missing('integrations.0.webhook_secret')
                ->missing('integrations.0.headers')
            );

        $html = $indexResponse->getContent() ?: '';
        $this->assertStringNotContainsString('super-secret-api-key-999', $html);
        $this->assertStringNotContainsString('whsec-secret-888', $html);
        $this->assertStringNotContainsString('header-secret-777', $html);

        // Blank or masked secret inputs on PATCH preserve stored encrypted secrets.
        $this->patch(route('integrations.update', $integration), [
            'name' => 'Webhook Notifikasi V2',
            'provider' => 'webhook',
            'endpoint_url' => 'https://hooks.example.test/sparc-v2',
            'auth_type' => 'bearer',
            'api_key' => '',
            'webhook_secret' => '••••••••••••',
            'is_active' => true,
        ])->assertRedirect();

        $integration->refresh();
        $this->assertSame('Webhook Notifikasi V2', $integration->name);
        $this->assertSame('super-secret-api-key-999', $integration->api_key);
        $this->assertSame('whsec-secret-888', $integration->webhook_secret);
        $this->assertSame(['X-Custom-Auth' => 'header-secret-777'], $integration->headers);

        // Test outbound webhook test uses decrypted secret and disables redirects.
        Http::fake([
            'https://hooks.example.test/*' => Http::response(['status' => 'accepted'], 200),
        ]);

        $this->postJson(route('integrations.test', $integration))
            ->assertOk();

        Http::assertSent(fn (HttpClientRequest $request): bool => str_starts_with($request->url(), 'https://hooks.example.test/sparc-v2')
            && $request->hasHeader('Authorization', 'Bearer super-secret-api-key-999')
            && $request->hasHeader('X-Custom-Auth', 'header-secret-777')
        );

        $this->assertSame('connected', $integration->fresh()->last_status);

        // Explicit clear flags erase secrets cleanly.
        $this->patch(route('integrations.update', $integration), [
            'name' => 'Webhook Notifikasi V2',
            'provider' => 'webhook',
            'endpoint_url' => 'https://hooks.example.test/sparc-v2',
            'auth_type' => 'none',
            'clear_api_key' => true,
            'clear_webhook_secret' => true,
            'clear_headers' => true,
            'is_active' => true,
        ])->assertRedirect();

        $integration->refresh();
        $this->assertNull($integration->api_key);
        $this->assertNull($integration->webhook_secret);
        $this->assertNull($integration->headers);

        // Toggle active status.
        $this->patch(route('integrations.toggle', $integration), [
            'is_active' => false,
        ])->assertRedirect();
        $this->assertFalse((bool) $integration->fresh()->is_active);

        // Delete integration.
        $this->delete(route('integrations.destroy', $integration))->assertRedirect();
        $this->assertDatabaseMissing('integrations', ['id' => $integration->id]);
    }

    public function test_unauthorized_and_view_only_users_cannot_mutate_integrations(): void
    {
        $integration = Integration::factory()->create();

        foreach (['viewer', 'creator', 'planner'] as $roleSlug) {
            $actor = $this->createUserWithRole($roleSlug);
            $this->actingAs($actor);

            $this->get(route('integrations.index'))->assertForbidden();
            $this->post(route('integrations.store'), [
                'name' => 'Blocked Integration',
                'provider' => 'webhook',
                'auth_type' => 'none',
            ])->assertForbidden();
            $this->patch(route('integrations.update', $integration), [
                'name' => 'Blocked Update',
                'provider' => 'webhook',
                'auth_type' => 'none',
            ])->assertForbidden();
            $this->patch(route('integrations.toggle', $integration))->assertForbidden();
            $this->postJson(route('integrations.test', $integration))->assertForbidden();
            $this->delete(route('integrations.destroy', $integration))->assertForbidden();
        }

        $viewOnlyRole = $this->createCustomRole('integrations_reader', 'Integrations Reader', 45, ['integrations.view']);
        $reader = $this->createUserWithRole($viewOnlyRole->slug);
        $this->actingAs($reader);

        $this->get(route('integrations.index'))->assertOk();
        $this->post(route('integrations.store'), ['name' => 'No', 'provider' => 'webhook', 'auth_type' => 'none'])->assertForbidden();
        $this->patch(route('integrations.update', $integration), ['name' => 'No', 'provider' => 'webhook', 'auth_type' => 'none'])->assertForbidden();
        $this->patch(route('integrations.toggle', $integration))->assertForbidden();
        $this->postJson(route('integrations.test', $integration))->assertForbidden();
        $this->delete(route('integrations.destroy', $integration))->assertForbidden();
    }

    public function test_ssrf_and_unsafe_urls_are_rejected_across_all_integration_surfaces(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);

        $ticket = HaloApuTicket::query()->create([
            'haloapu_ticket_id' => '045-100-200',
            'raw_ticket_id' => 100200,
            'source_type' => 'video_reels',
            'sub_unit_name' => 'Tim Humas',
            'title' => 'Tiket Uji SSRF',
            'brief' => 'Menguji validasi URL deliverable.',
            'requester_name' => 'Uji Humas',
            'haloapu_status' => 'on_proses',
            'sync_status' => 'pending',
        ]);

        $blockedUrls = [
            'http://127.0.0.1/hook',
            'http://169.254.169.254/latest/meta-data/',
            'http://10.0.0.5/internal',
            'http://localhost:8080/admin',
            'http://metadata.google.internal/computeMetadata/v1/',
            'file:///etc/passwd',
            'ftp://example.test/file',
            'https://user:pass@example.test/hook',
            'javascript:alert(1)',
        ];

        foreach ($blockedUrls as $badUrl) {
            $this->postJson(route('integrations.store'), [
                'name' => 'SSRF Probe',
                'provider' => 'webhook',
                'endpoint_url' => $badUrl,
                'auth_type' => 'none',
            ])->assertStatus(422)->assertJsonValidationErrors('endpoint_url');

            $this->putJson(route('traceapu.provider.update'), [
                'base_url' => $badUrl,
            ])->assertStatus(422)->assertJsonValidationErrors('base_url');

            $this->patchJson(route('settings.haloapu.update'), [
                'base_url' => $badUrl,
            ])->assertStatus(422)->assertJsonValidationErrors('base_url');

            $this->postJson(route('incoming.deliver', ['id' => (string) $ticket->id]), [
                'deliverable_url' => $badUrl,
                'target_status' => 'solve',
            ])->assertStatus(422)->assertJsonValidationErrors('deliverable_url');

            $this->postJson(route('publishing.instagram.publish'), [
                'media_type' => 'IMAGE',
                'publish_mode' => 'immediate',
                'media_urls' => [$badUrl],
                'caption' => 'IG SSRF test',
            ])->assertStatus(422)->assertJsonValidationErrors('media_urls');
        }

        // Even if a pre-existing DB record holds an internal IP, test() aborts via UrlSafetyValidator before outbound HTTP.
        Http::fake();
        $staleSsrfIntegration = Integration::factory()->create([
            'endpoint_url' => 'http://127.0.0.1:9000/internal',
            'auth_type' => 'none',
            'is_active' => true,
        ]);

        $this->postJson(route('integrations.test', $staleSsrfIntegration))
            ->assertStatus(422);

        Http::assertNothingSent();
    }

    public function test_dangerous_upload_mimes_are_rejected_and_attachment_proxy_hardens_responses(): void
    {
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);

        // Dangerous SVG and HTML files must be rejected on Instagram media uploads.
        $this->postJson(route('publishing.instagram.publish'), [
            'media_type' => 'IMAGE',
            'publish_mode' => 'immediate',
            'media_files' => [
                UploadedFile::fake()->create('xss.svg', 12, 'image/svg+xml'),
            ],
            'caption' => 'SVG XSS upload attempt',
        ])->assertStatus(422);

        $this->postJson(route('publishing.instagram.publish'), [
            'media_type' => 'IMAGE',
            'publish_mode' => 'immediate',
            'media_files' => [
                UploadedFile::fake()->create('payload.html', 12, 'text/html'),
            ],
            'caption' => 'HTML XSS upload attempt',
        ])->assertStatus(422);

        // Proxy only permits attachment IDs actually belonging to the HaloAPU ticket.
        $ticket = HaloApuTicket::query()->create([
            'haloapu_ticket_id' => '045-200-300',
            'raw_ticket_id' => 200300,
            'source_type' => 'desain_feed',
            'sub_unit_name' => 'Tim Humas',
            'title' => 'Tiket Lampiran Aman',
            'brief' => 'Lampiran diuji dengan proxy download.',
            'requester_name' => 'Tim Humas',
            'haloapu_status' => 'open',
            'sync_status' => 'pending',
            'attachments_payload' => [
                [
                    'id' => 'att-owned-1',
                    'fileName' => 'vector.svg',
                    'url' => 'https://cdn.example.test/files/vector.svg',
                ],
            ],
        ]);

        HaloApuConnection::current()->update([
            'is_enabled' => true,
            'base_url' => 'https://haloapu.example.test',
            'api_token' => 'proxy-test-token',
        ]);

        $this->get(route('incoming.attachment.proxy', [
            'id' => (string) $ticket->id,
            'attachmentId' => 'att-unowned-999',
        ]))->assertNotFound();

        Http::fake([
            'https://haloapu.example.test/api/integrations/sparc/attachments/*' => Http::response('<svg onload="alert(1)"></svg>', 200, [
                'Content-Type' => 'image/svg+xml',
            ]),
        ]);

        $proxyResponse = $this->get(route('incoming.attachment.proxy', [
            'id' => (string) $ticket->id,
            'attachmentId' => 'att-owned-1',
        ]));

        $proxyResponse->assertOk();
        $proxyResponse->assertHeader('X-Content-Type-Options', 'nosniff');
        $proxyResponse->assertHeader('Content-Type', 'application/octet-stream');
        $disposition = (string) $proxyResponse->headers->get('Content-Disposition');
        $this->assertStringContainsString('attachment', $disposition);
        $this->assertStringContainsString('vector.svg', $disposition);
    }

    public function test_secrets_are_hidden_on_serialization_and_never_leak_across_workspace_pages(): void
    {
        $canaries = [
            'CANARY-AI-SECRET-001',
            'CANARY-HALO-TOKEN-002',
            'CANARY-HALO-WHSEC-003',
            'CANARY-IG-APP-SECRET-004',
            'CANARY-IG-ACCESS-TOKEN-005',
            'CANARY-IG-USER-TOKEN-006',
            'CANARY-CUSTOM-API-KEY-007',
            'CANARY-CUSTOM-WHSEC-008',
            'CANARY-CUSTOM-HEADER-009',
        ];

        $aiSetting = AiSetting::store([
            'base_url' => 'https://llm.example.test/v1beta',
            'api_key' => $canaries[0],
            'model' => 'gemini-2.5-flash',
        ]);

        $haloConnection = HaloApuConnection::current();
        $haloConnection->update([
            'is_enabled' => true,
            'base_url' => 'https://haloapu.example.test',
            'api_token' => $canaries[1],
            'webhook_secret' => $canaries[2],
        ]);
        $haloConnection->refresh();

        $igConnection = InstagramConnection::current();
        $igConnection->update([
            'app_id' => '1234567890',
            'app_secret' => $canaries[3],
            'account_id' => '9876543210',
            'access_token' => $canaries[4],
            'user_access_token' => $canaries[5],
            'username' => 'sparc_official',
            'is_connected' => true,
        ]);
        $igConnection->refresh();

        $integration = Integration::factory()->create([
            'name' => 'Canary Integration',
            'provider' => 'webhook',
            'endpoint_url' => 'https://hooks.example.test/canary',
            'auth_type' => 'bearer',
            'api_key' => $canaries[6],
            'webhook_secret' => $canaries[7],
            'headers' => ['X-Canary-Auth' => $canaries[8]],
        ]);

        // Model serialization (toArray / toJson) must never emit any secret canary.
        foreach ([$aiSetting, $haloConnection, $igConnection, $integration] as $model) {
            $serialized = $model->toJson();
            foreach ($canaries as $canary) {
                $this->assertStringNotContainsString($canary, $serialized);
            }
        }

        // Cross-page Inertia render sweep as admin must not expose any plaintext secret.
        $admin = $this->createUserWithRole('admin');
        $this->actingAs($admin);

        $pagesToVerify = [
            route('dashboard'),
            route('settings.index'),
            route('integrations.index'),
            route('team.index'),
            route('roles.index'),
            route('publishing.index'),
            route('report.index'),
            route('analytics.index'),
            route('instagram.library.index'),
            route('youtube.library.index'),
        ];

        foreach ($pagesToVerify as $url) {
            $response = $this->get($url);
            $response->assertOk();
            $body = $response->getContent() ?: '';

            foreach ($canaries as $canary) {
                $this->assertStringNotContainsString(
                    $canary,
                    $body,
                    "Secret canary [{$canary}] leaked in response for {$url}."
                );
            }
        }
    }
}
