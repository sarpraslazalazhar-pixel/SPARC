<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use App\Services\RbacService;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

#[Fillable(['name', 'username', 'email', 'no_wa', 'password', 'role', 'primary_role', 'avatar', 'capacity_hours', 'is_active', 'notify_browser', 'notify_inapp', 'notify_sound'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    /**
     * Guards against recursive pivot sync while `syncRbacRoles` updates denormalized role columns.
     *
     * @var array<int, bool>
     */
    private static array $syncingRbacUsers = [];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'capacity_hours' => 'integer',
            'is_active' => 'boolean',
            'notify_browser' => 'boolean',
            'notify_inapp' => 'boolean',
            'notify_sound' => 'boolean',
        ];
    }

    public function roles(): BelongsToMany
    {
        return $this->belongsToMany(Role::class, 'role_user');
    }

    public function teams(): BelongsToMany
    {
        return $this->belongsToMany(Team::class, 'team_user')
            ->withPivot(['team_role', 'joined_at'])
            ->withTimestamps();
    }

    public function ledTeams(): HasMany
    {
        return $this->hasMany(Team::class, 'lead_user_id');
    }

    public function isSuperAdmin(): bool
    {
        return RbacService::userIsSuperAdmin($this);
    }

    /**
     * @param  string|list<string>  $roles
     */
    public function hasRole(string|array $roles): bool
    {
        $targets = is_array($roles) ? $roles : [$roles];
        $assigned = array_column(RbacService::resolveUserRoles($this), 'slug');

        foreach ($targets as $target) {
            if (in_array(strtolower(trim($target)), $assigned, true)) {
                return true;
            }
        }

        return false;
    }

    public function hasPermission(string $permissionKey): bool
    {
        return RbacService::userHasPermission($this, $permissionKey);
    }

    /**
     * @param  list<string>  $permissionKeys
     */
    public function hasAnyPermission(array $permissionKeys): bool
    {
        return RbacService::userHasAnyPermission($this, $permissionKeys);
    }

    /**
     * @return list<string>
     */
    public function allPermissionKeys(): array
    {
        return RbacService::userPermissionKeys($this);
    }

    public function highestRoleLevel(): int
    {
        return RbacService::userHighestLevel($this);
    }

    public function primaryRoleSlug(): string
    {
        $primary = RbacService::primaryRoleForUser($this);

        return $primary['slug'] ?? 'viewer';
    }

    public function primaryRoleLabel(): string
    {
        $primary = RbacService::primaryRoleForUser($this);

        return $primary['name'] ?? 'Tanpa Peran';
    }

    /**
     * Synchronize relational `role_user` pivot and keep legacy `role`/`primary_role` columns aligned.
     *
     * @param  list<int>  $roleIds
     */
    public function syncRbacRoles(array $roleIds, ?string $primarySlug = null): void
    {
        $cleanIds = array_values(array_unique(array_map('intval', $roleIds)));
        $roles = Role::query()->whereIn('id', $cleanIds)->orderByDesc('level')->orderBy('id')->get();

        $resolvedPrimary = null;
        if ($primarySlug !== null && $primarySlug !== '') {
            $resolvedPrimary = $roles->firstWhere('slug', $primarySlug);
        }
        $resolvedPrimary ??= $roles->first();

        $userId = (int) $this->getKey();
        self::$syncingRbacUsers[$userId] = true;

        try {
            $this->roles()->sync($roles->pluck('id')->all());

            $primaryColumnValue = $resolvedPrimary?->slug ?? 'viewer';
            $this->forceFill([
                'role' => $primaryColumnValue,
                'primary_role' => $primaryColumnValue,
            ])->saveQuietly();
        } finally {
            unset(self::$syncingRbacUsers[$userId]);
            $this->unsetRelation('roles');
            RbacService::flushCache();
        }
    }

    public static function generateUniqueUsername(string $seed, ?int $ignoreId = null): string
    {
        $source = str_contains($seed, '@') ? Str::before($seed, '@') : $seed;
        $base = strtolower(trim($source));
        $base = (string) preg_replace('/\s+/', '.', $base);
        $base = (string) preg_replace('/[^a-z0-9._-]+/', '', $base);
        $base = (string) preg_replace('/[._-]{2,}/', '.', $base);
        $base = trim($base, '._-');

        if ($base === '') {
            $base = 'user';
        } elseif (strlen($base) < 3) {
            $base = str_pad($base, 3, '0');
        }

        $base = substr($base, 0, 60);
        $candidate = $base;
        $suffix = 2;

        while (
            static::query()
                ->whereRaw('LOWER(username) = ?', [$candidate])
                ->when($ignoreId !== null, static fn ($q) => $q->where('id', '!=', $ignoreId))
                ->exists()
        ) {
            $suffixStr = (string) $suffix;
            $candidate = substr($base, 0, 60 - strlen($suffixStr)).$suffixStr;
            $suffix++;
        }

        return $candidate;
    }

    protected static function booted(): void
    {
        static::creating(static function (self $user): void {
            if (! Schema::hasColumn('users', 'username')) {
                return;
            }

            $rawUsername = trim((string) ($user->username ?? ''));
            if ($rawUsername === '') {
                $seed = match (strtolower(trim((string) $user->email))) {
                    'admin@sparc.go.id' => 'admin',
                    'test@example.com' => 'test',
                    default => (string) ($user->email ?: $user->name ?: 'user'),
                };

                $user->username = self::generateUniqueUsername($seed);
            } else {
                $user->username = strtolower($rawUsername);
            }
        });

        static::updating(static function (self $user): void {
            if (! Schema::hasColumn('users', 'username') || ! $user->isDirty('username')) {
                return;
            }

            $rawUsername = trim((string) ($user->username ?? ''));
            if ($rawUsername !== '') {
                $user->username = strtolower($rawUsername);
            }
        });

        static::created(static function (self $user): void {
            self::attachPivotRoleFromLegacyColumns($user, true);
        });

        static::saved(static function (self $user): void {
            $userId = (int) $user->getKey();
            if (isset(self::$syncingRbacUsers[$userId])) {
                return;
            }

            if ($user->wasChanged(['role', 'primary_role', 'is_active'])) {
                if ($user->wasChanged(['role', 'primary_role'])) {
                    self::attachPivotRoleFromLegacyColumns($user, false);
                }
                RbacService::flushCache();
            }
        });

        static::deleted(static function (): void {
            RbacService::flushCache();
        });
    }

    private static function attachPivotRoleFromLegacyColumns(self $user, bool $onlyIfEmpty): void
    {
        if (! Schema::hasTable('roles') || ! Schema::hasTable('role_user')) {
            return;
        }

        RbacService::ensureSeeded();

        if ($onlyIfEmpty && $user->roles()->exists()) {
            return;
        }

        $slug = strtolower(trim((string) ($user->primary_role ?: $user->role ?: '')));
        if ($slug === '') {
            return;
        }

        $role = Role::query()->where('slug', $slug)->first();
        if ($role instanceof Role) {
            $user->roles()->sync([$role->id]);
            $user->unsetRelation('roles');
            RbacService::flushCache();
        }
    }
}
