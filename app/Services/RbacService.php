<?php

namespace App\Services;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Throwable;

class RbacService
{
    public const CACHE_KEY = 'sparc:rbac:matrix:v1';

    /**
     * Canonical permission domains shown in the Permission Matrix UI.
     *
     * @var array<string, string>
     */
    public const PERMISSION_GROUPS = [
        'rbac' => 'Peran & Hak Akses',
        'teams' => 'Tim & Personel',
        'integrations' => 'Integrasi Ekosistem',
        'content' => 'Alur Konten & Produksi',
        'publishing' => 'Publikasi, Komentar & Laporan',
        'system' => 'Pengaturan Sistem & AI',
    ];

    /**
     * Complete catalog of canonical RBAC permissions.
     *
     * @var list<array{key: string, name: string, group: string, description: string}>
     */
    public const PERMISSION_CATALOG = [
        // RBAC
        ['key' => 'roles.view', 'name' => 'Lihat Peran & Matriks Izin', 'group' => 'rbac', 'description' => 'Melihat daftar peran dan konfigurasi hak akses.'],
        ['key' => 'roles.manage', 'name' => 'Kelola Peran & Izin', 'group' => 'rbac', 'description' => 'Membuat, mengubah, menghapus peran kustom, dan menyinkronkan izin.'],

        // Teams
        ['key' => 'teams.view', 'name' => 'Lihat Direktori Tim', 'group' => 'teams', 'description' => 'Melihat daftar anggota tim dan unit kerja.'],
        ['key' => 'teams.workload', 'name' => 'Pantau Beban Kerja Tim', 'group' => 'teams', 'description' => 'Melihat metrik kapasitas dan beban tugas personel.'],
        ['key' => 'teams.manage', 'name' => 'Kelola Tim & Anggota', 'group' => 'teams', 'description' => 'Mengundang, menyunting, dan menghapus anggota serta mengelola grup tim.'],
        ['key' => 'users.assign_role', 'name' => 'Atur Peran Anggota', 'group' => 'teams', 'description' => 'Menetapkan atau mengubah peran pada pengguna di bawah levelnya.'],

        // Integrations
        ['key' => 'integrations.view', 'name' => 'Lihat Daftar Integrasi', 'group' => 'integrations', 'description' => 'Melihat status koneksi dan konfigurasi integrasi non-rahasia.'],
        ['key' => 'integrations.manage', 'name' => 'Kelola Integrasi & Kredensial', 'group' => 'integrations', 'description' => 'Menambah, mengubah, menguji, mengaktifkan, dan menghapus integrasi.'],

        // Content & Workflow
        ['key' => 'content.view', 'name' => 'Lihat Rencana Konten', 'group' => 'content', 'description' => 'Membaca daftar konten, papan produksi, dan kalender.'],
        ['key' => 'content.create', 'name' => 'Buat Rencana Konten', 'group' => 'content', 'description' => 'Membuat rencana konten baru dan proyek naskah Studio.'],
        ['key' => 'content.edit', 'name' => 'Sunting Konten & Jadwal', 'group' => 'content', 'description' => 'Mengubah detail konten, menggeser tahap produksi, menduplikasi, dan menjadwal ulang.'],
        ['key' => 'content.delete', 'name' => 'Hapus Rencana Konten', 'group' => 'content', 'description' => 'Memindahkan rencana konten atau item kalender ke Trash.'],
        ['key' => 'content.approve', 'name' => 'Setujui Konten Siap Tayang', 'group' => 'content', 'description' => 'Menyetujui konten dari tahap Review ke tahap Siap Tayang.'],
        ['key' => 'content.publish', 'name' => 'Tandai Konten Tayang', 'group' => 'content', 'description' => 'Menandai konten telah tayang (Published) pada alur kerja.'],
        ['key' => 'content.bulk_edit', 'name' => 'Edit Massal Konten', 'group' => 'content', 'description' => 'Melakukan pembaruan massal status, prioritas, dan PIC konten.'],
        ['key' => 'tasks.manage', 'name' => 'Kelola Tugas & Catatan', 'group' => 'content', 'description' => 'Menambah tugas produksi, mengubah progres tugas, dan menulis catatan revisi.'],
        ['key' => 'activities.manage', 'name' => 'Kelola Agenda Kelembagaan', 'group' => 'content', 'description' => 'Menambahkan agenda kelembagaan dan momentum pada kalender.'],
        ['key' => 'tickets.manage', 'name' => 'Kelola Tiket Masuk HALO APU', 'group' => 'content', 'description' => 'Mengonversi, membalas, menolak, atau menyelesaikan tiket HALO APU.'],

        // Publishing, Assets & Reports
        ['key' => 'publishing.manage', 'name' => 'Kelola Publikasi & Metrik', 'group' => 'publishing', 'description' => 'Mengelola checklist pra-publikasi, Auto-Publish Instagram, dan input metrik performa.'],
        ['key' => 'comments.moderate', 'name' => 'Moderasi Komentar Instagram', 'group' => 'publishing', 'description' => 'Menyinkronkan, membalas, menyembunyikan, dan menghapus komentar Instagram.'],
        ['key' => 'assets.manage', 'name' => 'Kelola Aset Visual & Grid', 'group' => 'publishing', 'description' => 'Menambah dan menghapus aset visual serta slot draf Visual Grid.'],
        ['key' => 'reports.view', 'name' => 'Lihat & Ekspor Laporan', 'group' => 'publishing', 'description' => 'Mengakses laporan performa, analitik, dan ekspor Excel.'],

        // System & AI
        ['key' => 'settings.manage', 'name' => 'Kelola Pengaturan Sistem', 'group' => 'system', 'description' => 'Mengubah parameter operasional workspace dan integrasi sistem.'],
        ['key' => 'pillars.manage', 'name' => 'Kelola Pilar Komunikasi', 'group' => 'system', 'description' => 'Menambah, mengubah, menonaktifkan, dan menghapus pilar konten.'],
        ['key' => 'ai.use', 'name' => 'Gunakan Fitur AI TRACE APU', 'group' => 'system', 'description' => 'Menggunakan chat TRACE APU, pembuatan draf, riset tren, dan analisis AI.'],
        ['key' => 'ai.configure', 'name' => 'Konfigurasi Provider & API Key AI', 'group' => 'system', 'description' => 'Mengubah endpoint, API key, dan model penyedia AI TRACE APU.'],
    ];

    /**
     * Built-in system roles.
     *
     * @var list<array{slug: string, name: string, description: string, is_system: bool, is_super_admin: bool, level: int}>
     */
    public const SYSTEM_ROLES = [
        [
            'slug' => 'admin',
            'name' => 'Administrator',
            'description' => 'Akses penuh sistem, peran & izin, pengguna, integrasi, serta konfigurasi.',
            'is_system' => true,
            'is_super_admin' => true,
            'level' => 100,
        ],
        [
            'slug' => 'manager',
            'name' => 'Kepala HUMAS',
            'description' => 'Persetujuan konten, prioritas massal, pengelolaan tim & pantau beban kerja.',
            'is_system' => true,
            'is_super_admin' => false,
            'level' => 80,
        ],
        [
            'slug' => 'planner',
            'name' => 'Content Planner',
            'description' => 'Perencanaan konten, agenda kalender kelembagaan, tugas & pemantauan beban tim.',
            'is_system' => true,
            'is_super_admin' => false,
            'level' => 50,
        ],
        [
            'slug' => 'creator',
            'name' => 'Creator / Designer',
            'description' => 'Produksi naskah, desain, publikasi kanal, moderasi komentar & input metrik.',
            'is_system' => true,
            'is_super_admin' => false,
            'level' => 40,
        ],
        [
            'slug' => 'viewer',
            'name' => 'Viewer Pimpinan',
            'description' => 'Akses baca dashboard, papan konten, kalender & laporan performa.',
            'is_system' => true,
            'is_super_admin' => false,
            'level' => 10,
        ],
    ];

    /**
     * Default permission assignments per system role slug.
     *
     * @var array<string, list<string>>
     */
    public const DEFAULT_ROLE_PERMISSIONS = [
        'admin' => [
            'roles.view', 'roles.manage',
            'teams.view', 'teams.workload', 'teams.manage', 'users.assign_role',
            'integrations.view', 'integrations.manage',
            'content.view', 'content.create', 'content.edit', 'content.delete', 'content.approve', 'content.publish', 'content.bulk_edit', 'tasks.manage', 'activities.manage', 'tickets.manage',
            'publishing.manage', 'comments.moderate', 'assets.manage', 'reports.view',
            'settings.manage', 'pillars.manage', 'ai.use', 'ai.configure',
        ],
        'manager' => [
            'roles.view',
            'teams.view', 'teams.workload', 'teams.manage', 'users.assign_role',
            'integrations.view',
            'content.view', 'content.create', 'content.edit', 'content.delete', 'content.approve', 'content.publish', 'content.bulk_edit', 'tasks.manage', 'activities.manage', 'tickets.manage',
            'publishing.manage', 'comments.moderate', 'assets.manage', 'reports.view',
            'ai.use',
        ],
        'planner' => [
            'teams.view', 'teams.workload',
            'content.view', 'content.create', 'content.edit', 'tasks.manage', 'activities.manage', 'tickets.manage',
            'assets.manage', 'reports.view',
            'ai.use',
        ],
        'creator' => [
            'teams.view',
            'content.view', 'content.create', 'content.edit', 'content.publish', 'tasks.manage',
            'publishing.manage', 'comments.moderate', 'assets.manage',
            'ai.use',
        ],
        'viewer' => [
            'content.view',
            'reports.view',
        ],
    ];

    /**
     * In-process flag to avoid redundant table/count checks during a single request lifecycle.
     */
    private static bool $seededThisLifecycle = false;

    /**
     * Return all known permission keys from the static catalog.
     *
     * @return list<string>
     */
    public static function catalogKeys(): array
    {
        return array_column(self::PERMISSION_CATALOG, 'key');
    }

    /**
     * Ensure roles & permissions exist in DB if RBAC tables are present and empty.
     */
    public static function ensureSeeded(): void
    {
        if (self::$seededThisLifecycle) {
            return;
        }

        try {
            if (! Schema::hasTable('roles') || ! Schema::hasTable('permissions') || ! Schema::hasTable('permission_role')) {
                return;
            }

            if (Role::query()->exists() && Permission::query()->count() >= count(self::PERMISSION_CATALOG)) {
                self::$seededThisLifecycle = true;

                return;
            }

            self::seedDefaults(false);
            self::$seededThisLifecycle = true;
        } catch (Throwable) {
            // Database may not be migrated yet (e.g., package discovery / fresh install).
        }
    }

    /**
     * Idempotently seed canonical permissions and system roles.
     *
     * @param  bool  $resetSystemRolePermissions  When true, resets built-in system roles to default permissions.
     */
    public static function seedDefaults(bool $resetSystemRolePermissions = false): void
    {
        if (! Schema::hasTable('roles') || ! Schema::hasTable('permissions') || ! Schema::hasTable('permission_role')) {
            return;
        }

        $permissionIdsByKey = [];
        foreach (self::PERMISSION_CATALOG as $permDef) {
            $perm = Permission::query()->updateOrCreate(
                ['key' => $permDef['key']],
                [
                    'name' => $permDef['name'],
                    'group' => $permDef['group'],
                    'description' => $permDef['description'],
                ]
            );
            $permissionIdsByKey[$perm->key] = (int) $perm->id;
        }

        foreach (self::SYSTEM_ROLES as $roleDef) {
            $role = Role::query()->where('slug', $roleDef['slug'])->first();
            $isNew = $role === null;

            if ($isNew) {
                $role = Role::query()->create($roleDef);
            } else {
                $role->update([
                    'is_system' => $roleDef['is_system'],
                    'is_super_admin' => $roleDef['is_super_admin'],
                    'level' => $roleDef['level'],
                ]);
            }

            if ($isNew || $resetSystemRolePermissions || $role->is_super_admin || ! $role->permissions()->exists()) {
                $keys = self::DEFAULT_ROLE_PERMISSIONS[$roleDef['slug']] ?? [];
                $permIds = array_values(array_filter(array_map(
                    static fn (string $k): ?int => $permissionIdsByKey[$k] ?? null,
                    $keys
                )));
                $role->permissions()->sync($permIds);
            }
        }

        self::$seededThisLifecycle = true;
        self::flushCache();
    }

    /**
     * Backfill `role_user` pivot entries for existing users lacking pivot records.
     */
    public static function backfillUsers(): void
    {
        if (! Schema::hasTable('users') || ! Schema::hasTable('roles') || ! Schema::hasTable('role_user')) {
            return;
        }

        $roleIdsBySlug = Role::query()->pluck('id', 'slug')->all();
        if (empty($roleIdsBySlug)) {
            return;
        }

        $viewerRoleId = $roleIdsBySlug['viewer'] ?? null;
        $existingPivotUserIds = DB::table('role_user')->pluck('user_id')->flip()->all();

        $users = DB::table('users')->select(['id', 'role', 'primary_role'])->get();
        $inserts = [];
        foreach ($users as $userRow) {
            $userId = (int) $userRow->id;
            if (isset($existingPivotUserIds[$userId])) {
                continue;
            }

            $rawSlug = strtolower(trim((string) ($userRow->primary_role ?: $userRow->role ?: 'viewer')));
            $roleId = $roleIdsBySlug[$rawSlug] ?? $viewerRoleId;
            if ($roleId !== null) {
                $inserts[] = [
                    'role_id' => (int) $roleId,
                    'user_id' => $userId,
                ];
            }
        }

        if (! empty($inserts)) {
            DB::table('role_user')->insertOrIgnore($inserts);
        }
    }

    /**
     * Flush cached RBAC matrix and request-level memoized auth context.
     */
    public static function flushCache(): void
    {
        self::$seededThisLifecycle = false;

        try {
            Cache::forget(self::CACHE_KEY);
        } catch (Throwable) {
            // Ignore cache errors during early bootstrap.
        }

        if (app()->bound('request')) {
            $request = request();
            $request->attributes->remove('_sparc_auth_context');
            foreach (array_keys($request->attributes->all()) as $attrKey) {
                if (str_starts_with((string) $attrKey, '_sparc_rbac_')) {
                    $request->attributes->remove((string) $attrKey);
                }
            }
        }
    }

    /**
     * Load cached role & permission matrix.
     *
     * @return array{
     *     rolesById: array<int, array{id: int, slug: string, name: string, description: string|null, isSystem: bool, isSuperAdmin: bool, level: int, permissions: list<string>}>,
     *     slugToId: array<string, int>,
     *     allPermissionKeys: list<string>
     * }
     */
    public static function matrix(): array
    {
        try {
            $cached = Cache::get(self::CACHE_KEY);
            if (is_array($cached) && isset($cached['rolesById'], $cached['slugToId'], $cached['allPermissionKeys'])) {
                return $cached;
            }
        } catch (Throwable) {
            // Fall through if cache store unavailable.
        }

        self::ensureSeeded();

        try {
            if (! Schema::hasTable('roles') || ! Schema::hasTable('permissions')) {
                return ['rolesById' => [], 'slugToId' => [], 'allPermissionKeys' => self::catalogKeys()];
            }
        } catch (Throwable) {
            return ['rolesById' => [], 'slugToId' => [], 'allPermissionKeys' => self::catalogKeys()];
        }

        return Cache::rememberForever(self::CACHE_KEY, static function (): array {
            $roles = Role::query()
                ->with(['permissions:id,key'])
                ->orderByDesc('level')
                ->orderBy('id')
                ->get();

            $rolesById = [];
            $slugToId = [];

            foreach ($roles as $role) {
                $id = (int) $role->id;
                $slugToId[(string) $role->slug] = $id;
                $rolesById[$id] = [
                    'id' => $id,
                    'slug' => (string) $role->slug,
                    'name' => (string) $role->name,
                    'description' => $role->description !== null ? (string) $role->description : null,
                    'isSystem' => (bool) $role->is_system,
                    'isSuperAdmin' => (bool) $role->is_super_admin,
                    'level' => (int) $role->level,
                    'permissions' => $role->permissions->pluck('key')->map(static fn ($k): string => (string) $k)->values()->all(),
                ];
            }

            $allPermissionKeys = Permission::query()
                ->orderBy('id')
                ->pluck('key')
                ->map(static fn ($k): string => (string) $k)
                ->values()
                ->all();

            return [
                'rolesById' => $rolesById,
                'slugToId' => $slugToId,
                'allPermissionKeys' => $allPermissionKeys ?: self::catalogKeys(),
            ];
        });
    }

    /**
     * Resolve effective roles for a given user (fail-closed if inactive or unknown slug).
     *
     * @return list<array{id: int, slug: string, name: string, description: string|null, isSystem: bool, isSuperAdmin: bool, level: int, permissions: list<string>}>
     */
    public static function resolveUserRoles(User $user): array
    {
        if (! self::isUserActive($user)) {
            return [];
        }

        $userId = (int) $user->getKey();
        $attrKey = $userId > 0 ? '_sparc_rbac_user_roles_'.$userId : null;
        $hasSafeRequestCache = $attrKey !== null && app()->bound('request') && request()->isMethodSafe();
        if ($hasSafeRequestCache && request()->attributes->has($attrKey)) {
            /** @var list<array{id: int, slug: string, name: string, description: string|null, isSystem: bool, isSuperAdmin: bool, level: int, permissions: list<string>}> $cachedRoles */
            $cachedRoles = request()->attributes->get($attrKey);

            return $cachedRoles;
        }

        $matrix = self::matrix();
        $rolesById = $matrix['rolesById'];
        $slugToId = $matrix['slugToId'];

        if (empty($rolesById)) {
            return [];
        }

        $roleIds = [];

        if ($userId > 0) {
            if (! $user->relationLoaded('roles')) {
                $user->load('roles:id,slug,name,is_system,is_super_admin,level');
            }
            $roleIds = $user->roles->pluck('id')->map(static fn ($id): int => (int) $id)->all();
        }

        // Fallback for legacy users created directly via DB without pivot attachment (strictly exact slug match; unknown/blank fails closed).
        if (empty($roleIds)) {
            $slug = strtolower(trim((string) ($user->primary_role ?: $user->role ?: '')));
            if ($slug !== '' && isset($slugToId[$slug])) {
                $roleIds = [$slugToId[$slug]];
            }
        }

        $resolved = [];
        foreach ($roleIds as $rid) {
            if (isset($rolesById[$rid])) {
                $resolved[] = $rolesById[$rid];
            }
        }

        usort($resolved, static fn (array $a, array $b): int => $b['level'] <=> $a['level'] ?: $a['id'] <=> $b['id']);

        if ($hasSafeRequestCache) {
            request()->attributes->set($attrKey, $resolved);
        }

        return $resolved;
    }

    /**
     * Determine whether the user account is active (`is_active` defaults true when column is absent).
     */
    public static function isUserActive(User $user): bool
    {
        $raw = $user->getAttribute('is_active');

        return $raw === null ? true : (bool) $raw;
    }

    /**
     * Resolve the user's primary role record, if any.
     *
     * @return array{id: int, slug: string, name: string, description: string|null, isSystem: bool, isSuperAdmin: bool, level: int, permissions: list<string>}|null
     */
    public static function primaryRoleForUser(User $user): ?array
    {
        $roles = self::resolveUserRoles($user);
        if (empty($roles)) {
            return null;
        }

        $preferred = strtolower(trim((string) ($user->primary_role ?: $user->role ?: '')));
        if ($preferred !== '') {
            foreach ($roles as $r) {
                if ($r['slug'] === $preferred) {
                    return $r;
                }
            }
        }

        return $roles[0];
    }

    public static function userIsSuperAdmin(User $user): bool
    {
        if (! self::isUserActive($user)) {
            return false;
        }

        foreach (self::resolveUserRoles($user) as $role) {
            if ($role['isSuperAdmin']) {
                return true;
            }
        }

        return false;
    }

    public static function userHighestLevel(User $user): int
    {
        if (! self::isUserActive($user)) {
            return 0;
        }

        $max = 0;
        foreach (self::resolveUserRoles($user) as $role) {
            if ($role['level'] > $max) {
                $max = $role['level'];
            }
        }

        return $max;
    }

    /**
     * Return sorted unique list of effective permission keys for the user.
     *
     * @return list<string>
     */
    public static function userPermissionKeys(User $user): array
    {
        if (! self::isUserActive($user)) {
            return [];
        }

        $matrix = self::matrix();
        $roles = self::resolveUserRoles($user);
        if (empty($roles)) {
            return [];
        }

        if (self::userIsSuperAdmin($user)) {
            $keys = $matrix['allPermissionKeys'];
            sort($keys);

            return array_values(array_unique($keys));
        }

        $set = [];
        foreach ($roles as $role) {
            foreach ($role['permissions'] as $permKey) {
                $set[$permKey] = true;
            }
        }

        $keys = array_keys($set);
        sort($keys);

        return $keys;
    }

    public static function userHasPermission(User $user, string $permissionKey): bool
    {
        if (! self::isUserActive($user)) {
            return false;
        }

        return in_array($permissionKey, self::userPermissionKeys($user), true);
    }

    /**
     * @param  list<string>  $permissionKeys
     */
    public static function userHasAnyPermission(User $user, array $permissionKeys): bool
    {
        if (! self::isUserActive($user) || empty($permissionKeys)) {
            return false;
        }

        $granted = array_flip(self::userPermissionKeys($user));
        foreach ($permissionKeys as $key) {
            if (isset($granted[$key])) {
                return true;
            }
        }

        return false;
    }

    /**
     * Build the locked `auth.can` capability map (11 legacy flags + 16 granular flags).
     * Fail-closed (`false`) when user is null, inactive, or lacks the permission.
     *
     * @return array<string, bool>
     */
    public static function canFlagsForUser(?User $user): array
    {
        if (! $user instanceof User || ! self::isUserActive($user)) {
            return self::emptyCanFlags();
        }

        return self::canFlagsFromPermissionList(self::userPermissionKeys($user));
    }

    /**
     * Build `auth.can` map for a static role slug (backward-compat helper).
     *
     * @return array<string, bool>
     */
    public static function canFlagsForRoleSlug(string $roleSlug): array
    {
        $matrix = self::matrix();
        $slug = strtolower(trim($roleSlug));
        $roleId = $matrix['slugToId'][$slug] ?? null;

        if ($roleId !== null && isset($matrix['rolesById'][$roleId])) {
            $role = $matrix['rolesById'][$roleId];
            $keys = $role['isSuperAdmin'] ? $matrix['allPermissionKeys'] : $role['permissions'];

            return self::canFlagsFromPermissionList($keys);
        }

        if (isset(self::DEFAULT_ROLE_PERMISSIONS[$slug])) {
            return self::canFlagsFromPermissionList(self::DEFAULT_ROLE_PERMISSIONS[$slug]);
        }

        return self::emptyCanFlags();
    }

    /**
     * @param  list<string>  $permissionKeys
     * @return array<string, bool>
     */
    public static function canFlagsFromPermissionList(array $permissionKeys): array
    {
        $granted = array_flip($permissionKeys);
        $has = static fn (string $key): bool => isset($granted[$key]);

        return [
            // Legacy 11 camelCase flags (dynamically derived from DB permissions)
            'manageUsers' => $has('roles.manage'),
            'inviteTeam' => $has('teams.manage'),
            'approveContent' => $has('content.approve'),
            'bulkEditContent' => $has('content.bulk_edit'),
            'viewTeamWorkload' => $has('teams.workload'),
            'manageActivities' => $has('activities.manage'),
            'editContent' => $has('content.edit'),
            'updateTasks' => $has('tasks.manage'),
            'managePublishing' => $has('publishing.manage'),
            'manageAssets' => $has('assets.manage'),
            'manageSettings' => $has('settings.manage'),

            // Granular 16 RBAC / Teams / Integrations / Content / System flags
            'viewRoles' => $has('roles.view'),
            'manageRoles' => $has('roles.manage'),
            'assignRoles' => $has('users.assign_role'),
            'viewTeams' => $has('teams.view'),
            'manageTeams' => $has('teams.manage'),
            'viewIntegrations' => $has('integrations.view'),
            'manageIntegrations' => $has('integrations.manage'),
            'createContent' => $has('content.create'),
            'deleteContent' => $has('content.delete'),
            'publishContent' => $has('content.publish'),
            'manageTickets' => $has('tickets.manage'),
            'moderateComments' => $has('comments.moderate'),
            'managePillars' => $has('pillars.manage'),
            'useAi' => $has('ai.use'),
            'configureAi' => $has('ai.configure'),
            'viewReports' => $has('reports.view'),
        ];
    }

    /**
     * @return array<string, bool>
     */
    public static function emptyCanFlags(): array
    {
        return self::canFlagsFromPermissionList([]);
    }

    /**
     * Return grouped permission metadata for the Permission Matrix UI.
     *
     * @return list<array{group: string, label: string, permissions: list<array{id: int, key: string, name: string, description: string|null}>}>
     */
    public static function groupedPermissions(): array
    {
        self::ensureSeeded();

        $all = Permission::query()->orderBy('id')->get();
        $byGroup = [];

        foreach (array_keys(self::PERMISSION_GROUPS) as $groupKey) {
            $byGroup[$groupKey] = [];
        }

        foreach ($all as $perm) {
            $g = (string) $perm->group;
            $byGroup[$g][] = [
                'id' => (int) $perm->id,
                'key' => (string) $perm->key,
                'name' => (string) $perm->name,
                'description' => $perm->description !== null ? (string) $perm->description : null,
            ];
        }

        $result = [];
        foreach ($byGroup as $groupKey => $perms) {
            if (empty($perms)) {
                continue;
            }
            $result[] = [
                'group' => $groupKey,
                'label' => self::PERMISSION_GROUPS[$groupKey] ?? ucfirst($groupKey),
                'permissions' => $perms,
            ];
        }

        return $result;
    }

    /**
     * Count active users who hold at least one super-admin role.
     */
    public static function countSuperAdmins(?int $excludingUserId = null): int
    {
        $query = User::query()
            ->whereHas('roles', static fn ($q) => $q->where('is_super_admin', true));

        if (Schema::hasColumn('users', 'is_active')) {
            $query->where('is_active', true);
        }

        if ($excludingUserId !== null) {
            $query->where('id', '!=', $excludingUserId);
        }

        return $query->count();
    }
}
