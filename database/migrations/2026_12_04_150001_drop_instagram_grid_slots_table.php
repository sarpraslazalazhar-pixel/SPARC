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
        Schema::dropIfExists('instagram_grid_slots');
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        if (! Schema::hasTable('instagram_grid_slots')) {
            Schema::create('instagram_grid_slots', function (Blueprint $table): void {
                $table->id();
                $table->foreignId('content_item_id')->nullable()->constrained('content_items')->nullOnDelete();
                $table->unsignedInteger('position')->default(1)->index();
                $table->string('title', 255);
                $table->string('format', 40)->default('feed_single');
                $table->string('status', 30)->default('planned');
                $table->text('image_url')->nullable();
                $table->string('canva_url', 500)->nullable();
                $table->string('figma_url', 500)->nullable();
                $table->text('notes')->nullable();
                $table->timestamps();
            });
        }
    }
};
