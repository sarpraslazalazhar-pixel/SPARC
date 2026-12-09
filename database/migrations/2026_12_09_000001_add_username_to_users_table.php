<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        if (! Schema::hasColumn('users', 'username')) {
            Schema::table('users', function (Blueprint $table): void {
                $table->string('username', 60)->nullable()->unique()->after('name');
            });
        }

        $usedUsernames = [];

        $existingUsernames = DB::table('users')
            ->whereNotNull('username')
            ->where('username', '!=', '')
            ->pluck('username');

        foreach ($existingUsernames as $existing) {
            $usedUsernames[strtolower(trim((string) $existing))] = true;
        }

        // Prioritize canonical demo/admin accounts so reserved handles are never claimed by earlier prefixes.
        $users = DB::table('users')
            ->select(['id', 'name', 'email', 'username'])
            ->orderByRaw("CASE WHEN LOWER(email) = 'admin@sparc.go.id' THEN 0 WHEN LOWER(email) = 'test@example.com' THEN 1 ELSE 2 END, id ASC")
            ->get();

        foreach ($users as $user) {
            $current = trim((string) ($user->username ?? ''));
            if ($current !== '') {
                $normalizedCurrent = strtolower($current);
                if ($normalizedCurrent !== $current) {
                    DB::table('users')
                        ->where('id', $user->id)
                        ->update(['username' => $normalizedCurrent]);
                }

                continue;
            }

            $email = strtolower(trim((string) ($user->email ?? '')));
            $seed = match ($email) {
                'admin@sparc.go.id' => 'admin',
                'test@example.com' => 'test',
                default => $email !== '' ? Str::before($email, '@') : (string) ($user->name ?? 'user'),
            };

            $base = strtolower(trim($seed));
            $base = (string) preg_replace('/\s+/', '.', $base);
            $base = (string) preg_replace('/[^a-z0-9._-]+/', '', $base);
            $base = (string) preg_replace('/[._-]{2,}/', '.', $base);
            $base = trim($base, '._-');

            if ($base === '') {
                $fallbackSeed = strtolower(trim((string) ($user->name ?? '')));
                $fallbackSeed = (string) preg_replace('/\s+/', '.', $fallbackSeed);
                $fallbackSeed = (string) preg_replace('/[^a-z0-9._-]+/', '', $fallbackSeed);
                $fallbackSeed = trim($fallbackSeed, '._-');
                $base = $fallbackSeed !== '' ? $fallbackSeed : 'user';
            }

            if (strlen($base) < 3) {
                $base = str_pad($base, 3, '0');
            }

            $base = substr($base, 0, 60);
            $candidate = $base;
            $suffix = 2;

            while (isset($usedUsernames[$candidate])) {
                $suffixStr = (string) $suffix;
                $candidate = substr($base, 0, 60 - strlen($suffixStr)).$suffixStr;
                $suffix++;
            }

            $usedUsernames[$candidate] = true;

            DB::table('users')
                ->where('id', $user->id)
                ->update(['username' => $candidate]);
        }

        if (Schema::hasColumn('users', 'username')) {
            Schema::table('users', function (Blueprint $table): void {
                $table->string('username', 60)->nullable(false)->change();
            });
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        if (Schema::hasColumn('users', 'username')) {
            Schema::table('users', function (Blueprint $table): void {
                try {
                    $table->dropUnique(['username']);
                } catch (Throwable) {
                    // Index may already be absent on non-standard engines.
                }
                $table->dropColumn('username');
            });
        }
    }
};
