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
        if (! Schema::hasTable('integrations')) {
            Schema::create('integrations', function (Blueprint $table): void {
                $table->id();
                $table->string('name', 120);
                $table->string('slug', 140)->unique();
                $table->string('provider', 50);
                $table->text('description')->nullable();
                $table->string('endpoint_url', 500)->nullable();
                $table->string('auth_type', 32)->default('bearer');
                $table->text('api_key')->nullable();
                $table->text('webhook_secret')->nullable();
                $table->text('headers')->nullable();
                $table->json('config')->nullable();
                $table->boolean('is_active')->default(true);
                $table->string('last_status', 32)->default('untested');
                $table->timestamp('last_tested_at')->nullable();
                $table->text('last_error')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
            });
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('integrations');
    }
};
