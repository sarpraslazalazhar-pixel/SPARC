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
        Schema::table('trend_insights', function (Blueprint $table): void {
            $table->json('recommended_pillars')->nullable()->after('content_ideas');
            $table->string('recommended_format', 40)->nullable()->after('recommended_pillars');
            $table->string('search_focus', 120)->nullable()->after('recommended_format');
            $table->string('grounding_mode', 30)->default('gemini_search')->after('search_focus');
            $table->timestamp('dismissed_at')->nullable()->after('expires_at');
            $table->index('dismissed_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('trend_insights', function (Blueprint $table): void {
            $table->dropIndex(['dismissed_at']);
            $table->dropColumn([
                'recommended_pillars',
                'recommended_format',
                'search_focus',
                'grounding_mode',
                'dismissed_at',
            ]);
        });
    }
};
