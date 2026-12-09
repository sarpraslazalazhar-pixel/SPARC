<?php

namespace App\Models;

use App\Services\RbacService;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

#[Fillable(['key', 'name', 'group', 'description'])]
class Permission extends Model
{
    public function roles(): BelongsToMany
    {
        return $this->belongsToMany(Role::class, 'permission_role');
    }

    protected static function booted(): void
    {
        $flush = static function (): void {
            RbacService::flushCache();
        };

        static::saved($flush);
        static::deleted($flush);
    }
}
