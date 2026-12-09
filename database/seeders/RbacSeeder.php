<?php

namespace Database\Seeders;

use App\Services\RbacService;
use Illuminate\Database\Seeder;

class RbacSeeder extends Seeder
{
    /**
     * Seed canonical RBAC roles, permissions, and backfill user role pivots.
     */
    public function run(): void
    {
        RbacService::seedDefaults(true);
        RbacService::backfillUsers();
    }
}
