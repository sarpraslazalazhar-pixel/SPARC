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
        Schema::create('youtube_connections', function (Blueprint $table): void {
            $table->id();
            $table->string('client_id', 255)->nullable();
            $table->text('client_secret')->nullable();
            $table->string('channel_id', 100)->nullable();
            $table->string('channel_title', 200)->nullable();
            $table->string('custom_url', 150)->nullable();
            $table->text('description')->nullable();
            $table->text('thumbnail_url')->nullable();
            $table->string('uploads_playlist_id', 100)->nullable();
            $table->unsignedBigInteger('subscriber_count')->nullable();
            $table->unsignedBigInteger('view_count')->nullable();
            $table->unsignedBigInteger('video_count')->nullable();
            $table->json('channel_insights')->nullable();
            $table->json('demographics_data')->nullable();
            $table->json('traffic_sources_data')->nullable();
            $table->json('granted_scopes')->nullable();
            $table->json('requested_scopes')->nullable();
            $table->json('quota_usage')->nullable();
            $table->json('sync_logs')->nullable();
            $table->string('archive_next_page_token', 255)->nullable();
            $table->text('access_token')->nullable();
            $table->text('refresh_token')->nullable();
            $table->longText('candidate_channels')->nullable();
            $table->timestamp('token_expires_at')->nullable();
            $table->timestamp('token_refreshed_at')->nullable();
            $table->boolean('connected')->default(false);
            $table->timestamp('last_tested_at')->nullable();
            $table->timestamp('last_synced_at')->nullable();
            $table->foreignId('connected_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('youtube_schedules', function (Blueprint $table): void {
            $table->id();
            $table->string('publication_slot_id', 100)->nullable()->index();
            $table->foreignId('content_item_id')->nullable()->constrained('content_items')->nullOnDelete();
            $table->string('video_type', 20)->default('VIDEO');
            $table->string('title', 120);
            $table->text('description')->nullable();
            $table->json('tags')->nullable();
            $table->string('category_id', 20)->default('22');
            $table->string('privacy_status', 20)->default('private');
            $table->boolean('made_for_kids')->default(false);
            $table->string('playlist_id', 100)->nullable();
            $table->json('video_source');
            $table->json('thumbnail_source')->nullable();
            $table->string('publish_mode', 20)->default('immediate');
            $table->string('status', 30)->default('queued')->index();
            $table->timestamp('scheduled_at')->nullable()->index();
            $table->timestamp('published_at')->nullable();
            $table->string('yt_video_id', 64)->nullable()->index();
            $table->string('permalink', 500)->nullable();
            $table->text('upload_session_uri')->nullable();
            $table->unsignedBigInteger('upload_bytes_sent')->default(0);
            $table->text('error_message')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::table('content_items', function (Blueprint $table): void {
            $table->string('external_id', 150)->nullable()->after('ig_thumbnail_url');
            $table->text('external_media_url')->nullable()->after('external_id');
            $table->text('external_thumbnail_url')->nullable()->after('external_media_url');
            $table->unsignedInteger('duration_seconds')->nullable()->after('external_thumbnail_url');
            $table->unsignedBigInteger('watch_time_seconds')->nullable()->after('reels_avg_watch_time');
            $table->float('avg_view_duration_seconds')->nullable()->after('watch_time_seconds');
            $table->integer('subscribers_gained')->nullable()->after('avg_view_duration_seconds');
            $table->unsignedBigInteger('impressions')->nullable()->after('subscribers_gained');
            $table->unsignedBigInteger('clicks')->nullable()->after('impressions');
            $table->json('external_meta')->nullable()->after('clicks');

            $table->index(['platform', 'external_id'], 'content_items_platform_external_id_idx');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        if (Schema::hasTable('content_items')) {
            Schema::table('content_items', function (Blueprint $table): void {
                if (Schema::hasIndex('content_items', 'content_items_platform_external_id_idx')) {
                    $table->dropIndex('content_items_platform_external_id_idx');
                }
                $table->dropColumn([
                    'external_id',
                    'external_media_url',
                    'external_thumbnail_url',
                    'duration_seconds',
                    'watch_time_seconds',
                    'avg_view_duration_seconds',
                    'subscribers_gained',
                    'impressions',
                    'clicks',
                    'external_meta',
                ]);
            });
        }

        Schema::dropIfExists('youtube_schedules');
        Schema::dropIfExists('youtube_connections');
    }
};
