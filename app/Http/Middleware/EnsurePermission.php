<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsurePermission
{
    /**
     * Enforce that the authenticated active user holds at least one required RBAC permission.
     * Supports pipe-delimited OR permissions: `permission:content.edit|publishing.manage`.
     */
    public function handle(Request $request, Closure $next, string $permissions): Response
    {
        $user = $request->user();

        if (! $user instanceof User) {
            abort(401, 'Sesi autentikasi tidak ditemukan.');
        }

        $required = array_values(array_filter(array_map('trim', explode('|', $permissions))));

        if (empty($required) || ! $user->hasAnyPermission($required)) {
            abort(403, 'Anda tidak memiliki izin untuk mengakses tindakan ini.');
        }

        return $next($request);
    }
}
