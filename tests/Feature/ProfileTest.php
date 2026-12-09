<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class ProfileTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutMiddleware([PreventRequestForgery::class]);
    }

    public function test_profile_page_is_displayed_for_authenticated_user(): void
    {
        $user = User::factory()->create([
            'role' => 'admin',
        ]);

        $this->actingAs($user)
            ->get(route('profile.edit'))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->component('Profile/Edit')
                ->has('user.name')
                ->has('user.username')
                ->has('user.email')
                ->has('user.role')
            );
    }

    public function test_profile_information_can_be_updated(): void
    {
        $user = User::factory()->create([
            'name' => 'Original Name',
            'email' => 'original@humas.instansi.go.id',
            'role' => 'creator',
        ]);

        $this->actingAs($user)
            ->patch(route('profile.update'), [
                'name' => 'Updated Personel Name',
                'email' => 'updated@humas.instansi.go.id',
            ])
            ->assertRedirect()
            ->assertSessionHas('toast.type', 'success');

        $user->refresh();
        $this->assertSame('Updated Personel Name', $user->name);
        $this->assertSame('updated@humas.instansi.go.id', $user->email);
    }

    public function test_profile_password_can_be_updated(): void
    {
        $user = User::factory()->create([
            'password' => Hash::make('old-password-123'),
        ]);

        $this->actingAs($user)
            ->put(route('profile.password'), [
                'current_password' => 'old-password-123',
                'password' => 'new-secret-password',
                'password_confirmation' => 'new-secret-password',
            ])
            ->assertRedirect()
            ->assertSessionHas('toast.type', 'success');

        $user->refresh();
        $this->assertTrue(Hash::check('new-secret-password', $user->password));
    }

    public function test_profile_password_fails_with_incorrect_current_password(): void
    {
        $user = User::factory()->create([
            'password' => Hash::make('real-password-123'),
        ]);

        $this->actingAs($user)
            ->from(route('profile.edit'))
            ->put(route('profile.password'), [
                'current_password' => 'wrong-password',
                'password' => 'new-password-321',
                'password_confirmation' => 'new-password-321',
            ])
            ->assertRedirect(route('profile.edit'))
            ->assertSessionHasErrors(['current_password']);

        $user->refresh();
        $this->assertTrue(Hash::check('real-password-123', $user->password));
    }

    public function test_profile_avatar_can_be_uploaded_and_removed(): void
    {
        Storage::fake('public');

        $user = User::factory()->create([
            'avatar' => null,
        ]);

        $file = UploadedFile::fake()->image('my-photo.jpg', 400, 400);

        $this->actingAs($user)
            ->post(route('profile.avatar'), [
                'avatar_file' => $file,
                'action' => 'upload',
            ])
            ->assertRedirect()
            ->assertSessionHas('toast.type', 'success');

        $user->refresh();
        $this->assertNotNull($user->avatar);
        $this->assertStringStartsWith('/storage/avatars/', $user->avatar);

        // Now test remove
        $this->actingAs($user)
            ->post(route('profile.avatar'), [
                'action' => 'remove',
            ])
            ->assertRedirect()
            ->assertSessionHas('toast.type', 'info');

        $user->refresh();
        $this->assertNull($user->avatar);
    }

    public function test_shared_auth_user_props_include_profile_popup_fields(): void
    {
        $user = User::factory()->create([
            'name' => 'Nadia Humas',
            'username' => 'nadia_humas',
            'email' => 'nadia@humas.instansi.go.id',
            'no_wa' => '081234567890',
            'notify_browser' => false,
            'notify_inapp' => true,
            'notify_sound' => false,
            'role' => 'creator',
        ]);

        $this->actingAs($user)
            ->get(route('dashboard'))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page): AssertableInertia => $page
                ->where('auth.user.username', 'nadia_humas')
                ->where('auth.user.no_wa', '081234567890')
                ->where('auth.user.hasCustomAvatar', false)
                ->where('auth.user.notify_browser', false)
                ->where('auth.user.notify_inapp', true)
                ->where('auth.user.notify_sound', false)
                ->has('auth.user.createdAt')
            );
    }

    public function test_profile_preferences_and_whatsapp_can_be_updated(): void
    {
        $user = User::factory()->create([
            'name' => 'Creator Humas',
            'username' => 'creator_humas',
            'email' => 'creator@humas.instansi.go.id',
            'notify_browser' => true,
            'notify_inapp' => true,
            'notify_sound' => true,
        ]);

        $this->actingAs($user)
            ->patch(route('profile.update'), [
                'name' => 'Creator Humas',
                'username' => 'creator_humas_v2',
                'email' => 'creator@humas.instansi.go.id',
                'no_wa' => '08987654321',
                'notify_browser' => false,
                'notify_inapp' => false,
                'notify_sound' => true,
            ])
            ->assertRedirect()
            ->assertSessionHas('toast.type', 'success');

        $user->refresh();
        $this->assertSame('creator_humas_v2', $user->username);
        $this->assertSame('08987654321', $user->no_wa);
        $this->assertFalse($user->notify_browser);
        $this->assertFalse($user->notify_inapp);
        $this->assertTrue($user->notify_sound);
    }

    public function test_profile_username_can_be_updated_separately_with_uniqueness_and_format_validation(): void
    {
        User::factory()->create([
            'username' => 'taken.username',
        ]);

        $user = User::factory()->create([
            'name' => 'Nama Lengkap Tetap',
            'username' => 'nama.awal',
            'email' => 'nama.awal@humas.go.id',
        ]);

        // Empty username rejected.
        $this->actingAs($user)
            ->from(route('profile.edit'))
            ->patch(route('profile.update'), [
                'name' => 'Nama Lengkap Tetap',
                'username' => '',
                'email' => 'nama.awal@humas.go.id',
            ])
            ->assertSessionHasErrors('username');

        // Duplicate username rejected.
        $this->actingAs($user)
            ->from(route('profile.edit'))
            ->patch(route('profile.update'), [
                'name' => 'Nama Lengkap Tetap',
                'username' => 'taken.username',
                'email' => 'nama.awal@humas.go.id',
            ])
            ->assertSessionHasErrors('username');

        // Invalid spaces/symbols rejected.
        $this->actingAs($user)
            ->from(route('profile.edit'))
            ->patch(route('profile.update'), [
                'name' => 'Nama Lengkap Tetap',
                'username' => 'invalid user@name',
                'email' => 'nama.awal@humas.go.id',
            ])
            ->assertSessionHasErrors('username');

        // Valid uppercase input is normalized lowercase and saved separately from full name.
        $this->actingAs($user)
            ->patch(route('profile.update'), [
                'name' => 'Nama Lengkap Baru',
                'username' => 'Nama.Baru_01',
                'email' => 'nama.awal@humas.go.id',
            ])
            ->assertRedirect();

        $user->refresh();
        $this->assertSame('Nama Lengkap Baru', $user->name);
        $this->assertSame('nama.baru_01', $user->username);
    }
}
