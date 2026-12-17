<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Hidden(['client_id', 'client_secret', 'access_token', 'refresh_token', 'candidate_channels'])]
class YouTubeConnection extends Model
{
    use HasFactory;

    protected $table = 'youtube_connections';

    protected $fillable = [
        'client_id',
        'client_secret',
        'channel_id',
        'channel_title',
        'custom_url',
        'description',
        'thumbnail_url',
        'uploads_playlist_id',
        'channel_published_at',
        'subscriber_count',
        'view_count',
        'video_count',
        'channel_insights',
        'demographics_data',
        'traffic_sources_data',
        'extended_analytics_data',
        'playlists_data',
        'granted_scopes',
        'requested_scopes',
        'quota_usage',
        'sync_logs',
        'archive_next_page_token',
        'access_token',
        'refresh_token',
        'candidate_channels',
        'token_expires_at',
        'token_refreshed_at',
        'connected',
        'last_tested_at',
        'last_synced_at',
        'connected_by',
    ];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'client_secret' => 'encrypted',
            'access_token' => 'encrypted',
            'refresh_token' => 'encrypted',
            'candidate_channels' => 'encrypted:array',
            'channel_insights' => 'array',
            'demographics_data' => 'array',
            'traffic_sources_data' => 'array',
            'extended_analytics_data' => 'array',
            'playlists_data' => 'array',
            'granted_scopes' => 'array',
            'requested_scopes' => 'array',
            'quota_usage' => 'array',
            'sync_logs' => 'array',
            'connected' => 'boolean',
            'channel_published_at' => 'date',
            'subscriber_count' => 'integer',
            'view_count' => 'integer',
            'video_count' => 'integer',
            'token_expires_at' => 'datetime',
            'token_refreshed_at' => 'datetime',
            'last_tested_at' => 'datetime',
            'last_synced_at' => 'datetime',
        ];
    }

    /**
     * User who authorized this connection.
     */
    public function connectedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'connected_by');
    }

    /**
     * Resolve effective Google OAuth Client ID strictly from server .env / config.
     */
    public function resolvedClientId(): string
    {
        return trim((string) config('services.youtube.client_id', ''));
    }

    /**
     * Resolve effective Google OAuth Client Secret strictly from server .env / config.
     */
    public function resolvedClientSecret(): string
    {
        return trim((string) config('services.youtube.client_secret', ''));
    }

    protected static function booted(): void
    {
        $flush = static function (): void {
            if (app()->bound('request')) {
                request()->attributes->remove('_sparc_yt_conn_current');
            }
        };
        static::saved($flush);
        static::deleted($flush);
    }

    /**
     * Get the active singleton YouTube connection for the workspace.
     */
    public static function current(): self
    {
        $hasReq = app()->bound('request');
        if ($hasReq && request()->attributes->has('_sparc_yt_conn_current')) {
            $cached = request()->attributes->get('_sparc_yt_conn_current');
            if ($cached instanceof self) {
                return $cached;
            }
        }

        /** @var self|null $connection */
        $connection = static::query()->first();

        if (! $connection) {
            $connection = static::query()->forceCreate([
                'id' => 1,
                'connected' => false,
            ]);
        }

        if ($hasReq) {
            request()->attributes->set('_sparc_yt_conn_current', $connection);
        }

        return $connection;
    }
}
