<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        if (Schema::hasTable('youtube_connections')) {
            Schema::table('youtube_connections', function (Blueprint $table): void {
                if (! Schema::hasColumn('youtube_connections', 'channel_published_at')) {
                    $table->date('channel_published_at')->nullable()->after('uploads_playlist_id');
                }
                if (! Schema::hasColumn('youtube_connections', 'extended_analytics_data')) {
                    $table->json('extended_analytics_data')->nullable()->after('traffic_sources_data');
                }
                if (! Schema::hasColumn('youtube_connections', 'playlists_data')) {
                    $table->json('playlists_data')->nullable()->after('extended_analytics_data');
                }
            });
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        if (Schema::hasTable('youtube_connections')) {
            Schema::table('youtube_connections', function (Blueprint $table): void {
                $cols = array_values(array_filter([
                    Schema::hasColumn('youtube_connections', 'channel_published_at') ? 'channel_published_at' : null,
                    Schema::hasColumn('youtube_connections', 'extended_analytics_data') ? 'extended_analytics_data' : null,
                    Schema::hasColumn('youtube_connections', 'playlists_data') ? 'playlists_data' : null,
                ]));
                if ($cols !== []) {
                    $table->dropColumn($cols);
                }
            });
        }
    }
};
